(function(){
  try{
    if(location.search.indexOf('_boot=')!==-1) return;
    if(document.getElementById('tkSplash')) return;
    var dark=false; try{dark=localStorage.getItem('tarabil.ui.theme')==='dark';}catch(e){}
    var reduce=false; try{reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;}catch(e){}
    var bg=dark?'#0d1416':'#f4f7f8', wc=dark?'#5fd9cc':'#0b7b72', mc=dark?'#8fb0b4':'#64777c';
    var css=''
    +'#tkSplash{position:fixed;inset:0;z-index:2147483000;display:flex;flex-direction:column;'
    +'align-items:center;justify-content:center;gap:24px;background:'+bg+';'
    +'font-family:"Segoe UI",Tahoma,Arial,sans-serif;opacity:1;transition:opacity .42s ease, transform .42s ease}'
    +'#tkSplash.tkOut{opacity:0;transform:scale(1.05)}'
    +'#tkSplash .tkLogo{position:relative;width:132px;height:132px;overflow:hidden;border-radius:29%;'
    +'filter:drop-shadow(0 18px 34px rgba(11,96,90,.30));animation:tkPop .62s cubic-bezier(.2,.9,.25,1.15) both}'
    +'#tkSplash .tkLogo img{width:100%;height:100%;display:block}'
    +'#tkSplash .tkSheen{position:absolute;top:-60%;left:-120%;width:55%;height:220%;'
    +'background:linear-gradient(90deg,transparent,rgba(255,255,255,.5),transparent);'
    +'transform:rotate(18deg);animation:tkSheen 1s .55s ease both}'
    +'#tkSplash .tkWord{text-align:center;opacity:0;transform:translateY(10px);animation:tkRise .5s .45s ease forwards}'
    +'#tkSplash .tkWord b{display:block;font-size:30px;font-weight:800;letter-spacing:.5px;color:'+wc+'}'
    +'#tkSplash .tkWord span{display:block;margin-top:5px;font-size:13px;color:'+mc+'}'
    +'@keyframes tkPop{0%{opacity:0;transform:scale(.72)}60%{opacity:1}100%{opacity:1;transform:scale(1)}}'
    +'@keyframes tkSheen{to{left:165%}}'
    +'@keyframes tkRise{to{opacity:1;transform:none}}'
    +'@media(prefers-reduced-motion:reduce){#tkSplash .tkLogo,#tkSplash .tkSheen,#tkSplash .tkWord{animation:none!important}#tkSplash .tkWord{opacity:1;transform:none}}';
    var st=document.createElement('style'); st.textContent=css;
    (document.head||document.documentElement).appendChild(st);
    var el=document.createElement('div'); el.id='tkSplash'; el.setAttribute('dir','rtl');
    el.innerHTML='<div class="tkLogo"><img src="/logo-splash.png" alt="طريبيل"><div class="tkSheen"></div></div>'
      +'<div class="tkWord"><b>طريبيل</b><span>متابعة المعاملات</span></div>';
    (document.body||document.documentElement).appendChild(el);
    var MIN=reduce?500:1350, MAX=4200, start=Date.now(), done=false;
    function ready(){return !!document.querySelector('.shell-v2,.auth-shell,.mobile-appbar,.desktop-sidebar,[data-app-ready]');}
    function finish(){ if(done) return; done=true; el.classList.add('tkOut');
      setTimeout(function(){ if(el&&el.parentNode) el.parentNode.removeChild(el); if(st&&st.parentNode) st.parentNode.removeChild(st); },460); }
    function tick(){ var t=Date.now()-start; if(t>=MAX){finish();return;} if(t>=MIN && ready()){finish();return;} setTimeout(tick,80); }
    if(document.body){ tick(); }
    else { document.addEventListener('DOMContentLoaded',function(){ if(!el.parentNode)(document.body||document.documentElement).appendChild(el); tick(); }); }
  }catch(e){ try{var s=document.getElementById('tkSplash'); if(s&&s.parentNode)s.parentNode.removeChild(s);}catch(_){} }
})();
