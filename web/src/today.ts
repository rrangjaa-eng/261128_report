// 현황 「그 밖의 할 일」의 줄 만들기: 프로젝트 차이·본인 확인표·업무일지·결산·세금에 흩어진 할 일을 한 꼴(TodayItem)로. 그리기와 움직임은 todoSheet.ts, 무엇을 올릴지는 homeJudge.ts.
// 숫자는 각 화면의 값을 그대로 옮긴다(여기서 다시 계산하지 않음).
import { mdSlash as md } from "./calc/util";
import type { Advice, InvoiceRow, ProfitGapModel, ReportModel } from "./report/model";
import { heldBy } from "./calc/freshness";
import { chkRef, isCashRef } from "./report/format";
import { gapRows } from "./summary";
import { gapSeenKey, invoiceOnly } from "./calc/profitgap";
import { INVOICE_ANSWERS } from "./calc/unbilled";
import { signedWonT, wonT } from "./calc/money";

export type TodayKind = "자금" | "미수" | "점검" | "세금" | "보고" | "일지" | "손익·프로젝트" | "기타";
/** own: 점검 줄 바로 처리(확인함·보기·할 일로·지금 모으기, 사용자 2026-12-02), invoice = 계산서 답(todo = 답, sig = 그때 금액). */
export interface TodayOwnAct { act: "seen" | "look" | "todo" | "collect" | "invoice"; key: string; sig?: string; todo?: string }
export interface TodayAct { label: string; hash?: string; todo?: string; todoHow?: "part" | "cont"; fix?: string; own?: TodayOwnAct; off?: boolean; /** 가 볼 화면이지만 그 줄을 끝내는 처리(파일 올리기)라 줄에 바로 보인다 */ now?: boolean }
export interface TodayItem { id: string; kind: TodayKind; title: string; sub?: string; due?: string; level?: "주의" | "확인" | "참고"; acts: TodayAct[];
  /** 분류 안 원인 묶음(손익·프로젝트, 사용자 2026-12-02 「계산서 안 낸 것으로 보임 이런 식으로 원인을 카테고리화」). amt = 걸린 금액(모르면 없음). */
  grp?: string; amt?: number;
  /** 줄을 펴면 보이는 근거: 이름 → 값. */
  facts?: [string, string][] }

// 프로젝트 차이는 원인마다가 아니라 프로젝트마다 한 줄(projectGapTodos, 사용자 카드 2026-12-17 「프로젝트마다 한 줄」). 원인은 「근거 보기」에서.

/** 계산서 미발행 한 줄(사용자 2026-12-04 「계산서 안 낸 것으로 보이는 것도 전부 계산서 미발행」): 행사가 지났는데 장부 매출이 견적보다 적은 프로젝트.
 *  전부 안 낸 것(장부 매출 0)과 일부만 낸 것을 같이 둔다. amount = 견적 − 장부 매출(모르면 null). */
export function invoiceTodo(x: Pick<InvoiceRow, "code" | "client" | "date" | "amount" | "billed" | "sig" | "again">, ref: string, today: string): TodayItem {
  const days = Math.round((Date.parse(today) - Date.parse(x.date)) / 864e5);
  return { id: `inv-${ref}`, kind: "손익·프로젝트", grp: x.billed?.all ? "프로젝트 차이" : "계산서 미발행", ...(x.amount === null ? {} : { amt: x.amount }), level: "주의", title: x.client,
    sub: `${x.again ? `${x.again} · ` : ""}행사 ${md(x.date)}(${days}일 경과) · ${x.amount === null ? "견적 없음 · 장부 매출 0" : x.billed?.all ? "장부 매출이 견적보다 적음" : "계산서를 덜 끊음"}${x.billed ? ` · ${x.billed.text}` : ""}`,
    facts: [["행사일", `${md(x.date)}(${days}일 경과)`], ...(x.amount === null ? [] : [[`${x.billed?.all ? "모자란 매출" : "안 낸 금액"}(견적 − 장부 매출)`, wonT(x.amount)] as [string, string]]), ...(x.billed ? [["장부의 다른 매출", x.billed.text] as [string, string]] : [])],
    acts: [{ label: "근거 보기", hash: `#own/${ref}` },
      ...(x.sig && !x.billed?.all ? (["more", "done"] as const).map((a) => ({ label: INVOICE_ANSWERS[a], own: { act: "invoice" as const, key: x.code, sig: x.sig!, todo: a } })) : [])] };
}

/** 「확인할 것」 한 목록의 묶음(현황 한 화면, 사용자 카드 2026-12-17). 순서 = 화면 순서, 프로젝트 차이가 첫 묶음.
 *  예전 분류 탭(자금·미수·점검·보고·세금·내 할 일·손익·프로젝트)은 묶음 머리 줄이 되었다. */
export const HOME_GROUPS = ["프로젝트 차이", "계산서 미발행", "자금·미수", "점검", "보고·세금", "입력 대기", "손익·프로젝트", "내 할 일"] as const;
export type HomeGroup = (typeof HOME_GROUPS)[number];
const FILTER: Record<TodayKind, HomeGroup> = { 자금: "자금·미수", 미수: "자금·미수", 점검: "점검", 세금: "보고·세금", 보고: "보고·세금", 일지: "내 할 일", "손익·프로젝트": "손익·프로젝트", 기타: "손익·프로젝트" };
/** 한 줄이 드는 묶음: 원인 묶음 이름이 목록 묶음이면 그것, 아니면 종류로. */
export function groupKey(x: Pick<TodayItem, "kind" | "grp">): HomeGroup {
  return x.grp && (HOME_GROUPS as readonly string[]).includes(x.grp) ? (x.grp as HomeGroup) : FILTER[x.kind];
}
/** 프로젝트 차이: 장부·인트라넷 이익이 다른 프로젝트마다 한 줄(사용자 카드 2026-12-17). invoiced = 「계산서 미발행」에 오른 프로젝트 코드:
 *  그 프로젝트의 차이가 계산서 쪽 원인뿐이면 그 줄 하나로 둔다(2026-12-04 「계산서 쪽 원인을 한 줄로만」). 다른 원인도 있으면 남긴다. */
export function projectGapTodos(gap: ProfitGapModel | null | undefined, invoiced: ReadonlySet<string> = new Set()): TodayItem[] {
  const skip = new Set((gap?.rows ?? []).filter((r) => invoiced.has(r.code) && invoiceOnly(r)).map((r) => r.id));
  return gapRows(gap).filter((r) => !skip.has(r.id)).map((r) => ({ id: `pgap-${r.code}`, kind: "손익·프로젝트" as const, grp: "프로젝트 차이", amt: Math.abs(r.diff), level: "확인" as const, title: `[${r.code}] ${r.name}`,
    sub: `${r.v && r.v.rule !== "differs" ? `${r.v.why} · ` : ""}장부 이익이 ${r.diff < 0 ? "적음" : "많음"}${r.why ? ` · ${r.why}` : ""}${r.billed ? ` · ${r.billed.text}` : ""}`,
    facts: [["인트라넷 이익", wonT(r.iProfit)], ["장부 이익", wonT(r.bProfit)], ["차이", signedWonT(r.diff)], ...r.parts.map((p): [string, string] => [`까닭: ${p.name}`, signedWonT(p.amount)])],
    acts: [{ label: "근거 보기", hash: `#own/gap-${encodeURIComponent(r.id)}` },
      ...(r.sig && (r.v?.rule === "changed" || r.v?.rule === "reopened") ? [{ label: "확인함", own: { act: "seen" as const, key: gapSeenKey(r.code), sig: r.sig } }] : [])] }));
}
/** 본인 확인표 「확인할 것」의 ref → 종류·단추 이름. */
export function adviceKind(ref: string): { kind: TodayKind; act: string } {
  if (ref === "mincash") return { kind: "자금", act: "입력" };
  if (/^ar/.test(ref)) return { kind: "미수", act: "근거 보기" };
  if (isCashRef(ref)) return { kind: "자금", act: "근거 보기" };
  if (ref === "o-check" || ref.startsWith("chk-")) return { kind: "점검", act: "해당 행 보기" };
  if (ref.startsWith("proj-")) return { kind: "손익·프로젝트", act: "프로젝트 보기" };
  if (ref === "o-advice") return { kind: "기타", act: "보기" };
  return { kind: "손익·프로젝트", act: "근거 보기" };
}

/** 이 문장이 말하는 건의 줄이 이미 올라왔는지: 그 점검의 문장이거나, 같은 건을 줄마다 묻는 점검이 따로 있는 문장(advice.check). */
const toldBy = (a: Pick<Advice, "ref" | "check">, told: ReadonlySet<string>): boolean => told.has(a.ref) || (!!a.check && told.has(chkRef(a.check)));
/** 본인 확인표 「확인할 것」(model.advice)을 첫 화면 줄로. told = 처리할 줄이 이미 올라온 점검의 주소(같은 점검을 문장으로 또 올리지 않음). 판단 보류 줄은 다시 모으기 단추. invoiced = 「계산서 미발행」에 오른 프로젝트 코드. */
export function adviceTodos(m: ReportModel | null | undefined, today: string, told: ReadonlySet<string> = new Set()): { items: TodayItem[]; invoiced: Set<string> } {
  const invoiced = new Set<string>(), gapCodes = new Set(gapRows(gapToJudge(m)).map((r) => r.code));
  const items = (m?.advice ?? []).flatMap((a, i): TodayItem | TodayItem[] => {
    const inv = a.ref.startsWith("inv-") ? [...m!.monthSales.invoicesDue, ...(m!.monthSales.invoicesOther ?? [])].find((x) => `inv-${x.id}` === a.ref) : undefined;
    // 모자란 금액이 모두 다른 곳에 있으면 미발행이 아니다: 프로젝트 차이 줄이 같은 일을 말하면 그 줄 하나로 둔다.
    if (inv?.billed?.all) return gapCodes.has(inv.code) ? [] : invoiceTodo(inv, a.ref, today);
    if (inv) { invoiced.add(inv.code); return invoiceTodo(inv, a.ref, today); }
    if (a.ref.startsWith("hold-")) return { id: a.ref, kind: "점검", title: a.text, level: "주의", acts: [{ label: "지금 모으기", own: { act: "collect", key: "" } }, { label: "수집 자료 보기", hash: "#data/sources" }, ...(m!.holds?.find((h) => `hold-${h.id}` === a.ref)?.checks ? [{ label: "보류한 점검 보기", hash: "#own/o-check" }] : [])] };
    if (toldBy(a, told)) return [];
    const k = adviceKind(a.ref);
    return { id: `adv${i}`, kind: k.kind, title: a.text, level: a.level ?? "확인", acts: [{ label: k.act, hash: `#own/${a.ref}` }] };
  });
  return { items, invoiced };
}
/** 프로젝트 차이로 판단할 것. 기대는 자료(분개장·인트라넷 프로젝트·지급 요청)가 보류면 판단하지 않는다(null). */
export const gapToJudge = (m: ReportModel | null | undefined): ProfitGapModel | null => (m && !heldBy("gap", m.holds ?? []).length ? m.profitGap ?? null : null);
