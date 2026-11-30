// .xlsx 를 브라우저 안에서만 읽는다(네트워크로 보내지 않음). 칸의 글자·숫자·날짜만 읽고 서식·수식 계산은 하지 않는다.
// SheetJS 를 받을 수 없어 직접 읽는다. 예전 형식 .xls 는 아직 못 읽는다.
import { UploadError, type Grid } from "./parse";

const dec = new TextDecoder();

async function inflate(b: Uint8Array): Promise<Uint8Array> {
  const s = new Blob([b as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(s).arrayBuffer());
}

/** zip 안의 파일 이름 → 내용 글자. */
async function unzip(buf: ArrayBuffer): Promise<Map<string, string>> {
  const v = new DataView(buf), u = new Uint8Array(buf);
  let end = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) {
    if (v.getUint32(i, true) === 0x06054b50) { end = i; break; }
  }
  if (end < 0) throw new Error("zip 아님");
  const out = new Map<string, string>();
  let p = v.getUint32(end + 16, true);
  for (let n = v.getUint16(end + 10, true); n > 0; n--) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error("zip 깨짐");
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true), extraLen = v.getUint16(p + 30, true), noteLen = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const name = dec.decode(u.subarray(p + 46, p + 46 + nameLen));
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const data = u.subarray(start, start + size);
    if (method === 0 || method === 8) out.set(name, dec.decode(method === 8 ? await inflate(data) : data));
    p += 46 + nameLen + extraLen + noteLen;
  }
  return out;
}

const unesc = (s: string) => s.replace(/&(lt|gt|amp|quot|apos|#\d+|#x[\da-f]+);/gi, (_, e: string) =>
  ({ lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" } as Record<string, string>)[e.toLowerCase()]
  ?? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)));
const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
// 이름공간 앞붙이(x: 등)가 있어도 찾는다.
const tags = (xml: string, name: string) => xml.match(new RegExp(`<(?:\\w+:)?${name}\\b[^>]*?(?:/>|>[\\s\\S]*?</(?:\\w+:)?${name}>)`, "g")) ?? [];
const texts = (xml: string) => tags(xml.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, ""), "t")
  .map((t) => unesc(t.replace(/^<[^>]*>/, "").replace(/<[^>]*>$/, ""))).join("");

/** 서식 번호가 날짜 모양인가. 시간만 있는 서식(h:mm 등)은 날짜로 바꾸지 않는다. */
export function dateStyles(styles: string | undefined): boolean[] {
  if (!styles) return [];
  const custom = new Map(tags(styles, "numFmt").map((t) => [Number(attr(t, "numFmtId")), unesc(attr(t, "formatCode") ?? "")]));
  const xfs = /<(?:\w+:)?cellXfs\b[\s\S]*?<\/(?:\w+:)?cellXfs>/.exec(styles)?.[0] ?? "";
  return tags(xfs, "xf").map((t) => {
    const id = Number(attr(t, "numFmtId") ?? 0);
    if ((id >= 14 && id <= 17) || id === 22) return true;
    if (!custom.has(id)) return false;
    const code = (custom.get(id) ?? "").replace(/"[^"]*"|\[[^\]]*\]|\\./g, "");
    if (/[yd]/i.test(code)) return true;
    // m 은 h 뒤나 s 앞이면 분, 아니면 월
    return /m/i.test(code.replace(/(h+[^a-z]*)m+|m+([^a-z]*s)/gi, "$1$2"));
  });
}

const colIndex = (ref: string) => [...(/^[A-Z]+/.exec(ref)?.[0] ?? "A")].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

function serialToDate(n: number, d1904: boolean): string {
  const base = d1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  return new Date(base + Math.floor(n) * 86400000).toISOString().slice(0, 10);
}

function readSheet(xml: string, shared: string[], isDate: boolean[], d1904: boolean): Grid {
  const grid: Grid = [];
  let r = 0;
  for (const rowTag of tags(xml, "row")) {
    r = Number(attr(rowTag, "r") ?? r + 1);
    const row: unknown[] = [];
    let c = 0;
    for (const cellTag of tags(rowTag, "c")) {
      const ref = attr(cellTag, "r");
      c = ref ? colIndex(ref) : c;
      const t = attr(cellTag, "t") ?? "n";
      const raw = /<(?:\w+:)?v>([\s\S]*?)<\/(?:\w+:)?v>/.exec(cellTag)?.[1];
      let val: unknown = "";
      if (t === "s") val = shared[Number(raw)] ?? "";
      else if (t === "inlineStr") val = texts(cellTag);
      else if (t === "str" || t === "e") val = unesc(raw ?? "");
      else if (t === "b") val = raw === "1";
      else if (raw !== undefined && raw !== "") {
        const n = Number(raw);
        val = isDate[Number(attr(cellTag, "s") ?? 0)] ? serialToDate(n, d1904) : n;
      }
      row[c] = val;
      c++;
    }
    grid[r - 1] = row;
  }
  const rows = Array.from(grid, (x) => x ?? []);
  const width = rows.reduce((w, x) => Math.max(w, x.length), 0);
  return rows.map((x) => Array.from({ length: width }, (_, i) => x[i] ?? ""));
}

/** 통합문서 → 시트별 칸 표(통합문서 순서). 빈 칸은 ''. 읽을 수 없으면 UploadError. */
export async function readWorkbook(buf: ArrayBuffer, fileName: string): Promise<Grid[]> {
  const head = new Uint8Array(buf.slice(0, 4));
  if (head[0] === 0xd0 && head[1] === 0xcf && head[2] === 0x11 && head[3] === 0xe0) {
    throw new UploadError(`${fileName}: 예전 엑셀 형식(.xls)은 아직 못 읽습니다. 엑셀에서 열어 '다른 이름으로 저장'으로 .xlsx 로 바꿔 올려 주세요.`);
  }
  let files: Map<string, string>;
  try { files = await unzip(buf); } catch { files = new Map(); }
  const wb = files.get("xl/workbook.xml");
  if (!wb) throw new UploadError(`${fileName}: 엑셀(.xlsx) 파일이 아니거나 깨졌습니다.`);
  const rels = new Map(tags(files.get("xl/_rels/workbook.xml.rels") ?? "", "Relationship").map((t) => [attr(t, "Id"), attr(t, "Target") ?? ""]));
  const shared = tags(files.get("xl/sharedStrings.xml") ?? "", "si").map(texts);
  const isDate = dateStyles(files.get("xl/styles.xml"));
  const d1904 = /date1904="(1|true)"/.test(wb);
  return tags(wb, "sheet").map((t) => {
    const target = rels.get(attr(t, "r:id")) ?? "";
    const path = target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`;
    return readSheet(files.get(path) ?? "", shared, isDate, d1904);
  });
}
