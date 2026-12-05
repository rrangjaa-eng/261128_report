// 예전 거래처계좌.csv 읽기(한 번 가져오기용, book.ts importBook). 읽은 내용은 본인 버킷 계좌 목록에만 들어간다.
// 머리글: 거래처코드,거래처,은행,계좌번호,예금주. 거래처코드(위하고)로만 잇는다. 코드 없는 줄은 쓰지 않는다(이름으로 맞추지 않음).
import { tradeKey } from "../calc/keys";

export interface AccountRow { code: string; name: string; bank: string; number: string; holder: string; id?: string; main?: boolean }
export interface AccountBook {
  /** tradeKey(거래처코드) → 계좌(계좌번호가 있는 줄만). */
  byCode: Map<string, AccountRow[]>;
  /** 쓸 수 있는 계좌 줄 수. */
  rows: number;
  /** 거래처코드가 없어 버린 줄 수. */
  noCode: number;
}

export class AccountFileError extends Error {}

const NEED = ["거래처코드", "은행", "계좌번호"];   // 예금주 칸은 없어도 됨(2026-12-01 사용자: 고객관리성명 필수 아님)

/** 파일 바이트 → 글자. UTF-8(BOM 포함)로 읽고, 안 되면 엑셀이 저장한 CP949(EUC-KR)로. */
export function decodeText(buf: ArrayBuffer): string {
  try { return new TextDecoder("utf-8", { fatal: true }).decode(buf).replace(/^﻿/, ""); }
  catch { return new TextDecoder("euc-kr").decode(buf); }
}

/** CSV 한 덩어리 → 줄마다 칸. 따옴표 안의 쉼표·줄바꿈·"" 를 처리한다. */
export function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); out.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); out.push(row); }
  return out.filter((r) => r.some((x) => x.trim()));
}

export function readAccountBook(text: string): AccountBook {
  const [head, ...body] = parseCsv(text);
  const h = (head ?? []).map((x) => x.trim());
  const miss = NEED.filter((c) => !h.includes(c));
  if (miss.length) throw new AccountFileError(`계좌 파일 머리글에 ${miss.join("·")} 항목이 없습니다(필요: 거래처코드,은행,계좌번호 · 있으면 거래처,예금주).`);
  const at = (r: string[], name: string) => (h.indexOf(name) >= 0 ? (r[h.indexOf(name)] ?? "").trim() : "");
  const byCode = new Map<string, AccountRow[]>();
  let rows = 0, noCode = 0;
  for (const r of body) {
    const row: AccountRow = { code: at(r, "거래처코드"), name: at(r, "거래처"), bank: at(r, "은행"), number: at(r, "계좌번호"), holder: at(r, "예금주") };
    const k = tradeKey(row.code);
    if (!k) { noCode++; continue; }
    if (!row.number) continue;   // 코드·이름만 미리 넣어 둔 줄
    (byCode.get(k) ?? byCode.set(k, []).get(k)!).push(row);
    rows++;
  }
  return { byCode, rows, noCode };
}
