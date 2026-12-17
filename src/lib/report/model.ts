// Modelo comum dos documentos de evidência e relatórios (independente de Word/PDF)
export interface Img {
  data: Uint8Array
  dataUrl: string
  w: number
  h: number
}

export type Tone = 'ok' | 'bad' | 'warn' | 'info' | 'muted'

export interface Cell {
  text: string
  tone?: Tone
}

export interface StepSection {
  position: number
  action: string
  expected: string
  actual: string
  status: Cell
  meta: string
  images: { caption: string; img: Img }[]
}

export interface TestSection {
  title: string
  status: Cell
  meta: [string, string][]
  steps: StepSection[]
  stepHead: { action: string; expected: string; actual: string; status: string; evidence: string }
}

export interface Table {
  title: string
  head: string[]
  rows: Cell[][]
  widths?: number[]
}

export interface ReportDoc {
  fileName: string
  docTitle: string
  title: string
  subtitle: string
  orgName: string
  logo: Img | null
  footer: string
  meta: [string, string][]
  kpis: { label: string; value: string }[]
  tables: Table[]
  sections: TestSection[]
  /** Texto corrido antes das tabelas (ex.: relatório do agente Documentador); linhas "- " são listas */
  narrative?: { title: string; text: string; tone?: Tone }[]
  sectionsTitle: string
  signOff: { title: string; labels: string[] } | null
}

/** Carrega uma imagem (URL ou ficheiro) e normaliza para JPEG/PNG com dimensões conhecidas */
export async function loadImg(src: string | Blob, maxW = 1400, keepAlpha = false): Promise<Img | null> {
  try {
    const blob = typeof src === 'string' ? await (await fetch(src)).blob() : src
    if (!blob.type.startsWith('image/')) return null
    const url = URL.createObjectURL(blob)
    const el = new Image()
    el.crossOrigin = 'anonymous'
    await new Promise((ok, ko) => { el.onload = ok; el.onerror = ko; el.src = url })
    const scale = Math.min(1, maxW / (el.naturalWidth || maxW))
    const w = Math.max(1, Math.round((el.naturalWidth || 300) * scale))
    const h = Math.max(1, Math.round((el.naturalHeight || 150) * scale))
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    const ctx = c.getContext('2d')!
    const png = keepAlpha && (blob.type === 'image/png' || blob.type === 'image/svg+xml')
    if (!png) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h) }
    ctx.drawImage(el, 0, 0, w, h)
    URL.revokeObjectURL(url)
    const dataUrl = c.toDataURL(png ? 'image/png' : 'image/jpeg', 0.82)
    const bin = atob(dataUrl.split(',')[1])
    const data = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i)
    return { data, dataUrl, w, h }
  } catch {
    return null
  }
}

export function download(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}

export const slug = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'benchbit'
