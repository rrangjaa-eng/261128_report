// 장부 전표 건수(사용자 2026-11-30: "확정한 전표도 내가 확인하고 입력한 것" → 업무일지 처리량에 자동으로).
// 기준: 위하고 분개장 원문. 전표 1건 = 전표일자(da_date)+전표번호(no_acct). 줄(차변·대변) 수가 아니다.
// 입력일 = 그 전표 줄 중 가장 이른 입력 일시(dt_insert). 나중에 줄을 더해도 처음 입력한 날에 센다.
// 빼는 것: 결산전표·잉여금관련전표(연말 결산 분개, 실제 자료에서 세무 결산 때 한꺼번에 들어옴).
// 숫자는 원자료에서 센 값 그대로. 입력 일시가 없는 전표는 세지 않고 따로 센다.
import type { RawRow } from "../calc/journal";

export const LEDGER_EXCLUDED = ["결산전표", "잉여금관련전표"];
export interface LedgerVoucher { inserted: string; type: string; date?: string; card?: boolean }   // inserted·date YYYY-MM-DD
/** 카드 전표 = 분개장 외부자료 코드(no_exter2) 88. 위하고 문서가 아니라 실제 자료로 확인한 것(2026-11-30):
 *  88 전표는 모두 대변 미지급비용·카드 계좌 거래처이고, 월별 건수가 신용카드 화면 확정 건수와 맞는다(1·3·5월 일치). */
export const CARD_EXTER = "88";
export interface Ledger { vouchers: LedgerVoucher[]; noInsert: number; excluded: number; asOf: string | null }

/** 복사전표[일반]·이동전표[일반]·복구전표[일반]은 일반전표로 센다(사용자 2026-11-30 「복사는 그냥 일반전표로」). */
export const typeName = (t: string) => (/\[일반\]$/.test(t) ? "일반전표" : t || "유형 없음");
const str = (v: unknown) => (v == null ? "" : String(v).trim());

/** 분개장 원문 줄(올해·작년 모두 넣어도 됨, 같은 전표는 한 번만) → 전표 목록. */
export function ledgerFrom(rows: RawRow[], asOf: string | null = null): Ledger {
  const by = new Map<string, { ins: string; type: string; date: string; card: boolean }>();
  for (const r of rows) {
    const date = str(r.da_date), no = str(r.no_acct);
    if (!date || !no) continue;
    const k = `${date}-${no}`, ins = str(r.dt_insert), cur = by.get(k), card = str(r.no_exter2) === CARD_EXTER;
    if (!cur) by.set(k, { ins, type: str(r.nm_yuh), date, card });
    else { if (ins && (!cur.ins || ins < cur.ins)) cur.ins = ins; if (card) cur.card = true; }
  }
  const vouchers: LedgerVoucher[] = [];
  let noInsert = 0, excluded = 0;
  for (const v of by.values()) {
    if (LEDGER_EXCLUDED.includes(v.type)) { excluded++; continue; }
    const d = /^(\d{4})-?(\d{2})-?(\d{2})/.exec(v.ins);
    if (!d) { noInsert++; continue; }
    const dd = /^(\d{4})-?(\d{2})-?(\d{2})/.exec(v.date);
    vouchers.push({ inserted: `${d[1]}-${d[2]}-${d[3]}`, type: typeName(v.type), ...(dd ? { date: `${dd[1]}-${dd[2]}-${dd[3]}` } : {}), ...(v.card ? { card: true } : {}) });
  }
  return { vouchers, noInsert, excluded, asOf };
}

/** start~end(YYYY-MM-DD, 양끝 포함)에 입력한 전표 수와 유형별 수(많은 순). */
export function ledgerCount(l: Ledger, start: string, end: string) {
  const xs = l.vouchers.filter((v) => v.inserted >= start && v.inserted <= end);
  const m = new Map<string, number>();
  for (const v of xs) m.set(v.type, (m.get(v.type) ?? 0) + 1);
  return { n: xs.length, byType: [...m].sort((a, b) => b[1] - a[1]).map(([type, n]) => ({ type, n })) };
}

/** 카드 전표를 사용 월(전표일자 달)별로: 전표 수, 사용 월 안에 입력한 수, 자료 받은 날(있으면) 전에 입력한 수, start~end 에 입력한 수.
 *  start~end 에 입력이 있었던 사용 월만. 미리 처리(사용자 2026-11-30 「월 중간마다 카드 전표를 미리 입력」)를 장부로 보인다. */
export function cardByUseMonth(l: Ledger, start: string, end: string, gotOf: (ym: string) => string | null = () => null) {
  const cards = l.vouchers.filter((v) => v.card && v.date);
  const months = [...new Set(cards.filter((v) => v.inserted >= start && v.inserted <= end).map((v) => v.date!.slice(0, 7)))].sort();
  return months.map((ym) => {
    const xs = cards.filter((v) => v.date!.startsWith(ym)), got = gotOf(ym);
    return { ym, n: xs.length, inMonth: xs.filter((v) => v.inserted.slice(0, 7) <= ym).length, got, beforeGot: got ? xs.filter((v) => v.inserted < got).length : null,
      inPeriod: xs.filter((v) => v.inserted >= start && v.inserted <= end).length };
  });
}

let current: Ledger | null = null;
export const setLedger = (l: Ledger | null) => { current = l; };
export const getLedger = () => current;
