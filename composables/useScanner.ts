// قراءة مستندات المعاملة: تقسيم PDF إلى صفحات، وإرسال كل صفحة إلى /api/scan.
export type ScanField = 'companyName' | 'driverName' | 'vehicleNumber' | 'goods'
export interface ScanResult { companyName: string; matchedCompany?: string; driverName: string; vehicleNumber: string; goods?: string; direction: 'import' | 'export' | ''; declarationNo?: string; uncertain?: ScanField[]; corrected?: { field: string; from: string }[] }

function blobToBase64(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).split(',')[1] || '')
    r.onerror = () => reject(r.error)
    r.readAsDataURL(blob)
  })
}

/** يحوّل الصورة الكبيرة إلى JPEG أصغر قبل الإرسال (صور الكاميرا كبيرة جداً). */
async function shrinkImage(file: Blob, maxSide = 2000): Promise<Blob> {
  if (!file.type.startsWith('image/') || file.size < 1_500_000) return file
  const bmp = await createImageBitmap(file)
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale)
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
  return await new Promise<Blob>(res => canvas.toBlob(b => res(b || file), 'image/jpeg', 0.85))
}

export function useScanner() {
  /** كل صفحة من PDF ملف مستقل؛ الصورة تبقى كما هي. */
  async function splitIntoDocuments(file: File): Promise<{ blob: Blob; name: string; mime: string }[]> {
    if (file.type !== 'application/pdf') {
      const blob = await shrinkImage(file)
      return [{ blob, name: file.name, mime: blob.type || file.type }]
    }
    const { PDFDocument } = await import('pdf-lib')
    const src = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true })
    const count = src.getPageCount()
    if (count <= 1) return [{ blob: file, name: file.name, mime: 'application/pdf' }]
    const out: { blob: Blob; name: string; mime: string }[] = []
    const base = file.name.replace(/\.pdf$/i, '')
    for (let i = 0; i < count; i++) {
      const doc = await PDFDocument.create()
      const [page] = await doc.copyPages(src, [i])
      doc.addPage(page!)
      out.push({ blob: new Blob([(await doc.save()) as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }), name: `${base}-صفحة-${i + 1}.pdf`, mime: 'application/pdf' })
    }
    return out
  }

  /** hints: قيم مقروءة من صفحات سابقة في نفس الدفعة، تساعد على تصحيح صفحة فيها حرف مشوّه. */
  async function scan(blob: Blob, mime: string, hints?: { driverName?: string[]; goods?: string[]; pairs?: { vehicleNumber: string; driverName: string }[] }): Promise<ScanResult[]> {
    const data = await blobToBase64(blob)
    const r: any = await $fetch('/api/scan', { method: 'POST', body: { data, mime, hints } })
    return r.transactions || []
  }

  /** يحفظ تصحيحات الموظف (ما قرأه السكنر ← القيمة النهائية) ليتعلمها السكنر. */
  async function learn(scanned: Record<string, string> | undefined, final: Record<string, string>) {
    if (!scanned) return
    const items = (['driverName', 'vehicleNumber', 'goods'] as const)
      .filter(f => scanned[f] && final[f] && scanned[f]!.trim() !== final[f]!.trim())
      .map(f => ({ field: f, from: scanned[f], to: final[f] }))
    if (items.length) await $fetch('/api/scan-learn', { method: 'POST', body: { items } }).catch(() => {})
  }
  return { splitIntoDocuments, scan, learn }
}
