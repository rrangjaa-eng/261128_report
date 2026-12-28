// 거래처 잇기: 인트라넷 지급 요청에는 거래처코드가 없어(파트너 이름뿐) 분개장·자금계획의 이름→거래처코드(cd_trade) 표로 코드를 찾는다.
// 코드를 찾은 뒤에는 코드로만 맞춘다. 한 이름에 코드가 여럿이면 '확인 필요', 표에 없으면 '못 찾음'(수집 스레드 결정 2026-11-30).
import { str } from "./str";
import type { JournalLine, RawRow } from "./journal";
import type { CheckResult, Evidence } from "./checks";
import { tradeKey } from "./keys";
import { cnt, pctT } from "./money";


/** (주)·주식회사·㈜·공백·괄호 글자를 뗀 이름. */
export const normTradeName = (s: string) => s.replace(/\(주\)|㈜|주식회사/g, "").replace(/[\s()[\]{}]/g, "");

export type TradeIndex = Map<string, Set<string>>;

/** 분개장 줄과 자금계획 항목의 (cd_trade, nm_trade)로 정규화 이름 → 코드 묶음. 코드나 이름이 비면 넣지 않음. */
/** links = 본인이 직접 이은 '인트라넷 거래처 이름 → 위하고 거래처코드'(calc/fixes.ts). 있으면 그 이름은 그 코드 하나로만 읽는다(이름 표보다 우선). */
export type TradeLinks = Record<string, { code: string }>;
export function buildTradeIndex(lines: readonly JournalLine[], others: readonly { tradeCode: string; tradeName: string }[] = [], links: TradeLinks = {}, older: readonly JournalLine[] = []): TradeIndex {
  const idx: TradeIndex = new Map();
  const add = (xs: readonly { tradeCode: string; tradeName: string }[], known?: ReadonlySet<string>) => {
    for (const x of xs) {
      const n = normTradeName(x.tradeName), k = tradeKey(x.tradeCode);
      if (k && n && !known?.has(n)) (idx.get(n) ?? idx.set(n, new Set()).get(n)!).add(k);
    }
  };
  add(lines); add(others);
  if (older.length) add(older, new Set(idx.keys()));
  for (const [name, x] of Object.entries(links)) {
    const n = normTradeName(name), k = tradeKey(x.code);
    if (n && k) idx.set(n, new Set([k]));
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

/** 이 이름일 수 있는 코드 모두(하나로 못 정하면 여럿, 모르면 없음). 다른 열쇠(프로젝트·금액)로 더 좁힐 때 쓴다. */
export const tradeCodes = (idx: TradeIndex, name: string): string[] => { const r = resolveTrade(idx, name); return r.status === "ok" ? [r.code] : r.status === "ambiguous" ? r.codes : []; };

/** auto = 저절로 이은 이름(calc/tradelinks.ts, 근거 표에 어떻게 찾았는지 적는다). */
/** 정합성 점검: 지급 요청 거래처(파트너, 이름 기준 한 번씩) 중 코드를 하나로 찾은 비율. 다 찾으면 ok, 아니면 unknown(목록). */
export function tradeCodeCheck(payments: RawRow[], idx: TradeIndex, auto: Readonly<Record<string, unknown>> = {}): CheckResult {
  const names = [...new Set(payments.map((p) => str(p.파트너)).filter(Boolean))];
  const rows: NonNullable<CheckResult["rows"]> = [];
  const all: string[][] = [];
  const byAmount = new Set(Object.keys(auto).map(normTradeName));
  let ok = 0;
  for (const name of names) {
    const r = resolveTrade(idx, name);
    all.push([name, String(payments.filter((p) => str(p.파트너) === name).length), r.status === "ok" ? r.code : r.status === "ambiguous" ? r.codes.join(", ") : "", r.status === "ok" ? (byAmount.has(normTradeName(name)) ? "프로젝트·금액으로 찾음" : "찾음") : r.status === "ambiguous" ? "코드 여럿" : "장부·자금계획에 없음"]);
    if (r.status === "ok") ok++;
    else rows.push({ name, result: r.status === "ambiguous" ? "코드 여럿" : "장부·자금계획에 없음", codes: r.status === "ambiguous" ? r.codes.join(", ") : "" });
  }
  const id = "trade-codes", title = "지급 요청 거래처 코드 검색";
  if (!names.length) return { id, title, status: "unknown", detail: "지급 요청이 없습니다.", evidence: { facts: [["지급 요청", "없음"]], tables: [] } };
  const detail = `지급 요청 거래처 ${cnt(names.length)}곳 중 ${cnt(ok)}곳의 위하고 거래처코드를 찾았습니다(${pctT(ok / names.length, 0)}).`;
  const evidence: Evidence = {
    facts: [["견준 것", "지급 요청의 거래처 이름(파트너)을 장부·자금계획의 거래처 이름 → 거래처코드 표에서 찾아 코드가 하나로 정해지는지"], ["거래처(이름 기준)", `${cnt(names.length)}곳`], ["코드 하나로 찾음", `${cnt(ok)}곳`], ["못 정함", `${cnt(names.length - ok)}곳`]],
    tables: [{ title: `거래처 ${cnt(names.length)}곳`, heads: ["지급 요청 거래처", "요청 건수", "찾은 코드", "결과"], rows: all.sort((a, b) => (a[2] && !a[2].includes(",") ? 1 : 0) - (b[2] && !b[2].includes(",") ? 1 : 0) || a[0]!.localeCompare(b[0]!)) }],
  };
  return rows.length ? { id, title, status: "unknown", detail: detail + " 나머지는 이름으로 정하지 않고 확인 필요로 둡니다.", rows, evidence } : { id, title, status: "ok", detail, evidence };
}
