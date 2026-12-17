import { jsPDF } from 'jspdf'
import type { Cell, ReportDoc, Table, Tone } from './model'

const NAVY: [number, number, number] = [31, 58, 95]
const INK: [number, number, number] = [22, 32, 46]
const MUTED: [number, number, number] = [95, 107, 122]
const LINE: [number, number, number] = [227, 231, 238]
const TONES: Record<Tone, [number, number, number]> = {
  ok: [19, 113, 83], bad: [168, 50, 45], warn: [146, 96, 15], info: [43, 76, 120], muted: [95, 107, 122],
}
const TONE_BG: Record<Tone, [number, number, number]> = {
  ok: [227, 246, 239], bad: [251, 231, 230], warn: [253, 241, 220], info: [228, 237, 251], muted: [238, 241, 245],
}

export function renderPdf(doc: ReportDoc): Blob {
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' })
  const W = 210, H = 297, M = 15, CW = W - 2 * M
  const TOP = 30, BOTTOM = H - 16
  let y = TOP

  const header = () => {
    if (doc.logo) {
      const h = 12, w = Math.min(40, (doc.logo.w / doc.logo.h) * h)
      pdf.addImage(doc.logo.dataUrl, M, 9, w, h)
    } else {
      pdf.setFont('helvetica', 'bold').setFontSize(11).setTextColor(...NAVY).text(doc.orgName, M, 17)
    }
    pdf.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(...MUTED)
    pdf.text(doc.docTitle, W - M, 13, { align: 'right' })
    pdf.text(doc.orgName, W - M, 18, { align: 'right' })
    pdf.setDrawColor(...NAVY).setLineWidth(0.6).line(M, 23, W - M, 23)
  }
  const newPage = () => { pdf.addPage(); header(); y = TOP }
  const need = (h: number) => { if (y + h > BOTTOM) newPage() }
  const text = (s: string, x: number, size: number, opts: { bold?: boolean; color?: [number, number, number]; width?: number } = {}) => {
    pdf.setFont('helvetica', opts.bold ? 'bold' : 'normal').setFontSize(size).setTextColor(...(opts.color ?? INK))
    const lines = pdf.splitTextToSize(s || '', opts.width ?? CW) as string[]
    const lh = size * 0.42
    for (const l of lines) { need(lh); pdf.text(l, x, y + lh * 0.8); y += lh }
    return lines.length * lh
  }
  const heading = (s: string, size = 13) => { need(14); y += 4; text(s, M, size, { bold: true, color: NAVY }); y += 2 }

  const table = (tb: Table) => {
    heading(tb.title, 12)
    const n = tb.head.length
    const widths = tb.widths ?? Array(n).fill(1)
    const tot = widths.reduce((a, b) => a + b, 0)
    const cols = widths.map((w) => (w / tot) * CW)
    const pad = 1.8, size = 8.5, lh = size * 0.42
    const rowH = (cells: string[]) => Math.max(...cells.map((c, i) => (pdf.setFontSize(size), (pdf.splitTextToSize(c || '', cols[i] - 2 * pad) as string[]).length))) * lh + 2 * pad
    const drawRow = (cells: Cell[], head = false) => {
      const h = rowH(cells.map((c) => c.text))
      if (y + h > BOTTOM) { newPage(); if (!head) drawRow(tb.head.map((x) => ({ text: x })), true) }
      let x = M
      if (head) { pdf.setFillColor(...TONE_BG.muted); pdf.rect(M, y, CW, h, 'F') }
      cells.forEach((c, i) => {
        if (c.tone && !head) { pdf.setFillColor(...TONE_BG[c.tone]); pdf.rect(x, y, cols[i], h, 'F') }
        pdf.setFont('helvetica', head || c.tone ? 'bold' : 'normal').setFontSize(size).setTextColor(...(head ? MUTED : c.tone ? TONES[c.tone] : INK))
        const lines = pdf.splitTextToSize(c.text || '', cols[i] - 2 * pad) as string[]
        lines.forEach((l, k) => pdf.text(l, x + pad, y + pad + lh * (k + 0.8)))
        x += cols[i]
      })
      pdf.setDrawColor(...LINE).setLineWidth(0.2).line(M, y + h, W - M, y + h)
      y += h
    }
    drawRow(tb.head.map((x) => ({ text: x })), true)
    for (const r of tb.rows) drawRow(r)
    y += 3
  }

  const kv = (pairs: [string, string][]) => {
    for (const [k, v] of pairs) {
      need(6)
      pdf.setFont('helvetica', 'bold').setFontSize(9).setTextColor(...MUTED).text(k, M, y + 3.5)
      const yy = y
      text(v, M + 45, 9.5, { width: CW - 45 })
      y = Math.max(y, yy + 5) + 0.6
    }
  }

  const badge = (c: Cell, x: number, yy: number) => {
    const tone = c.tone ?? 'muted'
    pdf.setFont('helvetica', 'bold').setFontSize(8.5)
    const w = pdf.getTextWidth(c.text) + 5
    pdf.setFillColor(...TONE_BG[tone]).roundedRect(x - w, yy, w, 5.5, 2.5, 2.5, 'F')
    pdf.setTextColor(...TONES[tone]).text(c.text, x - w + 2.5, yy + 3.9)
  }

  // Capa / cabeçalho do documento
  header()
  y = TOP + 4
  text(doc.title, M, 20, { bold: true, color: NAVY })
  y += 1
  text(doc.subtitle, M, 11, { color: MUTED })
  y += 4
  kv(doc.meta)

  if (doc.kpis.length) {
    y += 4
    need(22)
    const gap = 3, bw = (CW - gap * (doc.kpis.length - 1)) / doc.kpis.length
    doc.kpis.forEach((k, i) => {
      const x = M + i * (bw + gap)
      pdf.setDrawColor(...LINE).setFillColor(255, 255, 255).roundedRect(x, y, bw, 18, 2, 2, 'FD')
      pdf.setFont('helvetica', 'normal').setFontSize(7).setTextColor(...MUTED).text(pdf.splitTextToSize(k.label.toUpperCase(), bw - 4)[0], x + 2.5, y + 5)
      pdf.setFont('helvetica', 'bold').setFontSize(15).setTextColor(...INK).text(k.value, x + 2.5, y + 13.5)
    })
    y += 22
  }

  for (const n of doc.narrative ?? []) {
    heading(n.title, 12)
    if (n.tone) { /* cor do título já indica o tom no Word; no PDF fica na cor padrão */ }
    for (const line of n.text.split('\n').filter((l) => l.trim())) {
      const bullet = /^\s*[-•]\s+/.test(line)
      if (bullet) {
        const yy = y
        text('•', M + 1, 9.5)
        y = yy
        text(line.replace(/^\s*[-•]\s+/, ''), M + 5, 9.5, { width: CW - 5 })
      } else text(line, M, 9.5)
      y += 1.5
    }
    y += 2
  }

  for (const tb of doc.tables) table(tb)

  if (doc.sections.length) {
    if (doc.tables.length || doc.kpis.length) newPage()
    heading(doc.sectionsTitle, 14)
  }
  doc.sections.forEach((sec, si) => {
    if (si > 0) newPage()
    need(16)
    pdf.setFillColor(...TONE_BG.info).rect(M, y, CW, 10, 'F')
    pdf.setFont('helvetica', 'bold').setFontSize(12).setTextColor(...NAVY).text(pdf.splitTextToSize(sec.title, CW - 40)[0], M + 3, y + 6.6)
    badge(sec.status, W - M - 3, y + 2.2)
    y += 13
    kv(sec.meta)
    y += 2
    for (const st of sec.steps) {
      need(28)
      pdf.setDrawColor(...LINE).setLineWidth(0.3).line(M, y, W - M, y)
      y += 3
      pdf.setFont('helvetica', 'bold').setFontSize(11).setTextColor(...NAVY).text(String(st.position), M, y + 4)
      badge(st.status, W - M, y)
      const x0 = M + 9, w0 = CW - 9 - 30
      const row = (label: string, v: string) => {
        if (!v) return
        pdf.setFont('helvetica', 'bold').setFontSize(7.5).setTextColor(...MUTED).text(label.toUpperCase(), x0, y + 3)
        y += 3.6
        text(v, x0, 9.5, { width: w0 })
        y += 1.2
      }
      row(sec.stepHead.action, st.action)
      row(sec.stepHead.expected, st.expected)
      row(sec.stepHead.actual, st.actual)
      if (st.meta) { text(st.meta, x0, 8, { color: MUTED, width: w0 }); y += 1 }
      // Evidências, duas por linha
      const iw = (CW - 9 - 4) / 2
      for (let i = 0; i < st.images.length; i += 2) {
        const pair = st.images.slice(i, i + 2)
        const hs = pair.map((p) => Math.min(95, iw * (p.img.h / p.img.w)))
        const rh = Math.max(...hs) + 6
        need(rh + 2)
        pair.forEach((p, k) => {
          const x = x0 + k * (iw + 4)
          const w = Math.min(iw, hs[k] * (p.img.w / p.img.h))
          pdf.setDrawColor(...LINE).rect(x, y, w, hs[k])
          pdf.addImage(p.img.dataUrl, x, y, w, hs[k])
          pdf.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(...MUTED).text(p.caption, x, y + hs[k] + 3.8)
        })
        y += rh + 2
      }
      y += 2
    }
  })

  if (doc.signOff) {
    need(40)
    heading(doc.signOff.title, 12)
    const n = doc.signOff.labels.length, bw = (CW - 6 * (n - 1)) / n
    y += 14
    doc.signOff.labels.forEach((l, i) => {
      const x = M + i * (bw + 6)
      pdf.setDrawColor(...MUTED).line(x, y, x + bw, y)
      pdf.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(...MUTED).text(l, x, y + 4.5)
    })
    y += 10
  }

  const pages = pdf.getNumberOfPages()
  for (let i = 1; i <= pages; i++) {
    pdf.setPage(i)
    pdf.setDrawColor(...LINE).line(M, H - 12, W - M, H - 12)
    pdf.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(...MUTED)
    pdf.text(doc.footer, M, H - 8)
    pdf.text(`${i} / ${pages}`, W - M, H - 8, { align: 'right' })
  }
  return pdf.output('blob')
}
