import { say, sayHtml } from "../calc/how";
import { findWords, hasWords } from "../find";
import { failed, refuseInput } from "../failNote";
// 「본인 확인표」 칸(#own, #own/<항목>): 모은 자료로 계산한 ReportModel 을 PR 9 의 renderOwn 으로 그린다.
// 숫자 옆 [전표 n줄]을 누르면 근거 분개장 줄이 펼쳐지고, #own/<항목> 으로 오면 그 줄로 내려가 강조한다.
import { guardedStore, updateStored, type Backend, type Captures, type CellEdits } from "../localstore";
import type { CashEvent } from "../calc/cashflow";
import type { ViewState } from "./docs";
import { renderOwn, OWN_PARTS, type OwnPart } from "./views";
import { renderCash } from "./cashSheet";
import { renderPl, type PlClosing } from "./plSheet";
import { renderProj } from "./projSheet";
import { renderIncome } from "./incomeSheet";
import { renderRequests } from "./requestSheet";
import { clientBody, renderClients } from "./clientSheet";
import { checkBody, checkProof, CHECK_SHEET, renderChecks } from "./checkSheet";
import type { Soon } from "../closing/taxes";
import { isEdited, mountSheet, revealInSheet, type Sheet } from "./sheet";
import { keepFit } from "../fit";
import { buildOwnParts, type OwnData } from "./fromCalc";
import { job, refresher } from "../slowly";
import { esc, refsIn } from "./format";
import { ftMount, type FtState } from "./filterTable";
import type { Change } from "../recalc";
import { payoutOff } from "../payouts/keys";
import type { PayoutCheckStore } from "../payouts/checks";
import { isTransfer, MANUAL_OUT_KEY, readManualOut, saveManualOut, TRANSFER_LABEL, type ManualOut } from "../calc/manualout";
import type { ReportModel } from "./model";
import { LOAN_DUE_KEY, LOAN_STATE_KEY, LOAN_STATE_LABEL, readLoanDue, readLoanState, saveLoanDue, type LoanDue, type LoanState, type LoanStates } from "../calc/loans";
import { isNoWhatIf, NO_WHATIF, readWhatIf, whatIfBlock, whatIfResult, type WhatIf } from "./whatif";
import type { HintAccount } from "../calc/tradehints";
import { moreReveal, stabReveal } from "../secTabs";
import { OLD_PAY_ANSWERS } from "../calc/oldaccrual";
import { FIXES_KEY, FIX_NAMES, emptyFixes, fixSaid, readFixes, setFix, stampSeen, stampSettled, takeBack, type CheckFixes, type FixKind, type FixSet } from "../calc/fixes";
import { toast } from "../toast";
import { hasLegacyPayKeys, legacyPayIndex, migratePayFixes } from "../calc/payreq";
import { yearListRows } from "../calc/yearLists";
import { TODO_HAVE, TODO_LABEL } from "./checkActs";
import { closeProof, openProofHtml } from "../proof";
import { evidenceHtml, evidenceHead, evidenceTable } from "./evidenceView";
import { isGoalRate, readTeamTargets, saveTeamGoals, TEAM_TARGETS, type TeamTargets } from "../calc/targets";
import { toIso } from "../calc/util";
import { amt, cnt, isBlank, parseLooseAmount, wonT } from "../calc/money";

const MIN_CASH = "minCash";

// app.ts(시안용, 가짜 자료를 불러옴)와 같은 동작. 실제 사이트가 가짜 자료 모듈을 싣지 않게 따로 둔다.
function toggleEvidence(root: ParentNode, r: string, open?: boolean) {
  const row = root.querySelector<HTMLElement>(`#ev-${CSS.escape(r)}`);
  if (!row) return;
  const show = open ?? row.hidden;
  row.hidden = !show;
  root.querySelector<HTMLElement>(`.ev-btn[data-ev="${CSS.escape(r)}"]`)?.setAttribute("aria-expanded", String(show));
}
/** 네 부분 중 하나만 보이게(다시 그리지 않음). */
function showPart(root: ParentNode, part: string) {
  root.querySelectorAll<HTMLElement>(".opart").forEach((d) => { d.hidden = d.dataset.opart !== part; });
  root.querySelectorAll<HTMLButtonElement>("button[data-opart]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.opart === part)));
}
/** #own/<항목>: 그 항목이 든 부분으로 바꾸고, 접힌 칸은 펼쳐서 그 줄로 간다. 바뀐 부분을 돌려준다. */
function focusRef(root: ParentNode, r: string, reveal: (el: HTMLElement) => void = () => {}): string | null {
  root.querySelectorAll(".is-target").forEach((e) => e.classList.remove("is-target"));
  const el = root.querySelector<HTMLElement>(`#r-${CSS.escape(r)}`);
  if (!el) return null;
  // 찾기·거르기로 숨은 줄이면 그 표의 거르기를 풀어 보이게 한다.
  const part = el.closest<HTMLElement>(".opart")?.dataset.opart ?? null;
  if (part) showPart(root, part);
  revealInSheet(el);
  reveal(el);   // 부분과 기간이 보인 뒤에
  for (let d = el.closest("details"); d; d = d.parentElement?.closest("details") ?? null) d.open = true;
  stabReveal(el);
  moreReveal(el);
  el.classList.add("is-target");
  toggleEvidence(root, r, true);
  el.scrollIntoView?.({ block: "center" });
  return part;
}

/** onChange: 여기서 바꾼 값(직접 정한 것·최소 보유현금·팀 목표)을 저장하고 이 칸을 다시 계산한 뒤 부른다.
 *  그 값을 쓰는 다른 모든 화면을 다시 그리는 데 쓴다(main.ts → recalc.ts). */
/** corpTax: 결산 칸이 만든 법인세·지방소득세·중간예납 납부 일정(예상 출금). */
/** accounts: 거래처 계좌(지급 화면과 같은 /api/accounts). 못 읽었으면 null — 거래처 잇기 후보(계좌 일치) 없이 예전과 같다. */
/** 점검 줄 처리에 쓰는 바깥 기능. todo: 업무일지 할 일로(열쇠로 한 번만), todoKeys: 이미 넣은 열쇠, collect: 「자료 수집」, upload: 파일 올리기(결과 줄). */
export interface OwnHooks { todo?: (key: string, title: string) => Promise<void>; todoKeys?: () => Set<string>; collect?: () => void; upload?: (files: File[]) => Promise<string[]>; /** 지금 낼 대표 주간 보고의 모델(고친 값·지난 보고까지). 자금 화면이 현황 확인표와 같은 숫자를 쓰게. */ weekModel?: () => { m: ReportModel; st: ViewState } | null; /** 지금 낼 대표 월간 보고의 모델. 손익 화면이 현황 확인표와 같은 숫자를 쓰게. */ monthModel?: () => { m: ReportModel } | null; /** 그 월간 모델을 쉬어 가며 미리 센다. */ monthReady?: () => Promise<void>; /** 결산 모델과 곧 낼 세금(손익 화면의 연말 예상·세금 줄). */ closing?: () => PlClosing | null; taxSoon?: () => Soon | null }
/** 금액 없이 저장된 예전 확인함에 지금 금액을, 시스템이 새로 끝낸 것(settled)에 그때 금액을 적어 저장한다. 적을 것이 없거나 저장하지 못하면 받은 것을 그대로 돌려준다. */
export async function stampStored(backend: Backend, fixes: CheckFixes, now: Record<string, string>, settled: Record<string, string> = {}): Promise<CheckFixes> {
  const at = new Date().toISOString(), put = (f: CheckFixes) => stampSettled(stampSeen(f, now), settled, at);
  if (put(fixes) === fixes) return fixes;
  try { return await updateStored(backend, FIXES_KEY, readFixes, put); } catch { return fixes; /* 알림은 updateStored */ }
}
function syncPicks(box: ParentNode) {
  const n = box.querySelectorAll("input.seen-pick:checked").length, b = box.querySelector<HTMLButtonElement>("button[data-seen-many]");
  if (b) { b.disabled = !n; b.textContent = n ? `선택한 ${cnt(n)}건 확인함` : "선택한 것 확인함"; }
  // 「모두 고르기」는 전부 골랐을 때만 체크, 일부면 중간 표시(2026-12-02 점검 22)
  const all = box.querySelectorAll("input.seen-pick").length, pa = box.querySelector<HTMLInputElement>("input.seen-pick-all");
  if (pa) { pa.checked = !!all && n === all; pa.indeterminate = n > 0 && n < all; }
}
const minCashForm = (minCash: number | null): string =>
  `<form class="own-set no-print" id="own-set"><label for="own-min" id="r-mincash">최소 보유현금</label><input id="own-min" name="minCash" inputmode="numeric" autocomplete="off" value="${minCash === null ? "" : amt(minCash)}" placeholder="정하지 않음"><span>원</span><button type="submit" class="tool-btn">저장</button></form>`;
/** 차입금: 장부 잔액(차입금 계정 × 거래처코드)과 만기일. 위하고에 연장 만기를 넣을 수 없어 여기서 직접 넣는다(넣은 값이 차입금현황보다 우선). */
const loansForm = (ls: NonNullable<ReportModel["loans"]>): string =>
  `<form class="own-loans no-print" id="own-loans"><table class="own-loans-t"><caption id="r-loans">차입금 만기일과 연장 여부</caption><thead><tr><th>차입처</th><th class="n">장부 잔액</th><th>만기일</th></tr></thead><tbody>${ls.map((x) =>
        `<tr><td>${esc(x.name)}<span class="sub">${esc(x.kind ? `${x.kind} 상환` : x.pay ? "분할 상환" : "")}</span></td><td class="n">${amt(x.balance)}</td><td><input type="date" name="due:${esc(x.key ?? "")}" aria-label="${esc(x.name)} 만기일" value="${x.dueFrom === "입력" && x.due ? x.due : ""}"> <select name="st:${esc(x.key ?? "")}" aria-label="${esc(x.name)} 만기 상태">${(["완료", "예정", "상환"] as const).map((k) => `<option value="${k}"${(x.dueState ?? "완료") === k ? " selected" : ""}>${LOAN_STATE_LABEL[k]}</option>`).join("")}</select><span class="sub">${
          x.dueFrom === "입력" ? (x.dueState === "예정" ? "예상하는 새 만기일. 연장으로 보고 자금 전망에서 빼지 않음" : x.dueState === "상환" ? "넣은 날짜에 잔액을 출금 예정으로 전망" : "직접 입력한 만기일. 연장으로 보고 자금 전망에서 빼지 않음") : x.expired ? `위하고 ${x.due} 지남 · ${x.interestAfterDue ? "이자 납부 중, 만기 확인 필요" : "만기 확인 필요"}` : x.due ? `위하고 차입금현황 ${x.due}` : "만기일 미확인"}${x.pay ? ` · 매월 ${x.pay.day}일 원금 ${wonT(x.pay.amount)} 상환으로 봄` : ""}</span></td></tr>`).join("")}</tbody></table><button type="submit" class="tool-btn">만기일 저장</button><span class="sub">${say("차입금은 모두 만기에 연장된다고 봅니다. 만기에 갚을 차입금만 「만기 상환 예정」을 고르고 상환일을 넣으세요. 여기서 정한 것을 자금 전망·대표 보고·배당 판단이 함께 씁니다. 날짜를 비워 두면 위하고 차입금현황의 만기일을 사용합니다. 잔액·상환·이자는 분개장(차입금 계정)으로 계산합니다.")}</span></form>`;
/** 직접 넣은 예정 출금 표와 넣는 줄. asOf = YYYY-MM-DD(장부 기준일): 그날까지는 전망에서 빠진다.
 *  통장 칸에서 보낸 → 받는 통장을 고르면 통장 간 이체: 예상 출금에 안 넣고 금요일 출금 표에 줄로만(사용자 2026-12-17). 상태는 장부와 맞춘 결과(model.plannedTransfers). */
function manualOutForm(xs: ManualOut[], asOf: string, banks: ReportModel["banks"], planned: ReportModel["plannedTransfers"]): string {
  const d = (x: string) => toIso(x), cut = asOf.replace(/-/g, "");
  const stOf = new Map(planned.map((p) => [p.id, p.state]));
  const sub = (x: ManualOut) => {
    if (!isTransfer(x)) return x.date <= cut ? `<span class="sub">지남 · 전망에서 빠짐</span>` : "";
    const s = stOf.get(x.id);
    return s === "done" ? `<span class="sub">장부에 들어옴</span>` : s === "past" ? `<span class="sub">예정일 지남</span>` : "";
  };
  const what = (x: ManualOut) => (isTransfer(x) ? `${esc(x.from.name)} → ${esc(x.to.name)}<span class="sub">${esc(x.label)} · 출금 합계에 안 넣음</span>` : esc(x.label));
  const rows = xs.map((x) => `<tr${x.date <= cut ? ' class="is-past"' : ""}><td>${d(x.date)}${sub(x)}</td><td>${what(x)}</td><td class="n">${amt(x.amount)}</td><td><button type="submit" class="link-btn" name="del" value="${esc(x.id)}" formnovalidate>삭제</button></td></tr>`).join("");
  const pairs = banks.flatMap((f) => banks.map((t) => (f.key === t.key ? "" : `<option value="${esc(JSON.stringify([f.key, t.key]))}">${esc(f.name)} → ${esc(t.name)}</option>`))).join("");
  const pick = banks.length > 1 ? ` <select name="bank" aria-label="통장 간 이체"><option value="">일반 출금</option>${pairs}</select>` : "";
  return `<form class="own-manual no-print" id="own-manual"><table class="own-loans-t"><caption id="r-manual">예정 출금 직접 입력(장부·인트라넷에 없는 것)</caption><thead><tr><th>날짜</th><th>내용</th><th class="n">금액(원)</th><th></th></tr></thead><tbody><tr class="own-manual-new"><td><input type="date" name="date" aria-label="출금 날짜"></td><td><input name="label" autocomplete="off" placeholder="예: 행사장 계약금" aria-label="내용">${pick}</td><td class="n"><input name="amount" inputmode="numeric" autocomplete="off" placeholder="0" aria-label="금액"></td><td><button type="submit" class="tool-btn" name="add" value="1">입력</button></td></tr>${rows}</tbody></table><span class="sub own-manual-msg">${say("반영한 금액·날짜 그대로 예상 출금에 들어갑니다(이번 금요일 것은 금요일 출금 표에 줄로). 이체 파일에는 들어가지 않으니 은행에서 따로 보내 주세요. 장부에 들어오면 지워 주세요. 통장 간 이체는 금요일 출금 표에 줄로만 보이고, 장부에 같은 이체가 들어오면 빠집니다.")}</span></form>`;
}
export function mountOwn(el: HTMLElement, backend: Backend, today: () => string, onChange: (c: Change) => void = () => {}, checks?: PayoutCheckStore, corpTax: () => CashEvent[] = () => [], accounts: () => HintAccount[] | null = () => null, outlooks: () => import("../calc/outlook").ReportOutlook[] = () => []) {
  let data: OwnData | null = null;
  let fixes: CheckFixes = emptyFixes();
  let fixesLoaded = false;
  const settings = guardedStore(backend);   // 읽기와 최소 보유현금 저장. 차입금·팀 목표·직접 넣은 출금은 고친 칸만 저장한다(saveLoanDue·saveTeamGoals·saveManualOut)
  let all: Captures = {};
  let minCash: number | null = null;
  let loanDue: LoanDue = {};
  let loanState: LoanStates = {};
  let manualOut: ManualOut[] = [];
  let goals: TeamTargets = {};
  // 팀 목표는 보고(장부)의 해 것(연도 넘어갈 때 점검 #24): 1월에 올해 장부가 아직 없으면 작년 목표를 보고 고친다.
  const goalYear = () => data?.model.asOf.slice(0, 4) ?? today().slice(0, 4);
  const goalsNow = () => goals[goalYear()] ?? {};
  let loaded = false;
  const st: ViewState = { added: new Set() };
  let part: OwnPart = "todo";
  // 자금 가정(이 화면에서만 보는 계산): 저장하지 않는다. 다시 그려도 넣은 가정과 펼침은 그대로 둔다.
  let whatIf: WhatIf = NO_WHATIF;
  // 찾기·거르기·정렬 상태(표마다). 다시 그려도(직접 고친 뒤 등) 그대로 둔다.
  const ftStates = new Map<string, FtState>();
  const ft = ftMount(el, ftStates);

  const refOf = () => { const [t, ...r] = location.hash.slice(1).split("/"); return t === "own" ? decodeURIComponent(r.join("/")) : null; };

  // 자금 화면(cashSheet.ts): 현황 확인표와 같은 주간 보고 모델로. 보고가 아직 준비 전이면 이 칸의 모델로 그리고, 준비되면 redrawSheets 가 다시 그린다.
  const cashModel = () => hooks.weekModel?.() ?? { m: data!.model, st };
  const cashNow = (): string => {
    const { m, st: s } = cashModel();
    return renderCash(m, s, { minCash: minCashForm(minCash), loans: loansForm(m.loans ?? []), manual: manualOutForm(manualOut, m.asOf, m.banks, m.plannedTransfers), whatIf: whatIfBlock(m, s, whatIf) });
  };
  const cash = mountSheet(el, "r-o-cash", "cashSpan", cashNow);
  // 손익 화면(plSheet.ts): 월간 보고와 같은 모델로. 월간 모델은 이 부분을 볼 때만 만든다(안 볼 때는 이 칸의 모델로 자리만 두고, 열 때 다시 그린다).
  const plHtml = (month?: ReportModel | null) => renderPl(month ?? data!.model, data!.model, hooks.closing?.() ?? null, hooks.taxSoon?.() ?? null);
  const pl = mountSheet(el, "r-o-sales", "plSpan", () => plHtml(part === "pl" ? hooks.monthModel?.()?.m : null));
  // 프로젝트 화면(projSheet.ts): 이익이 다른 곳은 월간 보고와 같은 모델로. 손익처럼 이 부분을 볼 때만.
  const proj = mountSheet(el, "r-o-proj", "projSpan", () => renderProj((part === "proj" ? hooks.monthModel?.()?.m : null) ?? data!.model, data!.model));
  // 입금 예정·지급 요청(incomeSheet.ts·requestSheet.ts): 자금과 같은 주간 보고 모델로.
  const income = mountSheet(el, "r-o-in", "inSpan", () => renderIncome(cashModel().m));
  const req = mountSheet(el, "r-o-req", "reqSpan", () => { const c = cashModel(); return renderRequests(c.m, c.st); });
  // 거래처(clientSheet.ts): 받을 것이 입금 예정과 같은 줄이 되게 같은 주간 보고 모델로. 내역은 줄을 펼 때 만든다(거래처가 수백 곳).
  const client = mountSheet(el, "r-o-client", "clientSpan", () => renderClients(cashModel().m), (x) => clientBody(cashModel().m, x));
  // 자료 점검(checkSheet.ts): 건별 표는 줄을 펼 때 만든다. 이미 일지 할 일에 넣은 줄은 단추에 그렇게 적는다.
  const check = mountSheet(el, CHECK_SHEET, "checkSpan", () => renderChecks(data!.model), (x) => checkBody(data!.model, x), (xr) => markTodos(xr));
  // 부분마다 표 한 장. 보는 부분만 그린다(2026-12-28 느림 고침: 줄이 수만 개라, 안 보는 표까지 그리면 열 때·저장할 때·메뉴를 옮길 때마다 멈췄다).
  // 나머지는 처음 볼 때, 또는 주소·근거 서랍이 그 안의 줄을 찾을 때 그린다. 값이 바뀌면 upToDate 에서 빼 두고, 다시 볼 때 새로 그린다.
  const sheets: Record<Exclude<OwnPart, "todo">, Sheet> = { cash, in: income, pl, proj, client, req, check };
  const upToDate = new Set<OwnPart>();
  const peeked = new Map<OwnPart, Set<string>>();   // 안 그린 부분에 있는 항목들. 값이 바뀌면 비운다
  const held = new Map<OwnPart, () => void>();   // 통째로 다시 그린 뒤 아직 안 연 부분에 적던 값
  const boxOf = (k: OwnPart) => el.querySelector<HTMLElement>(`.opart[data-opart="${k}"]`);
  /** 그 부분의 표를 지금 값으로. 이미 지금 값이면 아무것도 하지 않는다. */
  function ready(k: OwnPart) {
    if (!data || k === "todo" || upToDate.has(k)) return;
    const box = boxOf(k), s = sheets[k];
    if (!box) return;   // 틀을 아직 안 그렸으면(처음 여는 중) draw 가 그린다
    if (k === part || (k !== "pl" && k !== "proj")) upToDate.add(k);   // 손익·프로젝트는 볼 때 월간 모델로 한 번 더
    if (box.firstElementChild) { s.redraw(); ft.applyAll(box); return; }
    const back = held.get(k) ?? s.hold(undefined, () => {});
    held.delete(k);
    box.innerHTML = s.fresh();
    ft.applyAll(box);
    back();
    markTodos(box);
  }
  /** 그 항목(#own/<항목>)이 든 부분. 항목은 부분 하나에만 있다(views.test.ts). 안 그린 부분은 글로만 찾아보고 그리지 않는다. */
  function partOf(ref: string): OwnPart | null {
    if (!data) return null;
    const p = el.querySelector(`#r-${CSS.escape(ref)}`)?.closest<HTMLElement>(".opart")?.dataset.opart as OwnPart | undefined;
    if (p && (p === "todo" || upToDate.has(p))) return p;
    return (Object.keys(sheets) as (keyof typeof sheets)[]).find((k) => !upToDate.has(k) && (peeked.get(k) ?? peeked.set(k, refsIn(sheets[k].peek())).get(k)!).has(ref)) ?? null;
  }
  /** 주소의 항목으로 간다. 그 항목이 든 부분을 그린 뒤 그 줄로. */
  function goRef(r: string) {
    const p = partOf(r);
    if (p) { part = p; ready(p); }
    if (focusRef(el, r, ft.reveal) && p && p !== "todo") sheets[p].keep();
  }

  /** done = 저장을 끝낸 폼(그 안에 적은 값만 버리고, 다른 칸에 적던 값은 지킨다). */
  function draw(keepScroll = false, done?: Element) {
    if (!data) {
      el.innerHTML = `<section class="block"><h2>자금·손익 계산</h2><p class="meta">분개장을 수집하면 계산합니다.</p></section>`;
      return;
    }
    const y = scrollY, fit = keepFit(el);
    for (const k of Object.keys(sheets) as (keyof typeof sheets)[]) if (k === part || boxOf(k)?.firstElementChild) held.set(k, sheets[k].hold(done, k === part ? fit : () => {}));
    upToDate.clear(); peeked.clear();
    el.innerHTML = renderOwn(data.model, st, part, "", "", "", "", "", "", "");
    // 계산에 빠진 것: 오늘 할 일 제목 줄 옆 작은 단추 → 오른쪽 서랍(시안: 위쪽 상자 없음)
    el.querySelector("article.own")?.insertAdjacentHTML("beforeend", `<template class="proof-t" data-key="missing" data-title="계산에 빠진 것 ${cnt(data.missing.length)}가지"><div class="proof-how">${sayHtml(`아래 자료가 없거나 읽지 못해 숫자 계산에서 빠졌습니다. 자료 수집에서 다시 받으면 채워집니다.`)}</div><ul class="proof-list">${data.missing.map((t) => `<li>${say(t)}</li>`).join("")}</ul></template>`);
    const tm = document.getElementById("today-meta");
    tm?.querySelector(".own-missing-b")?.remove();
    if (data.missing.length) tm?.insertAdjacentHTML("beforeend", ` <button type="button" class="lnk own-missing-b" data-proof="missing">계산에 빠진 것 ${cnt(data.missing.length)}가지</button>`);
    ft.applyAll();   // 할 일 표. 나머지는 ready 가 그 부분만
    if (part === "todo") fit(); else ready(part);
    const r = refOf();
    if (keepScroll) scrollTo(0, y);
    else if (r) goRef(r);
    markTodos(el);
  }

  let usedOutlook = "null";
  /** 지금 자료와 정한 값으로 셀 준비. used = 그때 쓴 올해 전망. */
  const build = (captures: Captures) => ({ used: JSON.stringify(outlooks()), work: job(buildOwnParts(captures, today(), { minCash, targetsByYear: goals, fixes, corpTax: corpTax(), outlooks: outlooks(), loanDue, loanState, accounts: accounts(), manualOut })) });
  /** 센 결과를 쓰는 값으로. 오류면 화면에 적고 false. */
  function take(used: string, end: () => OwnData | null): boolean {
    usedOutlook = used;
    try { data = end(); }
    catch (e) { data = null; el.innerHTML = `<section class="block"><h2>자금·손익 계산</h2><p class="meta">계산하다 멈췄습니다: ${esc(String((e as Error).message ?? e))}</p></section>`; return false; }
    applyChecks();
    return true;
  }
  function rebuild(keep = false, done?: Element) {
    slow.touch();
    const { used, work } = build(all);
    if (take(used, work.now)) draw(keep, done);
  }
  /** 새 자료로: 쉬어 가며 세어 그사이 메뉴를 누를 수 있게 한다. 다 셀 때까지 앞 자료와 앞 결과를 함께 두고, 사이에 저장한 값이 있으면 그 값으로 다시 센다. */
  const slow = refresher<Captures>(async (captures, fresh) => {
    if (!data) el.innerHTML = `<section class="block"><h2>자금·손익 계산</h2><p class="meta">계산하는 중입니다.</p></section>`;
    const { used, work } = build(captures);
    await work.settle();   // 오류는 아래 now 가 다시 던져 화면에 적는다
    if (!fresh()) return;
    all = captures;
    if (!take(used, work.now)) return;
    if (part === "pl" || part === "proj") await hooks.monthReady?.();   // 이 화면은 월간 모델로 그린다
    if (fresh()) draw(false);
  });

  /** 저장된 금요일 출금 체크(지급 화면과 같은 것)를 새로 계산한 모델에 입힌다. 다시 계산해도 뺀 체크가 풀리지 않는다. */
  function applyChecks() {
    if (!data || !checks) return;
    const pd = data.model.fourWeeks.payDate.replace(/-/g, ""), off = checks.off(pd);
    for (const p of data.model.payouts) p.checked = !(p.pick && payoutOff(off, p.pick, p.legacyPick));
    st.added = checks.added(pd);
  }

  async function loadFixes() {
    fixes = readFixes(await backend.get(FIXES_KEY));   // 못 읽으면 오류를 넘긴다(빈 값으로 보이거나 클라우드에 올리지 않게)
    fixesLoaded = true;
  }
  /** 지급 요청을 목록 번호로 저장한 예전 값(직접 정한 것·금요일 출금 체크)을 요청 고유번호(quo_num) 열쇠로 한 번 옮겨 저장한다(calc/payreq.ts, 2026-12-17).
   *  2026년 목록이 아직 없으면 하지 않는다. 못 읽거나 못 저장하면 이번 계산에만 옮긴 값을 쓰고 다음에 다시 한다. */
  let payKeysDone = false;
  async function movePayKeys(captures: Captures) {
    if (payKeysDone) return;
    const rows = yearListRows(captures, "payment").rows, idx = legacyPayIndex(rows), legacyFixes = hasLegacyPayKeys(fixes);
    if (!Object.keys(idx).length) return;
    payKeysDone = true;
    if (legacyFixes && migratePayFixes(fixes, rows).moved) {
      fixes = migratePayFixes(fixes, rows).fixes;
      try { fixes = await updateStored(backend, FIXES_KEY, readFixes, (f) => migratePayFixes(f, rows).fixes); onChange("fixes"); } catch { /* 알림은 updateStored */ }
    }
    if (checks) try { await checks.movePayKeys(idx); } catch { /* 알림은 movePayKeys(못 읽음)·updateStored(못 저장) */ }
  }
  /** 금액 없이 저장된 예전 확인함과 시스템이 새로 끝낸 것에 지금 금액을 한 번 적어 저장한다(calc/fixes.ts stampSeen·stampSettled, 2026-12-25). 보이는 것은 그대로라 다시 계산하지 않는다. */
  async function stampSeenNow() {
    const was = fixes, f = await stampStored(backend, was, data?.seenNow ?? {}, data?.settledNow ?? {});
    if (f !== was) { fixes = f; onChange("fixes"); }
  }
  /** 직접 정한 것을 넣거나(value) 지우고(null) 한 번에 저장한 뒤 다시 계산한다. 원자료·장부 값은 건드리지 않는다. 저장하면 아래 한 줄로 알리고 거기서 바로 되돌린다. */
  async function saveFixes(list: FixSet[]) {
    if (!list.length) return;
    const said = fixSaid(list, (kind, key) => data?.fixOptions.subjects[`${kind === "seen" ? "look" : kind}|${key}`]?.title ?? "");
    let was = fixes;
    if (await writeFixes((f) => { was = f; return list.reduce((g, x) => setFix(g, x.kind, x.key, x.value as never), f); })) toast(said, () => { void writeFixes((f) => takeBack(f, was, list)).then((ok) => { if (ok) toast("되돌렸습니다."); }); });
  }
  async function writeFixes(change: (f: CheckFixes) => CheckFixes): Promise<boolean> {
    try { fixes = await updateStored(backend, FIXES_KEY, readFixes, change); }
    catch { rebuild(true); return false; }   // 못 읽어 저장하지 않음(알림은 updateStored). 화면은 저장된 대로 다시 그린다.
    rebuild(true);
    onChange("fixes");
    await stampSeenNow();   // 방금 고쳐서 새로 끝난 것도 그때 금액을 적는다
    return true;
  }
  const saveFix = <K extends FixKind>(kind: K, key: string, value: CheckFixes[K][string] | null) => saveFixes([{ kind, key, value } as FixSet]);
  /** 확인함 여러 건을 한 번에 저장하고 한 번만 다시 계산한다. */
  const saveSeen = (list: { key: string; sig: string }[]) => { const at = stamp(); return saveFixes(list.map((x) => ({ kind: "seen", key: x.key, value: { at, ...(x.sig ? { sig: x.sig } : {}) } }))); };
  const stamp = () => new Date().toISOString();

  // ── 점검 줄 바로 처리(사용자 2026-12-02): 확인함·보기·할 일로·지금 모으기·파일 올리기. 업무일지·수집·올리기는 main 이 이어 준다. ──
  let hooks: OwnHooks = {};
  /** 이미 업무일지 할 일에 넣은 줄은 「할 일에 있음」으로. */
  function markTodos(root: ParentNode) {
    const have = hooks.todoKeys?.() ?? new Set<string>();
    root.querySelectorAll<HTMLButtonElement>("button[data-todo-key]").forEach((b) => { if (have.has(b.dataset.todoKey ?? "")) { b.disabled = true; b.textContent = TODO_HAVE; } });
  }
  async function toTodo(b: HTMLButtonElement) {
    if (!hooks.todo) return;
    b.disabled = true;
    await hooks.todo(b.dataset.todoKey ?? "", b.dataset.todo ?? "").catch((e) => { b.disabled = false; failed("할 일을 추가하지 못했습니다")(e); });
    if (b.disabled) b.textContent = TODO_HAVE;
    markTodos(el);
  }
  /** [보기]: 그 건의 근거(계산과 근거 전표)를 오른쪽 근거 서랍에서 보고, 그 자리에서 확인함·할 일로(2026-12-08 「근거를 누르면 화면에서」). */
  function openLook(key: string, sig: string, todo: string) {
    if (!data) return;
    const sub = data.fixOptions.subjects[`look|${key}`];
    const table = (t: NonNullable<typeof sub>["table"]) => t?.rows.length ? `${evidenceTable(t.heads, t.rows)}${t.more ? `<p class="meta">앞 ${cnt(t.more)}줄은 생략</p>` : ""}` : `<p class="meta">보일 장부 행이 없습니다.</p>`;
    const secs = sub?.sections ?? (sub?.table ? [{ title: "근거 전표", note: sub.from, table: sub.table }] : []);
    const have = hooks.todoKeys?.().has(key);
    const btns = `<div class="ed-btns look-btns"><button type="button" data-look-act="seen" class="tool-btn primary">확인 완료</button>${todo && hooks.todo ? `<button type="button" data-look-act="todo" class="tool-btn"${have ? " disabled" : ""}>${have ? TODO_HAVE : TODO_LABEL}</button>` : ""}<span class="meta">처리: ${esc(sub?.to ?? "확인함")}. 「직접 정한 것」에서 되돌립니다.</span></div>`;
    const html = sub
      ? `<div class="look-sum"><p class="meta">${say(sub.from)}</p><dl class="proof-dl">${sub.facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${say(v)}</dd>`).join("")}</dl>${btns}</div>${secs.map((x, i) => `<section class="look-sec" data-i="${i}"><h3 class="proof-h">${esc(x.title)}${x.note ? ` <small>${esc(x.note)}</small>` : ""}</h3>${table(x.table)}</section>`).join("")}`
      : `<p class="meta">지금 자료에서 이 건을 찾지 못했습니다.</p>`;
    const body = openProofHtml(sub?.title ? `점검 근거 · ${sub.title}` : "점검 근거", html, [{ title: "계산", start: ".look-sum" }, ...secs.map((x, i) => ({ title: x.title, start: `.look-sec[data-i="${i}"]` }))]);
    body?.querySelectorAll<HTMLButtonElement>("[data-look-act]").forEach((b) => b.addEventListener("click", () => {
      if (b.dataset.lookAct === "seen") { void saveSeen([{ key, sig }]); closeProof(); }
      else if (hooks.todo) { b.disabled = true; void hooks.todo(key, todo).then(() => { b.textContent = TODO_HAVE; markTodos(el); }).catch((e) => { b.disabled = false; failed("할 일을 추가하지 못했습니다")(e); }); }
    }));
  }

  /** 점검 [근거]: 견준 것·숫자·쓴 자료·근거 표·걸린 건을 오른쪽 근거 서랍에서(2026-12-08 「점검건은 전부 근거를 누르면 화면에서」). */
  function openCheckEv(title: string) {
    const c = data?.model.checks.find((x) => x.title === title);
    if (!c) return;
    const v = evidenceHtml(c);
    openProofHtml(v.title, v.html, v.tabs);
  }

  // 고르는 창: 위에 「이 건」(잇는 쪽 원자료), 아래에 「고를 것」(후보와 비교할 근거). 이름으로 대신 골라 주지 않는다(본인이 고른 것만 저장).
  function openFix(kind: FixKind, key: string) {
    // 창은 본문 밖(body)으로 옮겨 연다: 오늘 할 일에서 열 때 점검 칸이 숨어 있어도 보이게(제안 2).
    const dlg = el.querySelector<HTMLDialogElement>("#fix-dialog") ?? document.querySelector<HTMLDialogElement>("body > #fix-dialog");
    if (!dlg || !data) return;
    document.querySelectorAll<HTMLDialogElement>("body > #fix-dialog").forEach((d) => { if (d !== dlg && !d.open) d.remove(); });
    if (dlg.parentElement !== document.body) document.body.append(dlg);
    const opt = data.fixOptions, sub = opt.subjects[`${kind}|${key}`];
    const search = kind === "trades" || kind === "projects";
    // 거래처: 계좌가 일치한 후보(있으면)를 맨 위에, 나머지 거래처는 그 아래(같은 코드는 한 번만).
    const hints = kind === "trades" ? opt.tradeHints?.[key] ?? [] : [];
    const items = kind === "trades" ? [...hints, ...opt.trades.filter((t) => !hints.some((h) => h.v === t.v))] : kind === "projects" ? opt.projects : kind === "planPairs" ? opt.plans[key] ?? [] : kind === "vouchers" ? opt.vouchers[key] ?? [] : [];
    const find = items.map((i) => `${i.label} ${i.sub ?? ""}`);
    const MAX = 30;
    const list = (q: string) => {
      const words = findWords(q), hit = items.filter((_, n) => hasWords(find[n]!, words));
      if (!hit.length) return `<p class="meta">${items.length ? "찾는 것이 없습니다." : "선택할 수 있는 후보가 지금 자료에 없습니다."}</p>`;
      return hit.slice(0, MAX).map((i) => `<label class="fix-opt"><input type="radio" name="pick" value="${esc(i.v)}" required><span><b>${esc(i.label)}</b>${i.sub ? `<span class="sub">${esc(i.sub)}</span>` : ""}</span></label>`).join("")
        + (hit.length > MAX ? `<p class="meta">${sayHtml(`${cnt(hit.length)}건 중 ${cnt(MAX)}건만 보입니다. 이름·코드·적요를 더 넣어 좁히세요.`)}</p>` : "");
    };
    const cell = (v: string | number) => (typeof v === "number" ? `<td class="n">${amt(v)}</td>` : `<td>${esc(v)}</td>`);
    const subject = sub ? `<section class="fix-side"><h3>이 건 <span class="meta">${esc(sub.from)}</span></h3><dl class="fix-facts">${sub.facts.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${say(v)}</dd></div>`).join("")}</dl>${
      sub.table?.rows.length ? `<div class="fix-table"><table><thead><tr>${sub.table.heads.map(evidenceHead).join("")}</tr></thead><tbody>${sub.table.rows.map((r) => `<tr>${r.map(cell).join("")}</tr>`).join("")}</tbody></table></div>${sub.table.more ? `<p class="meta">외 ${cnt(sub.table.more)}건</p>` : ""}` : ""
    }</section>` : "";
    const target = `<h3>${kind === "seen" ? "누르면" : kind === "payDates" ? "반영할 것" : kind === "amounts" ? "선택할 금액" : kind === "oldPays" ? "답할 것" : "선택할 것"} <span class="meta">${esc(sub?.to ?? "")}</span></h3>`;
    const body = kind === "seen" ? `<p class="meta">${sayHtml(`장부와 원자료는 바뀌지 않습니다. 이 건만 점검에서 내려가고 「직접 정한 것」에서 되돌릴 수 있습니다.`)}</p>`
      : kind === "amounts" ? `<div class="ed-field"><label for="fix-side">맞다고 보는 금액</label><select id="fix-side" name="side" required><option value="ledger">장부 금액 ${wonT(data.fixOptions.amounts?.[key]?.ledger ?? 0)}</option><option value="request">요청서 금액 ${wonT(data.fixOptions.amounts?.[key]?.request ?? 0)}</option></select></div><p class="meta">${sayHtml(`장부와 요청서는 바뀌지 않습니다. 이 건만 점검에서 내려가고 「직접 정한 것」에서 되돌릴 수 있습니다. 두 금액이 바뀌면 다시 나옵니다.`)}</p>`
      : kind === "oldPays" ? `<div class="ed-field"><label for="fix-old">이 금액은</label><select id="fix-old" name="old" required><option value="">선택하세요</option>${Object.entries(OLD_PAY_ANSWERS).map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join("")}</select></div><p class="meta">${sayHtml(`「${OLD_PAY_ANSWERS.pay}」이면 다음 지급 예상에 다시 넣습니다. 「${OLD_PAY_ANSWERS.not}」이면 빼 둔 채 다시 묻지 않습니다. 장부는 바뀌지 않고, 「직접 정한 것」에서 되돌릴 수 있습니다. 금액이 바뀌면 다시 묻습니다.`)}</p>`
      : kind === "payDates" ? `<div class="ed-field"><label for="fix-date">지급요청일</label><input id="fix-date" name="date" type="date" required></div>`
      : `${search ? `<div class="ed-field"><label for="fix-q">검색</label><input id="fix-q" type="search" autocomplete="off" placeholder="이름·코드·적요"></div>` : ""}<div class="fix-list" id="fix-list">${list("")}</div>`;
    dlg.innerHTML = `<form method="dialog" class="ed-form"><h2>${FIX_NAMES[kind].name}</h2>${subject}<div class="fix-arrow" aria-hidden="true">↓ 잇는 방향</div><section class="fix-side">${target}${body}</section><div class="ed-btns"><button type="submit" value="ok" class="tool-btn primary">${kind === "seen" ? "확인함으로 표시" : kind === "amounts" ? "이 금액으로 확인함" : "저장"}</button><button type="submit" value="cancel" class="tool-btn" formnovalidate>닫기</button></div></form>`;
    dlg.querySelector<HTMLInputElement>("#fix-q")?.addEventListener("input", (e) => { dlg.querySelector("#fix-list")!.innerHTML = list((e.target as HTMLInputElement).value); });
    dlg.onclose = () => {
      if (dlg.returnValue !== "ok") return;
      const fd = new FormData(dlg.querySelector("form")!);
      const pick = String(fd.get("pick") ?? ""), at = stamp();
      if (kind === "seen") { void saveFix("seen", key, { at, ...(sub?.sig ? { sig: sub.sig } : {}) }); return; }
      if (kind === "amounts") { const a = data?.fixOptions.amounts?.[key], side = String(fd.get("side") ?? ""); if (a && (side === "ledger" || side === "request")) void saveFix("amounts", key, { side, request: a.request, ledger: a.ledger, at }); return; }
      if (kind === "oldPays") { const answer = String(fd.get("old") ?? ""); if (sub?.sig && (answer === "pay" || answer === "not")) void saveFix("oldPays", key, { answer, sig: sub.sig, at }); return; }
      if (kind === "payDates") { const d = String(fd.get("date") ?? "").replace(/-/g, ""); if (/^\d{8}$/.test(d)) void saveFix("payDates", key, { date: d, at }); return; }
      if (!pick) return;
      if (kind === "trades") void saveFix("trades", key, { code: pick, name: items.find((t) => t.v === pick)?.name ?? "", at });
      else if (kind === "projects") void saveFix("projects", key, { proNum: pick, at });
      else if (kind === "planPairs") void saveFix("planPairs", key, { key: pick, at });
      else void saveFix("vouchers", key, { key: pick, at });
    };
    dlg.returnValue = "";
    dlg.showModal();
    dlg.scrollTop = 0;
  }

  el.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>(".ev-btn");
    if (b) { toggleEvidence(el, b.dataset.ev!); return; }
    const t = e.target as HTMLElement;
    const pickAll = t.closest<HTMLInputElement>("input.seen-pick-all");
    if (pickAll) { const box = pickAll.closest("tr.xr") ?? el; box.querySelectorAll<HTMLInputElement>("input.seen-pick").forEach((x) => { x.checked = pickAll.checked; }); syncPicks(box); return; }
    const pick = t.closest<HTMLInputElement>("input.seen-pick");
    if (pick) { syncPicks(pick.closest("tr.xr") ?? el); return; }
    // 점검의 처리 단추: 줄의 처리 칸 · 펼친 건별 표 · 「직접 정한 것」(checkSheet.ts)
    const fb = t.closest<HTMLButtonElement>(`#${CHECK_SHEET} button:is([data-fix], [data-undo], [data-seen], [data-seen-many], [data-look], [data-todo], [data-collect])`);
    if (fb && fb.dataset.seenMany !== undefined) {
      const box = fb.closest("tr.xr") ?? el;
      void saveSeen(Array.from(box.querySelectorAll<HTMLInputElement>("input.seen-pick:checked")).map((x) => ({ key: x.dataset.seen ?? "", sig: x.dataset.sig ?? "" })).filter((x) => x.key));
      return;
    }
    if (fb && fb.dataset.seen) { void saveSeen([{ key: fb.dataset.seen, sig: fb.dataset.sig ?? "" }]); return; }
    const evb = t.closest<HTMLButtonElement>("button[data-chk-ev]");
    if (evb) { openCheckEv(evb.dataset.chkEv ?? ""); return; }
    if (fb && fb.dataset.look) { openLook(fb.dataset.look, fb.dataset.sig ?? "", fb.dataset.todo ?? ""); return; }
    if (fb && fb.dataset.todo !== undefined) { void toTodo(fb); return; }
    if (fb && fb.dataset.collect) { hooks.collect?.(); return; }
    if (fb) {
      const key = fb.dataset.key ?? "";
      if (fb.dataset.undo) void saveFix(fb.dataset.undo as FixKind, key, null);
      else if (fb.dataset.fix) openFix(fb.dataset.fix as FixKind, key);
      return;
    }
    const seg = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-opart]");
    if (seg && (OWN_PARTS as readonly (readonly string[])[]).some(([k]) => k === seg.dataset.opart)) {
      part = seg.dataset.opart as OwnPart;
      ready(part);
      showPart(el, part);
    }
  });
  // 자금 가정: 넣는 대로 결과만 바꾼다(전체를 다시 그리지 않아 넣던 칸이 그대로 있다).
  const showWhatIf = (w: WhatIf) => {
    if (!data) return;
    whatIf = w;
    const out = el.querySelector("#whatif-out");
    if (out) { const c = cashModel(); out.innerHTML = whatIfResult(c.m, c.st, whatIf); }
    el.querySelector<HTMLButtonElement>('#whatif button[type="reset"]')!.disabled = isNoWhatIf(w);
  };
  el.addEventListener("input", (e) => {
    const f = (e.target as HTMLElement).closest<HTMLFormElement>("form#whatif");
    if (!f || !data) return;
    el.querySelector<HTMLElement>("#whatif-out")?.style.removeProperty("min-height");
    const fd = new FormData(f);
    showWhatIf(readWhatIf((n) => (fd.has(n) ? String(fd.get(n)) : null), data.model));
  });
  el.addEventListener("reset", (e) => {
    const f = (e.target as HTMLElement).closest<HTMLFormElement>("form#whatif");
    if (!f) return;
    // 넣었던 값이 칸의 처음 값으로 남아 있을 수 있어 직접 비운다.
    e.preventDefault();
    f.querySelectorAll<HTMLInputElement>("input").forEach((i) => { i.value = i.type === "date" ? i.min : ""; });
    // 결과 표가 없어져 화면이 짧아지면 보던 자리가 옮겨 간다. 다시 적을 때까지 그 높이를 둔다. 꺼진 단추에 있던 초점은 첫 칸으로(2026-12-29).
    const out = el.querySelector<HTMLElement>("#whatif-out");
    if (out) out.style.minHeight = `${out.offsetHeight}px`;
    showWhatIf(NO_WHATIF);
    f.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true });
  });
  el.addEventListener("change", (e) => {
    const t = e.target as HTMLInputElement;
    if (t.dataset.upload) {
      const files = Array.from(t.files ?? []);
      if (!files.length || !hooks.upload) return;
      const lab = t.closest("label"); if (lab) lab.firstChild!.textContent = "읽는 중…";
      void hooks.upload(files).then((lines) => { if (lab) lab.firstChild!.textContent = "파일 업로드"; t.value = ""; if (lines.length) lab?.setAttribute("title", lines.join("\n")); });
      return;
    }
    const pay = t.dataset.pay, req = t.dataset.req;
    const pd = data?.model.fourWeeks.payDate.replace(/-/g, "") ?? "";
    if (pay && data) {
      const p = data.model.payouts.find((x) => x.id === pay); if (!p) return;
      p.checked = t.checked;
      // 저장하지 못하면(읽기 실패) 체크를 되돌린다(저장된 것처럼 보이지 않게).
      const group = p.legacyPick ? { legacy: p.legacyPick, keys: p.legacyKeys ?? [p.pick!] } : undefined;
      if (p.pick && checks) void checks.set(pd, "off", p.pick, t.checked, group).then(() => onChange("payouts"), () => { p.checked = !t.checked; t.checked = !t.checked; draw(true); });
    } else if (req) {
      if (t.checked) st.added.add(req); else st.added.delete(req);
      if (checks && pd) void checks.set(pd, "add", req, t.checked).then(() => onChange("payouts"), () => { if (t.checked) st.added.delete(req); else st.added.add(req); t.checked = !t.checked; draw(true); });
    } else return;
    draw(true);
  });
  el.addEventListener("submit", async (e) => {
    const f = (e.target as HTMLElement).closest("form");
    if (f?.id === "whatif") { e.preventDefault(); return; }
    if (f?.id === "own-targets") {
      e.preventDefault();
      const y = f.dataset.year || goalYear(), edits: CellEdits<number> = {};   // 칸 제목에 보인 해(projSheet.ts teamGoalForm)
      let badRate = false, badAmt = false;
      f.querySelectorAll<HTMLInputElement>("input[name]").forEach((i) => {
        // 수익률(%)은 소수점까지, 0 이상 100 미만(calc/targets.ts 한 곳). 범위 밖이면 저장하지 않고 알린다. 매출 목표(원)는 숫자만, 0보다 클 때.
        const put = (v: number | null) => { if (isEdited(i)) edits[i.name] = v; };   // 고친 칸만 저장한다
        if (isBlank(i.value)) { put(null); return; }
        if (i.name.endsWith(":rate")) { const r = parseLooseAmount(i.value, ["%"]); if (r !== null && isGoalRate(r)) put(r); else badRate = true; return; }
        const d = parseLooseAmount(i.value); if (d === null || d < 0) badAmt = true; else put(d > 0 ? d : null);
      });
      const msg = f.querySelector<HTMLElement>(".own-targets-msg");
      if (badRate) { msg?.replaceChildren("수익률은 0 이상 100 미만으로 넣어 주세요. 저장하지 않았습니다."); return; }
      if (badAmt) { msg?.replaceChildren("매출 목표는 1,000 꼴 원 단위 숫자로 넣어 주세요. 저장하지 않았습니다."); return; }
      msg?.replaceChildren();
      try { goals = await saveTeamGoals(backend, y, edits); } catch { return; }   // 저장하지 못함(알림은 updateStored). 적던 값은 그대로 둔다.
      rebuild(false, f);
      onChange("settings");
      return;
    }
    if (f?.id === "own-manual") {
      e.preventDefault();
      const by = (e as SubmitEvent).submitter as HTMLButtonElement | null;
      let change: Parameters<typeof saveManualOut>[1];
      if (by?.name === "del") change = { del: by.value };
      else {
        const fd = new FormData(f), date = String(fd.get("date") ?? "").replace(/-/g, ""), amount = parseLooseAmount(String(fd.get("amount") ?? "")) ?? NaN;
        // 통장 간 이체: 고른 보낸·받는 통장(통장 열쇠: 다시 계산해 목록 차례가 바뀌어도 고른 통장 그대로). 내용을 비우면 「통장 간 이체」.
        const [fk, tk] = JSON.parse(String(fd.get("bank") || "[]")) as string[], bank = (k?: string) => data?.model.banks.find((b) => b.key === k);
        const from = bank(fk), to = bank(tk);
        const label = String(fd.get("label") ?? "").trim() || (from && to ? TRANSFER_LABEL : "");
        if (!/^\d{8}$/.test(date) || !label || !(amount > 0)) { f.querySelector<HTMLElement>(".own-manual-msg")?.replaceChildren("날짜·내용·금액을 모두 입력해 주세요."); return; }
        change = { add: { id: `m${Date.now().toString(36)}`, date, label, amount, ...(from && to ? { from, to } : {}) } };
      }
      try { manualOut = await saveManualOut(backend, change); } catch { return; }   // 저장하지 못함(알림은 updateStored). 적던 값은 그대로 둔다.
      rebuild(true, "add" in change ? f : undefined);   // 지울 때는 적던 새 줄을 지킨다
      onChange("settings");
      return;
    }
    if (f?.id === "own-loans") {
      e.preventDefault();
      // 고친 칸만 저장한다: 화면을 연 뒤 다른 곳에서 넣은 차입처의 만기를 지우지 않게.
      const due: CellEdits<string> = {}, state: CellEdits<LoanState> = {};
      f.querySelectorAll<HTMLInputElement>("input[name^='due:']").forEach((i) => { const k = i.name.slice(4), d = i.value.replace(/-/g, ""); if (k && isEdited(i)) due[k] = /^\d{8}$/.test(d) ? d : null; });
      f.querySelectorAll<HTMLSelectElement>("select[name^='st:']").forEach((i) => { const k = i.name.slice(3); if (k && isEdited(i)) state[k] = i.value === "예정" || i.value === "상환" ? i.value : null; });
      // 날짜 없이는 저장되지 않는다(saveLoanDue): 고른 「만기 상환 예정」·「연장 예정」이 말없이 사라지지 않게 알린다.
      const undated = Array.from(f.querySelectorAll<HTMLSelectElement>("select[name^='st:']")).map((s) => ({ s, i: s.closest("tr")!.querySelector<HTMLInputElement>("input[name^='due:']")! })).find((x) => x.s.value !== "완료" && !x.i.value);
      if (undated) {
        refuseInput(undated.i, undated.s.value === "상환" ? "만기 상환 예정이면 상환일을 넣어 주세요." : "연장 예정이면 예상하는 새 만기일을 넣어 주세요.");
        undated.s.addEventListener("change", () => undated.i.setCustomValidity(""), { once: true });   // 날짜 대신 연장으로 되돌려도 저장된다
        return;
      }
      try { ({ due: loanDue, state: loanState } = await saveLoanDue(backend, due, state)); } catch { return; }   // 저장하지 못함(알림은 updateStored). 적던 값은 그대로 둔다.
      rebuild(true, f);
      onChange("settings");
      return;
    }
    if (f?.id !== "own-set") return;
    e.preventDefault();
    const raw = String(new FormData(f).get("minCash") ?? ""), v = parseLooseAmount(raw);
    if (!isBlank(raw) && (v === null || v < 0)) {
      refuseInput(f.querySelector<HTMLInputElement>("[name=minCash]"), "최소 보유현금은 1,000 꼴 원 단위 숫자로 넣어 주세요.");
      return;
    }
    minCash = v;
    await settings.set(MIN_CASH, minCash, "최소 보유현금을 저장하지 못했습니다");
    rebuild(false, f);
    onChange("settings");
  });

  return {
    /** 대표 보고가 같은 숫자·같은 체크(금요일 출금)를 쓰게 지금 상태를 넘긴다. */
    state: () => ({ data, st, checks: checks?.get(), captures: all, minCash, targets: goalsNow(), goals, fixes, corpTax: corpTax(), outlooks: outlooks(), loanDue, loanState, manualOut }),
    fixes: () => fixes,
    /** 인쇄 창(printpick.ts)이 읽는 월별 손익 표. 보는 중이면 화면의 표, 아니면 같은 월간 모델로 그린 것(화면 밖). */
    plSheet(): HTMLElement | null {
      if (!data) return null;
      if (part === "pl") return el.querySelector<HTMLElement>("#r-o-sales");
      const t = document.createElement("div");
      t.innerHTML = plHtml(hooks.monthModel?.()?.m);
      return t.querySelector<HTMLElement>("#r-o-sales");
    },
    /** 오늘 할 일의 [잇기]·[짝 고르기] 등: 점검 화면과 같은 고르기 창을 바로 연다(제안 2). */
    openFix(kind: FixKind, key: string) { openFix(kind, key); },
    /** 점검 줄 처리에 쓰는 바깥 기능(업무일지 할 일·자료 수집·파일 올리기). */
    setHooks(h: OwnHooks) { hooks = h; markTodos(el); },
    /** 오늘 할 일 등 바깥에서 [확인함]·[보기]를 누를 때. */
    seen(key: string, sig: string) { void saveSeen([{ key, sig }]); },
    /** 계산서 답(더 끊을 것·이 금액으로 끝났음). sig = 답할 때의 견적·장부 매출. */
    answerInvoice(code: string, answer: "more" | "done", sig: string) { void saveFix("invoices", code, { answer, sig, at: stamp() }); },
    look(key: string, sig: string, todo: string) { openLook(key, sig, todo); },
    /** 대표 보고·결산이 바뀐 뒤: 그 모델을 쓰는 표만 다시(점검은 이 칸의 모델로만 그린다). 안 보는 것은 볼 때. */
    redrawSheets() { peeked.clear(); for (const k of ["cash", "in", "req", "client", "pl", "proj"] as const) upToDate.delete(k); ready(part); },
    /** 그 항목이 든 부분(사이트 틀이 어느 메뉴인지 정할 때). */
    partOf,
    /** 근거 서랍이 그 항목의 줄을 읽기 전에: 아직 안 그렸으면 그린다. */
    readyRef(ref: string) { const p = partOf(ref); if (p) ready(p); },
    async addTodo(key: string, title: string) { await hooks.todo?.(key, title).catch(failed("할 일을 추가하지 못했습니다")); markTodos(el); },
    /** 사이트 틀(shell.ts)이 메뉴마다 한 부분만 보이게 할 때. */
    setPart(p: OwnPart) { part = p; ready(p); showPart(el, p); },
    /** 주소가 #own/<항목> 이면 그 줄로. 화면이 보인 뒤에 불러야 한다(숨은 채로는 쪽을 못 재고 그 줄로 못 구른다). */
    toRef() { const r = refOf(); if (r && data) goRef(r); },
    /** 점검 한 줄의 근거 서랍 내용(proof.ts). */
    checkProof: (ref: string) => (data ? checkProof(data.model, ref) : null),
    loadFixes,
    /** 백업에서 최소 보유현금·팀 목표를 되살린 뒤: 다음 show 때 다시 읽는다. */
    reloadSettings() { loaded = false; },
    /** 팀 목표를 바꾸면 결산이 올해 전망을 다시 세는데, 이 칸은 그 전에 다시 계산했다: 지금 전망과 다르면 true. */
    outlookStale() { return JSON.stringify(outlooks()) !== usedOutlook; },
    /** 자료는 그대로, 결산이 다시 센 올해 전망으로 다시. */
    async refresh() { await slow.again(); await stampSeenNow(); },
    /** 백업·클라우드에서 되살릴 때. */
    // 저장하지 못하면 실패를 넘긴다: 복원이 거기서 멈추고, 저장 안 된 값을 되살렸다고 알리지 않게.
    async restoreFixes(v: unknown) { const next = readFixes(v); await backend.set(FIXES_KEY, next); fixes = next; fixesLoaded = true; payKeysDone = false; if (loaded) rebuild(); },
    async show(captures: Captures) {
      if (!loaded) {
        // 못 읽은 값은 알리고(guardedStore), 최소 보유현금은 다시 읽힐 때까지 저장하지 않는다. 나머지는 저장할 때 다시 읽어 고친 칸만 넣는다.
        const v = await settings.get(MIN_CASH, "최소 보유현금"); minCash = typeof v === "number" ? v : null;
        loanDue = readLoanDue(await settings.get(LOAN_DUE_KEY, "차입금 만기"));
        loanState = readLoanState(await settings.get(LOAN_STATE_KEY, "차입금 상환 상태"));
        manualOut = readManualOut(await settings.get(MANUAL_OUT_KEY, "직접 넣은 출금"));
        goals = readTeamTargets(await settings.get(TEAM_TARGETS, "팀 목표"));
        loaded = [MIN_CASH, LOAN_DUE_KEY, LOAN_STATE_KEY, MANUAL_OUT_KEY, TEAM_TARGETS].every(settings.ok);   // 하나라도 못 읽었으면 다음에 다시 읽는다
      }
      if (!fixesLoaded) await loadFixes();
      await movePayKeys(captures);
      await slow.show(captures);
      await stampSeenNow();
    },
  };
}
