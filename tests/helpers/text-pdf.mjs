// A minimal PDF with a real cross-reference table. Empty pages contain only graphics.
export function textPdf(pages, { width = 612, chart = false } = {}) {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pages.map((_, i) => `${4 + 2 * i} 0 R`).join(' ')}] /Count ${pages.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  for (const text of pages) {
    const body = text ? 'BT /F1 10 Tf 10 760 Td 12 TL ' + text.split('\n').map(line => `(${line}) Tj T*`).join(' ') + ' ET'
      + (chart ? ' 1 0 0 rg 50 50 100 200 re f 0 0 1 rg 200 50 100 400 re f' : '')
      : 'q 400 0 0 400 100 100 cm BI /W 2 /H 2 /CS /RGB /BPC 8 /F /AHx ID FF000000FF000000FFFFFFFF> EI Q'
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${objects.length + 2} 0 R >>`,
      `<< /Length ${body.length} >>\nstream\n${body}\nendstream`)
  }
  let pdf = '%PDF-1.4\n'
  const offsets = []
  for (const obj of objects) {
    offsets.push(pdf.length)
    pdf += `${offsets.length} 0 obj\n${obj}\nendobj\n`
  }
  const xref = pdf.length, size = offsets.length + 1
  pdf += `xref\n0 ${size}\n0000000000 65535 f \n` + offsets.map(n => String(n).padStart(10, '0') + ' 00000 n \n').join('')
  return Buffer.from(pdf + `trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`)
}
