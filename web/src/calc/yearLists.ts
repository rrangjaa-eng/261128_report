// 인트라넷 연도별 목록(프로젝트·지급요청) 공통 규칙(사용자 2026-12-17: 내년 지급요청도 읽고, 1월에도 2026년 것이 이어지게, 땜빵 말고 한 곳에서).
// 인트라넷 목록은 해마다 따로 보인다. 확장은 기본 목록(그때의 올해)과 작년·내년 목록을 받는다(조각 열쇠에 gyear=YYYY).
// 규칙:
//   · 조각의 해 = 열쇠의 gyear(확장 0.11.28 부터 올해 목록에도 붙임. 직접 연 목록 화면은 0.11.35 부터 저장하지 않음). 받은 시각으로 짐작하는 것은 그 전 판이 받은 조각만.
//   · 한 해 목록은 그 해를 가장 늦게 받은 자료 하나로만 본다(12월에 「내년」으로 받은 것과 1월에 기본으로 받은 것이 같은 해면 1월 것).
//     오래된 자료에만 남은 줄(그새 지운 요청)이 계속 남지 않게.
//   · 해 목록끼리 같은 것(열쇠가 같음)은 한 번만, 늦게 받은 것. 열쇠는 프로젝트 pro_num, 지급요청 quo_num(payreq.ts).
//   · 줄마다 목록연도를 붙인다. 지급요청 번호는 해 목록마다 1번부터라 기본 목록이 아닌 해는 「2027-5」처럼 해를 붙여 보인다(구분은 열쇠로만).
//   · 「진단」 조각(못 받은 까닭)은 자료가 아니다.
import { str } from "./str";
import { seoulDayOf, seoulIso } from "./util";
import type { Captures } from "../localstore";
import { dataParts } from "../profile";
import type { RawRow } from "./journal";
import { dedupeAcrossParts, paymentKey, paymentPageKey, projectKey, sameYearList } from "./parts";
import { dropTotalRows } from "./listgaps";

/** 기본(그때의 올해) → 내년 → 작년. 같은 것이 남으면 이 차례로 보인다. */
export const YEAR_LIST_SOURCES = {
  project: ["intranet_projects", "intranet_projects_next", "intranet_projects_prev"],
  payment: ["intranet_payments", "intranet_payments_next", "intranet_payments_prev"],
} as const;
export type YearListKind = keyof typeof YEAR_LIST_SOURCES;

/** 조각의 해 = 열쇠의 gyear(확장 0.11.28 부터 모든 목록 조각에 붙음). 열쇠에 해가 없는 조각(0.11.27 까지 받은 올해 목록·본인이 본 화면)만
 *  받은 때의 서울 해 + offset(기본 0, 내년 목록 1, 작년 목록 -1)으로 본다 — 새 판으로 한 번 모으면 모두 열쇠의 해로 바뀐다. 모르면 "". */
export const listYearOf = (partKey: string, at: string, offset = 0): string => {
  const g = /(?:^|&)gyear=(\d{4})(?:&|$)/.exec(partKey)?.[1];
  if (g) return g;
  const y = /^\d{4}/.exec(seoulDayOf(String(at ?? "")))?.[0];
  return y ? String(+y + offset) : "";
};

export interface YearListResult {
  /** 세 해 목록을 합친 줄(목록연도 붙음, 지급요청은 기본 목록이 아닌 해의 번호에 해를 붙임). */
  rows: RawRow[];
  /** 합친 줄(겹친 것은 늦게 받은 것 하나)의 원래 번호 꼴 — 앞뒤 자료를 견줄 때 쓴다(고유번호 없는 옛 줄은 번호가 열쇠). */
  merged: RawRow[];
  /** 목록마다 그 목록에서 쓴 줄(번호는 원래대로) — 번호 빠짐 점검용. 자료가 있는 목록만. */
  bySource: { source: string; rows: RawRow[] }[];
  /** 받은 목록의 해들(줄이 0이어도). */
  years: string[];
  /** 해 → 그 해에 쓴 목록을 가장 늦게 받은 때. 해마다 따로 받아 날이 다를 수 있다. */
  yearAt: Record<string, string>;
  /** 기본 목록의 해(가장 늦게 받은 조각 기준). 기본 목록이 없으면 "". */
  baseYear: string;
  /** 조각끼리 겹쳐 뺀 줄 수(자료별). */
  dropped: Record<string, number>;
  /** 내년 목록이 기본 목록과 같은 줄뿐일 때 그 줄 수(내년 목록을 못 받은 것). */
  nextSame?: number;
}

/** 그 줄이 든 해 목록을 받은 날(서울). 모르면 없음. */
export const listDayOf = (r: RawRow, yearAt: Record<string, string> | undefined): string | undefined => { const at = yearAt?.[str(r.목록연도)]; return at ? seoulIso(at) : undefined; };

const keyOfKind = { project: projectKey, payment: paymentKey } as const;
/** 한 목록 안 쪽끼리 겹친 줄 열쇠. 지급요청은 번호 밖 내용까지 봐서 같은 견적 번호의 다른 줄을 남긴다(parts.ts paymentPageKey). */
const pageKeyOfKind = { project: projectKey, payment: paymentPageKey } as const;

export function yearListRows(c: Captures, kind: YearListKind): YearListResult {
  const sources = YEAR_LIST_SOURCES[kind], keyOf = keyOfKind[kind], pageKeyOf = pageKeyOfKind[kind];
  type P = { source: string; key: string; at: string; year: string; rows: RawRow[] };
  const parts: P[] = sources.flatMap((source) => dataParts(c[source])
    .map(([key, p]) => ({ source, key, at: String(p.at ?? ""), year: listYearOf(key, String(p.at ?? ""), [0, 1, -1][sources.indexOf(source as never)]), rows: p.rows as RawRow[] })));
  const newest = (ps: P[]) => ps.reduce((m, p) => (p.at > m ? p.at : m), "");
  const base = parts.filter((p) => p.source === sources[0]);
  const baseYear = base.length ? base.reduce((m, p) => (p.at > m.at ? p : m)).year : "";
  // 해마다 가장 늦게 받은 자료 하나.
  const owner = new Map<string, string>(), yearAt: Record<string, string> = {};
  for (const y of new Set(parts.map((p) => p.year))) {
    const by = sources.map((s) => ({ s, at: newest(parts.filter((p) => p.year === y && p.source === s)) })).filter((x) => x.at);
    const last = by.reduce((m, x) => (x.at > m.at ? x : m));
    owner.set(y, last.s); yearAt[y] = last.at;
  }
  const used = parts.filter((p) => owner.get(p.year) === p.source);
  // 줄마다 목록연도(조각마다 새 줄 객체: 원자료는 그대로).
  const sourceOf = new Map<object, string>();
  const tagged = used.map((p) => ({ key: p.key, at: p.at, rows: p.rows.map((r) => { const t = { ...r, 목록연도: p.year }; sourceOf.set(t, p.source); return t; }) }));
  const dropped: Record<string, number> = {};
  const bySource = sources.filter((s) => used.some((p) => p.source === s)).map((s) => {
    const d = dedupeAcrossParts(tagged.filter((_, i) => used[i].source === s), pageKeyOf);
    if (d.dropped) dropped[s] = d.dropped;
    return { source: s as string, rows: dropTotalRows(d.rows) };
  });
  // 해 목록끼리: 같은 열쇠는 늦게 받은 것 하나(목록별로 이미 겹침을 뺀 줄에서).
  const all = dedupeAcrossParts(bySource.map((b) => ({ key: b.source, at: newest(used.filter((p) => p.source === b.source)), rows: b.rows })), keyOf).rows;
  const order = (r: RawRow) => sources.indexOf(sourceOf.get(r) as never);
  const merged = all.map((r, i) => ({ r, i })).sort((a, b) => order(a.r) - order(b.r) || a.i - b.i).map((x) => x.r);
  const rows = kind === "payment" ? (merged as RawRow[]).map((r) => (r.목록연도 !== baseYear && baseYear && /^\d+$/.test(String(r.번호 ?? "").trim()) ? { ...r, 번호: `${r.목록연도}-${String(r.번호).trim()}` } : r)) : merged;
  const baseRows = bySource.find((b) => b.source === sources[0])?.rows ?? [];
  const next = bySource.find((b) => b.source === sources[1])?.rows.filter((r) => String(r.목록연도) > baseYear) ?? [];
  const nextSame = sameYearList(next, baseRows, kind) ? next.length : undefined;
  return { rows, merged, bySource, years: [...owner.keys()], yearAt, baseYear, dropped, ...(nextSame ? { nextSame } : {}) };
}
