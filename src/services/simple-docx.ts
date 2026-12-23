/**
 * Schlichte Word-Fassung einer Bestätigung (Titel, Ort/Datum, Angaben-Tabelle, Text, Unterschrift) – gemeinsam für
 * Bestätigung Witterung, Aufforderung Führungszeugnis.
 */
export interface SimpleCert {
  title: string;
  subtitle: string;
  place: string;
  recipient: string;
  facts: [string, string][];
  paras: string[];
  seller: { legalName: string };
}

export async function simpleCertDocx(k: SimpleCert): Promise<Uint8Array> {
  const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const run = (t: string, o: { b?: boolean; sz?: number; color?: string } = {}) =>
    `<w:r><w:rPr>${o.b ? '<w:b/>' : ''}${o.color ? `<w:color w:val="${o.color}"/>` : ''}<w:sz w:val="${o.sz ?? 21}"/></w:rPr><w:t xml:space="preserve">${esc(t)}</w:t></w:r>`;
  const par = (inner: string, after = 160) =>
    `<w:p><w:pPr><w:spacing w:after="${after}"/></w:pPr>${inner}</w:p>`;
  const cell = (inner: string, w: number, fill?: string) =>
    `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>` : ''}</w:tcPr>${inner}</w:tc>`;
  const border = (side: string) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="BFB8BB"/>`;
  const facts =
    `<w:tbl><w:tblPr><w:tblW w:w="9200" w:type="dxa"/><w:tblBorders>${['top', 'bottom', 'insideH'].map(border).join('')}</w:tblBorders><w:tblCellMar><w:top w:w="60" w:type="dxa"/><w:left w:w="80" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid><w:gridCol w:w="3000"/><w:gridCol w:w="6200"/></w:tblGrid>` +
    k.facts
      .map(
        ([key, v]) =>
          `<w:tr>${cell(par(run(key, { b: true, sz: 18, color: '6B6266' }), 0), 3000, 'F4F1F2')}${cell(par(run(v), 0), 6200)}</w:tr>`,
      )
      .join('') +
    '</w:tbl>';
  const body =
    par(run(k.title.toUpperCase(), { b: true, sz: 32 }), 40) +
    par(run(`${k.subtitle} · ${k.seller.legalName}`, { b: true, color: '7D1435' }), 120) +
    `<w:p><w:pPr><w:jc w:val="right"/><w:spacing w:after="200"/></w:pPr>${run(k.place)}</w:p>` +
    (k.recipient ? par(run(`Zur Vorlage bei: ${k.recipient}`, { b: true })) : '') +
    facts +
    par('', 160) +
    par(run('Sehr geehrte Damen und Herren,')) +
    k.paras.map((p) => par(run(p))).join('') +
    par(run('Mit freundlichen Grüßen'), 360) +
    par('', 700) +
    par(run('_______________________________________'), 0) +
    par(run('Stempel und Unterschrift Arbeitgeber', { sz: 16, color: '6B6266' }), 0) +
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1418" w:right="1134" w:bottom="1134" w:left="1418" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr>';
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`;
  const { strToU8, zipSync } = await import('fflate');
  const data = zipSync({
    '[Content_Types].xml': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    ),
    '_rels/.rels': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    ),
    'word/document.xml': strToU8(xml),
  });
  return data;
}
