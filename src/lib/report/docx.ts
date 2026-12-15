import {
  AlignmentType, BorderStyle, Document, Footer, Header, ImageRun, Packer, PageBreak, PageNumber, Paragraph, ShadingType,
  Table as DTable, TableCell, TableRow, TextRun, WidthType,
} from 'docx'
import type { Cell, Img, ReportDoc, Tone } from './model'

const NAVY = '1F3A5F', MUTED = '5F6B7A', LINE = 'E3E7EE'
const TONE: Record<Tone, string> = { ok: '137153', bad: 'A8322D', warn: '92600F', info: '2B4C78', muted: '5F6B7A' }
const TONE_BG: Record<Tone, string> = { ok: 'E3F6EF', bad: 'FBE7E6', warn: 'FDF1DC', info: 'E4EDFB', muted: 'EEF1F5' }
const FONT = 'Calibri'

const img = (i: Img, maxW: number, maxH = 9999) => {
  const s = Math.min(maxW / i.w, maxH / i.h, 1.2)
  return new ImageRun({ type: i.dataUrl.startsWith('data:image/png') ? 'png' : 'jpg', data: i.data, transformation: { width: Math.round(i.w * s), height: Math.round(i.h * s) } })
}
const p = (text: string, o: { bold?: boolean; size?: number; color?: string; after?: number; before?: number; align?: (typeof AlignmentType)[keyof typeof AlignmentType] } = {}) =>
  new Paragraph({
    alignment: o.align,
    spacing: { after: o.after ?? 80, before: o.before ?? 0 },
    children: [new TextRun({ text, bold: o.bold, size: o.size ?? 20, color: o.color, font: FONT })],
  })
const border = { style: BorderStyle.SINGLE, size: 4, color: LINE }
const borders = { top: border, bottom: border, left: border, right: border }
const noBorders = { top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }, bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }, left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' }, right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' } }

const cell = (c: Cell, head = false, widthPct?: number) =>
  new TableCell({
    borders,
    width: widthPct ? { size: widthPct, type: WidthType.PERCENTAGE } : undefined,
    shading: head ? { type: ShadingType.CLEAR, fill: TONE_BG.muted, color: 'auto' } : c.tone ? { type: ShadingType.CLEAR, fill: TONE_BG[c.tone], color: 'auto' } : undefined,
    margins: { top: 60, bottom: 60, left: 90, right: 90 },
    children: (c.text || '').split('\n').map((line) =>
      new Paragraph({ children: [new TextRun({ text: line, bold: head || !!c.tone, size: head ? 16 : 18, color: head ? MUTED : c.tone ? TONE[c.tone] : undefined, font: FONT })] })),
  })

const kvTable = (pairs: [string, string][]) =>
  new DTable({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: pairs.map(([k, v]) => new TableRow({
      children: [
        new TableCell({ borders: noBorders, width: { size: 28, type: WidthType.PERCENTAGE }, children: [p(k, { bold: true, size: 18, color: MUTED, after: 40 })] }),
        new TableCell({ borders: noBorders, children: [p(v, { size: 20, after: 40 })] }),
      ],
    })),
  })

export async function renderDocx(doc: ReportDoc): Promise<Blob> {
  const body: (Paragraph | DTable)[] = []
  body.push(p(doc.title, { bold: true, size: 40, color: NAVY, after: 60 }))
  body.push(p(doc.subtitle, { size: 24, color: MUTED, after: 240 }))
  body.push(kvTable(doc.meta))

  if (doc.kpis.length) {
    body.push(p('', { after: 120 }))
    body.push(new DTable({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [new TableRow({
        children: doc.kpis.map((k) => new TableCell({
          borders,
          margins: { top: 100, bottom: 100, left: 120, right: 120 },
          children: [p(k.label.toUpperCase(), { size: 14, color: MUTED, after: 20 }), p(k.value, { bold: true, size: 32, after: 0 })],
        })),
      })],
    }))
  }

  for (const n of doc.narrative ?? []) {
    body.push(p(n.title, { bold: true, size: 26, color: n.tone ? TONE[n.tone] : NAVY, before: 280, after: 120 }))
    for (const line of n.text.split('\n').filter((l) => l.trim())) {
      const bullet = /^\s*[-•]\s+/.test(line)
      body.push(new Paragraph({
        spacing: { after: 80 }, indent: bullet ? { left: 360, hanging: 220 } : undefined,
        children: [new TextRun({ text: bullet ? `•  ${line.replace(/^\s*[-•]\s+/, '')}` : line, size: 20, font: FONT })],
      }))
    }
  }

  for (const tb of doc.tables) {
    body.push(p(tb.title, { bold: true, size: 26, color: NAVY, before: 280, after: 120 }))
    const tot = (tb.widths ?? tb.head.map(() => 1)).reduce((a, b) => a + b, 0)
    const pct = (tb.widths ?? tb.head.map(() => 1)).map((w) => Math.round((w / tot) * 100))
    body.push(new DTable({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        new TableRow({ tableHeader: true, children: tb.head.map((h, i) => cell({ text: h }, true, pct[i])) }),
        ...tb.rows.map((r) => new TableRow({ cantSplit: true, children: r.map((c, i) => cell(c, false, pct[i])) })),
      ],
    }))
  }

  if (doc.sections.length) {
    if (doc.tables.length || doc.kpis.length) body.push(new Paragraph({ children: [new PageBreak()] }))
    body.push(p(doc.sectionsTitle, { bold: true, size: 30, color: NAVY, after: 160 }))
  }
  doc.sections.forEach((sec, si) => {
    if (si > 0) body.push(new Paragraph({ children: [new PageBreak()] }))
    body.push(new Paragraph({
      shading: { type: ShadingType.CLEAR, fill: TONE_BG.info, color: 'auto' },
      spacing: { after: 120 },
      children: [
        new TextRun({ text: sec.title, bold: true, size: 26, color: NAVY, font: FONT }),
        new TextRun({ text: `   ${sec.status.text}`, bold: true, size: 20, color: TONE[sec.status.tone ?? 'muted'], font: FONT }),
      ],
    }))
    body.push(kvTable(sec.meta))
    for (const st of sec.steps) {
      const left: Paragraph[] = [
        p(sec.stepHead.action.toUpperCase(), { size: 14, color: MUTED, after: 0 }), p(st.action, { after: 80 }),
      ]
      if (st.expected) left.push(p(sec.stepHead.expected.toUpperCase(), { size: 14, color: MUTED, after: 0 }), p(st.expected, { after: 80 }))
      if (st.actual) left.push(p(sec.stepHead.actual.toUpperCase(), { size: 14, color: MUTED, after: 0 }), p(st.actual, { after: 80 }))
      if (st.meta) left.push(p(st.meta, { size: 16, color: MUTED, after: 40 }))
      // Evidências lado a lado (duas por linha), com a legenda por baixo
      const images: Paragraph[] = []
      for (let i = 0; i < st.images.length; i += 2) {
        const pair = st.images.slice(i, i + 2)
        images.push(new Paragraph({
          spacing: { before: 80, after: 20 },
          children: pair.flatMap((im, k) => [...(k ? [new TextRun({ text: '   ' })] : []), img(im.img, 270, 190)]),
        }))
        images.push(p(pair.map((im) => im.caption).join('   ·   '), { size: 16, color: MUTED, after: 60 }))
      }
      body.push(new DTable({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({
            cantSplit: true,
            children: [
              new TableCell({ borders, width: { size: 7, type: WidthType.PERCENTAGE }, margins: { top: 80, left: 80, right: 80 }, children: [p(String(st.position), { bold: true, size: 24, color: NAVY })] }),
              new TableCell({ borders, margins: { top: 80, bottom: 60, left: 120, right: 120 }, children: left }),
              new TableCell({ borders, width: { size: 16, type: WidthType.PERCENTAGE }, shading: { type: ShadingType.CLEAR, fill: TONE_BG[st.status.tone ?? 'muted'], color: 'auto' }, margins: { top: 80, left: 80, right: 80 }, children: [p(st.status.text, { bold: true, size: 18, color: TONE[st.status.tone ?? 'muted'], align: AlignmentType.CENTER })] }),
            ],
          }),
          ...(images.length ? [new TableRow({ children: [new TableCell({ borders, columnSpan: 3, margins: { left: 120, right: 120, bottom: 60 }, children: images })] })] : []),
        ],
      }))
      body.push(p('', { after: 80 }))
    }
  })

  if (doc.signOff) {
    body.push(p(doc.signOff.title, { bold: true, size: 26, color: NAVY, before: 360, after: 480 }))
    body.push(new DTable({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [new TableRow({
        children: doc.signOff.labels.map((l) => new TableCell({
          borders: { ...noBorders, top: { style: BorderStyle.SINGLE, size: 6, color: MUTED } },
          margins: { left: 120, right: 120 },
          children: [p(l, { size: 18, color: MUTED })],
        })),
      })],
    }))
  }

  const headerKids: (ImageRun | TextRun)[] = doc.logo
    ? [img(doc.logo, 150, 45)]
    : [new TextRun({ text: doc.orgName, bold: true, size: 22, color: NAVY, font: FONT })]
  const d = new Document({
    creator: 'BenchBit',
    title: doc.docTitle,
    styles: { default: { document: { run: { font: FONT, size: 20 } } } },
    sections: [{
      properties: { page: { margin: { top: 1300, bottom: 1000, left: 1134, right: 1134 } } },
      headers: {
        default: new Header({
          children: [
            new DTable({
              width: { size: 100, type: WidthType.PERCENTAGE },
              rows: [new TableRow({
                children: [
                  new TableCell({ borders: { ...noBorders, bottom: { style: BorderStyle.SINGLE, size: 12, color: NAVY } }, children: [new Paragraph({ children: headerKids })] }),
                  new TableCell({ borders: { ...noBorders, bottom: { style: BorderStyle.SINGLE, size: 12, color: NAVY } }, children: [p(doc.docTitle, { size: 16, color: MUTED, align: AlignmentType.RIGHT, after: 0 }), p(doc.orgName, { size: 16, color: MUTED, align: AlignmentType.RIGHT, after: 40 })] }),
                ],
              })],
            }),
          ],
        }),
      },
      footers: {
        default: new Footer({
          children: [new Paragraph({
            alignment: AlignmentType.RIGHT,
            children: [
              new TextRun({ text: `${doc.footer}   ·   `, size: 15, color: MUTED, font: FONT }),
              new TextRun({ children: [PageNumber.CURRENT], size: 15, color: MUTED, font: FONT }),
              new TextRun({ text: ' / ', size: 15, color: MUTED, font: FONT }),
              new TextRun({ children: [PageNumber.TOTAL_PAGES], size: 15, color: MUTED, font: FONT }),
            ],
          })],
        }),
      },
      children: body,
    }],
  })
  return Packer.toBlob(d)
}
