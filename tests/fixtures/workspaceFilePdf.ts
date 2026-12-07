// Each page has a different color band so a native PDF render can be checked by pixels.
export function workspaceFilePdf() {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [4 0 R 6 0 R] /Count 2 >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'
  ]
  for (const [page, color] of ['0.80 0.22 0.20', '0.12 0.38 0.80'].entries()) {
    objects.push(
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 420 640] /Resources << /Font << /F1 3 0 R >> >> /Contents ' +
        (5 + page * 2) +
        ' 0 R >>'
    )
    const stream = [
      color + ' rg 36 422 348 110 re f',
      'BT /F1 27 Tf 0.14 g 36 558 Td (Workspace files) Tj ET',
      'BT /F1 16 Tf 0.2 g 36 385 Td (Document preview) Tj ET',
      'BT /F1 12 Tf 0.4 g 36 42 Td (Page ' + (page + 1) + ' of 2) Tj ET',
      ''
    ].join('\n')
    objects.push('<< /Length ' + stream.length + ' >>\nstream\n' + stream + 'endstream')
  }
  let pdf = '%PDF-1.4\n'
  const offsets = ['0000000000 65535 f ']
  for (const [index, object] of objects.entries()) {
    offsets.push(String(pdf.length).padStart(10, '0') + ' 00000 n ')
    pdf += index + 1 + ' 0 obj\n' + object + '\nendobj\n'
  }
  const xref = pdf.length
  return (
    pdf +
    'xref\n0 ' +
    offsets.length +
    '\n' +
    offsets.join('\n') +
    '\ntrailer\n<< /Size ' +
    offsets.length +
    ' /Root 1 0 R >>\nstartxref\n' +
    xref +
    '\n%%EOF\n'
  )
}
