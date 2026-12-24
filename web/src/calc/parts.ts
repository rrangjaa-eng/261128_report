// 같은 자료를 여러 번 받으면 같은 줄이 다른 조각에 또 들어 있다(버튼 수집 + 위하고 화면이나 확장 0.11.34 까지의 인트라넷 화면을 직접 열어 본 것이
// 다른 열쇠로 저장됨, 인트라넷 쪽을 넘기는 사이 목록이 밀려 같은 줄이 두 쪽에 걸림 등). 그대로 이으면 같은 건을 두 번 센다.
// 규칙: 조각끼리 같은 줄은 한 번만. 한 조각 안에서 같은 줄이 n번 있으면 n번(정말 같은 금액·날짜 줄이 여럿일 수 있음)
//       → 같은 줄은 조각마다 센 수 중 가장 큰 수만큼 남긴다. 늦게 받은 조각을 먼저 본다(번호가 같은데 내용이 바뀐 줄은 새 것).
import { str } from "./str";
import type { RawRow } from "./journal";
import type { Captures } from "../localstore";
import { normDate } from "./journal";
import { parsePlan, type PlanItem } from "./cashflow";

export interface PartRows<T> { key: string; at: string; rows: T[] }

export function dedupeAcrossParts<T>(parts: PartRows<T>[], keyOf: (x: T, part: string) => string): { rows: T[]; dropped: number } {
  const kept = new Map<string, number>();
  const rows: T[] = [];
  let dropped = 0;
  for (const p of [...parts].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))) {
    const inPart = new Map<string, number>();
    for (const x of p.rows) {
      const k = keyOf(x, p.key);
      const n = (inPart.get(k) ?? 0) + 1;
      inPart.set(k, n);
      if (n > (kept.get(k) ?? 0)) { kept.set(k, n); rows.push(x); } else dropped++;
    }
  }
  return { rows, dropped };
}

/** 줄 전체(칸 이름순). 칸 순서가 달라도 같은 줄. */
export const rowKey = (r: RawRow) => JSON.stringify(Object.keys(r).sort().map((k) => [k, r[k]]));

/** 자금계획 조각 열쇠의 계획월(YYYYMM, 없으면 undefined). 원천은 server/planrow.mjs(서버 자금계획 기록·확장과 같은 한 벌). */
import { planMonthOf, tradeKey } from "../../../server/planrow.mjs";
import { payReqKey } from "./payreq";
import { dropTotalRows } from "./listgaps";
export { planMonthOf };
/** 자금계획 상세 줄: 줄에 날짜(date)가 없으면 일(da_fplan)만 있어 계획월이 있어야 같은 줄인지 안다. */
export const planRowKey = (r: RawRow, part: string) => `${normDate(r.date) ? "" : `${planMonthOf(part) ?? part}|`}${rowKey(r)}`;
/** 인트라넷 지급 요청: quo_num(요청 고유번호, payreq.ts). 목록 「번호」는 다시 매겨져 열쇠가 아니다.
 *  quo_num 이 없는 예전 줄만 목록 해+번호, 그것도 없으면 줄 전체. */
export const paymentKey = (r: RawRow) => { const k = payReqKey(r); return !k ? rowKey(r) : str(r.quo_num) ? k : `${str(r.목록연도)}|${k}`; };   // 요청 열쇠는 payreq.ts payReqKey 한 벌, 번호 열쇠는 해 목록마다 1번부터라 해를 붙여 겹친 줄만 지운다
/** 지급 요청 한 목록 안(쪽끼리) 겹친 줄: 고유번호에 번호 밖 모든 칸을 더한 것. 목록이 밀려 같은 줄이 두 쪽에 걸리면 번호만 다르다 → 한 줄.
 *  같은 quo_num 인데 내용(승인 상태 등)이 다른 줄은 여기서 지우지 않고 payreq.ts sameQuoRows 한 곳이 사용자 규칙(2026-12-23)으로 가린다. */
export const paymentPageKey = (r: RawRow) => { if (!str(r.quo_num)) return paymentKey(r); const { 번호: _no, ...rest } = r; return `${payReqKey(r)}|${rowKey(rest)}`; };
/** 인트라넷 프로젝트: pro_num(인트라넷 고유번호). 없으면 줄 전체. */
export const projectKey = (r: RawRow) => (str(r.pro_num) ? `pro:${str(r.pro_num)}` : rowKey(r));
/** 다른 해로 받은 인트라넷 목록이 기준(올해) 목록과 같은 줄뿐인지(인트라넷이 그 해 대신 올해 목록을 돌려준 것): 합계 줄을 빼고 고유번호(프로젝트 pro_num, 지급요청 quo_num, 빈 것은 보지 않음)가 모두 기준 목록에 있으면 같다. 빈 목록은 같지 않다.
 *  확장(받을 때 저장 여부)과 화면(합칠 때 「내년 목록 못 받음」)이 이 하나를 쓴다(중복 계산 묶음 11). */
export function sameYearList(next: RawRow[], base: RawRow[], kind: "project" | "payment"): boolean {
  // 고유번호가 있는 줄만 본다(번호 칸은 해 목록마다 1부터라 겹쳐 보여도 같은 요청이 아님 — 고유번호를 못 읽은 목록은 「같지 않음」).
  const id = (r: RawRow) => str(kind === "project" ? r.pro_num : r.quo_num);
  const ids = (rows: RawRow[]) => dropTotalRows(rows).map(id).filter(Boolean);
  const have = new Set(ids(base)), xs = ids(next);
  return xs.length > 0 && xs.every((x) => have.has(x));
}

/** 자금계획 상세 조각들 → 계획 줄(조각끼리 겹친 같은 줄은 한 번만). part = 그 줄이 나온 조각 열쇠.
 *  같은 줄 = 예정일·입출금·자금항목·거래처코드·금액·비고가 모두 같은 줄(예정일이 다르면 다른 줄). */
export function planFromParts(parts: PartRows<RawRow>[]): { items: (PlanItem & { part: string })[]; unreadable: number; dropped: number; zero: number } {
  let unreadable = 0;
  const parsed = parts.map((p) => {
    const ym = planMonthOf(p.key);
    const r = parsePlan(p.rows, ym);
    unreadable += r.unreadable.length;
    // id 는 조각 안 줄 번호라 조각끼리 겹친다 → 조각 열쇠 전체를 붙여 하나로.
    // (예전엔 달만 붙여, 같은 달 다른 자금항목 조각(cd_fitem=102·601…)의 0번 줄이 같은 id 가 됐다: 금요일 출금 표 plan_0_202612 가 3번)
    return { key: p.key, at: p.at, rows: r.items.map((it) => ({ ...it, id: `${it.id}@${p.key}`, part: p.key })) };
  });
  // 0으로만 된 값은 유효한 거래처 코드가 아니다. 빈 코드와 합쳐서 다른 지급을 지우지 않는다.
  const r = dedupeAcrossParts(parsed, (x) => [x.date, x.direction, x.itemCode, tradeKey(x.tradeCode) || x.tradeCode, x.amount, x.remark].join("\u0000"));
  // 0원 줄은 들고 나는 돈이 없어 표에 '0'으로만 보인다 → 뺀다(수는 zero 로 알림).
  const items = r.rows.filter((x) => x.amount !== 0);
  return { items, unreadable, dropped: r.dropped, zero: r.rows.length - items.length };
}

/** 받은 자료의 자금계획 상세 → 계획 줄. 줄에는 일만 있고 계획월은 조각 열쇠에만 있어, 대표 보고·결산·세금이 모두 이 하나로 읽는다
 *  (세금 납부 화면만 계획월 없이 읽어 한 줄도 못 보던 것, 2026-12-24). 입금·지급은 withPlanDirection 이 붙인 자료여야 한다. */
export function planItems(c: Captures): ReturnType<typeof planFromParts> {
  return planItemsOf((c.wehago_plan_detail?.parts ?? {}) as Record<string, { rows: RawRow[]; at?: string }>);
}
/** 자금계획 상세 조각들만 가진 곳(대량이체 파일)도 같은 길로 읽는다. */
export function planItemsOf(parts: Record<string, { rows: RawRow[]; at?: string }>): ReturnType<typeof planFromParts> {
  return planFromParts(Object.entries(parts).map(([key, p]) => ({ key, at: p.at ?? "", rows: p.rows })));
}
