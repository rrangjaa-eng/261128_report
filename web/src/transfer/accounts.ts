// 예전 거래처계좌.csv 읽기(한 번 가져오기용, book.ts importBook). 읽은 내용은 본인 버킷 계좌 목록에만 들어간다.
// 머리글: 거래처코드,거래처,은행,계좌번호,예금주. 거래처코드(위하고)로만 잇는다. 코드 없는 줄은 쓰지 않는다(이름으로 맞추지 않음).
import { tradeKey } from "../calc/keys";
import { decodeText, parseCsv } from "../upload/csv";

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

/** 글자·CSV 읽기는 upload/csv.ts 한 곳. 계좌 파일은 빈 줄을 버린다. */
export { decodeText };

export function readAccountBook(text: string): AccountBook {
  const [head, ...body] = parseCsv(text).filter((r) => r.some((x) => x.trim()));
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
