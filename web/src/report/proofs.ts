// 맨 위 숫자 줄과 그 근거 서랍(2026-12-01 사용자 승인 시안 「쓰기 편한 걸 먼저 생각한 시안」).
// 숫자를 누르면 다른 화면으로 건너가지 않고 오른쪽 서랍에 풀이·내역·쓴 자료가 열린다(proof.ts 가 <template class="proof-t">를 읽음).
// 화면마다 보이는 숫자가 다르다: 오늘 할 일 4개 · 자금 현황 4개 · 손익·프로젝트 4개(CSS 가 for-<부분> 으로 거른다).
// 값은 같은 모델·같은 계산(projection)을 쓰고 여기서 새로 추정하지 않는다.
import type { ReportModel } from "./model";
import type { Projection } from "./derive";
import { isFridayPlanOut, isRough, payDayIn, takenReqIds, profitOf, projectRates, shownProjects, spareCash, sum } from "./derive";
import { day, esc, md, month } from "./format";
import type { ViewState } from "./docs";
import { payoutsOf } from "./docs";
import { cnt, eok, pctPt, signedWonT, wonT } from "../calc/money";
import { AR_DAYS } from "../calc/inflow";

// 위 숫자 칸은 요약 꼴(억·만), 서랍 내역은 원 단위까지(calc/money, 3-나 2026-12-17).
type Pair = [string, string];
/** 서랍 하나: 제목 · 쉬운 풀이 · 내역(이름 ↔ 값) · 쓴 자료. 「화면에서 보기」는 그 항목 주소(있으면). */
export function proofTemplate(key: string, title: string, plain: string, pairs: Pair[], src: string, go?: string): string {
  return `<template class="proof-t" data-key="${esc(key)}" data-title="${esc(title)}"${go ? ` data-go="${esc(go)}"` : ""}><div class="proof-how">${plain}</div>${pairs.length ? `<dl class="proof-dl">${pairs.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join("")}</dl>` : ""}<p class="proof-src">사용한 자료: ${esc(src)}</p></template>`;
}

/** 4주 한 주에 크게 움직이는 것(금요일 출금은 「지급 n건」, 그 밖은 금액 큰 자금계획 줄 둘). */
export function bigMoves(m: ReportModel, st: ViewState, from: string, to: string): string {
  const out: { label: string; amount: number }[] = [];
  const pays = payoutsOf(m, st).filter((p) => p.checked), pd = payDayIn(m.fourWeeks);
  if (pd >= from && pd <= to && pays.length) out.push({ label: `지급 ${cnt(pays.length)}건`, amount: sum(pays) });
  const plan = (m.fourWeeks.plan ?? []).filter((p) => p.date >= from && p.date <= to && !isFridayPlanOut(m.fourWeeks, p));
  for (const p of plan) out.push({ label: `${p.label} ${p.kind === "들어옴" ? "입금" : "출금"}`, amount: p.amount });
  return out.sort((a, b) => b.amount - a.amount).slice(0, 2).map((x) => esc(x.label)).join(" · ");
}

export type WeekRow = { date: string; label: string; tail?: string; sign: "+" | "−"; amount: number; rough: boolean; pay?: boolean; ref?: string };
/** 한 주의 입출금 줄(이름은 글자 그대로). 주별 표(projectFourWeeks)·대표 보고(mgmtDocs)와 같은 규칙: 자금계획 건별(없으면 날짜별 합), 금요일 자금계획 출금은 체크한 출금으로 갈음(날짜는 payDayIn), 체크해 넣은 지급 요청은 예상에서 뺌. 주 서랍과 이번 주 건별 표가 함께 쓴다. */
export function weekRows(m: ReportModel, st: ViewState, w: { from: string; to: string }): WeekRow[] {
  const fw = m.fourWeeks, pays = payoutsOf(m, st).filter((p) => p.checked), pd = payDayIn(fw);
  const inWeek = (d: string) => d >= w.from && d <= w.to;
  const plan: WeekRow[] = fw.plan
    ? fw.plan.filter((p) => inWeek(p.date) && !isFridayPlanOut(fw, p)).map((p) => ({ date: p.date, label: p.label, sign: p.kind === "들어옴" ? "+" : "−", amount: p.amount, rough: false }))
    : fw.flows.filter((f) => inWeek(f.date)).flatMap((f): WeekRow[] => [...(f.in ? [{ date: f.date, label: "자금계획 입금(건별 없음)", sign: "+" as const, amount: f.in, rough: false }] : []), ...(f.out ? [{ date: f.date, label: "자금계획 출금(건별 없음)", sign: "−" as const, amount: f.out, rough: false }] : [])]);
  const taken = takenReqIds(pays);
  return [
    ...(inWeek(pd) ? pays.map((p): WeekRow => ({ date: pd, label: p.client, sign: "−", amount: p.amount, rough: false, pay: true, ref: `pay-${p.id}` })) : []),
    ...plan,
    ...(fw.expected ?? []).filter((e) => inWeek(e.date) && !taken.has(e.id)).map((e): WeekRow => ({ date: e.date, label: e.label, tail: isRough(e) ? "" : catTail(e.label, e.cat ?? "예상"), sign: e.kind === "들어옴" ? "+" : "−", amount: e.amount, rough: isRough(e) })),
  ].sort((x, y) => x.date.localeCompare(y.date) || y.amount - x.amount);
}

/** 이번 주 건별 표(오른쪽 칸): 확실한 예상은 확정 입출금으로, 어림만 「예상」으로(사용자 2026-12-04). */
export function weekItems(m: ReportModel, st: ViewState, w: { from: string; to: string }): { date: string; kind: "입금" | "출금" | "예상 입금" | "예상 출금"; label: string; amount: number; ref?: string }[] {
  return weekRows(m, st, w).map((r) => ({ date: r.date, kind: (r.rough ? (r.sign === "+" ? "예상 입금" : "예상 출금") : r.sign === "+" ? "입금" : "출금") as "입금" | "출금" | "예상 입금" | "예상 출금", label: r.label, amount: r.amount, ...(r.ref ? { ref: r.ref } : {}) }));
}

/** 주 서랍 본문: 「확정」 묶음과 소계를 먼저, 「어림」 묶음은 소계와 함께 접어 둔다(2026-12-04 제안서 6번: 섞인 54줄에 줄마다 「(잔액에 넣음)」 꼬리말). 확정·어림 규칙은 isRough 그대로. */
export function weekGroups(rows: { label: string; sign: "+" | "−"; amount: number; rough: boolean }[], endHtml: string): string {
  const net = (xs: typeof rows) => xs.reduce((a, r) => a + (r.sign === "+" ? r.amount : -r.amount), 0);
  const dl = (xs: typeof rows) => `<dl class="proof-dl">${xs.map((r) => `<dt>${r.label}</dt><dd>${signedWonT(r.sign === "+" ? r.amount : -r.amount)}</dd>`).join("")}</dl>`;
  const sure = rows.filter((r) => !r.rough), rough = rows.filter((r) => r.rough);
  if (!rows.length) return `<p class="meta">이 주에 남은 입출금이 없습니다.</p><dl class="proof-dl wk-sum"><dt>주말 잔액</dt><dd>${endHtml}</dd></dl>`;
  return `<h3 class="proof-why">확정 <small>잔액에 반영 · ${cnt(sure.length)}행</small></h3>${sure.length ? dl(sure) : ""}<dl class="proof-dl wk-sum"><dt>소계</dt><dd><b>${signedWonT(net(sure))}</b></dd><dt>주말 잔액</dt><dd>${endHtml}</dd></dl>`
    + (rough.length ? `<details class="wk-rough"><summary>추정 <small>잔액 미반영 · ${cnt(rough.length)}행 · ${signedWonT(net(rough))}</small></summary>${dl(rough)}</details>` : "");
}

/** 주 서랍 줄 끝의 종류 꼬리. 이름에 종류의 첫 낱말이 이미 있으면 되풀이하지 않는다(「지급 요청 … 지급 요청」). */
export function catTail(label: string, cat: string): string {
  const head = cat.split(/[\s(]/)[0] ?? "";
  return head && label.includes(head) ? "" : ` <span class="sub">${esc(cat)}</span>`;
}

/** 한 주의 입출금 내역(서랍). */
export function weekProof(m: ReportModel, st: ViewState, i: number, w: Projection["weeks"][number]): string {
  const all = weekRows(m, st, w), pays = all.filter((r) => r.pay);
  const rows = [
    ...(pays.length ? [{ date: pays[0]!.date, label: `${md(pays[0]!.date)} 금요일 출금 ${cnt(pays.length)}건`, sign: "−" as const, amount: sum(pays), rough: false }] : []),
    ...all.filter((r) => !r.pay).map((r) => ({ date: r.date, label: `${md(r.date)} ${esc(r.label)}${r.tail ?? ""}`, sign: r.sign, amount: r.amount, rough: r.rough })),
  ].sort((x, y) => x.date.localeCompare(y.date));
  const end = `<b>${wonT(w.end)}</b>${w.endExp !== w.end ? `<span class="sub">예상 포함 ${wonT(w.endExp)}</span>` : ""}`;
  return `<template class="proof-t" data-key="week-${i}" data-title="${esc(`${md(w.from)} ~ ${md(w.to)} 입출금`)}" data-go="#own/fw-w${i}">${weekGroups(rows, end)}<p class="proof-src">사용한 자료: 위하고 자금계획 · 이번 금요일 출금 체크 · 지급요청서</p></template>`;
}

/** 맨 위 숫자 줄과 그 서랍들. 숫자 줄은 자금 현황에만 보인다(사용자 2026-12-02 「자금 현황의 상단 카드만 놔두고 나머지 메뉴에서는 지워」). */
export function ownFigures(m: ReportModel, st: ViewState, pj: Projection): string {
  const p = m.profit, y = m.asOf.slice(0, 4);
  const known = !m.fourWeeks.noBalance;   // 통장 잔액을 모르면 부족한지 판단하지 않는다
  const lowCls = !known ? "" : spareCash(pj.low.balance, m.minCash) < 0 ? " is-bad" : pj.low.balance < m.fourWeeks.opening * 0.2 ? " is-warn" : "";
  const fin = sum(pj.weeks.map((w) => ({ amount: w.in }))), fout = sum(pj.weeks.map((w) => ({ amount: w.out })));
  const pays = payoutsOf(m, st).filter((x) => x.checked), unplanned = new Set(m.unplannedRequests.map((q) => q.id));
  const runs = shownProjects(m.projects).filter((x) => !x.done), lowRate = runs.filter((x) => { const r = projectRates(x).ledger; return r != null && r < 10; });
  const ub = m.unbooked ?? [];
  const pYtd = profitOf(p.ytd);
  const rw = m.runway ?? null;
  const fig = (fors: string, key: string, label: string, value: string, sub: string, cls = "") =>
    `<div class="fig ${fors}${cls}"><button type="button" class="fig-b" data-proof="${key}"><dt>${esc(label)}<small>${sub}</small></dt><dd>${value}</dd></button></div>`;
  const figs = `<dl class="figs own-figs">${[
    fig("for-cash", "acct", "현재 예금 잔액", eok(m.fourWeeks.opening), "확정"),
    fig("for-cash", "fw-in", "4주 입금 예정액", eok(fin), "자금계획 날짜 · 예상 제외"),
    fig("for-cash", "fw-out", "4주 출금 예정액", eok(fout), "급여·카드 포함 · 예상 제외"),
    fig("for-cash", "fw-low", "4주 최저 잔액(확정)", eok(pj.low.balance), day(pj.low.date), lowCls),
    ...(rw ? [fig("for-cash", "runway", "현금 보유 개월 수", `${cnt(rw.months, 1)}개월분`, "이달 남은 출금 뺀 잔액 ÷ 월평균 지출", rw.level === "warn" ? " is-warn" : "")] : []),
  ].join("")}</dl>`;

  const t: string[] = [];
  t.push(proofTemplate("acct", "현재 예금 잔액", "분개장의 보통예금 잔액을 계좌별로 더했습니다. 정기예금은 제외하고 따로 봅니다.",
    [...m.accounts.map((a) => [`${esc(a.bank)} ${esc(a.name)}`, wonT(a.balance)] as Pair), ["합", `<b>${wonT(m.fourWeeks.opening)}</b>`]], `분개장 ${m.asOf}까지`, "#own/acct"));
  const spareT = known ? spareText(pj.low.balance, m.minCash) : "";
  const lowPlain = `가장 적은 날은 ${day(pj.low.date)}입니다(확정분).${spareT ? ` ${spareT}입니다.` : ""}${m.minCash ? "" : " 최소 보유현금은 자금 › 주별 예상에서 정합니다."}${m.fourWeeks.expected.length ? ` 예상(추정)까지 넣으면 ${day(pj.lowExp.date)} ${wonT(pj.lowExp.balance)}입니다.` : ""}`;
  t.push(proofTemplate("fw-low", "4주 내 최저 잔액(확정)", lowPlain,
    [["현재 예금 잔액", wonT(m.fourWeeks.opening)], ["+ 입금 예정(자금계획 날짜)", wonT(fin)], ["− 출금 예정(자금계획·금요일 출금)", wonT(fout)], [`${day(pj.low.date)} 잔액`, `<b>${wonT(pj.low.balance)}</b>`]],
    "위하고 자금계획 · 계좌 잔액 · 이번 금요일 출금 체크", "#own/fw-low"));
  t.push(proofTemplate("fw-in", "4주 입금 예정액", "위하고 자금계획에 날짜가 잡힌 입금을 주마다 더했습니다. 예상(추정) 입금은 반영하지 않았습니다.",
    pj.weeks.map((w) => [`${md(w.from)} ~ ${md(w.to)}`, `${wonT(w.in)}${w.expIn ? `<span class="sub">예상 ${signedWonT(w.expIn)}</span>` : ""}`] as Pair).concat([["합", `<b>${wonT(fin)}</b>`]]), "위하고 자금계획"));
  t.push(proofTemplate("fw-out", "4주 출금 예정액", "위하고 자금계획에 날짜가 잡힌 출금과 이번 금요일 출금(체크한 것)을 주마다 더했습니다. 예상(추정) 출금은 반영하지 않았습니다.",
    pj.weeks.map((w) => [`${md(w.from)} ~ ${md(w.to)}`, `${wonT(w.out)}${w.expOut ? `<span class="sub">예상 ${signedWonT(-w.expOut)}</span>` : ""}`] as Pair).concat([["합", `<b>${wonT(fout)}</b>`]]), "위하고 자금계획 · 이번 금요일 출금 체크"));
  // 새로 계산하지 않는다: 결산·세금 현금흐름표의 유동성 줄(closing/cashshare.ts)을 그대로 옮긴다.
  if (rw) t.push(proofTemplate("runway", "현금 보유 개월 수", `${esc(rw.basis)}.<br>월평균 지출은 ${+rw.to.slice(0, 4)}년 ${+rw.to.slice(4, 6)}월까지 기준입니다. 결산·세금 › 현금흐름표(올해)의 재무 건전성 점검과 같은 계산을 함께 씁니다. 3개월분 이상이면 양호, 1.5개월분보다 적으면 주의로 봅니다(정기예금·적금을 포함해 3개월분 이상이면 참고).`,
    [], "분개장 · 거래처별초기이월"));
  t.push(proofTemplate("pay", "이번 주 지급 예정액", `${day(m.fourWeeks.payDate)}에 집행할 출금입니다. 위하고 자금계획의 금요일 출금 중 체크한 것, 자금 화면에서 직접 넣은 그날 출금, 자금계획에 없는 지급 요청 중 더한 것만 계산합니다. 대표 승인까지 완료된 요청은 이미 나간 것이라 반영하지 않습니다.`,
    [...pays.map((x) => [`${esc(x.client)}${unplanned.has(x.id) ? ` <span class="sub">자금계획에 없는 요청</span>` : ""}`, wonT(x.amount)] as Pair), ["합", `<b>${wonT(pj.payTotal)}</b>`]],
    "위하고 자금계획 · 인트라넷 지급요청서", "#own/pay"));
  t.push(proofTemplate("ar", "회수 기일 경과 채권", `입금 예정일이 지난 외상매출금입니다. 매출 입금은 보통 세금계산서 작성일로부터 ${AR_DAYS}일 뒤입니다. 금액이 큰 곳부터 연락합니다.`,
    [...[...m.overdue].sort((a, b) => b.amount - a.amount).map((r) => [esc(r.client), `${wonT(r.amount)}<span class="sub">약속일 ${md(r.dueDate)} · ${cnt(r.daysLate)}일 지남</span>`] as Pair), ["합", `<b>${wonT(sum(m.overdue))}</b>`]],
    "분개장 외상매출금 · 위하고 자금계획 · 거래처 코드로 이음", "#money/in"));
  t.push(proofTemplate("ytd-sales", `${y}년 매출`, "위하고 장부(원장)의 매출 계정 값 그대로입니다. 추정·보정하지 않습니다.",
    [...m.plMonths.map((x) => [`${month(x.month)}${x.provisional ? " (잠정)" : ""}`, wonT(x.revenue)] as Pair), ["합", `<b>${wonT(p.ytd.revenue)}</b>`]], `분개장 ${p.ytd.label}`, "#own/o-profit"));
  t.push(proofTemplate("ytd-profit", `${y}년 영업이익`, "영업이익 = 매출 − 원가·판관비(감가상각비 포함). 모두 장부 값 그대로이고, 당월·전월은 비용 입력이 진행 중이라 잠정입니다.",
    [["매출", wonT(p.ytd.revenue)], ["− 원가·판관비", wonT(p.ytd.cost)], ["그중 감가상각비", wonT(p.ytd.depreciation)], ["영업이익", `<b>${wonT(pYtd)}</b>`]], `분개장 ${p.ytd.label}`, "#own/o-profit"));
  t.push(proofTemplate("proj-run", "진행 프로젝트", "끝나지 않은 프로젝트입니다. 수익률 = (장부 매출 − 장부 원가) ÷ 장부 매출. 10%보다 낮은 것을 아래에 적었습니다.",
    [["진행 중", `${cnt(runs.length)}개`], ...lowRate.map((x) => [`${esc(x.id)} ${esc(x.name)}`, `${pctPt(projectRates(x).ledger!, 1)}`] as Pair)], "분개장 · 프로젝트 코드로 이음", "#results/proj"));
  t.push(proofTemplate("unbooked", "미계상 비용", "인트라넷 지급 요청은 있는데 장부(분개장)에는 아직 없는 비용입니다. 이익·비용에는 반영하지 않았습니다.",
    [...ub.map((x) => [`${md(x.date)} ${esc(x.client)}<span class="sub">${esc(x.project)}</span>`, `${wonT(x.amount)}<span class="sub">승인 ${x.approved ? "완료" : "전"}</span>`] as Pair), ...(ub.length ? [["합", `<b>${wonT(sum(ub))}</b>`] as Pair] : [])],
    "인트라넷 지급요청서 · 분개장", "#own/unbooked"));
  pj.weeks.forEach((w, i) => t.push(weekProof(m, st, i, w)));
  return figs + t.join("");
}

/** 최소 보유현금과 견준 말 한 벌: 남으면 「여유」, 모자라면 「부족」(자금 한 줄·자세히·서랍이 함께 씀). 정하지 않았으면 0원 아래일 때만 「부족」, 아니면 빈 글. */
export function spareText(low: number, minCash: number | null | undefined, withMin = true): string {
  const s = spareCash(low, minCash);
  if (!minCash) return s < 0 ? `잔액이 <b>${wonT(-s)}</b> 부족` : "";
  const min = `최소 보유현금${withMin ? ` ${wonT(minCash)}` : ""}`;
  return s >= 0 ? `${min} 제외 시 여유 <b>${wonT(s)}</b>` : `${min}보다 <b>${wonT(-s)}</b> 부족`;
}
/** 자금 핵심 한 줄(2026-12-04 제안서 7번): 주별 표 바로 아래. 새 계산 없이 projection 값만 옮겨 적고, 근거는 「자세히」로. */
export function cashLine(low: { date: string; balance: number }, minCash: number | null, payTotal: number, payDate: string, payNote = "", known = true): string {
  const parts = [`가장 적은 날 ${day(low.date)} <b>${wonT(low.balance)}</b>`];
  const spare = known ? spareText(low.balance, minCash, false) : "";
  if (spare) parts.push(spare);
  parts.push(`이번 금요일(${md(payDate)}) 출금 <b>${wonT(payTotal)}</b>${payNote}`);
  return `<p class="cash-line">${parts.join(" · ")} <a href="#own/fw-low" class="cash-line-more">자세히</a></p>`;
}
