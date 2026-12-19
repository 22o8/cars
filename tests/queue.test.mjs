import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { createJiti } from 'jiti'
import { installFakeRedis } from './fakeRedis.mjs'
const jiti = createJiti(import.meta.url)
// v2: الهاتف يستخدم جلسة حساب بدل PIN. الجهاز test-device هو جهاز الشركة الافتراضية (إعداد Vercel القديم).
const config = {agentDeviceId:'test-device',agentDeviceToken:'test-only-token',redisUrl:'https://redis.invalid',redisToken:'test-only-redis'}
const store = installFakeRedis(config)
const accounts = await jiti.import('../server/utils/accounts.ts')
const loginApi = await jiti.import('../server/api/auth/login.post.ts', { default: true })
const RECENT = 'tarabil:t:default:unified:recent'
let sessionCookies = {}
async function signIn(){
 const ev={headers:{},context:{}}
 // الصيانة مفعلة افتراضياً؛ اختبارات الطابور تعمل والصفحة مفعّلة.
 store.set('tarabil:v2:platform:settings', JSON.stringify({ unifiedMaintenance: false }))
 await accounts.createTenant(ev,{id:'default',name:'الافتراضية',code:'MAIN1'})
 await accounts.createUser(ev,{tenantId:'default',username:'clerk',displayName:'مخلص',password:'clerk-pass-1',pages:['unified']})
 const e={headers:{},context:{},body:{username:'clerk',password:'clerk-pass-1',tenantCode:'MAIN1'}}
 await loginApi(e); sessionCookies={tarabil_session:e.setCookies.tarabil_session.value}
}
const queueLen=()=> (store.get('tarabil:unified:queue:test-device')||[]).length
const load=path=>jiti.import('../server/api/'+path,{default:true})
const testJob=await load('unified/test.post.ts')
const create=await load('unified/create.post.ts')
const complete=await load('agent/complete.post.ts')
const status=await load('unified/agent-status.get.ts')
const heartbeat=await load('agent/heartbeat.post.ts')
const retry=await load('unified/jobs/[id]/retry.post.ts')
const cancel=await load('unified/jobs/[id]/cancel.post.ts')
const del=await load('unified/jobs/[id]/delete.delete.ts')
const cancelAll=await load('unified/jobs/cancel-all.post.ts')
const clearAll=await load('unified/jobs/clear.delete.ts')
const control=await load('agent/jobs/[id]/control.get.ts')
const review=await load('agent/jobs/[id]/review.post.ts')
const reviewDecision=await load('unified/jobs/[id]/review-decision.post.ts')
const mobile=()=>({headers:{},cookies:{...sessionCookies},context:{}})
const agent=body=>({headers:{authorization:'Bearer '+config.agentDeviceToken,'x-tarabil-device-id':config.agentDeviceId},body})
beforeEach(async()=>{store.clear();await signIn()})
test('test job requires no company',async()=>{
 const {job}=await testJob(mobile())
 assert.equal(job.kind,'test_navigation');assert.equal(job.companyCode,'')
 assert.deepEqual(store.get('tarabil:unified:queue:test-device'),[job.id])
})
test('request without a session does not enqueue',async()=>{
 await assert.rejects(()=>testJob({headers:{},context:{}}),{statusCode:401});assert.equal(queueLen(),0)
})
test('production request without company code does not enqueue',async()=>{
 await assert.rejects(()=>create(mobile()),{statusCode:400});assert.equal(queueLen(),0)
})
test('completion requires screenshot and explicit success evidence',async()=>{
 const {job}=await testJob(mobile());job.status='processing';store.set('tarabil:unified:job:'+job.id,JSON.stringify(job))
 await assert.rejects(()=>complete(agent({id:job.id,ok:true})),{statusCode:400})
 const result=await complete(agent({id:job.id,ok:true,statusCode:'TEST_SUCCESS',screenshotTaken:true,screenshotName:'test.png'}))
 assert.equal(result.job.status,'done');assert.equal(result.job.statusCode,'TEST_SUCCESS')
 const duplicate=await complete(agent({id:job.id,ok:false,error:'late response'}));assert.equal(duplicate.job.status,'done')
})
test('heartbeat keeps device online and API is not cached',async()=>{
 await heartbeat(agent({state:'ONLINE'}));const event=mobile();const result=await status(event)
 assert.equal(result.state,'ONLINE');assert.match(event.responseHeaders['Cache-Control'],/no-store/)
})
test('job errors do not mark the device offline',async()=>{
 await heartbeat(agent({state:'AGENT_ERROR'}));assert.equal((await status(mobile())).state,'ONLINE')
})
test('completed test cannot be retried',async()=>{
 const {job}=await testJob(mobile());job.status='done';store.set('tarabil:unified:job:'+job.id,JSON.stringify(job))
 await assert.rejects(()=>retry({...mobile(),params:{id:job.id}}),{statusCode:409})
})


test('pending job can be stopped immediately',async()=>{
 const {job}=await testJob(mobile())
 const result=await cancel({...mobile(),params:{id:job.id}})
 assert.equal(result.job.status,'cancelled')
 assert.equal(result.job.cancelRequested,true)
 assert.deepEqual(store.get('tarabil:unified:queue:test-device'),[])
})
test('processing cancellation is visible to agent control endpoint',async()=>{
 const {job}=await testJob(mobile());job.status='processing';store.set('tarabil:unified:job:'+job.id,JSON.stringify(job))
 await cancel({...mobile(),params:{id:job.id}})
 const result=await control({...agent(),params:{id:job.id}})
 assert.equal(result.cancelRequested,true);assert.equal(result.status,'cancelled')
})
test('deleting a running job removes it and signals cancellation',async()=>{
 const {job}=await testJob(mobile());job.status='processing';store.set('tarabil:unified:job:'+job.id,JSON.stringify(job))
 await del({...mobile(),params:{id:job.id}})
 assert.equal(store.get('tarabil:unified:job:'+job.id),undefined)
 const result=await control({...agent(),params:{id:job.id}})
 assert.equal(result.cancelRequested,true);assert.equal(result.deleted,true)
})
test('cancel all stops queued jobs and clear all removes history',async()=>{
 const a=(await testJob(mobile())).job;const b=(await testJob(mobile())).job
 const stopped=await cancelAll(mobile());assert.equal(stopped.stopped,2)
 assert.equal(JSON.parse(store.get('tarabil:unified:job:'+a.id)).status,'cancelled')
 const cleared=await clearAll(mobile());assert.equal(cleared.deleted,2)
 assert.equal(store.get(RECENT).length,0)
})

test('unexpected ASYCUDA screen pauses job for interactive review',async()=>{
 const {job}=await testJob(mobile());job.status='processing';store.set('tarabil:unified:job:'+job.id,JSON.stringify(job))
 const res=await review({...agent({state:'PREDECLARATION_OPEN',title:'يوجد بيان مسبق مفتوح',message:'راجع الصورة',screenshotMime:'image/jpeg',screenshotBase64:'YWJj'}),params:{id:job.id}})
 assert.equal(res.review.state,'PREDECLARATION_OPEN')
 const saved=JSON.parse(store.get('tarabil:unified:job:'+job.id));assert.equal(saved.status,'needs_review');assert.equal(saved.review.screenshotAvailable,true)
 const ctl=await control({...agent(),params:{id:job.id}});assert.equal(ctl.status,'needs_review');assert.equal(ctl.review.id,res.review.id)
})
test('review decision resumes the same running job',async()=>{
 const {job}=await testJob(mobile());job.status='processing';store.set('tarabil:unified:job:'+job.id,JSON.stringify(job))
 const paused=await review({...agent({state:'NOTIFICATIONS_POPUP',title:'اشعارات',message:'review',screenshotMime:'image/jpeg',screenshotBase64:'YWJj'}),params:{id:job.id}})
 const decided=await reviewDecision({...mobile(),params:{id:job.id},body:{action:'dismiss_and_resume'}})
 assert.equal(decided.job.status,'processing');assert.equal(decided.job.review.decision,'dismiss_and_resume')
 const ctl=await control({...agent(),params:{id:job.id}});assert.equal(ctl.review.decision,'dismiss_and_resume');assert.equal(ctl.cancelRequested,false)
})
test('keep-and-stop decision cancels the job',async()=>{
 const {job}=await testJob(mobile());job.status='processing';store.set('tarabil:unified:job:'+job.id,JSON.stringify(job))
 await review({...agent({state:'DECLARATION_OPEN',title:'بيان',message:'review',screenshotMime:'image/jpeg',screenshotBase64:'YWJj'}),params:{id:job.id}})
 const decided=await reviewDecision({...mobile(),params:{id:job.id},body:{action:'keep_and_stop'}})
 assert.equal(decided.job.status,'cancelled');assert.equal(decided.job.cancelRequested,true)
})

test('approved completion false failure can be recovered without requeueing',async()=>{
 const {job}=await testJob(mobile());job.kind='execute';job.status='failed';job.statusCode='completion_identity_changed'
 job.review={id:'approved-review',state:'PROCEDURE_CREATED_WAITING_COMPLETION',decision:'finalize_and_complete',resolvedAt:'2026-11-04T00:00:00Z',metadata:{procedureNo:'2601000497',target:{windowHwnd:42}}}
 store.set('tarabil:unified:job:'+job.id,JSON.stringify(job))
 const payload={id:job.id,ok:true,recoverCompleted:true,reviewId:'approved-review',statusCode:'PROCEDURE_COMPLETED',unifiedProcedureNo:'2601000497',screenshotTaken:true,screenshotBase64:'VALID_IMAGE_FIXTURE',screenshotMime:'image/png',completionReceipt:{procedureNo:'2601000497',hwnd:42,serverSuccess:true,confirmationClicked:true,dialogClosed:true}}
 const queueBefore=[...store.get('tarabil:unified:queue:test-device')]
 await assert.rejects(()=>complete(agent({...payload,unifiedProcedureNo:'WRONG'})),{statusCode:409})
 const result=await complete(agent(payload))
 assert.equal(result.job.status,'done');assert.equal(result.job.unifiedProcedureNo,'2601000497')
 assert.equal(result.job.completionRecovery.previousStatusCode,'completion_identity_changed')
 assert.deepEqual(store.get('tarabil:unified:queue:test-device'),queueBefore)
})

test('completion recovery cannot bypass approval',async()=>{
 const {job}=await testJob(mobile());job.status='failed';job.statusCode='completion_identity_changed'
 store.set('tarabil:unified:job:'+job.id,JSON.stringify(job))
 await assert.rejects(()=>complete(agent({id:job.id,recoverCompleted:true,ok:true})),{statusCode:409})
})


test('single vehicle defaults to exactly one job',async()=>{
 const result=await create({...mobile(),body:{companyCode:'123'}})
 assert.equal(result.jobs.length,1);assert.equal(result.job.vehicleIndex,1)
 assert.deepEqual(store.get('tarabil:unified:queue:test-device'),[result.job.id])
})
test('batch queues exactly N independent vehicles in FIFO order',async()=>{
 const result=await create({...mobile(),body:{companyCode:'123',vehicleCount:4}})
 assert.equal(result.jobs.length,4);assert.equal(new Set(result.jobs.map(j=>j.id)).size,4)
 assert.equal(new Set(result.jobs.map(j=>j.batchId)).size,1)
 assert.deepEqual(result.jobs.map(j=>j.vehicleIndex),[1,2,3,4])
 assert.deepEqual(store.get('tarabil:unified:queue:test-device').slice().reverse(),result.jobs.map(j=>j.id))
 for(const j of result.jobs){assert.equal(j.status,'pending');assert.equal(j.vehicleCount,4)}
 await cancel({...mobile(),params:{id:result.jobs[0].id}})
 assert.equal(JSON.parse(store.get('tarabil:unified:job:'+result.jobs[1].id)).status,'pending')
})
test('retrying same mobile batch cannot create extra jobs',async()=>{
 const event={...mobile(),body:{companyCode:'123',vehicleCount:3,requestId:'request-test-123456789'}}
 const first=await create(event);const second=await create(event)
 assert.deepEqual(first.jobs,second.jobs)
 assert.equal(store.get('tarabil:unified:queue:test-device').length,3)
 await assert.rejects(()=>create({...event,body:{...event.body,vehicleCount:4}}),{statusCode:409})
 assert.equal(store.get('tarabil:unified:queue:test-device').length,3)
})
test('invalid vehicle counts never enqueue',async()=>{
 for(const vehicleCount of [0,-1,21,1.5,'4',null]){
  if(vehicleCount===null) continue
  await assert.rejects(()=>create({...mobile(),body:{companyCode:'123',vehicleCount}}),{statusCode:400})
 }
 assert.equal(queueLen(),0)
})


test('close command joins queue after preceding jobs and never creates an execution job',async()=>{
 const close=await load('unified/close.post.ts')
 const first=(await testJob(mobile())).job
 const last=(await close(mobile())).job
 assert.equal(last.kind,'close_asycuda')
 assert.equal(last.companyCode,'')
 assert.deepEqual(store.get('tarabil:unified:queue:test-device').slice().reverse(),[first.id,last.id])
 last.status='processing';store.set('tarabil:unified:job:'+last.id,JSON.stringify(last))
 await assert.rejects(()=>complete(agent({id:last.id,ok:true,statusCode:'TEST_SUCCESS'})),{statusCode:400})
 const done=await complete(agent({id:last.id,ok:true,statusCode:'ASYCUDA_CLOSED'}))
 assert.equal(done.job.status,'done')
})
