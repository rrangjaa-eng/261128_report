import { describe, it, expect } from "vitest";
import { readWorkbook, dateStyles } from "./xlsx";
import { UploadError } from "./parse";

// 시험용으로 아주 작은 .xlsx(zip)를 만든다. 가짜 자료만 쓴다.
const enc = new TextEncoder();
async function deflate(b: Uint8Array): Promise<Uint8Array> {
  const s = new Blob([b as BlobPart]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
async function zip(files: Record<string, string>, compress = true): Promise<ArrayBuffer> {
  const chunks: Uint8Array[] = [], central: Uint8Array[] = [];
  let off = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = enc.encode(text), data = compress ? await deflate(raw) : raw, nm = enc.encode(name);
    const loc = new DataView(new ArrayBuffer(30));
    loc.setUint32(0, 0x04034b50, true); loc.setUint16(8, compress ? 8 : 0, true);
    loc.setUint32(18, data.length, true); loc.setUint32(22, raw.length, true); loc.setUint16(26, nm.length, true);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true); cen.setUint16(10, compress ? 8 : 0, true);
    cen.setUint32(20, data.length, true); cen.setUint32(24, raw.length, true); cen.setUint16(28, nm.length, true);
    cen.setUint32(42, off, true);
    chunks.push(new Uint8Array(loc.buffer), nm, data);
    central.push(new Uint8Array(cen.buffer), nm);
    off += 30 + nm.length + data.length;
  }
  const size = central.reduce((a, c) => a + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, Object.keys(files).length, true);
  end.setUint16(10, Object.keys(files).length, true); end.setUint32(12, size, true); end.setUint32(16, off, true);
  return new Blob([...chunks, ...central, new Uint8Array(end.buffer)] as BlobPart[]).arrayBuffer();
}

const NS = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const book = (extra = "") => ({
  "xl/workbook.xml": `<?xml version="1.0"?><workbook ${NS}><workbookPr${extra}/><sheets><sheet name="첫" sheetId="1" r:id="rId2"/><sheet name="둘" sheetId="2" r:id="rId1"/></sheets></workbook>`,
  "xl/_rels/workbook.xml.rels": `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="x/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId2" Type="x/worksheet" Target="/xl/worksheets/sheet1.xml"/></Relationships>`,
  "xl/sharedStrings.xml": `<sst ${NS}><si><t>전표일자</t></si><si><r><t>적</t></r><r><t xml:space="preserve">요 </t></r><rPh><t>てき</t></rPh></si><si><t>A&amp;B &lt;x&gt;</t></si></sst>`,
  "xl/styles.xml": `<styleSheet ${NS}><numFmts count="1"><numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/></numFmts><cellXfs count="3"><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="3"/></cellXfs></styleSheet>`,
  "xl/worksheets/sheet1.xml": `<worksheet ${NS}><sheetData>
    <row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row>
    <row r="3"><c r="A3" s="1"><v>46322</v></c><c r="B3" s="2"><v>1234.5</v></c><c r="C3" t="inlineStr"><is><t>점심</t></is></c><c r="D3" t="str"><v>식</v></c></row>
    <row r="4"><c r="C4" t="s"><v>2</v></c></row>
  </sheetData></worksheet>`,
  "xl/worksheets/sheet2.xml": `<worksheet ${NS}><sheetData><row r="1"><c r="B1" t="inlineStr"><is><t>둘째</t></is></c></row></sheetData></worksheet>`,
});

describe("엑셀(.xlsx) 읽기", () => {
  it("시트를 통합문서 순서대로 칸 표로 읽는다(공유 글자·바로 쓴 글자·숫자·날짜)", async () => {
    const sheets = await readWorkbook(await zip(book()), "a.xlsx");
    expect(sheets.length).toBe(2);
    expect(sheets[0]).toEqual([
      ["전표일자", "", "적요 ", ""],
      ["", "", "", ""],
      ["2026-10-27", 1234.5, "점심", "식"],
      ["", "", "A&B <x>", ""],
    ]);
    expect(sheets[1]).toEqual([["", "둘째"]]);
  });
  it("압축하지 않은 zip 도 읽는다", async () => {
    const sheets = await readWorkbook(await zip(book(), false), "a.xlsx");
    expect(sheets[0]![2]![0]).toBe("2026-10-27");
  });
  it("1904 날짜 체계를 따른다", async () => {
    const sheets = await readWorkbook(await zip(book(' date1904="1"')), "a.xlsx");
    expect(sheets[0]![2]![0]).toBe("2030-10-28");
  });
  it(".xls(예전 형식)는 .xlsx 로 저장해 달라는 오류를 낸다", async () => {
    const xls = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]).buffer;
    await expect(readWorkbook(xls, "자금계획서.xls")).rejects.toThrow(/\.xlsx/);
    await expect(readWorkbook(xls, "자금계획서.xls")).rejects.toBeInstanceOf(UploadError);
  });
  it("엑셀이 아닌 파일은 오류를 낸다", async () => {
    await expect(readWorkbook(enc.encode("그냥 글").buffer as ArrayBuffer, "a.xlsx")).rejects.toBeInstanceOf(UploadError);
  });
});

describe("날짜 서식 알아보기", () => {
  const st = (fmts: string, ids: number[]) => `<styleSheet><numFmts>${fmts}</numFmts><cellXfs>${ids.map((i) => `<xf numFmtId="${i}"/>`).join("")}</cellXfs></styleSheet>`;
  it("기본 날짜 서식(14~17, 22)은 날짜", () => {
    expect(dateStyles(st("", [14, 15, 16, 17, 22]))).toEqual([true, true, true, true, true]);
  });
  it("기본 시간 서식(18~21, 45~47)은 날짜가 아니다", () => {
    expect(dateStyles(st("", [18, 19, 20, 21, 45, 46, 47]))).toEqual(Array(7).fill(false));
  });
  it("직접 만든 서식: 시:분은 시간, 연·월·일이 있으면 날짜", () => {
    const f = `<numFmt numFmtId="164" formatCode="hh:mm"/><numFmt numFmtId="165" formatCode="yyyy-mm-dd"/><numFmt numFmtId="166" formatCode="mm/dd"/><numFmt numFmtId="167" formatCode="[h]:mm:ss"/><numFmt numFmtId="168" formatCode="yyyy-mm-dd hh:mm"/>`;
    expect(dateStyles(st(f, [164, 165, 166, 167, 168]))).toEqual([false, true, true, false, true]);
  });
});
