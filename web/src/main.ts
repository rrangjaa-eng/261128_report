// 확장에서 모은 자료를 이 브라우저에서 받아 요약해 보인다. 계산은 브라우저에서 하고, 자료 사본은 본인 버킷에 둔다(cloud.ts).
import { say, sayHtml } from "./calc/how";
import { CHECK_STATE } from "./checkState";
import { seoulHm, seoulWhen, seoulYmd, seoulIso, toIso } from "./calc/util";
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css"; // 사이트 글꼴 하나(Pretendard)를 함께 실어 어느 PC에서나 같게 보이게
import { profile, receivedAt, type Capture } from "./profile";
import { watchFit, resetFit, fitPage } from "./fit";
import { toast } from "./toast";
import { agoKo } from "./ago";
import { isOldData, lateText } from "./collectPlan";
import { labelOf, mountShell, PAGES, type FindItem } from "./shell";
import { ALL_IDS, layScreen, openPrintPick } from "./printpick";
import { readList, readScreen } from "./readTable";
import { sheetXlsx } from "./sheetXlsx";
import { downloadFile, XLSX_TYPE } from "./download";
import { renderRun, homeFigures, statusHtml, STATUS, stopNote, type RunStatus, type Status } from "./view";
import { inputsFromCaptures } from "./calc/fromCaptures";
import { makeStore, indexedDbBackend, mergeCaptures, readNoted, guardedStore, withParts, UPLOADS, type Captures } from "./localstore";
import { journalRowsByYear, yearView } from "./calc/yearview";
import { VIEW_ONLY, mountDrop, mountUploadPage, uploadFiles, type UploadPage } from "./upload/ui";
import { mountDocsPage } from "./docs/ui";
import { taxForReport } from "./closing/schedule";
import { makeClosing } from "./closing/ui";
import { closingForecast } from "./report/derive";
import { mountOwn } from "./report/ownPage";
import { mountReport, reportNav, type NeedOf } from "./report/reportPage";
import { mountTransfer } from "./transfer/ui";
import { makeAccountStore, type AccountStore } from "./transfer/accountStore";
import { makeClaims } from "./transfer/claims";
import { live } from "./transfer/book";
import { makeLiveSync } from "./liveSync";
import { announcing } from "./otherTabs";
import { journalWithExcel } from "./calc/excelJournal";
import { askServer, whyFailed } from "./askServer";
import { keepTrying } from "./keepTrying";
import { isNewer, myBuild } from "./newBuild";
import { saveToCloud, cloudLine, loadCloudView, viewBackend, viewValues } from "./cloud";
import { makeCloudFresh } from "./cloudFresh";
import { mountWorklog } from "./worklog/ui";
import { trackedBackend } from "./backup/savedAt";
import { fetchSaved, fetchSavedState, makeCloudBase, mergeSaved, mergedAny, type MergeResult, type SavedValues } from "./backup/saved";
import { applyPicked, compareSaved, joinPayKeys } from "./backup/compare";
import { yearListRows } from "./calc/yearLists";
import { costLeafNames, costPair } from "./costs/table";
import { EDITS_KEY, editPair } from "./report/edits";
import { moreTable } from "./secTabs";
import { ftMount } from "./report/filterTable";
import { mountSheet } from "./report/sheet";
import { renderData } from "./dataSheet";
import { afterRun, baselineOf, COLLECT_BEFORE, idleRun, readBaseline, sameParts, wasCut, type Baseline } from "./collectRun";
import { lead, needCount, payInfo, renderCheck, srcText } from "./report/readiness";
import { projectFindItems } from "./findProjects";
import { tradeFindItems } from "./findTrades";
import { figureFindItems } from "./findFigures";
import { screenItems } from "./findScreens";
import { projection, unreadNote } from "./report/docs";
import { mountTodo } from "./todoSheet";
import { judgeHome } from "./homeJudge";
import { mountProof, openProofHtml } from "./proof";
import { shownYear, defaultPeriod, mountCosts } from "./costs/ui";
import { costLines } from "./costs/table";
import { flagCount } from "./watch/sheet";
import { mountWatch } from "./watch/ui";
import { writeNotesKind } from "./watch/notesForm";
import { buildWatch, readWatchNotes, WATCH_NOTES } from "./calc/watch";
import { mountPlanChanges } from "./planchg/ui";
import { planLogSource } from "./planchg/log";
import { factsFrom } from "./worklog/facts";
import { getLedger, ledgerEditsOf, ledgerFrom, nonOpOfBooks, setLedger } from "./worklog/ledger";
import { type RawRow } from "./calc/journal";
import { setListTimes } from "./worklog/dayoff";
import { payReviewsFrom, recordPayApprovals, setPayReviews } from "./worklog/payreview";
import { projReviewsFrom, recordProjReviews, setProjReviews } from "./worklog/projreview";
import { addEvents, collectEvent, transferEvent } from "./worklog/events";
import { addLedgerEdit, newId, redoEvent, undoEvent, type SiteEvent } from "./worklog/model";
import { checkArea } from "./worklog/area";
import { splitNextKey } from "./worklog/todos";
import { makeRecalc, type Change } from "./recalc";
import { failed, setFailSink } from "./failNote";
import { makePayoutChecks } from "./payouts/checks";
import { goodCaptures } from "./backup/format";
import { readBackupSnapshot } from "./backup/snapshot";
import { restoreSettings } from "./backup/settings";
import type { ClosingModel } from "./closing/build";
import type { Summary } from "./profile";
import { EXPECTED_EXT_VERSION, EXT_ZIP_URL, FILL_EXT_VERSION, extZipName, isOlder } from "./extversion";
import { collectDiff, renderCollectDiff, type Diff } from "./collectdiff";
import { FIXES_KEY, FIX_NAMES, type FixKind } from "./calc/fixes";
import { PARTS as CLOSING_PARTS } from "./closing/view";
import { placesIn } from "./closing/sheet";
import { valueText } from "./closing/values";
import { chkRef, dayLong, dowOf } from "./report/format";
import { mountEllipsisTitle } from "./ellipsisTitle";
import { checkBadge, knownFails, newFails } from "./report/checkActs";
import { cnt, wonT } from "./calc/money";
setFailSink((m) => toast(m));   // 저장·읽기·다시 계산 실패를 화면 아래 한 줄로(failNote.ts)
mountEllipsisTitle();

// 읽기 전용 보기(확장이 없는 기기)에서는 값을 메모리에만 쓴다(cloud.ts viewBackend).
// 이 브라우저에 쓴 값은 같은 브라우저의 다른 탭에 알리고, 다른 탭이 알린 것은 모아 두었다가 start() 의 tabs 가 다시 읽는다(otherTabs.ts).
const tabLine = new BroadcastChannel("report-261128-saved");
const fromTabs = { rev: 0, keys: new Set<string>() };
tabLine.onmessage = (e: MessageEvent<string[]>) => { fromTabs.rev++; for (const k of e.data) fromTabs.keys.add(k); };
const disk = announcing(indexedDbBackend(), (keys) => tabLine.postMessage(keys));
// 직접 정한 값이 바뀔 때마다 칸별 바뀐 시각을 적고, 저장이 끝나면 본인 클라우드에 다시 올린다(화면마다 따로 부르지 않는다, backup/savedAt.ts).
// 읽기 전용 보기(확장 없는 기기)에서 본인이 값을 바꾸면 남지 않는다고 바로 알린다(저절로 적는 기록은 누른 뒤가 아니라서 빠진다).
const backend = viewBackend(trackedBackend(disk, undefined, () => saveCloudAgain()), () => {
  if (navigator.userActivation?.isActive) setTimeout(() => toast("이 기기에서는 저장되지 않습니다. 수집 확장이 있는 PC에서 바꾸세요."), 400);   // 화면마다 띄우는 「저장했습니다」보다 뒤에
});
const store = makeStore(backend);
// 결산 답을 바꾸면 현황 「법인세 더 낼 돈」도 같이 바뀐다.
// 금요일 출금 체크: 본인 확인표·대표 보고·지급(대량이체)이 같은 체크를 쓴다(payouts/checks.ts).
const payChecks = makePayoutChecks(backend);
let closingModel: ClosingModel | null = null;
let lastCost: ReturnType<typeof costLines> | null = null;   // 비용표 단계가 정리한 장부 줄(경영 살핌이 이어 씀)
let logOk = false;   // 예상 기록을 남겨도 되는지: 확장·올린 자료를 모두 읽고 클라우드 최신본까지 확인했을 때만(보고 예상 기록·결산 연말 어림)
const closing = makeClosing(document.getElementById("closing")!, backend, (m) => ask(m), (m) => { closingModel = m; void recalc("closing"); }, () => logOk, async () => { const w = await worklog.settleWho(); if (!w.known) toast("업무일지를 읽지 못해 수신 이름과 결재란 직함이 적어 둔 것과 다를 수 있습니다."); return w.paper; });   // 배당 판단의 수신 이름
// 본인 확인표에서 값(직접 정한 것·최소 보유현금·팀 목표·금요일 출금 체크)이 바뀌면 그 값을 쓰는 모든 화면을 다시 계산한다(본인 확인표는 이미 다시 계산함).
// 법인세 납부 일정(아직 안 낸 것)은 결산 칸의 연말 어림에서 받아 자금 예상 출금에 넣는다. 결산이 본인 확인표보다 먼저 다시 계산된다(recalc 순서).
// 본인 확인표가 스스로 다시 계산한 뒤에도 6개월 자금 전망(가장 낮은 달말 잔액)을 결산 칸에 넘긴다.
// 거래처 계좌(/api/accounts): 지급 화면이 읽고 고친다. 읽거나 저장할 때마다 본인 확인표(거래처 잇기 후보 「계좌 일치」)를 다시 계산한다.
// 아직 못 읽었으면(null) 후보 없이 예전과 같다. 계좌 원문은 메모리에만(accountStore.ts).
const accBase = makeAccountStore(undefined, () => backend.isView());
let accRead = false;
const accStore: AccountStore = {
  current: () => accBase.current(),
  async load() { const f = await accBase.load(); accRead = true; void recalc("accounts"); return f; },
  async save(change) { const r = await accBase.save(change); accRead = true; void recalc("accounts"); return r; },
};
const own = mountOwn(document.getElementById("own")!, backend, () => todaySeoul(), (change: Change) => {
  // 팀 목표가 바뀌면 결산이 올해 전망(목표 합)을 다시 세므로, 이 칸이 먼저 쓴 옛 전망이면 한 번 더 그린다(대표 연간·팀장 보고가 옛 목표로 남지 않게).
  void recalc(change, ["본인 확인표"]).then(async () => { if (own.outlookStale()) { await own.refresh().catch(failed("현황을 다시 계산하지 못했습니다")); await reportPage.show().catch(failed("대표 보고를 다시 그리지 못했습니다")); reportsChanged(); drawToday(); } return pushForecast(); });
  }, payChecks,
  () => taxForReport(closingModel?.schedule ?? []), () => (accRead ? live(accStore.current()) : null), () => closingModel?.outlooks ?? []);   // 결산 화면이 어느 해를 보여도 대표 보고는 보고하는 해의 전망
// 업무일지(#log): 서버(본인 버킷)에 저장. 현황 맨 위에 기한 지난 할 일 한 줄.
const logDrawer = document.getElementById("log-drawer")!, logScrim = document.getElementById("log-scrim")!;
// 자금계획 줄 기록: 자금계획 변동과 업무일지(자금계획 등록)가 함께 쓴다.
const planLogs = planLogSource();
const worklog = mountWorklog(document.getElementById("worklog")!, backend, {
  planLog: planLogs,
  onChange: () => { const n = worklog.todayCount(); shell.badge("log", n ? `오늘 ${n}` : ""); drawToday(); void recalc("worklog"); },   // 경영 살핌 운영 효율 마가 업무일지를 셈
  onWho: () => reportPage.whoChanged(),   // 대표 보고의 작성·수신 이름
  // 일지 적기 서랍: 어느 화면에서든 열고, 저장하면 닫고 한 줄 알림(지금 화면을 떠나지 않음)
  drawer: { body: document.getElementById("log-drawer-body")!,
    show: (on) => { logDrawer.classList.toggle("open", on); logDrawer.setAttribute("aria-hidden", String(!on)); logScrim.hidden = !on; },
    saved: (msg) => toast(msg) },
  // 관련 프로젝트(선택): 장부·인트라넷으로 이은 프로젝트 목록(팀장 승인 전 것도, 사용자 2026-12-04), 최근 번호 먼저. 거래처·팀으로도 찾는다.
  projects: () => { const m = own.state().data?.model, team = new Map((m?.teams ?? []).map((t) => [t.id, t.name]));
    return [...(m?.projects ?? [])].sort((a, b) => (a.id < b.id ? 1 : -1)).map((x) => ({ id: x.id, name: x.name, client: x.client, team: team.get(x.teamId) ?? "" })); },
});
document.getElementById("log-close")!.addEventListener("click", () => worklog.closeDrawer());
// 숫자 근거 서랍: 자금 현황·손익·프로젝트의 [전표 n줄]을 누르면 오른쪽에(표를 떠나지 않음)
mountProof(document.getElementById("proof-drawer")!, [document.getElementById("page-money")!, document.getElementById("page-results")!], own.checkProof, own.readyRef);
// 오늘 할 일: 본인 확인표 「확인할 것」 + 업무일지 할 일 + 결산·세금(세법 기준·30일 안 납부) + 이번 금요일 이체 파일
const today = mountTodo(document.getElementById("today-list")!, {
  finish: (id, how) => (how === "part" ? worklog.partTodo(id) : how === "cont" ? (({ entryId, idx }) => worklog.continueFrom(entryId, idx))(splitNextKey(id)) : worklog.finishTodo(id)),
  fix: (kk) => { const [k, ...key] = kk.split("|"); own.openFix(k as FixKind, key.join("|")); },
  own: (a) => {
    if (a.act === "seen") own.seen(a.key, a.sig ?? "");
    else if (a.act === "invoice" && (a.todo === "more" || a.todo === "done")) own.answerInvoice(a.key, a.todo, a.sig ?? "");
    else if (a.act === "look") own.look(a.key, a.sig ?? "", a.todo ?? "");
    else if (a.act === "collect") ($("collect") as HTMLButtonElement).click();
    else if (a.act === "todo" && a.todo) void own.addTodo(a.key, a.todo);
  },
});
function drawToday() {
  // 무엇을 확인할지는 homeJudge.ts 한 곳에서 판단하고, 여기서는 값을 모아 넘기고 결과를 그리기만 한다.
  const t = toIso(todaySeoul()), wt = worklog.todos();
  const { items, notes } = judgeHome({ today: t, model: own.state().data?.model, targets: own.state().targets, madeTransfer: (d) => worklog.madeTransfer(d), transferLeft: (d) => transfer.left(d.replace(/-/g, "")),
    closing: closingModel ? { lawNeeds: closingModel.lawNeeds ?? 0, planConfirmed: !!closingModel.planConfirmed, planYear: closingModel.plan.year } : null,
    taxes: closing.taxes()?.soon.rows ?? null, todos: wt.open, lateNexts: worklog.lateNexts() });
  const td = document.getElementById("today-date");
  if (td && t) td.textContent = dayLong(t);
  today.show({ items, today: t, done: wt.doneToday, notes });
  ckOther = items.length;
  paintChecks();
}
/** 현황 「보고 전 확인표」: 대표 보고가 그리는 모델 그대로(reportPage.check). 셈은 자료·직접 정한 값·보고서가 바뀔 때만(drawChecks),
 *  할 일 건수만 바뀌면 기억한 것으로 다시 그린다(paintChecks). 월간은 월간 칸이나 휴대폰 보고서 첫 화면을 볼 때만 센다. */
type Checked = ReturnType<typeof reportPage.check>;
let ckWeek: Checked | undefined, ckMonth: Checked | undefined;   // undefined = 아직 안 셈, null = 분개장 없음
let ckOther = 0, ckSrc = "";
const sideKind = () => reportPage.due();   // 보고서 옆 확인표(지금 낼 주간·월간만)
const listShown = () => /^#reports(\/list)?$/.test(location.hash) && !wideReports.matches;   // 휴대폰 보고서 첫 화면
const monthShown = () => location.hash === "#today/month" || sideKind() === "month";
function drawChecks() {
  ckWeek = reportPage.check("week", null);
  ckMonth = undefined;
  paintChecks();
  own.redrawSheets(); planChg.redraw(); transfer.redraw(); costs.redraw();   // 자금·손익 화면도 같은 보고 모델을 쓴다
}
/** 그 보고가 쓰는 자료 가운데 받는 주기를 넘긴 것 한 줄. */
const lateOf = (kind: "week" | "month") => (summaries.length ? lateText(kind, Object.fromEntries(summaries.map((x) => [x.source, x.updatedAt]))) : "");
function paintChecks() {
  const put = (id: string, c: Checked | undefined) => {
    if (c === undefined) return;
    $(id).innerHTML = c ? renderCheck(c.check, { other: ckOther, blocks: c.blocks, src: ckSrc, late: lateOf(c.check.kind), ...(c.submitted ? { submitted: c.submitted } : {}) })
      : `<p class="meta">${sayHtml(`분개장을 수집하면 보고서 숫자를 확인할 수 있습니다. <a href="#data/sources">자료 수집</a>`)}</p>`;
  };
  put("check-week", ckWeek);
  if (ckWeek !== undefined && ckMonth === undefined && monthShown())
    ckMonth = reportPage.check("month", closingModel);
  put("check-month", ckMonth);
  reportPage.drawSide();
  if (listShown()) {   // 목록을 먼저 보이고, 월간은 그 뒤에 센다(월간 모델을 새로 만들면 화면이 늦게 뜬다)
    drawReportNav();
    if (ckWeek !== undefined && ckMonth === undefined) setTimeout(() => { if (listShown() && ckWeek !== undefined && ckMonth === undefined) { ckMonth = reportPage.check("month", closingModel); paintChecks(); } }, 30);
  }
  const n = ckWeek ? needCount(ckWeek.check) : 0;
  if (ckWeek?.blocks.length) shell.badge("today", "보류", "자료가 없거나 오래돼 주간 보고를 만들 수 없습니다");
  else shell.badge("today", n ? `${cnt(n)}건` : "", `주간 보고 전에 확인할 것 ${cnt(n)}건`);
}
/** 보고서 옆 칸(승인 시안 2026-12-25): 현황과 같은 확인표(다시 세지 않음). 만들 수 없는 보고는 까닭이 보고 자리에 있으므로 확인표를 비운다. */
function reportSide(): string {
  const k = sideKind(), c = k === "week" ? ckWeek : k === "month" ? ckMonth : null;
  return c && !c.blocks.length ? renderCheck(c.check, { side: true, other: ckOther, late: lateOf(c.check.kind), ...(c.submitted ? { submitted: c.submitted } : {}) }) : "";
}
addEventListener("hashchange", () => { if ((monthShown() || listShown()) && ckMonth === undefined) paintChecks(); });
// 확인표 행 어디를 눌러도 첫 칸 링크처럼 그 숫자의 근거로 간다. 근거 묶음(data-basis)은 화면(현황·보고서)을 떠나지 않고 오른쪽 서랍에 연다.
for (const id of ["page-today", "report"]) document.getElementById(id)!.addEventListener("click", (e) => {
  const t = e.target as HTMLElement, a = t.closest<HTMLAnchorElement>("a[data-basis]"), row = t.closest("table.rck tr[data-ck]");
  if (a && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
    const b = a.closest(".report-doc, .ex-side") ? reportPage.basisHere(a.dataset.basis!) : reportPage.basis(a.closest("#check-month") || (id === "report" && sideKind() === "month") ? "month" : "week", a.dataset.basis!);
    const whole = !a.closest(".ex-side") || !!document.querySelector(`#report .report-doc a[data-basis="${a.dataset.basis!}"]`);   // 보고서에 넣지 않은 항목은 근거 보고서에도 없다
    if (b && openProofHtml(b.title, `<div class="mgdoc ck-proof">${b.html}</div>${whole ? `<p class="proof-go"><a class="btn sm" href="${a.getAttribute("href")!}">근거 보고서 전체 보기</a></p>` : ""}`, [])) e.preventDefault();
  } else if (row && !t.closest("a") && !getSelection()?.toString()) row.querySelector<HTMLAnchorElement>("a")?.click();
});
addEventListener("keydown", (e) => { if (e.key === "Escape" && logDrawer.classList.contains("open") && !document.querySelector("dialog[open]")) worklog.closeDrawer(true); });   // Esc: 적던 글은 남김
/** 사이트에서 한 일(이체 파일·보고 인쇄·고침·수집·점검)을 업무일지 후보로 남긴다. 누르기 전에는 어떤 숫자에도 들지 않는다. */
const logEvents = (evs: SiteEvent[]) => { if (evs.length) worklog.update((wl) => addEvents(wl, evs, new Date().toISOString())).catch(failed("업무일지에 기록하지 못했습니다")); };
/** 보고서 첫 화면(다음에 낼 보고·여섯 보고서·낸 보고서). 확인할 것은 현황 확인표가 센 것을 읽는다. 안 낸 대표 보고 수를 메뉴에.
 *  넓은 화면은 메뉴로 오면(#reports·#reports/list) 먼저 낼 보고를 바로 연다(위 종류 단추와 옆 칸이 목록을 대신함, 승인 시안 2026-12-25). 휴대폰은 목록 한 화면. */
const wideReports = matchMedia("(min-width: 861px)");
/** 목록만(보고서 주소를 오갈 때). 넓은 화면에서 메뉴로 오면 먼저 낼 보고로 바로 간다. */
function drawReportNav(rows = reportPage.list()): boolean {
  if (/^#reports(\/(?!report|mgmt)[^/]*)?$/.test(location.hash) && wideReports.matches && rows.length) {   // 목록 칸 주소(#reports·#reports/list·모르는 하위)
    const first = rows.find((r) => r.open.startsWith("#report/") && r.tone !== "ok") ?? rows[0]!;
    shell.redirect(first.open);
    return false;
  }
  const need = (c: Checked | undefined): NeedOf | undefined => (c && !c.blocks.length ? { n: needCount(c.check), say: lead(c.check), failed: c.check.failed } : undefined), week = need(ckWeek), month = need(ckMonth);
  $("report-list").innerHTML = reportNav(rows, reportPage.printed(), { ...(week ? { week } : {}), ...(month ? { month } : {}) });
  return true;
}
/** 목록·메뉴 배지(계산이 끝났을 때). 인쇄·고친 값 저장 뒤에는 현황 확인표까지(reportsChanged). */
function drawReportList() {
  const rows = reportPage.list();
  if (!drawReportNav(rows)) return;
  // 시안: 대표 주간 보고를 아직 안 냈으면 제출 요일을 메뉴에(공휴일로 당겨지면 그 요일).
  const wk = rows.find((r) => r.open === "#report/week");
  shell.badge("reports", wk && wk.tone !== "ok" ? `${wk.due ? dowOf(wk.due) : "금"}요일` : "");
}
/** 되돌린 제출 확정(undone)은 업무 보고에서 빼고, 다시 확정하면(다른 PC·새로고침 뒤에도) 다시 센다. 본인이 「안 씀」으로 뺀 것은 그대로 둔다. */
function reportEvent(ev: SiteEvent, undone = false) {
  worklog.update((wl) => { const now = new Date().toISOString(); return (undone ? undoEvent : redoEvent)(addEvents(wl, [ev], now), ev.id, now); }).catch(failed("업무일지에 기록하지 못했습니다"));
}
const reportsChanged = () => { drawReportList(); drawChecks(); };
addEventListener("hashchange", () => { if (/^#(reports|report)(\/|$)/.test(location.hash)) drawReportNav(); });
wideReports.addEventListener("change", () => { if (/^#reports/.test(location.hash)) drawReportNav(); });
document.getElementById("report-list")!.addEventListener("click", (e) => { const t = e.target as HTMLElement; if (t.closest("[data-log-open]")) worklog.openDrawer(); else if (!t.closest("a")) t.closest(".rck tr")?.querySelector<HTMLAnchorElement>("a")?.click(); });
// 인쇄·고친 값 저장은 목록 상태(제출함·고친 곳·낸 것)를 바꾸므로 목록·확인표(현황과 보고서 옆)·배지를 다시 그린다.
const reportPage = mountReport(document.getElementById("report")!, backend, () => todaySeoul(), own, reportsChanged, document.getElementById("mgmt")!, (ev, undone) => { reportEvent(ev, undone); if (ev.type === "대표 보고 인쇄") reportsChanged(); }, { side: reportSide, logToday: () => worklog.todayCount(),
  who: { get: () => worklog.who(), settle: () => worklog.settleWho(), edit: () => { void worklog.editWho(toast); } },   // 작성·수신 이름은 업무 보고와 한 값
  sources: () => ({ filings: closing.taxes()?.calendar ?? null, entries: (worklog.current()?.entries ?? []).map((e) => ({ id: e.id, date: e.date, text: e.text, ...(e.deleted ? { deleted: true } : {}) })) }) });
const claims = makeClaims();
const transfer = mountTransfer(document.getElementById("transfer")!, { backend, today: () => todaySeoul(), checks: payChecks, accounts: accStore, latest: () => cloudBase.again(), claims, push: () => sendCloud(), readOnly: () => backend.isView(), onLeft: () => drawToday(), onChecks: () => { void recalc("payouts", ["지급"]); },
  pays: () => { const n = reportPage.nowModel("week"); return n ? payInfo(n.m, n.st) : new Map(); },
  onLog: (l) => logEvents(l.map((x) => transferEvent({ madeAt: x.madeAt, payDate: x.payDate, file: x.file, items: x.items.map((i) => ({ sig: i.sig, amount: i.amount })) }))) });
// 비용표(#cost): 계정과목별 비용(분개장 그대로)과 첨부 양식 엑셀. 보고 달과 확인할 것은 월별 손익과 같은 보고 모델에서.
const costs = mountCosts(document.getElementById("cost")!, () => todaySeoul(), { rep: () => reportPage.nowModel("month")?.m ?? null, now: () => own.state().data?.model ?? null, founded: () => closingModel?.founded ?? null });
// 경영 살핌(#watch): 작년과 견주는 표 한 장. 계산은 calc/watch.ts 하나, 분개장 줄은 비용표가 읽은 것.
// 경영 살핌 직접 넣는 칸: 저장 직전 값에 고친 줄만 바꿔 쓰고(writeNotesKind), 경영 살핌만 다시 계산한다.
const watchStore = guardedStore(backend);
const watch = mountWatch(document.getElementById("watch")!, {
  write: (kind, list, was) => writeNotesKind(backend, kind, list, was),
  refresh: () => recalc("notes"),
});
// 자금계획 변동(#pchg): 지난 주간 보고·처음 기록 ↔ 지금(서버 줄 기록 /api/planlog + 주간 보고 모델).
const planChg = mountPlanChanges(document.getElementById("pchg")!, { today: () => todaySeoul(), week: () => reportPage.nowModel("week"), log: planLogs });
let extensionReady = false;

/** 확장 프로그램 ID(extension/manifest.json 의 key 로 고정됨). */
export const EXTENSION_ID = "dbmdngfeakficegopiglhdhhlkdmcajc";

declare const chrome: { runtime?: { sendMessage?: (id: string, msg: unknown, cb: (r: unknown) => void) => void; lastError?: unknown } } | undefined;

const $ = (id: string) => document.getElementById(id)!;

// 사이트 틀(shell.ts): 위 메뉴 한 줄(메뉴·찾기·일지 작성·자료). 예전 주소(#home·#own/…·#pay·#report/…)도 그대로 열린다.
// 인쇄(printpick.ts): 손익·세금 네 화면은 고르는 창, 그 밖의 표 한 장 화면(자금·프로젝트·거래처·할 일·자료·정한 값)은 보이는 표를 바로 종이로. 현황은 할 일을 볼 때만 단추가 보인다.
const PRINT_NOW: Record<string, () => string | undefined> = {
  "page-results": () => document.querySelector<HTMLElement>("#page-results > .pane:not([hidden])")?.dataset.pane,
  // 「정한 값」을 보는 동안은 서류가 아니라 보이는 값 표를 종이로(readTable.ts readScreen)
  "page-closing": () => document.querySelector("#closing [data-vals]:not([hidden])") ? undefined : document.querySelector<HTMLElement>('#closing button[data-part][aria-pressed="true"]')?.dataset.part,
  "page-watch": () => "watch",
};
function showPrintPick(page: HTMLElement) {
  const b = page.querySelector<HTMLElement>("[data-print-pick]");
  if (b) b.hidden = page.id === "page-today" && !!page.querySelector<HTMLElement>('[data-pane="todo"]')?.hidden;
}
/** 지금 보는 화면 이름: 브라우저 탭·종이 제목·엑셀 파일이 함께 쓴다. */
const hereName = () => labelOf(location.hash, own.partOf);
let dataOld = false;   // 자료 표에 안 보여서 그리지 않은 새 내용이 있음(drawData)
const shell = mountShell({
  ownEl: $("own"),
  setOwnPart: (p) => own.setPart(p),
  ownPartOf: own.partOf,
  onShow: (page, kept, again) => { document.title = reportPage.title() ?? hereName(); if (page.id === "page-data" && dataOld) drawData(); window.scrollTo(0, 0); showPrintPick(page); fitPage(page); if (/^#own\//.test(location.hash)) own.toRef(); else resetFit(page); if (!again) today.toKind(location.hash); if (kept) return; if (page.id === "page-closing") closing.toPlace(); if (page.id === "page-watch") watch.toPlace(); },
  openLog: () => worklog.openDrawer(),
  findIndex,
});
document.querySelectorAll<HTMLElement>("[data-print-pick]").forEach((b) => b.addEventListener("click", () => {
  const now = () => PRINT_NOW[b.closest<HTMLElement>(".page")!.id]?.() ?? "";
  if (ALL_IDS.includes(now())) openPrintPick({ now, today: () => toIso(todaySeoul()), pl: () => own.plSheet() });
  else if (readScreen(hereName())) window.print();   // 종이는 아래 beforeprint 가 깐다(Ctrl+P 와 같은 길)
  else toast("지금 보는 화면에 인쇄할 표가 없습니다.");
}));
// 브라우저의 인쇄(Ctrl+P)도 표 한 장 화면이면 종이 모양으로(printpick.ts layScreen). 손익·세금 네 화면은 인쇄 단추의 「지금 보는 것만」과 같다.
window.addEventListener("beforeprint", () => {
  const page = document.querySelector<HTMLElement>(".page:not([hidden])"), id = page && PRINT_NOW[page.id]?.();
  layScreen(hereName(), toIso(todaySeoul()), id ? { now: () => id, today: () => toIso(todaySeoul()), pl: () => own.plSheet() } : null);
});
// 엑셀로 받기(sheetXlsx.ts): 표 한 장 화면 어디서나 보이는 표 그대로
document.addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>("[data-sheet-xlsx]"), box = b?.closest<HTMLElement>(".sheet-box");
  if (!b || !box) return;
  const doc = readList(box, hereName()), date = toIso(todaySeoul());
  if (!doc) { toast("지금 보는 화면에 엑셀로 옮길 표가 없습니다."); return; }
  downloadFile(`${b.dataset.sheetXlsx}_${date}.xlsx`, sheetXlsx(doc, date) as BlobPart, XLSX_TYPE);
});
// 화면 높이 고정: 요약·부분 고르기 아래만 스크롤(fit.ts)
watchFit(PAGES.map((t) => $(`page-${t}`)));

/** 어디서든 찾기(제안 4): 화면·기능·점검 항목·결산 단계와 묶음·보고서 표 이름·프로젝트·장부 거래처·미회수 채권. sub 는 「어느 메뉴 › 어느 부분」. */
function findIndex(): FindItem[] {
  const screens = screenItems();
  // 일지 적기: 어디서든 가운데 팝업(사용자 결정 「안 2」), 화면은 그대로
  screens.splice(2, 0, { kind: "기능", title: "일지 작성", sub: "가운데 팝업 · J 키", hash: "#log", run: () => worklog.openDrawer() });
  // 기능: 화면 깊이 있는 단추·입력 칸으로 바로
  const fns: FindItem[] = ([[FIX_NAMES.trades.name, "자료 › 점검", "#data/checks"], [FIX_NAMES.projects.name, "자료 › 점검", "#data/checks"], [FIX_NAMES.planPairs.name, "자료 › 점검", "#data/checks"], ["직접 정한 것 되돌리기", "자료 › 점검", `#own/${chkRef("직접 정한 것")}`],
    ["최소 보유현금", "자금 › 4주", "#own/mincash"], ["거래처 계좌", "자금 › 대량이체 파일", "#money/pay"], ["팀 목표", "프로젝트", "#own/team-goal"], ["예산 확정", "손익·세금 › 결산·세금 › 예산·보고", "#closing/budget/cl-budget-base"], ["값 파일(CSV) 올리기", "손익·세금 › 결산·세금 › 정한 값", "#closing/vals"],
    ["세법 기준 값 수정", "손익·세금 › 결산·세금 › 세법 기준", "#closing/law"], ["세금 납부 일정", "손익·세금 › 결산·세금", "#closing/pay"], ["백업 파일 받기", "자료 › 엑셀 업로드·백업", "#data/upload"], ["엑셀 업로드", "자료 › 엑셀 업로드·백업", "#data/upload"], ["서류 올리기", "자료 › 서류", "#data/docs"], ["확장 다운로드", "자료 › 수집 자료", "#data/sources"]] as const)
    .map(([title, sub, hash]) => ({ kind: "기능", title, sub, hash }));
  const m = own.state().data?.model;
  // 「거래처 잇기」는 실제 점검 이름으로(못 찾으면 점검 화면)
  const tc = m?.checks.find((c) => (c.rows ?? []).some((r) => String(r._fix ?? "").startsWith("trades|")));
  fns[0] = { ...fns[0]!, hash: tc ? `#own/${chkRef(tc.title)}` : "#data/checks" };
  const pc = m?.checks.find((c) => (c.rows ?? []).some((r) => String(r._fix ?? "").startsWith("projects|")));
  if (pc) fns[1] = { ...fns[1]!, hash: `#own/${chkRef(pc.title)}` };
  const pp = m?.checks.find((c) => (c.rows ?? []).some((r) => /^(planPairs|vouchers)\|/.test(String(r._fix ?? ""))));
  if (pp) fns[2] = { ...fns[2]!, hash: `#own/${chkRef(pp.title)}` };
  const checks: FindItem[] = (m?.checks ?? []).map((c) => ({ kind: "점검", title: c.title, sub: `자료 › 점검 · ${CHECK_STATE[c.status]}`, hash: `#own/${chkRef(c.title)}` }));
  // 결산 단계·묶음: 그려진 화면에서 읽는다(묶음은 자료에 따라 달라짐)
  const closingItems: FindItem[] = [];
  const closingEl = document.getElementById("closing")!;
  for (const [part, name] of closingEl.querySelector("[data-part-body]") ? CLOSING_PARTS : []) {
    closingItems.push({ kind: "결산", title: name, sub: "결산·세금", hash: `#closing/${part}` });
    for (const x of placesIn(closingEl, part)) closingItems.push({ kind: "결산", title: x.name, sub: `결산·세금 › ${name}`, hash: `#closing/${part}/${encodeURIComponent(x.name)}` });
  }
  // 정한 값: 이름·질문으로 찾고 목록에서 지금 값이 바로 보인다(누르면 그 줄로)
  const closingValuesItems: FindItem[] = closing.values().map((v) => ({ kind: "정한 값", title: v.name, sub: `결산·세금 › ${v.eff ? `${v.eff}에 쓰는 값` : "정한 값"}`, hash: `#closing/vals/${encodeURIComponent(v.key)}`, ans: v.text || v.sys || "안 정함", more: valueText(v) }));
  // 보고서 표 이름: 마지막으로 연 보고(대표·경영관리)의 제목들
  const reportItems: FindItem[] = [];
  for (const [id, hash, label] of [["report", lastReportHash, "보고서"], ["mgmt", "#mgmt", "경영관리 보고"]] as const) {
    if (!hash) continue;
    const seen = new Set<string>();
    document.querySelectorAll<HTMLElement>(`#${id} h2, #${id} h3`).forEach((h) => { const t = (h.textContent ?? "").replace(/\s+/g, " ").trim(); if (t && t.length <= 40 && !seen.has(t)) { seen.add(t); reportItems.push({ kind: "보고서 표", title: t, sub: id === "report" ? labelOf(hash) : label, hash }); } });
  }
  // 프로젝트·거래처·미회수 채권·대표 보고는 찾기 목록에서 바로 답이 보인다(사용자 선택 2026-12-02). 값은 각 화면과 같은 모델에서.
  const projects = projectFindItems(m);
  const trades = tradeFindItems(m);
  const ar: FindItem[] = (m?.overdue ?? []).map((x) => ({ kind: "미회수 채권", title: x.client, sub: `${cnt(x.daysLate)}일 지남`, hash: `#own/ar-${x.id}`, ans: `${wonT(x.amount)} · ${cnt(x.daysLate)}일 지남`, detail: [["금액", wonT(x.amount)], ["약속일", x.dueDate], ["지난 날", `${cnt(x.daysLate)}일`]] as [string, string][] }));
  // 대표 보고: 화면 목록의 줄에 기간·제출 상태를 답으로
  const rr = reportPage.list();
  for (const s2 of screens) { const row = rr.find((q) => q.open === s2.hash); if (row) { s2.ans = row.status; s2.detail = [["기간", row.period], ["상태", row.status]]; } }
  // 핵심 숫자(제안서 13번): 첫 화면 법인세 칸·자금 화면과 같은 값(결산 모델, projection)을 옮겨 적기만.
  const os = own.state(), pj = m && os.st ? projection(m, os.st) : null;
  const figures = figureFindItems({
    tax: closingModel ? { nowPretax: closingModel.now.pretax, yearPretax: closingModel.yearEnd.pretax, nowPay: closingModel.now.payable, yearPay: closingModel.yearEnd.payable } : null,
    cash: m && pj ? { opening: m.fourWeeks.opening, payDate: m.fourWeeks.payDate, payTotal: pj.payTotal, low: pj.low, payNote: unreadNote(m) } : null,
  });
  return [...screens, ...figures, ...fns, ...checks, ...closingValuesItems, ...closingItems, ...reportItems, ...projects, ...trades, ...ar];
}
let lastReportHash = /^#report\//.test(location.hash) ? location.hash : "";
addEventListener("hashchange", () => { if (/^#report\//.test(location.hash)) lastReportHash = location.hash; });

type Answer<T> = { ok: true; value: T } | { ok: false; error: string };

function ask<T>(msg: unknown): Promise<Answer<T>> {
  return new Promise((resolve) => {
    const rt = typeof chrome !== "undefined" ? chrome.runtime : undefined;
    if (!rt?.sendMessage) return resolve({ ok: false, error: "없음" });
    rt.sendMessage(EXTENSION_ID, msg, (r) => {
      const e = rt.lastError as { message?: string } | undefined;
      resolve(e ? { ok: false, error: e.message || "알 수 없는 오류" } : { ok: true, value: r as T });
    });
  });
}

/** 로그인 계정과 지금 올라가 있는 판을 묻는다. 창으로 돌아올 때마다(1분에 한 번까지), 켜 둔 동안 10분마다 다시 물어 새 판이면 위 줄에 알린다. */
let askedMe = 0;
async function askMe() {
  if (Date.now() - askedMe < 60_000 || document.visibilityState !== "visible") return;
  askedMe = Date.now();
  try {
    const r = await askServer("/api/me"), me = r.ok ? await r.json() as { email?: string; build?: string } : null;
    if (!me) return;
    $("who").textContent = me.email ?? "";
    $("newbuild").hidden = !isNewer(myBuild(), me.build);
  } catch (e) { console.warn("판 확인", whyFailed(e)); }   // 저장·계산과 무관하다. 저장이 안 되는 것은 저장하는 곳이 알린다
}
void askMe(); setInterval(() => { void askMe(); }, 10 * 60_000);
document.addEventListener("visibilitychange", () => { void askMe(); });
$("newbuild").addEventListener("click", () => { location.reload(); });

// 확장이 모은 자료 + 엑셀로 올린 자료를 합쳐 보인다. 확장이 없거나 답이 없어도 올린 자료는 보인다.
let shown = 0;       // 자료까지 다 받은 마지막 그리기
let renderSeq = 0;   // 늦게 끝난 옛 그리기가 새 결과를 덮지 않게 한다
let lastExt: Captures | null = null;   // 읽기 실패 때 표시용
let backupExt: Captures | null = null; // 이번 화면에서 확장·업로드를 모두 읽어야 다시 보낼 수 있다
let lastUploads: Captures | null = null;   // 마지막으로 읽은 올린 자료(읽기 실패 때 계속 쓸 때)
let extAnswered = false;   // 마지막 그리기에서 확장이 자료를 주었는지(올린 자료 읽기 실패와 따로 본다)

/** 본인이 정한 값(대표 보고 고친 값·직접 정한 것·설정·체크)이 바뀌면 같은 자료와 함께 본인 클라우드에 다시 올린다(확장 자료를 받은 적 있을 때만).
 *  잇달아 바꾸면 마지막 것만 2초 뒤 한 번 올린다. */
let cloudTimer: ReturnType<typeof setTimeout> | undefined;
let changed = 0, sent = 0, cloudFailed = false, cloudJobs = 0;   // 바꾼 번호와 그 가운데 올린 번호: 다르면 아직 다른 PC에 가지 않은 값이 있다
/** 올리지 못했거나 아직 안 올린 값이 있고 지금 올려도 되나. */
const cloudDue = () => !!backupExt && !backend.isView() && !cloudJobs && (cloudFailed || changed > sent);
const sendCloud = () => { clearTimeout(cloudTimer); return saveCloudNow(); };
function saveCloudAgain() { changed++; clearTimeout(cloudTimer); cloudTimer = setTimeout(() => { void saveCloudNow(); }, 2000); }
/** 클라우드 저장 결과: 자료 수집 화면 한 줄 + 실패면 어느 화면에서나 보이게 위 줄에 표시(2026-12-02 점검 23). */
function showCloud(r: Parameters<typeof cloudLine>[0], now: Date) {
  $("cloud").textContent = cloudLine(r, seoulHm(now));
  const f = $("cloudfail");
  cloudFailed = !!r && !r.ok;
  f.hidden = !cloudFailed;
  if (r && !r.ok) f.title = `내 구글 클라우드에 올리지 못했습니다(${r.error}). 자료는 이 PC에 그대로 있습니다.`;
}
/** 클라우드 최신본을 이 브라우저에 더한 뒤에만 올린다(시작 때 못 받았으면 올리기 전에 다시 받음, 코덱스 검토 화면 틀 H05). */
const cloudBase = makeCloudBase(() => fetchSavedState(), async (v) => {
  const r = await applySaved(v);
  if (r && mergedAny(r)) await recalc("data");   // 시작 뒤 늦게 받아 더했으면 모든 화면을 다시(시작 때는 자료가 아직 없어 그냥 지나감)
});
/** 확장 자료·올린 자료·직접 정한 값을 본인 클라우드에 올린다. 어느 하나라도 못 읽었으면 올리지 않는다(빈 값이 최신본을 덮지 않게). */
async function saveCloudNow(): Promise<boolean> {
  const extension = backupExt, seq = renderSeq, now = new Date(), upTo = changed;
  if (!extension || backend.isView()) return false;
  cloudJobs++;
  try {
    if (!(await cloudBase.ready())) { showCloud({ ok: false, error: "클라우드에 올려 둔 값을 받지 못해 올리지 않았습니다. 저절로 다시 해 봅니다" }, now); return false; }
    const data = await readBackupSnapshot(backend);
    if (seq !== renderSeq || backend.isView()) return false;
    const r = await saveToCloud({ extension, ...data, now });
    if (r?.ok && r.saved) planLogs.renew();   // 서버는 저장할 때 자금계획 줄 기록을 채운다
    if (seq === renderSeq) showCloud(r, now);
    if (r?.ok) { sent = Math.max(sent, upTo); transfer.pushed(data.transferLog); }
    return !!r?.ok;
  } catch (e) { if (seq === renderSeq) showCloud({ ok: false, error: `올리지 못했습니다: ${whyFailed(e)}` }, now); return false; }
  finally { cloudJobs--; }
}
/** 다른 PC에 아직 가지 않은 값이 있는 채로 화면을 떠나면 바로 올리기 시작하고, 창을 닫으려 하면 한 번 묻는다(브라우저가 정한 글로만 물을 수 있다). */
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden" && changed > sent && cloudDue()) void sendCloud(); });
addEventListener("beforeunload", (e) => {
  const values = changed > sent && !!backupExt && !backend.isView();
  if (values && cloudDue()) void sendCloud();
  if (values || worklog.store.sending()) e.preventDefault();
});

/** 읽기 전용 보기로 받은 자료(확장이 없는 기기). 있으면 확장·이 기기 자료 대신 이것으로 그린다. */
let cloudView: import("./backup/format").Backup | null = null;
let pinged = false;   // 확장이 있는지 물어본 답을 받았는지

/** 이 PC 자료를 클라우드 최신본과 견주기(cloudFresh.ts, 2026-12-28): 어느 PC에서 열어도 늦게 받은 조각으로 보인다. */
let freshNote = "";   // 이 견주기가 상태 줄에 쓴 말(다른 말, 예를 들어 수집 멈춤 안내는 지우지 않게)
/** 자료 화면 제목 옆 상태 글 한 곳. 늘 한 줄이고 글은 view.ts STATUS 에 있다(까닭은 마우스를 올리면). */
let statusNow = "";
const tell = (s: Status) => { const e = $("status"); e.innerHTML = statusHtml(s); e.title = s.more ? `${s.line}\n${s.more}` : s.line; statusNow = s.line; };
const noteFresh = (s: Status) => { tell(s); freshNote = s.line; };
const compareCloud = makeCloudFresh({ onBody: () => noteFresh(STATUS.comparing) });
/** 견준 결과를 이 PC에 채우고 한 줄로 알린다. 채우지 못해도 화면은 최신 자료 그대로다. */
async function keepFresh(f: Awaited<ReturnType<ReturnType<typeof compareCloud>>>) {
  if (f.state === "failed") { noteFresh(STATUS.compareFailed(f.error ?? "")); return; }
  if (f.state !== "merged") { if (freshNote && statusNow === freshNote) tell(STATUS.linked); return; }
  noteFresh(STATUS.merged);
  await store.mergeUploads(f.uploads).catch(failed("클라우드의 올린 엑셀을 이 PC에 저장하지 못했습니다"));
  // 옛 확장은 채우기를 모른다. 화면만 최신으로 보이고, 새 확장 안내는 시작할 때 이미 띄웠다.
  if (!Object.keys(f.fill).length || isOlder(extVersion, FILL_EXT_VERSION)) return;
  // 확장의 답을 기다리느라 화면이 늦지 않게 뒤에서 채운다. 그사이 확장이 새로 받은 조각은 확장이 다시 합치며 지킨다.
  void ask<{ ok: boolean; error?: string }>({ type: "merge", captures: f.fill }).then((r) => {
    if (!r.ok || !r.value?.ok) failed("클라우드의 최근 자료를 이 PC 확장에 저장하지 못했습니다")(new Error(r.ok ? r.value?.error ?? "응답 없음" : r.error));
  });
}

async function showOverview(extensionOk = true) {
  const seq = ++renderSeq;
  const compare = extensionOk ? compareCloud() : null;   // 이 PC 자료를 읽는 동안 지문을 함께 읽는다
  backupExt = null;
  // 읽기에 실패하면 빈 자료로 바꾸지 않고 마지막으로 받은 자료를 그대로 쓴다(장부가 계산에서 통째로 빠지지 않게, 코덱스 검토 화면 틀 H06).
  // 이때는 클라우드에 올리지 않고 예상 기록도 남기지 않으며, false 를 돌려 다음 확인에서 다시 받게 한다.
  let ok = true;
  let uploads: Captures;
  if (cloudView) uploads = withParts(cloudView.uploads);
  else {
    try { uploads = await store.loadAll(); if (seq !== renderSeq) return false; lastUploads = withParts(uploads); }
    catch (e) { ok = false; uploads = lastUploads ?? {}; tell(STATUS.uploadsFailed(String((e as Error)?.message ?? e))); }
  }
  if (seq !== renderSeq) return false;
  let fromExt: Captures = cloudView ? cloudView.extension : {};
  extAnswered = false;
  const readAt = new Date().toISOString();
  if (extensionOk) {
    const r = await ask<{ ok: boolean; captures: Record<string, Capture> }>({ type: "getAll" });
    if (seq !== renderSeq) return false;
    if (r.ok && r.value?.ok && goodCaptures(r.value.captures)) { fromExt = r.value.captures; lastExt = fromExt; extAnswered = true; }   // 받으면 바로 기억한다(올린 자료 읽기가 실패해도)
    else {
      ok = false;
      fromExt = lastExt ?? {};
      tell(STATUS.extFailed(r.ok ? "응답 없음" : r.error, !!lastExt));
    }
  }
  // 둘 다 읽었을 때만 클라우드 최신본과 견준다. 확인하지 못했으면 이 PC 자료로 보이되 예상 기록은 남기지 않는다(옛 숫자가 기록되지 않게).
  let sure = true;
  if (compare && ok) {
    const f = await compare({ extension: fromExt, uploads });
    if (seq !== renderSeq) return false;
    sure = f.state !== "failed";
    fromExt = lastExt = f.extension; uploads = f.uploads;
    await keepFresh(f);
    if (seq !== renderSeq) return false;
  }
  uploads = withParts(uploads);
  if (!cloudView && ok) lastUploads = uploads;
  // 확장·올린 자료를 모두 받았을 때만 본인 클라우드에 올린다(같은 내용이면 서버가 다시 쓰지 않음).
  if (extensionOk && ok) {
    // 고친 값·직접 정한 것을 못 읽었으면 올리지 않는다(빈 값이 클라우드 최신본을 덮지 않게).
    const e1 = await reportPage.loadEdits().then(() => true, (e) => { failed("보고서 고친 값을 읽지 못했습니다")(e); return false; });
    const e2 = await own.loadFixes().then(() => true, (e) => { failed("점검에서 직접 정한 것을 읽지 못했습니다")(e); return false; });
    if (seq !== renderSeq) return false;
    if (e1 && e2) { backupExt = fromExt; void saveCloudNow(); }
    else ok = false;
  }
  const all = mergeCaptures(fromExt, uploads);
  lastAll = all; shown = seq; lastRead = readAt;
  summaries = profile(bookJournal(all));   // 분개장 받은 때·줄 수는 계산에 쓰는 그해 조각으로(전수 조사 A1)
  await own.loadFixes().catch(failed("점검에서 직접 정한 것을 읽지 못했습니다"));
  await payChecks.load().catch(failed("금요일 출금 체크를 읽지 못했습니다"));
  logOk = extensionOk && ok && sure;
  await recalc("data");
  if (logOk) await reportPage.record().catch(failed("예상 기록을 남기지 못했습니다"));
  return ok;
}

let lastAll: Captures | null = null;
let lastRead = "";   // 그 자료를 확장에서 읽기 시작한 때
/** 분개장만 계산이 쓰는 그해 조각으로 바꾼 사본(yearView 가 고른 것, betterJournalPart). 받은 때·엑셀 「계산에 씀」·수집 전후·고친 전표가 계산과 같은 조각을 보게(전수 조사 A1 리뷰). */
function bookJournal(c: Captures): Captures {
  const j = yearView(c, todaySeoul()).captures.wehago_journal;
  const out: Captures = { ...c };
  if (j) out.wehago_journal = j; else delete out.wehago_journal;
  return out;
}
/** 올린 엑셀 분개장을 계산에 쓴 달(확장 것보다 늦게 받은 달만, 사용자 카드 2026-12-11). */
function excelNotes(c: Captures | null): { notes: Record<string, string>; held: boolean } {
  if (!c) return { notes: {}, held: false };
  const b = bookJournal(c);
  const { months, issues, unused } = journalWithExcel(b.wehago_journal, b.upload_journal);
  const notes = [...issues, ...unused];
  if (months.length) notes.push(`계산에 씀: ${months.map(m => `${m.slice(0, 4)}년 ${+m.slice(4)}월`).join(", ")}`);
  return { notes: notes.length ? { upload_journal: notes.join(" · ") } : {}, held: issues.length > 0 };
}
let summaries: Summary[] = [];

/** 자료 › 수집 자료 표 한 장(dataSheet.ts). 맞춰 본 결과는 본인 확인표의 점검을 읽기만 한다.
 *  새 자료로 다시 맞춰 보기 전(checked = false)에는 앞 자료의 결과를 붙이지 않는다. */
let checked = false;
const dataSheet = mountSheet($("sources"), "data-sheet", "dataSpan", () => {
  const m = checked ? own.state().data?.model : undefined;
  return renderData({ summaries, checks: m?.checks ?? [], cards: m?.cardWait?.length ?? null, notes: excelNotes(lastAll).notes, last: lastTries, auto: lastAuto });
});
// 찾기·정렬·묶음 접기. 묶음 머리의 받기 단추는 여기서 새로 그려질 수 있어 뒤이어 켜고 끈다.
const dataFt = ftMount($("sources"), new Map());
for (const ev of ["input", "click"]) $("sources").addEventListener(ev, () => syncSrcButtons());
let uploadPage: UploadPage | null = null;   // 자료 › 엑셀 업로드·백업(같은 자료·점검을 읽음)
function drawData() {
  dataOld = $("sources").closest<HTMLElement>(".page")!.hidden;
  if (dataOld) return;   // 안 보는 표는 볼 때 그린다(onShow)
  if (document.getElementById("data-sheet")) dataSheet.redraw();
  else { const back = dataSheet.hold(); $("sources").innerHTML = dataSheet.fresh(); back(); }
  uploadPage?.draw();
  dataFt.applyAll();
  syncSrcButtons();
}
// 자료별 항목을 펼치면 칸 표도 휴대폰에서 15건씩(한 번에 하나만 열린다). toggle 은 위로 올라오지 않아 내려갈 때 받는다.
$("sources").addEventListener("toggle", (e) => { const d = e.target as HTMLDetailsElement; if (d.open && d.matches(".src-grid > details")) moreTable(d.querySelector("table")); }, true);

// 「다시 계산」 한 곳(recalc.ts). 무엇이 바뀌든 여기를 거쳐 같은 자료·같은 직접 정한 것으로 모든 화면을 다시 그린다.
const recalc = makeRecalc([
  // 맨 먼저 옛 자금계획 줄 기록을 버린다(업무일지·자금계획 변동이 새로 받음). 받은 때·받기부터 그린다(뒤 계산이 늦거나 실패해도 비지 않게). 맞춰 본 결과는 본인 확인표 뒤에 채운다.
  { name: "자료", run: () => { planLogs.expire(); checked = false; drawData(); } },
  // 지급(대량이체): 자금계획 원문과 금요일 출금 체크를 쓴다.
  { name: "지급", run: ({ all }) => transfer.show(all) },
  { name: "업무일지", run: ({ all, fixes }) => {
    try {
      const inp = inputsFromCaptures(all, fixes);
      // 올해 장부가 아직 비어 있는 1월 초에도 작년 장부로 업무 보고를 낸다(코덱스 검토 화면 틀 M03).
      // 받은 날은 확장 분개장을 받은 때: 올린 엑셀 줄에는 입력 시각이 없어 입력 건수·소요일에 들어가지 않는다.
      const prevRows = inp.prevJournalRows ?? [];
      const lg = inp.journalRows.length || prevRows.length ? ledgerFrom(inp.journalRows, receivedAt(all.wehago_journal) || null, { rows: prevRows, at: receivedAt(all.wehago_journal_prev) || null }, { rows: inp.prev2JournalRows ?? [], at: receivedAt(all.wehago_journal_prev2) || null }) : null;
      // 영업외 수익(부서 코드별): 업무 실적 및 성과 보고에 경영관리 성과로(사용자 2026-12-01). 올해·작년 분개장(중복 뺀 줄, 보고 기간으로 거름).
      if (lg) lg.nonOp = nonOpOfBooks(inp.journalRows, inp.prevJournalRows);
      setLedger(lg);
      setListTimes(inp.listAt ?? null);
      const pat = receivedAt(all.intranet_payments) || null;
      const pr = inp.paymentRows?.length ? payReviewsFrom(inp.paymentRows, pat, inp.listAt?.payment) : null;
      setPayReviews(pr);
      // 승인 확인일 남기기(사용자 2026-12-01): 수집한 날(서울)에 처음 수락완료로 본 번호.
      if (pr && pat) { const seen = seoulIso(pat); worklog.updateRead((wl) => recordPayApprovals(wl, pr, seen)).catch(failed("업무일지에 기록하지 못했습니다")); }
      // 프로젝트 관리팀 승인 = 인트라넷 수익 확인(사용자 2026-12-26). 날은 프로젝트마다 그 해 목록을 받은 날.
      const projs = inp.projectRows?.length ? projReviewsFrom(inp.projectRows, inp.listAt?.project) : null;
      setProjReviews(projs);
      if (projs) worklog.updateRead((wl) => recordProjReviews(wl, projs)).catch(failed("업무일지에 기록하지 못했습니다"));
    } catch (e) { setLedger(null); setListTimes(null); setPayReviews(null); setProjReviews(null); failed("업무 보고용 장부·지급 요청을 계산하지 못했습니다")(e); }
    worklog.setData(factsFrom(all, fixes));
  } },
  // 비용표는 분개장·시산표만 쓴다(직접 정한 것과 무관). 정리한 줄(costLines)은 경영 살핌이 다시 정리하지 않고 이어 쓴다.
  { name: "비용표", run: ({ all, fixes }) => { lastCost = costLines(all, fixes); costs.show(lastCost); } },
  { name: "자금계획 변동", run: ({ all, fixes }) => planChg.show(all, fixes) },
  // 최소 보유현금·팀 목표·차입금 만기만 바뀐 때는 결산 칸에 적던 글을 지키며 다시 그린다.
  // 결산은 장부·시산표·초기이월과 본인이 정한 값(최소 보유현금·팀 목표·차입금 만기)을 쓴다(직접 정한 것·금요일 출금과 무관). 결산 답은 결산 칸이 스스로 다시 그린다.
  { name: "결산", run: async ({ all, change }) => { closingModel = await (change === "settings" ? closing.refresh() : closing.show(all)).catch((e) => { failed("결산을 다시 계산하지 못했습니다")(e); return null; }); } },
  { name: "본인 확인표", run: async ({ all }) => {
    checked = await own.show(all).then(() => true, (e) => { failed("현황을 다시 계산하지 못했습니다")(e); return false; });
    shell.refresh();
    await pushForecast();
  } },
  { name: "맞춰 본 결과", run: drawData },
  // 경영 살핌: 비용표가 정리한 장부 줄 + 결산 모델의 남은 달 예상(remain)·현금흐름표(cash) + 본인 확인표 모델의 손익분기·회수 성적표·프로젝트·팀 목록 + 업무일지 화면이 읽은 일지 + 업무일지 단계가 만든 장부 전표 목록(getLedger). 모두 이미 계산·읽은 것을 받기만 한다.
  // 기간 = 올해 1월 ~ 마감한 지난달(비용표 기본 기간과 같은 함수), 화면에서 끝 달을 고르면 그 달까지. 해는 장부의 해(1월 초 결산 전엔 작년). 다른 해를 보고 있는 결과는 쓰지 않는다.
  { name: "경영 살핌", run: async () => {
    const c = lastCost;
    const year = (c && shownYear(c)) ?? todaySeoul().slice(0, 4), def = defaultPeriod(year, todaySeoul()), per = watch.period(year, def);
    const om = own.state().data?.model;
    // 직접 넣은 칸(정부지원금 조건 등)은 설정의 한 값, 꼴 검사는 readWatchNotes 하나.
    // 못 읽었으면(null) 계산은 빈 값, 입력 표는 잠근다(빈 표를 저장해 저장된 조건을 지우지 않게). 못 읽음 판정은 guardedStore 한 곳.
    const read = await watchStore.get(WATCH_NOTES, "경영 살핌에 직접 넣은 칸");
    const shownNotes = watchStore.ok(WATCH_NOTES) ? readWatchNotes(read) : null, notes = shownNotes ?? readWatchNotes(null);
    const w = c && c.lines.length ? buildWatch({ lines: c.lines, prevLines: c.prevLines, prev2Lines: c.prev2Lines, founded: closingModel?.founded ?? null, year, ...per, today: todaySeoul(), notes,
      ...(closingModel && String(closingModel.st.year) === year ? { remain: closingModel.remain, cash: closingModel.cash ?? null } : { remain: null, cash: null }),
      ...(om && om.asOf.slice(0, 4) === year ? { breakeven: om.breakeven ?? null, scorecard: om.scorecard ?? null, projects: om.projects, teams: om.teams, requests: om.requestVsEvent ?? null, loans: om.loans ?? null, minCash: om.minCash, cards: om.cardUses ?? null } : { breakeven: null, scorecard: null, projects: null, teams: null, requests: null, loans: null, minCash: null, cards: null }), worklog: worklog.current(), ledger: getLedger() }) : null;
    watch.show({ w, notes: shownNotes, year, to: per.to, last: def.to });
    const n = w ? flagCount(w.rows) : 0;
    shell.badge("watch", n ? `주의 ${cnt(n)}` : "", `주의 표시 ${cnt(n)}개`);
  } },
  { name: "대표 보고", run: async () => { await reportPage.show().catch(failed("대표 보고를 다시 그리지 못했습니다")); drawReportList(); } },
  { name: "현황 숫자", run: () => {
    const hf = homeFigures(summaries, closingModel ? closingModel.yearEnd.payable : null, closingModel?.lawNeeds ?? 0);
    // 자료 수집 숫자 3칸 → 탭 옆 작은 숫자(제안 6). 점검 문제 수는 점검 표의 「불일치」와 같은 셈.
    const cb = checkBadge(ownChecks());
    shell.badge("sources", `${hf.have}/${hf.total}`);
    shell.badge("checks", cb.text, cb.title);
    // 메뉴 옆 작은 표시와 위 줄 자료 기준 시각
    ckSrc = srcText(hf.core, whenKo);
    drawToday();
    drawChecks();
    const need = closing.needs();
    shell.badge("closing", need ? `확인 ${need}` : "", `결산·세금에서 확인할 것 ${cnt(need)}가지`);
    // 기준 시각 = 분개장·자금계획·지급요청서 중 가장 오래된 것(제안서 2차 5-2 4번). 자료별 「n시간 전」은 자료 화면 맨 아래에.
    const at = hf.coreAt, stale = !!at && isOldData(at);
    const each = hf.core.map((c) => `${c.label} ${c.at ? agoKo(c.at).replace(/^ · /, "") : "없음"}`).join(" · ");
    // 1월 첫 전표 전·위하고 이월 전이면 무엇을 기준으로 셌는지 한 줄(calc/yearview.ts).
    const book = lastAll ? yearView(lastAll, todaySeoul()).book : null;
    const bookTag = book && book.year !== book.todayYear ? ` · ${book.year}년 말 기준` : book?.selfCarried ? ` · ${+book.year - 1}년 말 잔액으로 이월` : "";
    shell.asOf((at ? whenKo(at) : "아직 수집 안 함") + bookTag,
      [at ? `자료 기준 <b>${whenKo(at)}</b> 수집${agoKo(at)}${stale ? " · <b>자료가 오래됨</b>" : ""}` : "", `<span title="수집 자료 ${hf.have} / ${hf.total}">${each}</span>`, book?.note ? say(book.note) : ""].filter(Boolean).join(" · "), { stale, view: !!cloudView });
  } },
  // 계산은 해별로 가른 자료로(calc/yearview.ts). 받은 자료(lastAll)는 자료 화면·수집 차이·클라우드에 그대로 쓴다.
], () => ({ all: lastAll && yearView(lastAll, todaySeoul()).captures, fixes: own.fixes() }));

/** 배당 판단과 유동성이 쓰는 자금 전망(예상 입출금까지 넣은 가장 낮은 달말 잔액, 오늘 잔액과 곧 나갈 금액)을 결산 칸에 넘긴다(값이 같으면 결산 칸은 다시 그리지 않음). */
async function pushForecast() {
  await closing.setForecast(closingForecast(own.state().data?.model)).catch(failed("배당 판단에 자금 전망을 넘기지 못했습니다"));
}
// 날짜가 바뀌면(서울 자정) 기한·이번 금요일·오늘 할 일이 어제 기준으로 남지 않게 모두 다시 계산한다(1분마다 날짜만 봄).
let shownDay = todaySeoul();
setInterval(() => {
  const d = todaySeoul();
  if (d === shownDay) return;
  // 적는 중(창·일지 서랍이 열렸거나 입력 칸에 있음)이면 적던 것이 지워지지 않게 다음 분으로 미룬다.
  if (document.querySelector("dialog[open]") || logDrawer.classList.contains("open") || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? "")) return;
  shownDay = d; void recalc("data");
}, 60_000);

/** 「12월 1일 09:00」(서울) */
function whenKo(iso: string) { return seoulWhen(iso) ?? iso; }
/** 「 · 3시간 전」 */
/** 오늘(서울) YYYYMMDD. */
function todaySeoul() { return seoulYmd(Date.now()); }

/** 글을 적는 칸인가(체크 칸·단추·고르기 칸은 아님). */
function typing(el: Element | null): boolean {
  if (el instanceof HTMLTextAreaElement) return true;
  return el instanceof HTMLInputElement && !["checkbox", "radio", "button", "submit", "reset", "file", "range", "color"].includes(el.type);
}

/** 화면을 저절로 다시 그려도 되나: 글을 적는 중(글자 칸에 커서·창이 열림)에는 미뤘다가 나온 뒤 다시 본다(적던 글이 다시 그려져 지워지지 않게). 체크 칸·고르기는 적는 중으로 보지 않는다. */
const canRedraw = () => document.visibilityState === "visible" && !document.querySelector("dialog[open]") && !typing(document.activeElement);

// 진행 상황을 1초마다 묻고, 끝나면 살펴보기를 다시 그린다.
// 처음 열 때(idleSkip)는 막 그렸으므로 수집 중이 아니었으면 다시 그리지 않는다(같은 계산 두 번, 2026-12-16 점검).
let watching = 0;   // 지금 진행 상황을 보고 있는 수(켜 둔 화면이 자동 수집을 알아챘을 때 겹쳐 보지 않게)
async function watchRun(idleSkip = false) {
  watching++;
  try { await followRun(idleSkip); } finally { watching--; }
}
async function followRun(idleSkip: boolean) {
  const btn = $("collect") as HTMLButtonElement;
  // 모으는 중 표시(단추 글·자료 단추)는 여기 한 곳에서 켜고 끈다. 도중에 확장이 답을 못 해도 남지 않는다.
  const mark = (on: boolean) => { btn.disabled = on; btn.textContent = on ? "수집 중…" : "자료 수집"; shell.collecting(on); syncSrcButtons(); };
  let sawRunning = !idleSkip, misses = 0;
  for (;;) {
    const r = await ask<RunStatus & { ok: boolean }>({ type: "status" });
    const stop = $("collect-stop") as HTMLButtonElement;
    if (!r.ok || !r.value?.ok) {
      // 모으는 중에는 크롬이 확장을 다시 시작하는 짧은 틈일 수 있어 몇 번 더 묻는다. 그래도 답이 없으면 끊겼다고 알린다(예전에는 말없이 멈춤).
      if (sawRunning && ++misses <= 5) { await new Promise((res) => setTimeout(res, 2000)); continue; }
      mark(false); stop.hidden = true;
      if (sawRunning) { $("run").innerHTML = ""; tell(STATUS.collectLost); }
      return;
    }
    misses = 0;
    const st = r.value;
    // 모으는 동안은 모든 단계, 방금 끝났으면 못 한 단계만. 전에 못 받은 것은 아래 표의 그 줄에 적힌다(collectRun.ts).
    $("run").innerHTML = renderRun(st.running ? st : idleRun(st, sawRunning));
    mark(st.running);
    // 수집 중단(확장 0.11.5부터): 모으는 동안만 「자료 수집」 옆에. 누르면 받던 단계가 정리될 때까지 「멈추는 중…」.
    stop.hidden = !st.running || isOlder(extVersion, "0.11.5");
    stop.disabled = !!st.stopping;
    stop.textContent = st.stopping ? "멈추는 중…" : "수집 중단";
    if (!st.running) {
      lastTries = st.last; lastAuto = st.auto;
      // 자동 수집은 본인이 누른 것이 아니라 글을 적는 중일 수 있다. 다시 그리기와 견주기는 바뀐 자료를 따라가는 쪽(live)이 적는 일이 끝난 뒤에 한다.
      if (st.byAuto && sawRunning) { drawData(); return; }
      if (sawRunning || !idleSkip) await showOverview(); else drawData();   // 못 받은 자료를 그 줄에
      if (wasCut(sawRunning, st)) tell(STATUS.collectCut);
      else if (sawRunning && stopNote(st.steps)) tell({ line: stopNote(st.steps) });
      await endRun(st, sawRunning);
      return;
    }
    sawRunning = true;
    await new Promise((res) => setTimeout(res, 1000));
  }
}
/** 단계마다 마지막으로 받아 본 결과(확장 0.11.47부터). 자료 표가 읽는다. */
let lastTries: RunStatus["last"];
/** 매시간 자동 수집 상태(확장 0.11.48부터). 자료 표 맨 위 줄이 읽는다. */
let lastAuto: RunStatus["auto"];
/** 「자료 수집」을 누르기 직전의 자료와 불일치. 이 브라우저에도 둔다(collectRun.ts COLLECT_BEFORE). */
let beforeRun: Baseline | null = null;
/** 수집이 끝난 뒤 한 번: 업무일지 후보 · 새 문제 · 달라진 것 · 고친 전표. 모으는 중에 새로고침했거나 창을 닫았어도 다음에 열 때 한다.
 *  때는 수집이 끝난 때를 쓴다: 두 탭이 함께 해도 기록이 한 번만 남는다. */
let ending: Promise<void> = Promise.resolve();   // 「자료 수집」과 바뀐 자료 따라가기가 함께 끝나도 하나씩
const endRun = (st: RunStatus, sawRunning: boolean) => (ending = ending.then(() => compareRun(st, sawRunning)).catch(failed("수집 전후를 견주지 못했습니다")));
async function compareRun(st: RunStatus, sawRunning: boolean) {
  const kept = beforeRun ?? readBaseline(await readNoted(backend, COLLECT_BEFORE, "수집 직전 자료"));
  const base = kept && (afterRun(kept, st) || (sawRunning && kept === beforeRun)) ? kept : null;
  if (!base && !sawRunning) { await keepBaseline(kept); return; }
  const at = st.finishedAt || new Date().toISOString(), got = st.steps.filter((x) => x.state === "끝" || x.state === "일부 못 함").length;
  if (got && !st.byAuto) logEvents([collectEvent({ at, sources: got })]);
  if (!base) { await keepBaseline(null); return; }
  // 다른 곳에서 다시 그리기 시작해 이쪽이 먼저 끝났으면 새 자료가 들어올 때까지 기다린다. 끝내 못 받았으면 직전 자료를 남겨 두고 다음에 열 때 견준다(옛 자료끼리 견줘 「달라진 것 없음」이 되지 않게).
  for (let i = 0; i < 120 && shown !== renderSeq; i++) await new Promise((res) => setTimeout(res, 500));
  if (!lastAll || shown !== renderSeq || !extAnswered) return;
  if (!st.byAuto || newFails(ownChecks(), new Set(base.fails))) showNewProblems(new Set(base.fails));
  const last = { at, diff: collectDiff(base.before, lastAll) };
  // 고친·지운 전표 → 일일 업무 보고 아래 전표 내역(사용자 2026-12-09). 분개장을 받은 때만 견준다.
  const jr = (c: Captures) => [...journalRowsByYear(c).values()].flat();   // 해별 장부 모두(1월에 올해 자리가 새해 것으로 바뀌어도 작년 전표를 고친 것을 본다)
  const le = ledgerEditsOf(jr(base.before), jr(lastAll), at);
  if (le) worklog.update((wl) => addLedgerEdit(wl, le)).catch(failed("업무일지에 기록하지 못했습니다"));
  // 기다리는 사이 새 수집을 시작했으면 그 수집의 직전 자료는 지우지 않는다(끝나고 그것으로 견준다).
  const again = beforeRun !== null && beforeRun !== kept;
  if (!again) beforeRun = null;
  // 매시간 자동 수집에서 달라진 것이 없으면 앞서 보이던 달라진 것을 그대로 둔다.
  if (!st.byAuto || !last.diff.none) { showCollectDiff(last); await backend.set(COLLECT_DIFF, last).catch(failed("수집 전후 달라진 것을 저장하지 못했습니다")); }
  if (!again) await keepBaseline(null);
}
/** 지금 보이는 자료를 다음 수집과 견줄 직전 자료로 둔다. kept = 이미 둔 것(자료가 그대로면 다시 쓰지 않음). 다 읽고 맞춰 본 자료만 둔다. */
async function keepBaseline(kept: Baseline | null) {
  if (!lastAll || shown !== renderSeq || !extAnswered || !checked || (kept && sameParts(kept.before, lastAll))) return;
  await backend.set(COLLECT_BEFORE, baselineOf(lastRead, lastAll, knownFails(ownChecks()))).catch(failed("수집 직전 자료를 저장하지 못했습니다"));
}

const COLLECT_DIFF = "lastCollectDiff";
/** 본인 확인 점검: 메뉴 옆 숫자·수집 뒤 「새 문제」가 함께 쓴다(세는 법은 report/checkActs.ts). */
const ownChecks = () => own.state().data?.model.checks ?? [];
/** 위 줄 자료 기준 시각 옆 「새 문제 n건」: 누르면 문제만 거른 점검으로. 누르거나 10분 지나면 사라진다. */
function showNewProblems(before: Set<string>) {
  const a = $("newprob") as HTMLAnchorElement, n = newFails(ownChecks(), before);
  a.textContent = n ? `새 문제 ${cnt(n)}건` : "새 문제 없음";
  a.title = a.textContent;
  a.classList.toggle("ok", !n);
  a.hidden = false;
  clearTimeout(Number(a.dataset.timer));
  a.dataset.timer = String(setTimeout(() => { a.hidden = true; }, 10 * 60_000));
  a.onclick = () => { a.hidden = true; };
}
function showCollectDiff(v: unknown) {
  const x = v as { at?: string; diff?: Diff } | null;
  $("collectdiff").innerHTML = x?.diff && typeof x.at === "string" ? renderCollectDiff(x.diff, x.at) : "";
}

/** 표 안 받기 단추도 위 「자료 수집」과 같이 켜고 끈다(확장 없음·모으는 중이면 끔). */
function syncSrcButtons() {
  const off = ($("collect") as HTMLButtonElement).disabled;
  $("sources").querySelectorAll<HTMLButtonElement>("button[data-collect-steps], button[data-collect-due]").forEach((b) => { b.disabled = off; });
}
let extVersion = "";
/** only: 받을 확장 단계 이름(항목별 받기, 확장 0.11.0부터). 없으면 전부. asked: 자료 줄 하나의 「받기」를 눌렀나(여럿을 함께 받는 단추가 아님). */
async function collect(only?: string[], asked = false) {
  const btn = $("collect") as HTMLButtonElement;
  if (only && isOlder(extVersion, "0.11.0")) {
    tell(STATUS.oneNeedsNew(extVersion));
    return;
  }
  if (only && !only.length) return;
  btn.disabled = true;
  syncSrcButtons();
  const base = lastAll && baselineOf(new Date().toISOString(), lastAll, knownFails(ownChecks()));
  const r = await ask<{ ok: boolean; started?: boolean; error?: string }>(only ? { type: "collect", only, asked } : { type: "collect" });
  if (!r.ok || !r.value?.ok) {
    // 실패 까닭마다 다르게 알린다(예전: 무엇이든 「예전 확장」, 2026-12-02 점검 21).
    tell(!r.ok && r.error === "없음" ? STATUS.noExt
      : !r.ok ? STATUS.noLink(r.error)
      : r.value == null ? STATUS.oldExt
      : STATUS.notStarted(r.value.error));
    btn.disabled = false;
    syncSrcButtons();
    return;
  }
  if (r.value.started === false) { tell(STATUS.already); watchRun(); return; }   // 이미 모으는 중(자동 수집·다른 탭): 누른 것을 말없이 버리지 않는다
  beforeRun = base;
  if (base) void backend.set(COLLECT_BEFORE, base).catch(failed("수집 직전 자료를 저장하지 못했습니다"));
  watchRun();
}

/** 「확장 받기」 칸: 설치·최신 버전과 내려받기 링크. 확장이 없어도 보인다. */
function showExtGet(installed: string) {
  $("extget-ver").textContent = `설치된 버전 ${installed} · 최신 ${EXPECTED_EXT_VERSION}`;
  const a = $("extget-link") as HTMLAnchorElement;
  a.href = EXT_ZIP_URL; a.download = extZipName(EXPECTED_EXT_VERSION);
}

/** 저장된 값이 이 화면 밖에서 바뀐 뒤(클라우드에서 합침·백업 되돌리기·다른 탭에서 저장), 그 값을 들고 있는 칸이 모두 다시 읽게 한다. 못 읽은 것이 있으면 false(설정·보고서 값은 그릴 때 읽고, 못 읽으면 그때 알리고 다음에 다시 읽는다). */
async function rereadSaved(): Promise<boolean> {
  let ok = true;
  const miss = (m: string) => (e: unknown) => { ok = false; failed(m)(e); };
  await own.loadFixes().catch(miss("점검에서 직접 정한 것을 읽지 못했습니다"));
  await payChecks.reload().catch(miss("금요일 출금 체크를 읽지 못했습니다"));
  own.reloadSettings(); reportPage.reload();
  const log = await transfer.reloadLog(), splits = await transfer.reloadSplits();
  return ok && log && splits;
}

/** 클라우드에서 받은 직접 정한 값을 이 브라우저에 더한 뒤, 그 값을 쓰는 칸이 다시 읽게 한다. */
async function applySaved(v: SavedValues | null): Promise<MergeResult | null> {
  return v && afterMerge(await mergeSaved(mergeBackend(), v));
}
const mergeBackend = () => (backend.isView() ? backend : disk);   // 합치는 쪽이 시각도 직접 옮겨 적으므로 감싸지 않은 저장소로
async function afterMerge(r: MergeResult): Promise<MergeResult> {
  if (!mergedAny(r)) return r;
  if (r.edits) await reportPage.restoreEdits(await backend.get(EDITS_KEY));   // 못 읽으면 빈 값으로 덮지 않고 멈춘다(다시 받을 때 다시 한다)
  await rereadSaved();
  return r;
}

// 같은 브라우저의 다른 탭에서 저장하면 저장된 값을 다시 읽어 다시 계산한다(2026-12-28). 올린 엑셀이 바뀌었으면 자료부터 다시 받는다.
const tabs = makeLiveSync({
  askRev: async () => fromTabs.rev,
  onChange: async () => {
    const keys = new Set(fromTabs.keys);
    fromTabs.keys.clear();
    const redo = async () => await rereadSaved() && (!keys.has(UPLOADS) ? (await recalc("data"), true) : (await showOverview(extensionReady)) !== false);
    const ok = await redo().catch((e) => { failed("다른 탭에서 저장한 값을 반영하지 못했습니다")(e); return false; });
    if (!ok) for (const k of keys) fromTabs.keys.add(k);   // 다음 시도에서 같은 것을 다시 한다
    return ok;
  },
  visible: () => canRedraw(),
});

/** 읽기 전용 보기: 내 구글 클라우드에 올려 둔 최신 자료와 정한 값으로 그린다. 이 기기 저장소와 클라우드는 바꾸지 않는다. 못 받으면 까닭을 알리고, 연결되면 다시 받는다. */
let viewLeft = false;   // 클라우드 자료를 못 받아 다시 받아야 하나
async function openView() {
  const cv = await loadCloudView(), was = viewLeft, f = $("cloudfail");
  viewLeft = !cv.ok && !cv.none;
  f.hidden = !viewLeft;
  if (!cv.ok) {
    if (cv.none) { backend.viewOnly(null); return; }   // 올려 둔 자료가 없으면 이 기기가 처음이다
    tell(STATUS.viewFailed(cv.error));
    f.textContent = "자료를 못 받음 · 다시"; f.title = `클라우드 자료를 받지 못했습니다(${cv.error}). 누르면 다시 받습니다.`;
    f.onclick = (e) => { e.preventDefault(); void again.view.now(); };
    return;
  }
  cloudView = cv.backup;
  backend.viewOnly(viewValues(cv.backup, { edits: EDITS_KEY, fixes: FIXES_KEY }));
  await rereadSaved();
  tell(STATUS.viewOnly(seoulWhen(cv.backup.madeAt) ?? cv.backup.madeAt));
  $("cloud").textContent = "자료를 새로 모으거나 값을 바꾸려면 수집 확장이 있는 PC에서 여세요.";
  if (was) await showOverview(false);
}
/** 못 보낸 것·못 받은 것을 저절로 다시(keepTrying.ts). */
const again = {
  cloud: keepTrying({ due: cloudDue, run: sendCloud }),
  log: keepTrying({ due: () => worklog.store.behind() && canRedraw(), run: () => worklog.again() }),
  view: keepTrying({ due: () => viewLeft, run: openView }),
  made: keepTrying({ due: () => claims.behind() && !backend.isView(), run: () => claims.settle() }),
};
for (const k of Object.values(again)) k.start();

async function start() {
  // 디스크가 모자랄 때 브라우저가 이 사이트 자료를 저절로 지우지 않게 청한다. 답은 브라우저가 정하고, 안 되면 지금까지와 같다.
  void navigator.storage?.persist?.().then((ok) => { if (!ok) console.info("브라우저가 자료 지킴을 받아들이지 않음"); }, (e) => console.warn("자료 지킴", e));
  await tabs.prime();   // 저장된 값을 읽기 전부터 센다(여는 사이 다른 탭이 저장한 것도 놓치지 않게)
  mountDocsPage($("docs"), () => toIso(todaySeoul()));   // 버킷만 읽고 쓰므로 자료를 기다리지 않는다
  // 사이트 데이터를 지운 브라우저라도 직접 정한 값(거래처 잇기·결산 답 등)을 클라우드 최신본에서 먼저 채운다.
  // 이것보다 먼저 클라우드에 올리면 빈 값이 최신본을 덮는다(2026-12-01 사고).
  // 못 받았으면(서버 오류) 올리기 전에 다시 받아 본다. 그래도 못 받으면 올리지 않는다(cloudBase).
  await cloudBase.ready();
  // 엑셀 업로드·백업은 확장이 없어도 쓸 수 있어야 한다(비상용).
  uploadPage = mountUploadPage($("upload"), { backend, ask: (m) => ask(m), store, fresh: (mine) => compareCloud()(mine), onChange: () => { showOverview(extensionReady); }, edits: { restore: (v) => reportPage.restoreEdits(v) }, fixes: { restore: (v) => own.restoreFixes(v) },
    settings: { restore: async (v) => { await restoreSettings(backend, v); } }, reread: rereadSaved, worklog: worklog.backup,
    // 저장 시점 되살리기: 체크·나누기·지급요청일도 바뀌므로 지급·업무일지까지 모두 다시 계산한다(코덱스 검토 업무일지 H02).
    // 견준 기록을 그대로 쥐고 있다가 고른 것만 바꾼다(그 사이 서버 기록이 바뀌어도 본 값이 들어간다).
    saved: { compare: async (name, madeAt) => {
      const o = own.state().data;
      if (!o) return "wait";   // 이름을 붙일 자료가 없으면 코드·번호로만 보여 고를 수 없다
      const got = await fetchSaved(name);
      if (!got || got.madeAt !== madeAt) return null;
      const m = o.model, v = joinPayKeys(got, yearListRows(lastAll ?? {}, "payment").rows);
      const names = lastCost ? costLeafNames(costPair(lastCost.lines, lastCost.prevLines, { year: shownYear(lastCost) ?? todaySeoul().slice(0, 4), from: 1, to: 12, founded: closingModel?.founded ?? null }, lastCost.prev2Lines)) : null;
      const rows = await compareSaved(mergeBackend(), v, { fix: o.fixOptions.look, edit: (now, then) => editPair(m, now, then, o.fixOptions.look.trade),
        account: (code) => names?.get(code), credit: (id) => closingModel?.credits.results.find((r) => r.id === id)?.name,
        team: (id) => m.teams.find((t) => t.id === id)?.name, closing: () => closing.values() ?? [] });
      return { rows, apply: async (picked) => { const r = await applyPicked(mergeBackend(), v, picked); if (r !== "moved" && mergedAny(await afterMerge(r))) { await recalc("data"); void saveCloudAgain(); } return r; } };
    } },
    view: () => { const x = excelNotes(lastAll); return { all: lastAll ?? {}, uploads: (cloudView ? withParts(cloudView.uploads) : lastUploads) ?? {}, checks: checked ? ownChecks() : [], extension: pinged ? extensionReady : null, readOnly: backend.isView(), note: x.notes.upload_journal, held: x.held }; } });
  mountDrop($("src-drop"), () => { showOverview(extensionReady); }, store, () => backend.isView());
  // 점검 줄 바로 처리(사용자 2026-12-02): [할 일로] = 업무일지 할 일(같은 줄은 한 번만), [자료 수집] = 위 「자료 수집」, [파일 올리기] = 엑셀 업로드와 같은 길.
  own.setHooks({
    weekModel: () => reportPage.nowModel("week"),
    monthModel: () => reportPage.nowModel("month"),
    monthReady: () => reportPage.monthReady(),
    closing: () => closingModel, taxSoon: () => closing.taxes()?.soon ?? null,
    todo: (key, title) => worklog.update((wl) => {
      if (wl.todos.some((x) => !x.deleted && !x.doneOn && x.fromCheck === key)) return wl;
      const now = new Date().toISOString();
      return { ...wl, todos: [...wl.todos, { id: newId("t", new Date()), title, area: checkArea(key), kind: "이슈", fromCheck: key, createdAt: now, updatedAt: now }] };
    }).then(() => drawToday()),
    todoKeys: () => new Set(worklog.todos().open.map((x) => x.fromCheck ?? "").filter(Boolean)),
    collect: () => { ($("collect") as HTMLButtonElement).click(); },
    upload: async (files) => { if (backend.isView()) return [VIEW_ONLY]; const lines = await uploadFiles(files, store); showOverview(extensionReady); return lines; },
  });
  // 수집 자료 표(2026-12-08): 줄 「받기」 = 그 묶음만, 「받을 때 된 것 받기」 = 받을 때 된 묶음만, 매일·매주·매달 묶음 = 그 주기까지(전부는 위 「자료 수집」).
  $("sources").addEventListener("click", (e) => {
    const a = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-auto]");
    if (a) {   // 매시간 자동 수집 끄기·켜기(확장이 기억한다)
      a.disabled = true;
      void ask<{ ok: boolean; auto?: RunStatus["auto"]; error?: string }>({ type: "auto", on: a.dataset.auto === "on" }).then((r) => {
        if (r.ok && r.value?.ok) lastAuto = r.value.auto; else failed("자동 수집을 바꾸지 못했습니다")(new Error(r.ok ? r.value?.error ?? "응답 없음" : r.error));
        drawData();
      });
      return;
    }
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-collect-steps], button[data-collect-due]");
    if (!b || b.disabled) return;
    const steps = b.dataset.collectSteps ?? b.dataset.collectDue;
    void collect(steps === undefined ? undefined : steps.split(",").filter(Boolean), b.dataset.collectSteps !== undefined && b.dataset.collectBundle === undefined);
  });
  const ping = await ask<{ ok: boolean; version?: string }>({ type: "ping" });
  showExtGet(!ping.ok || !ping.value?.ok ? "설치 안 됨" : ping.value.version ?? "확인 안 됨");
  pinged = true;
  extVersion = ping.ok ? ping.value?.version ?? "" : "";
  if (!ping.ok || !ping.value?.ok) {
    tell(STATUS.noExt);
    backend.viewOnly(new Map());   // 클라우드 자료를 받기 전(못 받은 동안도)에 바꾼 값이 이 기기에만 남았다가 가려지지 않게
    await openView();
    await showOverview(false);
    if (!backend.isView()) tabs.start();   // 읽기 전용 보기가 아니면 이 브라우저에 저장하는 화면이다
    return;
  }
  extensionReady = true;
  if (isOlder(ping.value.version, EXPECTED_EXT_VERSION)) {   // 안내만 띄운다. 자료 표시는 막지 않는다.
    const note = document.createElement("p");
    note.className = "status"; note.setAttribute("role", "status");
    note.append(`수집 확장이 옛 버전입니다(설치 ${ping.value.version ?? "확인 안 됨"}, 최신 ${EXPECTED_EXT_VERSION}). `);
    const link = document.createElement("a");
    link.href = EXT_ZIP_URL; link.download = extZipName(EXPECTED_EXT_VERSION); link.textContent = "확장 다운로드";
    note.append(link, "에서 새 확장을 내려받아 같은 폴더에 덮어 풀고, 크롬 확장 관리에서 새로고침한 뒤 이 화면을 새로고침해 주세요.");
    $("status").closest(".page-head")!.after(note);
  }
  tell(STATUS.linked); $("collect").title = "위하고·인트라넷에 로그인해 둔 뒤 누르세요.";
  // 확장 자료가 바뀌면(다른 탭 수집·직접 열어 본 지급 요청서·수집 도중 단계) 새로고침 없이 다시 계산한다(제안서 2차 5-2 1번, 확장 0.11.14부터).
  const live = makeLiveSync({
    askRev: async () => { const r = await ask<{ ok: boolean; rev?: number }>({ type: "rev" }); return r.ok && r.value?.ok && typeof r.value.rev === "number" ? r.value.rev : null; },
    onChange: async () => {
      const r = await ask<RunStatus & { ok: boolean }>({ type: "status" }), st = r.ok && r.value?.ok ? r.value : null;
      if (st) { lastTries = st.last; lastAuto = st.auto; }
      const done = await showOverview();
      if (done && st && !watching) await endRun(st, false);   // 이 화면이 누르지 않은 수집(자동 수집·다른 탭)
      return done;
    },
    visible: canRedraw,
    // 어느 탭에서든 수집 중이면 끝날 때까지 미룬다(단계마다 버킷에 반쯤 모은 자료를 올리지 않게).
    hold: async () => { const r = await ask<RunStatus & { ok: boolean }>({ type: "status" }); const on = !!(r.ok && r.value?.running); if (on && !watching) void watchRun(true); return on; },
  });
  await live.prime();
  // 확장이 답하지 않을 때만 멈춘다. 올린 자료만 못 읽었으면 수집 단추·바뀜 따라가기는 그대로 건다(다시 그리면 다시 읽음).
  await showOverview();
  tabs.start();
  if (!extAnswered) return;
  live.start();
  $("collect").addEventListener("click", () => { void collect(); });
  $("collect-stop").addEventListener("click", () => {
    const b = $("collect-stop") as HTMLButtonElement;
    b.disabled = true; b.textContent = "멈추는 중…";
    void ask({ type: "stop" });
  });
  showCollectDiff(await readNoted(backend, COLLECT_DIFF, "지난 수집과 달라진 것"));
  watchRun(true);   // 이미 모으는 중이면 이어서 보여 준다
}

void start().finally(() => document.body.classList.add("ready"));   // 이때부터 빈 칸은 「불러오는 중」이 아니라 정말 빈 것(20-layout.css .wait)
