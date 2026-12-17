// 이체 파일 계좌 「확인 필요」 사유(사용자 카드 2026-12-16). 걸려도 파일에서 빼지 않고 그 행에 표시만 한다.
// ① 은행별로 쓰이지 않는 자릿수 ② 30일 안에 은행·계좌번호를 넣거나 바꾼 계좌 ③ 다른 거래처코드에 같은 은행·계좌번호.
import { tradeKey } from "../calc/keys";
import { ACCOUNT_LENGTHS, accountLengthOk, bankCode } from "./bank";
import type { SavedAccount } from "./book";
import { seoulIso } from "../calc/util";

export const RECENT_DAYS = 30;
const DAY = 86_400_000;
const digits = (t: string) => t.replace(/[\s-]/g, "");
/** ISO 시각 → 한국 날짜 MM.DD */
export const kstMmDd = (iso: string) => seoulIso(iso).slice(5, 10).replace("-", ".");

export function accountWarnings(a: SavedAccount, all: SavedAccount[], now: string): string[] {
  const out: string[] = [];
  const n = digits(a.number);
  if (accountLengthOk(a.bank, n) === false) out.push(`${a.bank} 계좌번호는 보통 ${ACCOUNT_LENGTHS[bankCode(a.bank)!]!.join("·")}자리(지금 ${n.length}자리)`);
  if (a.changedAt && Date.parse(now) - Date.parse(a.changedAt) < RECENT_DAYS * DAY) out.push(`${kstMmDd(a.changedAt)} 바뀐 계좌`);
  const k = tradeKey(a.code), b = bankCode(a.bank);
  const twin = all.find((x) => !x.deleted && x.id !== a.id && tradeKey(x.code) !== k && digits(x.number) === n && bankCode(x.bank) === b);
  if (twin) out.push(`다른 거래처와 같은 계좌: ${twin.name || "거래처"}(${twin.code})`);
  return out;
}
