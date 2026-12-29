// 자금 4주 전망의 입출금 줄(weekRows)과 한 주 서랍(weekProof). 자금 화면의 4주 표(cashSheet.ts)도 이 줄로 만든다.
// 값은 같은 모델·같은 계산(projection)을 쓰고 여기서 새로 추정하지 않는다.
import type { ReportModel } from "./model";
import type { Projection } from "./derive";
import { isFridayPlanOut, isRough, payDayIn, takenReqIds, sum } from "./derive";
import { esc, md } from "./format";
import type { ViewState } from "./docs";
import { payoutsOf } from "./docs";
import { cnt, signedWonT, wonT } from "../calc/money";

export type WeekRow = { /** 이 예상이 나온 프로젝트 코드(남은 예산) */ project?: string; date: string; label: string; tail?: string; sign: "+" | "−"; amount: number; rough: boolean; pay?: boolean; ref?: string; /** 무엇끼리 묶나: 자금계획 열쇠(t:거래처코드·item:자금항목) · cat:예상 종류 · pay(금요일 출금) · plan(건별 없음) */ key: string };
/** 한 주의 입출금 줄(이름은 글자 그대로). 주별 표(projectFourWeeks)·대표 보고(mgmtDocs)와 같은 규칙: 자금계획 건별(없으면 날짜별 합), 금요일 자금계획 출금은 체크한 출금으로 갈음(날짜는 payDayIn), 체크해 넣은 지급 요청은 예상에서 뺌. 주 서랍과 자금 화면의 4주 표가 함께 쓴다. */
export function weekRows(m: ReportModel, st: ViewState, w: { from: string; to: string }): WeekRow[] {
  const fw = m.fourWeeks, pays = payoutsOf(m, st).filter((p) => p.checked), pd = payDayIn(fw);
  const inWeek = (d: string) => d >= w.from && d <= w.to;
  const plan: WeekRow[] = fw.plan
    ? fw.plan.filter((p) => inWeek(p.date) && !isFridayPlanOut(fw, p)).map((p) => ({ date: p.date, label: p.label, sign: p.kind === "들어옴" ? "+" : "−", amount: p.amount, rough: false, key: p.key }))
    : fw.flows.filter((f) => inWeek(f.date)).flatMap((f): WeekRow[] => [...(f.in ? [{ date: f.date, label: "자금계획 입금(건별 없음)", sign: "+" as const, amount: f.in, rough: false, key: "plan" }] : []), ...(f.out ? [{ date: f.date, label: "자금계획 출금(건별 없음)", sign: "−" as const, amount: f.out, rough: false, key: "plan" }] : [])]);
  const taken = takenReqIds(pays);
  return [
    ...(inWeek(pd) ? pays.map((p): WeekRow => ({ date: pd, label: p.client, sign: "−", amount: p.amount, rough: false, pay: true, ref: `pay-${p.id}`, key: "pay" })) : []),
    ...plan,
    ...(fw.expected ?? []).filter((e) => inWeek(e.date) && !taken.has(e.id)).map((e): WeekRow => ({ date: e.date, label: e.label, tail: isRough(e) ? "" : catTail(e.label, e.cat ?? "예상"), sign: e.kind === "들어옴" ? "+" : "−", amount: e.amount, rough: isRough(e), key: `cat:${e.cat ?? "예상"}`, ...(e.project ? { project: e.project.code } : {}) })),
  ].sort((x, y) => x.date.localeCompare(y.date) || y.amount - x.amount);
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
