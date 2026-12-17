import { crc32 } from "node:zlib";

function archive(parts: Record<string, string>) {
  const entries: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [path, xml] of Object.entries(parts)) {
    const name = Buffer.from(path);
    const data = Buffer.from(xml);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50);
    header.writeUInt16LE(20, 4);
    header.writeUInt32LE(crc32(data), 14);
    header.writeUInt32LE(data.length, 18);
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50);
    central.writeUInt16LE(20, 4);
    header.copy(central, 6, 4);
    central.writeUInt32LE(offset, 42);
    entries.push(header, name, data);
    directory.push(central, name);
    offset += header.length + name.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(directory.length / 2, 8);
  end.writeUInt16LE(directory.length / 2, 10);
  end.writeUInt32LE(
    directory.reduce((size, part) => size + part.length, 0),
    12,
  );
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...entries, ...directory, end]);
}

const NS = "http://schemas.openxmlformats.org";
const type = (path: string, mime: string) =>
  `<Types xmlns="${NS}/package/2006/content-types"><Override PartName="/${path}" ContentType="application/vnd.openxmlformats-officedocument.${mime}.main+xml"/></Types>`;
const relationships = (items: [string, string][]) =>
  `<Relationships xmlns="${NS}/package/2006/relationships">${items.map(([kind, target], i) => `<Relationship Id="rId${i + 1}" Type="${NS}/officeDocument/2006/relationships/${kind}" Target="${target}"/>`).join("")}</Relationships>`;
const sheet = (rows: string[][]) =>
  `<worksheet xmlns="${NS}/spreadsheetml/2006/main"><sheetData>${rows.map((row, i) => `<row r="${i + 1}">${row.map((value, j) => `<c r="${String.fromCharCode(65 + j)}${i + 1}" t="inlineStr"><is><t>${value}</t></is></c>`).join("")}</row>`).join("")}</sheetData></worksheet>`;

export const OFFICE_WORKBOOK = archive({
  "[Content_Types].xml": type("xl/workbook.xml", "spreadsheetml.sheet"),
  "_rels/.rels": relationships([["officeDocument", "xl/workbook.xml"]]),
  "xl/workbook.xml": `<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${NS}/officeDocument/2006/relationships"><sheets><sheet name="Budget" sheetId="1" r:id="rId1"/><sheet name="Actuals" sheetId="2" r:id="rId2"/></sheets></workbook>`,
  "xl/_rels/workbook.xml.rels": relationships([
    ["worksheet", "worksheets/sheet1.xml"],
    ["worksheet", "worksheets/sheet2.xml"],
  ]),
  "xl/worksheets/sheet1.xml": sheet([
    ["Category", "Owner", "Budget"],
    ["Research", "Avery", "$1,200"],
    ["Design", "Morgan", "$3,500"],
    ["Engineering", "Riley", "$8,000"],
    ["Total", "", "$12,700"],
  ]),
  "xl/worksheets/sheet2.xml": sheet([
    ["Category", "Owner", "Actual"],
    ["Research", "Avery", "$1,050"],
    ["Design", "Morgan", "$3,300"],
    ["Engineering", "Riley", "$7,500"],
    ["Total", "", "$11,850"],
  ]).replace("</sheetData>", '<row r="400"><c r="Z400"><v>987654</v></c></row></sheetData>'),
});

export const WORD_DOCUMENT = archive({
  "[Content_Types].xml": type("word/document.xml", "wordprocessingml.document"),
  "_rels/.rels": relationships([["officeDocument", "word/document.xml"]]),
  "word/document.xml": `<w:document xmlns:w="${NS}/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Quarterly reporting notes</w:t></w:r></w:p></w:body></w:document>`,
});
