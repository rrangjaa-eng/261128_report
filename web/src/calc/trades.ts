// 거래처 잇기: 인트라넷 지급 요청에는 거래처코드가 없어(파트너 이름뿐) 분개장·자금계획의 이름→거래처코드(cd_trade) 표로 코드를 찾는다.
// 코드를 찾은 뒤에는 코드로만 맞춘다. 한 이름에 코드가 여럿이면 '확인 필요', 표에 없으면 '못 찾음'(수집 스레드 결정 2026-11-30).
import type { JournalLine, RawRow } from "./journal";
import type { CheckResult } from "./checks";

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());

/** (주)·주식회사·㈜·공백·괄호 글자를 뗀 이름. */
export const normTradeName = (s: string) => s.replace(/\(주\)|㈜|주식회사/g, "").replace(/[\s()[\]{}]/g, "");

/** 거래처코드 비교 키: 공백을 떼고 앞의 0 을 뗀다(위하고 10자리 "0000000256" = 자금계획 "256"). 수집 스레드 keys.ts 와 같은 규칙. */
export const tradeKey = (code: unknown) => str(code).replace(/^0+(?=.)/, "");

/**
 * 자금계획 비고(rmk_fplan)의 원전표: '구분 - 거래처코드(10자리)-원전표일자(8자리)+순번(2자리)-[지급예정일:…]'.
 * 순번은 전표번호와 달라 날짜만 쓴다. 모양이 아니면 null.
 */
export function planOrigin(remark: string): { tradeKey: string; date: string } | null {
  const m = /(\d{10})\s*-\s*(\d{8})\d{2}(?!\d)/.exec(remark ?? "");
  return m ? { tradeKey: tradeKey(m[1]), date: m[2]! } : null;
}

export type TradeIndex = Map<string, Set<string>>;

/** 분개장 줄과 자금계획 항목의 (cd_trade, nm_trade)로 정규화 이름 → 코드 묶음. 코드나 이름이 비면 넣지 않음. */
export function buildTradeIndex(lines: JournalLine[], others: { tradeCode: string; tradeName: string }[] = []): TradeIndex {
  const idx: TradeIndex = new Map();
  for (const x of [...lines, ...others]) {
    const n = normTradeName(x.tradeName);
    const k = tradeKey(x.tradeCode);
    if (!k || !n) continue;
    (idx.get(n) ?? idx.set(n, new Set()).get(n)!).add(k);
  }
  return idx;
}

export type Resolved = { status: "ok"; code: string } | { status: "ambiguous"; codes: string[] } | { status: "missing" };
export function resolveTrade(idx: TradeIndex, name: string): Resolved {
  const s = idx.get(normTradeName(name));
  if (!s || !s.size) return { status: "missing" };
  if (s.size > 1) return { status: "ambiguous", codes: [...s].sort() };
  return { status: "ok", code: [...s][0]! };
}

/** 정합성 점검: 지급 요청 거래처(파트너, 이름 기준 한 번씩) 중 코드를 하나로 찾은 비율. 다 찾으면 ok, 아니면 unknown(목록). */
export function tradeCodeCheck(payments: RawRow[], idx: TradeIndex): CheckResult {
  const names = [...new Set(payments.map((p) => str(p.파트너)).filter(Boolean))];
  const rows: NonNullable<CheckResult["rows"]> = [];
  let ok = 0;
  for (const name of names) {
    const r = resolveTrade(idx, name);
    if (r.status === "ok") ok++;
    else rows.push({ name, result: r.status === "ambiguous" ? "코드 여럿" : "장부·자금계획에 없음", codes: r.status === "ambiguous" ? r.codes.join(", ") : "" });
  }
  const id = "trade-codes", title = "지급 요청 거래처 코드 찾기";
  if (!names.length) return { id, title, status: "unknown", detail: "지급 요청이 없습니다." };
  const detail = `지급 요청 거래처 ${names.length}곳 중 ${ok}곳의 위하고 거래처코드를 찾았습니다(${Math.round((ok / names.length) * 100)}%).`;
  return rows.length ? { id, title, status: "unknown", detail: detail + " 나머지는 이름으로 정하지 않고 확인 필요로 둡니다.", rows } : { id, title, status: "ok", detail };
}
