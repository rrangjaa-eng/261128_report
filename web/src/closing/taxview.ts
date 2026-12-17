// 회계·세법 나란히 화면에 보일 값: 결과 표(장부대로라면 | 세법 기준), 항목 표(세금에 주는 영향·언제 비용 인정), 요약 숫자 셋.
// 계산은 corptax.ts 의 세무조정(Adjustment.side)과 법인세 예상(estimateTax) 결과를 그대로 읽는다. 여기서 새로 세는 것은
// 「세금에 주는 영향」(더한 금액을 올해 세율 구간에서 뺐을 때 줄어드는 법인세+지방소득세)뿐이다.
import { carryRows, sideTotal, type Adjustment, type SideRow, type TaxEstimate } from "./corptax";
import type { ArticleRef } from "./lawcheck";
import type { LineRef } from "./corptax";
import { corpTax, rule } from "./rules";

export type BookGroup = "확인 필요" | "세금에 영향 있음" | "세금에 영향 없음";
export const GROUPS: BookGroup[] = ["확인 필요", "세금에 영향 있음", "세금에 영향 없음"];

export interface BookRow extends SideRow {
  status: "반영" | "확인 필요";
  /** 더한(−뺀) 금액 때문에 늘어난(−줄어든) 법인세 등. 모르면 null. */
  effect: number | null;
  /** 언제 비용으로 인정되나(짧은 글). */
  when: string;
  /** 연말 남은 금액(뒤 해로 넘어가는 것만). */
  close: number | null;
  group: BookGroup;
  /** 누르면 보이는 짧은 풀이 문장. */
  explain: string;
  why: string; ref: ArticleRef | null; lines: LineRef[];
}
export interface ResultRow { label: string; book: number | null; tax: number | null; diff: number | null; strong?: boolean }
export interface TaxBook {
  rows: BookRow[];
  result: ResultRow[];
  total: { diff: number; effect: number; close: number };
  /** more = 세법 기준이면 더 내는 법인세 등, later = 그중 뒤 해에 비용으로 인정돼 세금이 줄어들 몫, never = 다시 인정 안 되는 몫. */
  summary: { more: number; later: number; never: number; laterFrom: number | null };
  year: number;
}

const won = (n: number) => `${(Math.round(n) || 0).toLocaleString("ko-KR")}원`;

/** 승용차처럼 해마다 남은 금액을 아는 줄: 장부 상각이 끝나 비용으로 인정되기 시작하는 해와 그해 금액. */
function firstUse(r: SideRow, year: number): { year: number; amount: number } | null {
  const y = r.carry?.years?.find((x) => x.year > year && x.use > 0);
  return y ? { year: y.year, amount: y.use } : null;
}

function whenOf(r: SideRow, year: number): string {
  if (r.key === "carry-loss") return (r.carry?.close ?? 0) > 0 ? "남은 금액은 15년 안에 이익에서 뺌" : "—";
  if (r.key === "carry-credit") return (r.carry?.close ?? 0) > 0 ? "10년 안에 뒤 해 세금에서 뺌" : "—";
  if (r.diff === null) return r.nature === "다음 해로 넘어감" ? "한도 넘으면 10년 안에" : "—";
  if (r.diff <= 0) return "—";
  if (r.nature === "올해로 끝") return "다시 인정 안 됨";
  const u = firstUse(r, year);
  return u ? `${u.year}년부터 해마다 ${won(u.amount)}씩` : "뒤 해에 한도가 남을 때";
}

function explainOf(r: SideRow, when: string): string {
  if (r.diff === null || r.book === null || r.tax === null || r.diff === 0) return r.plain;
  const head = r.diff > 0
    ? `장부 비용 ${won(r.book)} 중 세법은 ${won(r.tax)}까지만 인정해 ${won(r.diff)}을 이익에 더했습니다.`
    : `장부 비용 ${won(r.book)}보다 세법이 ${won(-r.diff)} 더 인정해 그만큼 이익에서 뺐습니다.`;
  if (r.diff < 0 || r.nature === "올해로 끝") return r.diff > 0 ? `${head} 이 금액은 뒤 해에도 비용으로 인정되지 않습니다.` : head;
  return `${head} 이 금액은 ${when === "뒤 해에 한도가 남을 때" ? "뒤 해에 한도가 남을 때" : when} 비용으로 인정됩니다.`;
}

export function taxBook(adj: Adjustment[], e: TaxEstimate, book: TaxEstimate): TaxBook {
  const local = rule<number>("지방소득세비율", e.year).value;
  const T = (b: number) => corpTax(Math.max(0, b), e.year) * (1 + local);
  const effectOf = (diff: number) => Math.round(T(e.base) - T(e.base - diff));
  const raw: { r: SideRow; include: boolean; why: string; ref: ArticleRef | null; lines: LineRef[] }[] = [
    ...adj.flatMap((a) => a.side.map((r) => ({ r, include: a.include, why: a.why, ref: a.ref, lines: a.lines }))),
    ...carryRows(e).map((r) => ({ r, include: true, why: r.plain, ref: null, lines: [] as LineRef[] })),
  ];
  const rows: BookRow[] = raw.map(({ r, include, why, ref, lines }) => {
    const when = whenOf(r, e.year);
    const effect = include && r.diff !== null ? (r.diff === 0 ? 0 : effectOf(r.diff)) : null;
    const group: BookGroup = !include ? "확인 필요" : effect ? "세금에 영향 있음" : "세금에 영향 없음";
    return { ...r, status: include ? "반영" : "확인 필요", effect, when, close: r.nature === "다음 해로 넘어감" ? (r.carry?.close ?? null) : null,
      group, explain: explainOf(r, when), why, ref, lines };
  });
  rows.sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group) || Math.abs(b.effect ?? 0) - Math.abs(a.effect ?? 0));

  const inc = adj.filter((a) => a.include).flatMap((a) => a.side);
  const plus = inc.reduce((n, r) => n + Math.max(0, r.diff ?? 0), 0);
  const minus = inc.reduce((n, r) => n + Math.max(0, -(r.diff ?? 0)), 0);
  // 익금불산입(세법상 수익 아님): 세전이익 + 세무조정 − (과세표준 + 이월결손금). 소득이 0 아래면 셀 수 없어 0.
  const exOf = (x: TaxEstimate) => (x.base + x.carryLoss > 0 ? Math.max(0, x.pretax + x.added - x.base - x.carryLoss) : 0);
  const ex = exOf(e), exB = exOf(book);
  const d = (b: number | null, t: number | null) => (b === null || t === null ? null : t - b);
  const R = (label: string, b: number | null, t: number | null, strong = false): ResultRow => ({ label, book: b, tax: t, diff: d(b ?? 0, t), strong });
  const result: ResultRow[] = [
    { label: "장부 세전이익", book: book.pretax, tax: e.pretax, diff: d(book.pretax, e.pretax) },
    R("+ 세법이 비용으로 안 받아 더한 금액", null, plus),
    R("− 세법이 더 비용으로 받아 뺀 금액", null, minus),
    ...(ex || exB ? [R("− 세법상 수익이 아닌 금액(익금불산입)", exB, ex)] : []),
    { label: "= 세법 이익", book: book.pretax + book.added - exB, tax: e.pretax + e.added - ex, diff: d(book.pretax + book.added - exB, e.pretax + e.added - ex), strong: true },
    R("− 앞 해 손실(이월결손금)", book.carryLoss, e.carryLoss),
    { label: "= 과세표준", book: book.base, tax: e.base, diff: d(book.base, e.base), strong: true },
    { label: "법인세 등", book: book.taxTotal, tax: e.taxTotal, diff: d(book.taxTotal, e.taxTotal), strong: true },
    { label: "당기순이익", book: book.netIncome, tax: e.netIncome, diff: d(book.netIncome, e.netIncome) },
  ];
  const more = e.taxTotal - book.taxTotal;
  const laterRows = rows.filter((r) => r.status === "반영" && r.nature === "다음 해로 넘어감" && (r.effect ?? 0) > 0);
  const later = laterRows.reduce((n, r) => n + (r.effect ?? 0), 0);
  const from = laterRows.map((r) => firstUse(r, e.year)?.year).filter((y): y is number => !!y);
  return {
    rows, result, year: e.year,
    total: { diff: sideTotal(adj), effect: more, close: rows.filter((r) => r.key !== "carry-loss" && r.key !== "carry-credit").reduce((n, r) => n + (r.close ?? 0), 0) },
    summary: { more, later, never: more - later, laterFrom: from.length ? Math.min(...from) : null },
  };
}
