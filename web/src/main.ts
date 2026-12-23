// 확장에서 모은 자료를 이 브라우저에서 받아 요약해 보인다. 계산은 브라우저에서 하고, 자료 사본은 본인 버킷에 둔다(cloud.ts).
import { lowestMonth } from "./calc/lowestMonth";
import { NO_TRADE } from "./calc/keys";
import { seoulYmd, isoAddDays, seoulIso } from "./calc/util";
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css"; // 사이트 글꼴 하나(Pretendard)를 함께 실어 어느 PC에서나 같게 보이게
import { profile, receivedAt, type Capture } from "./profile";
import { watchFit, resetFit, fitPage } from "./fit";
import { agoKo } from "./ago";
import { isOldData } from "./collectPlan";
import { labelOf, mountShell, MENUS, type FindItem } from "./shell";
import { renderOverview, renderRun, renderSources, homeFigures, stopNote, type RunStatus } from "./view";
import { inputsFromCaptures } from "./calc/fromCaptures";
import { runIntegrity, type IntegrityReport } from "./calc/integrity";
import { makeStore, indexedDbBackend, mergeCaptures, readNoted, guardedStore, type Captures } from "./localstore";
import { yearView } from "./calc/yearview";
import { mountDrop, mountUpload, uploadFiles } from "./upload/ui";
import { mountBackup } from "./backup/ui";
import { taxForReport } from "./closing/schedule";
import { makeClosing } from "./closing/ui";
import { withExpected } from "./report/derive";
import { mountOwn } from "./report/ownPage";
import { mountReport, reportNav } from "./report/reportPage";
import { mountTransfer } from "./transfer/ui";
import { makeAccountStore, type AccountStore } from "./transfer/accountStore";
import { live } from "./transfer/book";
import { makeLiveSync } from "./liveSync";
import { journalWithExcel } from "./calc/excelJournal";
import { saveToCloud, cloudLine, loadCloudView, viewBackend, viewValues } from "./cloud";
import { mountWorklog } from "./worklog/ui";
import { trackedBackend } from "./backup/savedAt";
import { fetchSaved, fetchSavedState, makeCloudBase, mergeSaved, mergedAny, type MergeResult, type SavedValues } from "./backup/saved";
import { EDITS_KEY } from "./report/edits";
import { pageTable, secTabs } from "./secTabs";
import { gapNote, mountSummary, type StepsIn } from "./summary";
import { projectFindItems } from "./findProjects";
import { figureFindItems } from "./findFigures";
import { projection, summaryWeek, unreadNote } from "./report/docs";
import { adviceKind, homeGroups, invoiceTodo, mountToday, projectGapTodos, type TodayAct, type TodayItem } from "./today";
import { mountProof } from "./proof";
import { shownYear, defaultPeriod, mountCosts } from "./costs/ui";
import { costLines } from "./costs/table";
import { flagCount, mountWatch } from "./watch/view";
import { writeNotesKind } from "./watch/notesForm";
import { buildWatch, readWatchNotes, WATCH_NOTES } from "./calc/watch";
import { mountPlanChanges } from "./planchg/ui";
import { factsFrom } from "./worklog/facts";
import { getLedger, ledgerEditsOf, ledgerFrom, nonOpOfBooks, setLedger } from "./worklog/ledger";
import { type RawRow } from "./calc/journal";
import { payReviewsFrom, recordPayApprovals, setPayReviews } from "./worklog/payreview";
import { addEvents, collectEvent, recordChecks, transferEvent } from "./worklog/events";
import { addLedgerEdit, newId, type SiteEvent } from "./worklog/model";
import { checkArea } from "./worklog/area";
import { nextTodoKey, splitNextKey } from "./worklog/todos";
import { makeRecalc, type Change } from "./recalc";
import { failed, setFailSink } from "./failNote";
import { makePayoutChecks } from "./payouts/checks";
import { goodCaptures } from "./backup/format";
import { readBackupSnapshot } from "./backup/snapshot";
import { restoreSettings } from "./backup/settings";
import type { ClosingModel } from "./closing/build";
import type { Summary } from "./profile";
import { EXPECTED_EXT_VERSION, EXT_ZIP_URL, extZipName, isOlder } from "./extversion";
import { collectDiff, renderCollectDiff, type Diff } from "./collectdiff";
import { FIXES_KEY, FIX_NAMES, isFixKind, type FixKind } from "./calc/fixes";
import { PARTS as CLOSING_PARTS } from "./closing/view";
import { chkRef } from "./report/format";
import { mountEllipsisTitle } from "./ellipsisTitle";
import { TODO_HAVE, TODO_LABEL } from "./report/checkActs";
import { amt, cnt, wonT } from "./calc/money";
setFailSink((m) => toast(m));   // 저장·읽기·다시 계산 실패를 화면 아래 한 줄로(failNote.ts)
mountEllipsisTitle();

// 읽기 전용 보기(확장이 없는 기기)에서는 값을 메모리에만 쓴다(cloud.ts viewBackend).
const disk = indexedDbBackend();
const backend = viewBackend(trackedBackend(disk));   // 직접 정한 값이 바뀔 때마다 칸별 바뀐 시각을 적는다(backup/savedAt.ts)
const store = makeStore(backend);
// 결산 답을 바꾸면 현황 「법인세 더 낼 돈」도 같이 바뀐다.
// 금요일 출금 체크: 본인 확인표·대표 보고·지급(대량이체)이 같은 체크를 쓴다(payouts/checks.ts).
const payChecks = makePayoutChecks(backend);
let closingModel: ClosingModel | null = null;
let lastCost: ReturnType<typeof costLines> | null = null;   // 비용표 단계가 정리한 장부 줄(경영 살핌이 이어 씀)
const closing = makeClosing(document.getElementById("closing")!, backend, (m) => ask(m), (m) => { closingModel = m; void recalc("closing"); void saveCloudAgain(); });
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
  async save(next) { const r = await accBase.save(next); accRead = true; void recalc("accounts"); return r; },
};
const own = mountOwn(document.getElementById("own")!, backend, () => todaySeoul(), (change: Change) => {
  // 팀 목표가 바뀌면 결산이 올해 전망(목표 합)을 다시 세므로, 이 칸이 먼저 쓴 옛 전망이면 한 번 더 그린다(대표 연간·팀장 보고가 옛 목표로 남지 않게).
  void recalc(change, ["본인 확인표"]).then(async () => { if (own.outlookStale()) { await own.show(own.state().captures).catch(failed("현황을 다시 계산하지 못했습니다")); await reportPage.show().catch(failed("대표 보고를 다시 그리지 못했습니다")); drawReportList(); } return pushForecast(); });
  void saveCloudAgain(); }, payChecks,
  () => taxForReport(closingModel?.schedule ?? []), () => (accRead ? live(accStore.current()) : null), () => closingModel?.outlooks ?? []);   // 결산 화면이 어느 해를 보여도 대표 보고는 보고하는 해의 전망
// 업무일지(#log): 서버(본인 버킷)에 저장. 현황 맨 위에 기한 지난 할 일 한 줄.
const logDrawer = document.getElementById("log-drawer")!, logScrim = document.getElementById("log-scrim")!;
const worklog = mountWorklog(document.getElementById("worklog")!, backend, {
  onChange: () => { const n = worklog.todayCount(); shell.badge("log", n ? `오늘 ${n}` : ""); drawToday(); void recalc("worklog"); },   // 경영 살핌 운영 효율 마가 업무일지를 셈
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
mountProof(document.getElementById("proof-drawer")!, [document.getElementById("page-money")!, document.getElementById("page-results")!]);
// 오늘 할 일: 본인 확인표 「확인할 것」 + 업무일지 할 일 + 결산·세금(세법 기준·30일 안 납부) + 이번 금요일 이체 파일
const summary = mountSummary(document.getElementById("summary")!, document.getElementById("today-steps")!);
// 위 3단계의 「확인할 것」 칸: 묶음 이름을 누르면 그 묶음이 시작하는 쪽으로(이 화면 안)
document.getElementById("today-steps")!.addEventListener("click", (e) => {
  const t = e.target as HTMLElement, g = t.closest<HTMLElement>("[data-home-group]"), s = t.closest<HTMLElement>("[data-home-step]");
  if (!g && !s) return;
  e.preventDefault();
  if (g) today.goGroup(g.dataset.homeGroup!);
  else today.goGroup();   // 「확인할 것」 칸 제목: 첫 묶음으로
});
const today = mountToday(document.getElementById("today-list")!, (id, how) => (how === "part" ? worklog.partTodo(id) : how === "cont" ? (({ entryId, idx }) => worklog.continueFrom(entryId, idx))(splitNextKey(id)) : worklog.finishTodo(id)), (kk) => { const [k, ...key] = kk.split("|"); own.openFix(k as FixKind, key.join("|")); }, (a) => {
  if (a.act === "seen") own.seen(a.key, a.sig ?? "");
  else if (a.act === "look") own.look(a.key, a.sig ?? "", a.todo ?? "");
  else if (a.act === "collect") ($("collect") as HTMLButtonElement).click();
  else if (a.act === "todo" && a.todo) void own.addTodo(a.key, a.todo);
});
function drawToday() {
  const t = todaySeoul().replace(/(\d{4})(\d{2})(\d{2})/, "$1-$2-$3"), m = own.state().data?.model;
  const items: TodayItem[] = [];
  const invoiced = new Set<string>();   // 「계산서 미발행」에 오른 프로젝트(프로젝트 차이에서 계산서 쪽 원인만이면 한 줄로)
  for (const [i, a] of (m?.advice ?? []).entries()) {
    const inv = a.ref.startsWith("inv-") ? m?.monthSales.invoicesDue.find((x) => `inv-${x.id}` === a.ref) : undefined;
    if (inv) { invoiced.add(inv.code); items.push(invoiceTodo(inv, a.ref, t)); continue; }
    const k = adviceKind(a.ref); items.push({ id: `adv${i}`, kind: k.kind, title: a.text, level: a.level ?? "확인", acts: [{ label: k.act, hash: `#own/${a.ref}`, pri: true }] }); }
  if (m && m.payouts.some((x) => x.checked) && m.fourWeeks.payDate >= t && !worklog.madeTransfer(m.fourWeeks.payDate))
    items.push({ id: "pay", kind: "자금", title: `${+m.fourWeeks.payDate.slice(5, 7)}월 ${+m.fourWeeks.payDate.slice(8, 10)}일 출금 대량이체 파일`, sub: "출금할 건을 확인하고 이체 파일을 만듭니다(금액은 위 「이번 금요일 출금」).", due: m.fourWeeks.payDate, acts: [{ label: "대량이체 파일", hash: "#money/pay", pri: true }] });
  if (closingModel?.lawNeeds) items.push({ id: "law", kind: "세금", title: `세법 기준 ${cnt(closingModel.lawNeeds)}개 확인`, sub: "법인세 계산에 사용하는 세율·한도 값입니다. 숫자 항목으로 바로 수정합니다.", level: "확인", acts: [{ label: "확인하기", hash: "#closing/law", pri: true }] });
  const d30 = isoAddDays(t, 30);
  for (const x of closing.taxes()?.due ?? []) {
    const d = x.date.replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3");
    if (x.state === "냄" || d > d30) continue;
    items.push({ id: `tax${x.id}`, kind: "세금", title: `${x.label} 납부`, sub: `${x.amount == null ? "금액 미확인" : `${wonT(x.amount)}`} · ${x.state}`, due: d, acts: [{ label: "세금 납부 보기", hash: "#closing/pay" }] });
  }
  // 점검에서 바로 처리할 건(사용자 2026-12-02 「점검을 했으면 처리를 바로」): 점검 「건별로 보기」의 단추를 그대로 한 줄씩.
  // 종류(고치기 종류, 없으면 확인함 열쇠 앞머리)마다 3건까지, 나머지는 점검마다 「n건 더」 한 줄(규칙 10). 고르는 것은 본인(이름으로 짐작하지 않음).
  const per: Record<string, number> = {}, restBy: Record<string, number> = {}, nameBy: Record<string, string> = {};
  const have = new Set(worklog.todos().open.map((x) => x.fromCheck ?? "").filter(Boolean));
  for (const c of m?.checks ?? []) {
    if (c.status === "ok" || c.title === "직접 정한 것") continue;
    for (const r of c.rows ?? []) {
      const fx = typeof r._fix === "string" ? r._fix : "", seen = typeof r._seen === "string" ? r._seen : "";
      const kind = fx ? fx.split("|")[0]! : seen ? seen.split(":")[0]! : r._collect ? "collect" : r._upload ? "upload" : "";
      if (!kind || (fx && !isFixKind(kind))) continue;
      per[kind] = (per[kind] ?? 0) + 1;
      if (per[kind]! > 3) { restBy[c.title] = (restBy[c.title] ?? 0) + 1; nameBy[c.title] = c.label ?? c.title; continue; }
      // 할 일 제목: 그 줄의 보이는 칸 앞 3개(날짜·거래처·금액 등). 점검 전체 한 줄이면 점검 이름.
      const whole = r.내용 === "이 점검 전체";
      const vis = Object.entries(r).filter(([k, v]) => !k.startsWith("_") && (typeof v === "number" || (typeof v === "string" && v.trim()))).slice(0, 3)
        .map(([, v]) => (typeof v === "number" ? amt(v) : String(v)));
      const what = whole ? `점검 「${c.label ?? c.title}」` : vis.length ? vis.join(" · ") : undefined;
      const sig = String(r._sig ?? ""), todoKey = seen || fx, acts: TodayAct[] = [];
      if (fx && isFixKind(kind)) acts.push({ label: FIX_NAMES[kind].act, fix: fx });
      if (r._collect) acts.push({ label: "지금 모으기", own: { act: "collect", key: "" }, pri: true });
      if (r._upload) acts.push({ label: "파일 업로드", hash: `#own/${chkRef(c.title)}`, pri: true });
      if (r._look) acts.push({ label: "보기", own: { act: "look", key: String(r._look), sig, todo: String(r._todo ?? "") } });
      else if (seen) acts.push({ label: "확인함", own: { act: "seen", key: seen, sig } });
      if (r._todo) acts.push(have.has(todoKey) ? { label: TODO_HAVE, own: { act: "todo", key: todoKey }, off: true } : { label: TODO_LABEL, own: { act: "todo", key: todoKey, todo: String(r._todo) } });
      acts.push({ label: "해당 행 보기", hash: `#own/${chkRef(c.title)}`, link: true });
      // 할 일 제목 앞머리 = 수정 종류 이름(calc/fixes FIX_NAMES 한 곳). 확인함(seen)은 여러 점검에 쓰여 그 점검 이름 + 「확인」.
      const head = !fx ? "" : kind === "seen" ? `${c.label ?? c.title} 확인` : isFixKind(kind) ? FIX_NAMES[kind].name : kind;
      const title = fx ? `${head}: ${what ?? fx.slice(kind.length + 1)}` : `${what ?? c.label ?? c.title}`;
      items.push({ id: `fix-${fx || seen || c.title}`, kind: "점검", title, sub: whole ? (c.brief ?? c.detail).split("\n")[0]!.slice(0, 80) : c.label ?? c.title, level: "확인", acts });
    }
  }
  for (const [title, rest] of Object.entries(restBy)) items.push({ id: `fixmore-${title}`, kind: "점검", title: `${nameBy[title] ?? title}: 바로 처리할 건 ${cnt(rest)}건 더`, level: "참고", acts: [{ label: "해당 행 보기", hash: `#own/${chkRef(title)}` }] });
  // 기다리는 입력(제안 9): 팀 목표·차입금 만기일·내년 예산 확정. 넣으면 내려간다. 최소 보유현금은 「확인할 것」(ref mincash)에서 온다.
  const tg = own.state().targets;
  if (m && (m.teams?.length ?? 0) > 0 && !Object.values(tg ?? {}).some((v) => Number(v) > 0))
    items.push({ id: "need-team-goal", kind: "손익·프로젝트", grp: "입력 대기", title: `${m.asOf.slice(0, 4)}년 팀 목표 입력`, sub: "팀별 매출 목표가 없어 대표 월간 보고의 목표·달성률이 비어 있습니다.", level: "확인", acts: [{ label: "입력", hash: "#own/team-goal", pri: true }] });
  // 차입금 만기일(점검 2026-12-02): 잔액이 남았는데 만기일을 모르거나, 차입금현황 만기가 지났거나, 연장 예정으로 넣은 날짜가 지났으면 넣으라고 올린다.
  for (const x of m?.loans ?? []) {
    if (!(x.balance > 0)) continue;
    const why = !x.due ? "만기일을 알 수 없어 자금 전망에 상환이 빠져 있습니다."
      : x.due < t && x.dueFrom !== "입력" ? `차입금현황 만기(${x.due})가 지났는데 잔액이 남아 있습니다. 새 만기일이나 상환 예정을 입력해 주세요.`
      : x.due < t && x.dueState === "예정" ? `연장 예정으로 넣은 만기(${x.due})가 지났습니다. 연장이 끝났으면 「연장 완료」로 바꿔 주세요.` : "";
    if (why) items.push({ id: `need-loan-${x.key ?? x.name}`, kind: "자금", title: `${x.name} 차입금 만기일 입력`, sub: why, level: "확인", acts: [{ label: "입력", hash: "#own/loans", pri: true }] });
  }
  if (closingModel && !closingModel.planConfirmed)
    items.push({ id: "need-budget", kind: "보고", title: `${closingModel.plan.year}년 예산 확정`, sub: "팀 성장률·늘릴 인원을 넣고 「이 예산으로 확정」을 누르면 실적과 비교할 수 있습니다.", level: "참고", acts: [{ label: "입력", hash: `#closing/budget/${encodeURIComponent("기준 입력·확정")}`, pri: true }] });
  // 프로젝트 차이(첫 묶음): 장부·인트라넷 이익이 다른 프로젝트마다 한 줄, 손익·프로젝트 화면 판정 그대로(사용자 카드 2026-12-17).
  const gapItems = projectGapTodos(m?.profitGap, invoiced);
  items.push(...gapItems);
  const wt = worklog.todos();
  for (const x of wt.open) items.push({ id: x.id, kind: "일지", title: x.title, sub: x.fromRoutine ? "반복 업무" : x.fromEntry ? "일지의 다음 할 일" : "업무일지 할 일", ...(x.due ? { due: x.due } : { level: "참고" as const }), acts: [{ label: "완료 처리", todo: x.id }, ...(x.fromRoutine ? [{ label: "일부 처리", todo: x.id, todoHow: "part" as const, pri: false }] : [])] });
  // 기한 지난 사안 다음 조치(할 일로 올라 있지 않은 것, 제안서 2차 6-2 8번): 누르면 그 일을 이어서 적는다.
  for (const n of worklog.lateNexts()) items.push({ id: `late:${nextTodoKey(n.entryId, n.idx)}`, kind: "일지", title: n.what, sub: `지난 다음 조치 · ${n.title}`, due: n.due, acts: [{ label: "완료 처리", todo: nextTodoKey(n.entryId, n.idx), todoHow: "cont" }] });
  const td = document.getElementById("today-date");
  if (td && t) td.textContent = `${+t.slice(5, 7)}월 ${+t.slice(8, 10)}일 ${"일월화수목금토"[new Date(t + "T00:00:00Z").getUTCDay()]}요일 · `;
  today.show(items, t, wt.doneToday, { "프로젝트 차이": gapNote(m?.profitGap, projectGapTodos(m?.profitGap).length - gapItems.length) });
  // 숫자마다 단위를 붙여 무엇을 센 것인지 보이게(2026-12-04 제안서 2번): 확인할 것은 건, 점검은 어긋난 점검 개수
  shell.badge("today", items.length ? `${cnt(items.length)}건` : "", `확인할 것 ${cnt(items.length)}건`);
  homeCount = homeGroups(items, t).map((x) => [x.g, x.rows.length] as [string, number]);
  drawSummary();
}
/** 현황 오른쪽 칸(대표 보고·법인세 예상·이번 주 자금)과 위 3단계: 각 화면이 쓰는 모델 값 그대로. */
let homeCount: [string, number][] = [];
let homeCollect: Pick<StepsIn, "have" | "total" | "at" | "stale"> = { have: 0, total: 0, at: null, stale: false };   // 「현황 숫자」에서 채움
let reportRows: () => ReturnType<typeof reportPage.list> = () => [];   // 대표 보고 화면이 준비된 뒤에 채운다
function drawSummary() {
  const os = own.state(), m = os.data?.model;
  const sw = m ? summaryWeek(m, os.st) : null;   // 자금 현황과 같은 전망(체크해 넣은 계획 없는 요청까지)
  const reports = reportRows();
  summary.show({
    gap: m?.profitGap, reports,
    tax: closingModel ? { nowPretax: closingModel.now.pretax, yearPretax: closingModel.yearEnd.pretax, nowPay: closingModel.now.payable, yearPay: closingModel.yearEnd.payable, lawNeeds: closingModel.lawNeeds ?? 0 } : null,
    week: sw?.week ?? null,
    req: sw?.req ?? { n: 0, amount: 0 },
  });
  const wk = reports.find((r) => r.open === "#report/week");
  summary.steps({ ...homeCollect, groups: homeCount, week: wk ? { period: wk.period, status: wk.status, tone: wk.tone, open: wk.open } : null });
}
addEventListener("keydown", (e) => { if (e.key === "Escape" && logDrawer.classList.contains("open") && !document.querySelector("dialog[open]")) worklog.closeDrawer(true); });   // Esc: 적던 글은 남김
/** 화면 아래 한 줄 알림(잠깐 보이고 사라짐). */
function toast(msg: string) {
  const t = document.getElementById("toast") ?? document.body.appendChild(Object.assign(document.createElement("p"), { id: "toast", className: "toast" }));
  t.setAttribute("role", "status"); t.textContent = msg; t.classList.add("on");
  clearTimeout(Number(t.dataset.timer)); t.dataset.timer = String(setTimeout(() => t.classList.remove("on"), 4000));
}
/** 사이트에서 한 일(이체 파일·보고 인쇄·고침·수집·점검)을 업무일지 후보로 남긴다. 누르기 전에는 어떤 숫자에도 들지 않는다. */
const logEvents = (evs: SiteEvent[]) => { if (evs.length) worklog.update((wl) => addEvents(wl, evs, new Date().toISOString())).catch(failed("업무일지에 기록하지 못했습니다")); };
/** 보고서 왼쪽 목록(시안 C): 이번에 낼 것·낸 것·다른 보고. 안 낸 대표 보고 수를 메뉴에.
 *  넓은 화면은 목록과 보고(A4)를 나란히 — 메뉴로 오면(#reports·#reports/list) 먼저 낼 보고를 오른쪽에 연다. 휴대폰은 목록만 한 화면. */
const wideReports = matchMedia("(min-width: 861px)");
function reportRowsNow() {
  const rows = reportPage.list();
  // 업무 보고 상태: 오늘 일지를 적었는지(시안 「어제 일 안 적음」 자리)
  const wr = rows.find((r) => r.log), n = worklog.todayCount();
  if (wr) Object.assign(wr, n ? { status: `오늘 ${cnt(n)}건 적음`, tone: "ok" } : { status: "오늘 일 아직 안 적음", tone: "warn" });
  return rows;
}
/** 왼쪽 목록만(보고서 주소를 오갈 때). 넓은 화면에서 메뉴로 오면 먼저 낼 보고로 바로 간다. */
function drawReportNav(rows = reportRowsNow()): boolean {
  if (/^#reports(\/(?!report|mgmt)[^/]*)?$/.test(location.hash) && wideReports.matches && rows.length) {   // 목록 칸 주소(#reports·#reports/list·모르는 하위)
    const first = rows.find((r) => r.open.startsWith("#report/") && r.tone !== "ok") ?? rows[0]!;
    shell.redirect(first.open);
    return false;
  }
  $("report-list").innerHTML = reportNav(rows, reportPage.printed(), location.hash);
  return true;
}
/** 목록·현황 요약·메뉴 배지(계산이 끝났을 때, 인쇄·고친 값 저장 뒤). */
function drawReportList() {
  const rows = reportRowsNow();
  if (!drawReportNav(rows)) return;
  drawSummary();
  // 시안: 대표 주간 보고를 아직 안 냈으면 제출 요일을 메뉴에.
  const wk = rows.find((r) => r.open === "#report/week");
  shell.badge("reports", wk && wk.tone !== "ok" ? "금요일" : "");
}
addEventListener("hashchange", () => { if (/^#(reports|report)(\/|$)/.test(location.hash)) drawReportNav(); });
wideReports.addEventListener("change", () => { if (/^#reports/.test(location.hash)) drawReportNav(); });
document.getElementById("report-list")!.addEventListener("click", (e) => { if ((e.target as HTMLElement).closest("[data-log-open]")) worklog.openDrawer(); });
// 인쇄·고친 값 저장은 목록 상태(제출함·수정값·낸 것)를 바꾸므로 목록·요약·배지를 다시 그린다(나란히 보이는 왼쪽 목록이 옛 상태로 남지 않게).
const reportPage = mountReport(document.getElementById("report")!, backend, () => todaySeoul(), own, () => { drawReportList(); saveCloudAgain(); }, document.getElementById("mgmt")!, (ev) => { logEvents([ev]); if (ev.type === "대표 보고 인쇄") drawReportList(); void saveCloudAgain(); });
reportRows = () => reportPage.list();
const transfer = mountTransfer(document.getElementById("transfer")!, { backend, today: () => todaySeoul(), checks: payChecks, accounts: accStore, onChecks: () => { void recalc("payouts", ["지급"]); void saveCloudAgain(); }, onSplits: () => { void saveCloudAgain(); },
  onLog: (l) => logEvents(l.map((x) => transferEvent({ madeAt: x.madeAt, payDate: x.payDate, file: x.file, items: x.items.map((i) => ({ sig: i.sig, amount: i.amount })) }))) });
// 비용표(#cost): 계정과목별 비용(분개장 그대로)과 첨부 양식 엑셀.
const costs = mountCosts(document.getElementById("cost")!, () => todaySeoul());
// 경영 살핌(#watch): 왼쪽 요약 목록 + 오른쪽 자세히·왜 늘었나. 계산은 calc/watch.ts 하나, 분개장 줄은 비용표가 읽은 것.
// 경영 살핌 직접 넣는 칸: 저장 직전 값에 고친 종류만 바꿔 쓰고(writeNotesKind), 경영 살핌만 다시 계산한다.
const watchStore = guardedStore(backend);
const watch = mountWatch(document.getElementById("watch")!, document.getElementById("watch-meta")!, {
  write: (kind, list) => writeNotesKind(backend, kind, list),
  refresh: () => recalc("notes"),
});
// 자금계획 변동(#pchg): 줄마다 처음 기록된 예정일·금액 ↔ 지금(서버 줄 기록 /api/planlog).
const planChg = mountPlanChanges(document.getElementById("pchg")!, { today: () => todaySeoul() });
let extensionReady = false;

/** 확장 프로그램 ID(extension/manifest.json 의 key 로 고정됨). */
export const EXTENSION_ID = "dbmdngfeakficegopiglhdhhlkdmcajc";

declare const chrome: { runtime?: { sendMessage?: (id: string, msg: unknown, cb: (r: unknown) => void) => void; lastError?: unknown } } | undefined;

const $ = (id: string) => document.getElementById(id)!;

// 사이트 틀(shell.ts): 메뉴 8개, 위 줄(찾기·일지 적기·자료 수집·바뀐 점). 예전 주소(#home·#own/…·#pay·#report/…)도 그대로 열린다.
const shell = mountShell({
  ownEl: $("own"),
  setOwnPart: (p) => own.setPart(p),
  onShow: (page) => { window.scrollTo(0, 0); fitPage(page); if (!/^#own\//.test(location.hash)) resetFit(page); },
  openLog: () => worklog.openDrawer(),
  findIndex,
});
// 화면 높이 고정: 요약·부분 고르기 아래만 스크롤(fit.ts)
watchFit(MENUS.map((t) => $(`page-${t}`)));

/** 어디서든 찾기(제안 4): 화면·기능·점검 항목·결산 단계와 묶음·보고서 표 이름·프로젝트·장부 거래처·미회수 채권. sub 는 「어느 메뉴 › 어느 부분」. */
function findIndex(): FindItem[] {
  const screens: FindItem[] = ([["현황 · 확인할 것", "#today"], ["업무일지", "#log"], ["자금 현황", "#money"], ["대량이체 파일", "#money/pay"], ["자금계획 변동", "#money/pchg"], ["매출·이익", "#results/pl"], ["프로젝트 수익률", "#results/proj"], ["비용표", "#results/cost"], ["경영 살핌", "#watch"],
    ["보고서", "#reports"], ["대표 주간 보고", "#report/week"], ["대표 월간 보고", "#report/month"], ["대표 연간 보고", "#report/year"], ["경영관리 보고", "#mgmt"], ["업무 보고", "#log/report"], ["결산·세금", "#closing"], ["자료 수집", "#data"], ["점검", "#data/checks"], ["엑셀 올리기·백업", "#data/upload"]] as const)
    .map(([title, hash]) => ({ kind: "화면", title, hash }));
  // 일지 적기: 어디서든 가운데 팝업(사용자 결정 「안 2」), 화면은 그대로
  screens.splice(2, 0, { kind: "기능", title: "일지 작성", sub: "가운데 팝업 · J 키", hash: "#log", run: () => worklog.openDrawer() });
  // 기능: 화면 깊이 있는 단추·입력 칸으로 바로
  const fns: FindItem[] = ([[FIX_NAMES.trades.name, "자료 수집 › 점검", "#data/checks"], [FIX_NAMES.projects.name, "자료 수집 › 점검", "#data/checks"], [FIX_NAMES.planPairs.name, "자료 수집 › 점검", "#data/checks"], ["직접 정한 것 되돌리기", "자료 수집 › 점검", `#own/${chkRef("직접 정한 것")}`],
    ["최소 보유현금", "자금 현황 › 4주", "#own/mincash"], ["거래처 계좌", "자금 현황 › 대량이체 파일", "#money/pay"], ["팀 목표", "손익·프로젝트 › 프로젝트", "#own/team-goal"], ["예산 확정", "결산·세금 › 예산·보고", `#closing/budget/${encodeURIComponent("기준 입력·확정")}`],
    ["세법 기준 값 수정", "결산·세금 › 세법 기준", "#closing/law"], ["세금 납부 일정", "결산·세금", "#closing/pay"], ["백업 다운로드", "자료 수집 › 엑셀 업로드·백업", "#data/upload"], ["엑셀 업로드", "자료 수집 › 엑셀 업로드·백업", "#data/upload"], ["확장 다운로드", "자료 수집 › 수집 자료", "#data/sources"]] as const)
    .map(([title, sub, hash]) => ({ kind: "기능", title, sub, hash }));
  const m = own.state().data?.model;
  // 「거래처 잇기」는 실제 점검 이름으로(못 찾으면 점검 화면)
  const tc = m?.checks.find((c) => (c.rows ?? []).some((r) => String(r._fix ?? "").startsWith("trades|")));
  fns[0] = { ...fns[0]!, hash: tc ? `#own/${chkRef(tc.title)}` : "#data/checks" };
  const pc = m?.checks.find((c) => (c.rows ?? []).some((r) => String(r._fix ?? "").startsWith("projects|")));
  if (pc) fns[1] = { ...fns[1]!, hash: `#own/${chkRef(pc.title)}` };
  const pp = m?.checks.find((c) => (c.rows ?? []).some((r) => /^(planPairs|vouchers)\|/.test(String(r._fix ?? ""))));
  if (pp) fns[2] = { ...fns[2]!, hash: `#own/${chkRef(pp.title)}` };
  const st3: Record<string, string> = { fail: "불일치", unknown: "미확인", ok: "통과" };
  const checks: FindItem[] = (m?.checks ?? []).map((c) => ({ kind: "점검", title: c.title, sub: `자료 수집 › 점검 · ${st3[c.status] ?? ""}`, hash: `#own/${chkRef(c.title)}` }));
  // 결산 단계·묶음: 그려진 화면에서 읽는다(묶음은 자료에 따라 달라짐)
  const closingItems: FindItem[] = [];
  document.querySelectorAll<HTMLElement>("#page-closing .cpart[data-part]").forEach((cp) => {
    const part = cp.dataset.part!, name = CLOSING_PARTS.find(([p]) => p === part)?.[1] ?? part;
    closingItems.push({ kind: "결산", title: name, sub: "결산·세금", hash: `#closing/${part}` });
    cp.querySelectorAll<HTMLElement>(".subnav .sub-btn").forEach((b) => { const t = b.textContent?.trim(); if (t) closingItems.push({ kind: "결산", title: t, sub: `결산·세금 › ${name}`, hash: `#closing/${part}/${encodeURIComponent(t)}` }); });
  });
  // 보고서 표 이름: 마지막으로 연 보고(대표·경영관리)의 제목들
  const reportItems: FindItem[] = [];
  for (const [id, hash, label] of [["report", lastReportHash, "보고서"], ["mgmt", "#mgmt", "경영관리 보고"]] as const) {
    if (!hash) continue;
    const seen = new Set<string>();
    document.querySelectorAll<HTMLElement>(`#${id} h2, #${id} h3`).forEach((h) => { const t = (h.textContent ?? "").replace(/\s+/g, " ").trim(); if (t && t.length <= 40 && !seen.has(t)) { seen.add(t); reportItems.push({ kind: "보고서 표", title: t, sub: id === "report" ? labelOf(hash) : label, hash }); } });
  }
  // 프로젝트·거래처·미회수 채권·대표 보고는 찾기 목록에서 바로 답이 보인다(사용자 선택 2026-12-02). 값은 각 화면과 같은 모델에서.
  const projects = projectFindItems(m);
  const named = (t: { client: string }) => !!t.client && t.client !== NO_TRADE;
  // 거래처 탭과 같은 줄(코드로 이은 것)이 있으면 미수·다음 입금·미지급까지. 없으면 이름으로 미수를 다시 셈하지 않는다(코드로만 잇기, 코덱스 검토 화면 틀 M15).
  const clientMore = (id: string): [string, string][] => { const c = m?.clients?.find((q) => q.id === id);
    return c ? [["미수", c.ar ? wonT(c.ar) : "없음"], ["약속일 지난 미수", c.arLate ? wonT(c.arLate) : "없음"], ["다음 입금 예정", c.nextIn ? `${c.nextIn.date.slice(5).replace("-", "/")} · ${wonT(c.nextIn.amount)}` : "없음"], ["미지급", c.ap ? wonT(c.ap) : "없음"]] : []; };
  const trades: FindItem[] = [...(m?.trades.sales ?? []).filter(named).map((t) => {
      return { kind: "거래처", title: t.client, sub: "매출처", hash: m?.clients?.some((q) => q.id === t.id) ? `#own/cl-${t.id}` : `#own/sale-${t.id}`, ans: `올해 매출 ${wonT(t.ytd)}`, detail: [["올해 매출", wonT(t.ytd)], [`${m!.trades.monthLabel} 매출`, wonT(t.month)], ...clientMore(t.id)] as [string, string][] }; }),
    ...(m?.trades.purchases ?? []).filter(named).map((t) => ({ kind: "거래처", title: t.client, sub: "매입처", hash: `#own/buy-${t.id}`, ans: `올해 매입 ${wonT(t.ytd)}`, detail: [["올해 매입", wonT(t.ytd)], [`${m!.trades.monthLabel} 매입`, wonT(t.month)]] as [string, string][] }))];
  const ar: FindItem[] = (m?.overdue ?? []).map((x) => ({ kind: "미회수 채권", title: x.client, sub: `${cnt(x.daysLate)}일 지남`, hash: `#own/ar-${x.id}`, ans: `${wonT(x.amount)} · ${cnt(x.daysLate)}일 지남`, detail: [["금액", wonT(x.amount)], ["약속일", x.dueDate], ["지난 날", `${cnt(x.daysLate)}일`]] as [string, string][] }));
  // 대표 보고: 화면 목록의 줄에 기간·제출 상태를 답으로
  const rr = reportRows();
  for (const s2 of screens) { const row = rr.find((q) => q.open === s2.hash); if (row) { s2.ans = row.status; s2.detail = [["기간", row.period], ["상태", row.status]]; } }
  // 핵심 숫자(제안서 13번): 첫 화면 법인세 칸·자금 현황과 같은 값(결산 모델, projection)을 옮겨 적기만.
  const os = own.state(), pj = m && os.st ? projection(m, os.st) : null;
  const figures = figureFindItems({
    tax: closingModel ? { nowPretax: closingModel.now.pretax, yearPretax: closingModel.yearEnd.pretax, nowPay: closingModel.now.payable, yearPay: closingModel.yearEnd.payable } : null,
    cash: m && pj ? { opening: m.fourWeeks.opening, payDate: m.fourWeeks.payDate, payTotal: pj.payTotal, low: pj.low, payNote: unreadNote(m) } : null,
  });
  return [...screens, ...figures, ...fns, ...checks, ...closingItems, ...reportItems, ...projects, ...trades, ...ar];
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

fetch("/api/me").then((r) => (r.ok ? r.json() : null)).then((me) => { if (me) $("who").textContent = me.email; }).catch(() => {});

// 확장이 모은 자료 + 엑셀로 올린 자료를 합쳐 보인다. 확장이 없거나 답이 없어도 올린 자료는 보인다.
let renderSeq = 0;   // 늦게 끝난 옛 그리기가 새 결과를 덮지 않게 한다
let lastExt: Captures | null = null;   // 읽기 실패 때 표시용
let backupExt: Captures | null = null; // 이번 화면에서 확장·업로드를 모두 읽어야 다시 보낼 수 있다
let lastUploads: Captures | null = null;   // 마지막으로 읽은 올린 자료(읽기 실패 때 계속 쓸 때)
let extAnswered = false;   // 마지막 그리기에서 확장이 자료를 주었는지(올린 자료 읽기 실패와 따로 본다)

/** 본인이 정한 값(대표 보고 고친 값·직접 정한 것·설정·체크)이 바뀌면 같은 자료와 함께 본인 클라우드에 다시 올린다(확장 자료를 받은 적 있을 때만).
 *  잇달아 바꾸면 마지막 것만 2초 뒤 한 번 올린다. */
let cloudTimer: ReturnType<typeof setTimeout> | undefined;
function saveCloudAgain() { clearTimeout(cloudTimer); cloudTimer = setTimeout(() => { void saveCloudNow(); }, 2000); }
/** 클라우드 저장 결과: 자료 수집 화면 한 줄 + 실패면 어느 화면에서나 보이게 위 줄에 표시(2026-12-02 점검 23). */
function showCloud(r: Parameters<typeof cloudLine>[0], now: Date) {
  $("cloud").textContent = cloudLine(r, new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit" }).format(now));
  const f = $("cloudfail");
  f.hidden = !r || r.ok;
  if (r && !r.ok) f.title = `내 구글 클라우드에 올리지 못했습니다(${r.error}). 자료는 이 PC에 그대로 있습니다.`;
}
/** 클라우드 최신본을 이 브라우저에 더한 뒤에만 올린다(시작 때 못 받았으면 올리기 전에 다시 받음, 코덱스 검토 화면 틀 H05). */
const cloudBase = makeCloudBase(() => fetchSavedState(), async (v) => {
  const r = await applySaved(v);
  if (r && mergedAny(r)) await recalc("data");   // 시작 뒤 늦게 받아 더했으면 모든 화면을 다시(시작 때는 자료가 아직 없어 그냥 지나감)
});
/** 확장 자료·올린 자료·직접 정한 값을 본인 클라우드에 올린다. 어느 하나라도 못 읽었으면 올리지 않는다(빈 값이 최신본을 덮지 않게). */
async function saveCloudNow() {
  const extension = backupExt, seq = renderSeq, now = new Date();
  if (!extension || backend.isView()) return;
  try {
    if (!(await cloudBase.ready())) { showCloud({ ok: false, error: "클라우드에 올려 둔 값을 받지 못해 올리지 않았습니다. 새로고침해 보세요" }, now); return; }
    const data = await readBackupSnapshot(backend);
    if (seq !== renderSeq || backend.isView()) return;
    const r = await saveToCloud({ extension, ...data, now });
    if (seq === renderSeq) showCloud(r, now);
  } catch (e) { if (seq === renderSeq) showCloud({ ok: false, error: `이 브라우저 값을 읽지 못해 올리지 않았습니다: ${String((e as Error)?.message ?? e)}` }, now); }
}

/** 읽기 전용 보기로 받은 자료(확장이 없는 기기). 있으면 확장·이 기기 자료 대신 이것으로 그린다. */
let cloudView: import("./backup/format").Backup | null = null;

async function showOverview(extensionOk = true) {
  const seq = ++renderSeq;
  backupExt = null;
  // 읽기에 실패하면 빈 자료로 바꾸지 않고 마지막으로 받은 자료를 그대로 쓴다(장부가 계산에서 통째로 빠지지 않게, 코덱스 검토 화면 틀 H06).
  // 이때는 클라우드에 올리지 않고 예상 기록도 남기지 않으며, false 를 돌려 다음 확인에서 다시 받게 한다.
  let ok = true;
  let uploads: Captures;
  if (cloudView) uploads = cloudView.uploads;
  else {
    try { uploads = await store.loadUploads(); if (seq !== renderSeq) return false; lastUploads = uploads; }
    catch (e) { ok = false; uploads = lastUploads ?? {}; $("status").textContent = `올린 엑셀 자료를 읽지 못해 마지막으로 읽은 자료로 보여 줍니다(${String((e as Error)?.message ?? e)}). 새로고침해 보세요.`; }
  }
  if (seq !== renderSeq) return false;
  let fromExt: Captures = cloudView ? cloudView.extension : {};
  extAnswered = false;
  if (extensionOk) {
    const r = await ask<{ ok: boolean; captures: Record<string, Capture> }>({ type: "getAll" });
    if (seq !== renderSeq) return false;
    if (r.ok && r.value?.ok && goodCaptures(r.value.captures)) { fromExt = r.value.captures; lastExt = fromExt; extAnswered = true; }   // 받으면 바로 기억한다(올린 자료 읽기가 실패해도)
    else {
      ok = false;
      fromExt = lastExt ?? {};
      $("status").textContent = `확장 프로그램에서 자료를 받지 못했습니다(${r.ok ? "응답 없음" : r.error}). ${lastExt ? "마지막으로 받은 자료로 보여 줍니다. " : ""}새로고침해 보세요.`;
    }
  }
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
  lastAll = all;
  summaries = profile(bookJournal(all));   // 분개장 받은 때·줄 수는 계산에 쓰는 그해 조각으로(전수 조사 A1)
  await own.loadFixes().catch(failed("점검에서 직접 정한 것을 읽지 못했습니다"));
  await payChecks.load().catch(failed("금요일 출금 체크를 읽지 못했습니다"));
  await recalc("data");
  // 예상 기록: 확장에서 자료를 받았을 때만 남기고, 새로 남겼으면 클라우드에도 올린다.
  if (extensionOk && ok && (await reportPage.record().catch((e) => { failed("예상 기록을 남기지 못했습니다")(e); return false; }))) void saveCloudAgain();
  return ok;
}

let lastAll: Captures | null = null;
/** 분개장만 계산이 쓰는 그해 조각으로 바꾼 사본(yearView 가 고른 것, betterJournalPart). 받은 때·엑셀 「계산에 씀」·수집 전후·고친 전표가 계산과 같은 조각을 보게(전수 조사 A1 리뷰). */
function bookJournal(c: Captures): Captures {
  const j = yearView(c, todaySeoul()).captures.wehago_journal;
  const out: Captures = { ...c };
  if (j) out.wehago_journal = j; else delete out.wehago_journal;
  return out;
}
/** 올린 엑셀 분개장을 계산에 쓴 달(확장 것보다 늦게 받은 달만, 사용자 카드 2026-12-11). */
function excelNotes(c: Captures | null): Record<string, string> {
  if (!c) return {};
  const b = bookJournal(c);
  const { months, issues } = journalWithExcel(b.wehago_journal, b.upload_journal);
  const notes = [...issues];
  if (months.length) notes.push(`계산에 씀: ${months.map(m => `${m.slice(0, 4)}년 ${+m.slice(4)}월`).join(", ")}`);
  return notes.length ? { upload_journal: notes.join(" · ") } : {};
}
let summaries: Summary[] = [];
let lastIntegrity: ReturnType<typeof integrityOf> = null;

// 「다시 계산」 한 곳(recalc.ts). 무엇이 바뀌든 여기를 거쳐 같은 자료·같은 직접 정한 것으로 모든 화면을 다시 그린다.
const recalc = makeRecalc([
  { name: "자료", run: () => { $("sources").innerHTML = renderSources(summaries, Date.now(), excelNotes(lastAll)); syncSrcButtons();   // 함께 받는 자료 묶음 12줄 + 받을 때 추천(2026-12-08)
    $("overview").innerHTML = renderOverview(summaries);
    // 자료를 펼치면 칸 표를 화면 높이에 맞춘 쪽으로(한 번에 하나만 열린다).
    $("overview").querySelectorAll<HTMLDetailsElement>(".src-grid > details").forEach((d) => d.addEventListener("toggle", () => { if (d.open) pageTable(d.querySelector("table"), 12); }));
    // 받은 자료와 자료별 칸을 작은 탭으로(사용자 2026-12-02 「스크롤 계속 내리게 하지 마」).
    const sp = ($("sources").closest(".stab-body")?.parentElement ?? $("sources").parentElement) as HTMLElement | null;   // 두 번째부터는 묶음 안에 있다
    // 「확장 받기」·저장 상태는 받은 자료 탭에 둔다(자료별 칸 앞으로 옮긴 뒤 나눔, 처음 한 번).
    if (sp && !sp.querySelector(":scope > .stabs")) $("overview").before($("cloud"), $("extget"));
    secTabs(sp, "data-sources", [{ title: "수집 자료", start: "#src-drop" }, { title: "자료별 항목", start: "#overview" }]); } },
  // 지급(대량이체): 자금계획 원문과 금요일 출금 체크를 쓴다.
  { name: "지급", run: ({ all }) => transfer.show(all) },
  { name: "업무일지", run: ({ all, fixes }) => {
    try {
      const inp = inputsFromCaptures(all, fixes);
      // 올해 장부가 아직 비어 있는 1월 초에도 작년 장부로 업무 보고를 낸다(코덱스 검토 화면 틀 M03).
      // 받은 날은 확장 분개장을 받은 때: 올린 엑셀 줄에는 입력 시각이 없어 입력 건수·소요일에 들어가지 않는다.
      const prevRows = inp.prevJournalRows ?? [];
      const lg = inp.journalRows.length || prevRows.length ? ledgerFrom(inp.journalRows, receivedAt(all.wehago_journal) || null, { rows: prevRows, at: receivedAt(all.wehago_journal_prev) || null }) : null;
      // 영업외 수익(부서 코드별): 업무 실적 및 성과 보고에 경영관리 성과로(사용자 2026-12-01). 올해·작년 분개장(중복 뺀 줄, 보고 기간으로 거름).
      if (lg) lg.nonOp = nonOpOfBooks(inp.journalRows, inp.prevJournalRows);
      setLedger(lg);
      const pat = receivedAt(all.intranet_payments) || null;
      const pr = inp.paymentRows?.length ? payReviewsFrom(inp.paymentRows, pat) : null;
      setPayReviews(pr);
      // 승인 확인일 남기기(사용자 2026-12-01): 수집한 날(서울)에 처음 수락완료로 본 번호.
      if (pr && pat) { const seen = seoulIso(pat); worklog.update((wl) => recordPayApprovals(wl, pr, seen)).catch(failed("업무일지에 기록하지 못했습니다")); }
    } catch (e) { setLedger(null); setPayReviews(null); failed("업무 보고용 장부·지급 요청을 계산하지 못했습니다")(e); }
    worklog.setData(factsFrom(all, fixes));
  } },
  { name: "점검", run: ({ all, fixes }) => {
    const report = integrityOf(all, fixes);
    lastIntegrity = report;
    // 점검 목록은 자료 수집 › 점검의 표 하나(본인 확인표 점검 칸)로 보인다(제안 3). 여기서는 날마다 남기기만.
    // 정합성 점검 결과를 날마다 남긴다(상태가 바뀐 날만). 사안의 발견일·해소일 후보가 된다.
    if (report && !("error" in report)) worklog.update((wl) => recordChecks(wl, todaySeoul().replace(/(\d{4})(\d{2})(\d{2})/, "$1-$2-$3"), report.checks.map((c) => ({ id: c.id, title: c.title, status: c.status })))).catch(failed("업무일지에 기록하지 못했습니다"));
  } },
  // 비용표는 분개장·시산표만 쓴다(직접 정한 것과 무관). 정리한 줄(costLines)은 경영 살핌이 다시 정리하지 않고 이어 쓴다.
  { name: "비용표", run: ({ all, fixes }) => { lastCost = costLines(all, fixes); costs.show(lastCost); } },
  { name: "자금계획 변동", run: ({ all, fixes, change }) => planChg.show(all, fixes, change) },
  // 최소 보유현금·팀 목표·차입금 만기만 바뀐 때는 결산 칸에 적던 글을 지키며 다시 그린다.
  // 결산은 장부·시산표·초기이월과 본인이 정한 값(최소 보유현금·팀 목표·차입금 만기)을 쓴다(직접 정한 것·금요일 출금과 무관). 결산 답은 결산 칸이 스스로 다시 그린다.
  { name: "결산", run: async ({ all, change }) => { closingModel = await (change === "settings" ? closing.refresh() : closing.show(all)).catch((e) => { failed("결산을 다시 계산하지 못했습니다")(e); return null; }); } },
  { name: "본인 확인표", run: async ({ all }) => {
    await own.show(all).catch(failed("현황을 다시 계산하지 못했습니다"));
    shell.refresh();
    await pushForecast();
  } },
  // 경영 살핌: 비용표가 정리한 장부 줄 + 결산 모델의 남은 달 예상(remain)·현금흐름표(cash) + 본인 확인표 모델의 손익분기·회수 성적표·프로젝트·팀 목록 + 업무일지 화면이 읽은 일지 + 업무일지 단계가 만든 장부 전표 목록(getLedger). 모두 이미 계산·읽은 것을 받기만 한다.
  // 기간 = 올해 1월 ~ 마감한 지난달(비용표 기본 기간과 같은 함수). 해는 장부의 해(1월 초 결산 전엔 작년). 다른 해를 보고 있는 결과는 쓰지 않는다.
  { name: "경영 살핌", run: async () => {
    const c = lastCost;
    const year = (c && shownYear(c)) ?? todaySeoul().slice(0, 4), per = defaultPeriod(year, todaySeoul());
    const om = own.state().data?.model;
    // 직접 넣은 칸(정부지원금 조건 등)은 설정의 한 값, 꼴 검사는 readWatchNotes 하나.
    // 못 읽었으면(null) 계산은 빈 값, 입력 표는 잠근다(빈 표를 저장해 저장된 조건을 지우지 않게). 못 읽음 판정은 guardedStore 한 곳.
    const read = await watchStore.get(WATCH_NOTES, "경영 살핌에 직접 넣은 칸");
    const shownNotes = watchStore.ok(WATCH_NOTES) ? readWatchNotes(read) : null, notes = shownNotes ?? readWatchNotes(null);
    const w = c && c.lines.length ? buildWatch({ lines: c.lines, prevLines: c.prevLines, year, ...per, today: todaySeoul(), notes,
      ...(closingModel && String(closingModel.st.year) === year ? { remain: closingModel.remain, cash: closingModel.cash ?? null } : { remain: null, cash: null }),
      ...(om && om.asOf.slice(0, 4) === year ? { breakeven: om.breakeven ?? null, scorecard: om.scorecard ?? null, projects: om.projects, teams: om.teams, requests: om.requestVsEvent ?? null, loans: om.loans ?? null, minCash: om.minCash, cards: om.cardUses ?? null } : { breakeven: null, scorecard: null, projects: null, teams: null, requests: null, loans: null, minCash: null, cards: null }), worklog: worklog.current(), ledger: getLedger() }) : null;
    watch.show(w, { year, ...per }, shownNotes);
    const n = w ? flagCount(w.rows) : 0;
    shell.badge("watch", n ? `주의 ${cnt(n)}` : "", `주의 표시 ${cnt(n)}개`);
  } },
  { name: "대표 보고", run: async () => { await reportPage.show().catch(failed("대표 보고를 다시 그리지 못했습니다")); drawReportList(); } },
  { name: "현황 숫자", run: () => {
    const r = lastIntegrity;
    const hf = homeFigures(summaries, r && !("error" in r) ? r : null, closingModel ? closingModel.yearEnd.payable : null, closingModel?.lawNeeds ?? 0);
    // 자료 수집 숫자 3칸 → 탭 옆 작은 숫자(제안 6). 점검 문제 수는 점검 표의 「어긋남」과 같은 셈.
    const fails = own.state().data ? ownFails().length : null;
    const sn = (id: string, txt: string) => { const e = $(id); e.textContent = txt; e.hidden = !txt; };
    sn("sn-sources", `${hf.have}/${hf.total}`);
    sn("sn-checks", fails ? `불일치 ${cnt(fails)}개` : "");
    $("sn-checks").title = fails ? `불일치 점검 ${cnt(fails)}개` : "";
    // 메뉴 옆 작은 표시와 위 줄 자료 기준 시각
    homeCollect = { have: hf.have, total: hf.total, at: hf.coreAt ?? null, stale: !!hf.coreAt && isOldData(hf.coreAt) };
    drawToday();
    shell.badge("closing", closingModel?.lawNeeds ? `확인 ${closingModel.lawNeeds}` : "");
    shell.badge("data", fails ? `불일치 ${cnt(fails)}개` : "", `불일치 점검 ${cnt(fails)}개`);
    // 기준 시각 = 분개장·자금계획·지급요청서 중 가장 오래된 것(제안서 2차 5-2 4번). 자료별 「n시간 전」은 왼쪽 아래에.
    const at = hf.coreAt, stale = !!at && isOldData(at);
    const each = hf.core.map((c) => `${c.label} ${c.at ? agoKo(c.at).replace(/^ · /, "") : "없음"}`).join("<br>");
    // 1월 첫 전표 전·위하고 이월 전이면 무엇을 기준으로 셌는지 한 줄(calc/yearview.ts).
    const book = lastAll ? yearView(lastAll, todaySeoul()).book : null;
    const bookTag = book && book.year !== book.todayYear ? ` · ${book.year}년 말 기준` : book?.selfCarried ? ` · ${+book.year - 1}년 말 잔액으로 이월` : "";
    shell.asOf((cloudView ? "읽기 전용 · " : "") + (at ? `${whenKo(at)} 수집${agoKo(at)}${stale ? " · 자료가 오래됨" : ""}` : "아직 수집 안 함") + bookTag, (at ? `자료 기준 <b>${whenKo(at)}</b><br><span title="수집 자료 ${hf.have} / ${hf.total}">${each}</span>` : "") + (book?.note ? `<br>${book.note}` : ""), stale);
  } },
  // 계산은 해별로 가른 자료로(calc/yearview.ts). 받은 자료(lastAll)는 자료 화면·수집 차이·클라우드에 그대로 쓴다.
], () => ({ all: lastAll && yearView(lastAll, todaySeoul()).captures, fixes: own.fixes() }));

/** 배당 판단 「함께 본 것」: 6개월 자금 전망에서 예상 입출금까지 넣은 가장 낮은 달말 잔액을 결산 칸에 넘긴다(값이 같으면 결산 칸은 다시 그리지 않음). */
async function pushForecast() {
  const six = withExpected(own.state().data?.model.sixMonths ?? []);
  const low = lowestMonth(six, "endExp");
  await closing.setForecast(low ? { month: low.month, balance: low.endExp } : null).catch(failed("배당 판단에 자금 전망을 넘기지 못했습니다"));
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
function whenKo(iso: string) { const d = new Date(iso); if (isNaN(+d)) return iso; const p = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d); const g = (t: string) => p.find((x) => x.type === t)?.value ?? ""; return `${g("month")}월 ${g("day")}일 ${g("hour")}:${g("minute")}`; }
/** 「 · 3시간 전」 */
/** 오늘(서울) YYYYMMDD. */
function todaySeoul() { return seoulYmd(Date.now()); }

// 정합성 점검: 위하고 분개장·시산표·초기이월 중 하나라도 있으면 브라우저 안에서 계산한다.
function integrityOf(all: Captures, fixes: ReturnType<typeof own.fixes>): IntegrityReport | { error: string } | null {
  const inp = inputsFromCaptures(all, fixes);
  if (!inp.journalRows.length && !inp.opening && !inp.trial) return null;
  try { return runIntegrity(inp, todaySeoul()); }
  catch (e) { return { error: String((e as Error).message ?? e) }; }
}

/** 글을 적는 칸인가(체크 칸·단추·고르기 칸은 아님). */
function typing(el: Element | null): boolean {
  if (el instanceof HTMLTextAreaElement) return true;
  return el instanceof HTMLInputElement && !["checkbox", "radio", "button", "submit", "reset", "file", "range", "color"].includes(el.type);
}

// 진행 상황을 1초마다 묻고, 끝나면 살펴보기를 다시 그린다.
// 처음 열 때(idleSkip)는 막 그렸으므로 수집 중이 아니었으면 다시 그리지 않는다(같은 계산 두 번, 2026-12-16 점검).
async function watchRun(idleSkip = false) {
  const btn = $("collect") as HTMLButtonElement;
  let sawRunning = false;
  for (;;) {
    const r = await ask<RunStatus & { ok: boolean }>({ type: "status" });
    if (!r.ok || !r.value?.ok) { btn.disabled = false; ($("collect-stop") as HTMLButtonElement).hidden = true; syncSrcButtons(); return; }
    // 모으는 동안은 모든 단계, 끝나면 못 한 단계만 남긴다(나머지는 '모은 자료' 표에 있음).
    $("run").innerHTML = renderRun(r.value.running ? r.value : { ...r.value, steps: r.value.steps.filter((s) => s.state === "못 함" || s.state === "일부 못 함" || s.state === "멈춤") });
    btn.disabled = r.value.running;
    syncSrcButtons();
    btn.textContent = r.value.running ? "수집 중…" : "자료 수집";
    // 수집 중단(확장 0.11.5부터): 모으는 동안만 「자료 수집」 옆에. 누르면 받던 단계가 정리될 때까지 「멈추는 중…」.
    const stop = $("collect-stop") as HTMLButtonElement;
    stop.hidden = !r.value.running || isOlder(extVersion, "0.11.5");
    stop.disabled = !!r.value.stopping;
    stop.textContent = r.value.stopping ? "멈추는 중…" : "수집 중단";
    if (!r.value.running) {
      // 이번에 실제로 모으고 끝난 때만 업무일지 후보로(이미 끝나 있던 것은 빼고).
      if (sawRunning) logEvents([collectEvent({ at: new Date().toISOString(), sources: r.value.steps.filter((x) => x.state === "끝" || x.state === "일부 못 함").length })]);
      if (sawRunning || !idleSkip) await showOverview();
      if (sawRunning && stopNote(r.value.steps)) $("status").textContent = stopNote(r.value.steps);
      // 수집 뒤 「새 문제 n건」(제안 8): 수집 전에 없던 어긋남만 센다.
      if (sawRunning && failsBefore) showNewProblems(failsBefore);
      // 수집 전후 달라진 것: 「자료 수집」을 누르기 직전 자료와 방금 받은 자료를 견준다(마지막 한 번 것을 이 브라우저에 둔다).
      if (sawRunning && beforeCollect && lastAll) {
        const last = { at: new Date().toISOString(), diff: collectDiff(bookJournal(beforeCollect), bookJournal(lastAll)) };
        // 고친·지운 전표 → 업무일지 하루 흐름(사용자 2026-12-09). 분개장을 받은 때만 견준다.
        const jr = (c: Captures) => Object.values(bookJournal(c).wehago_journal?.parts ?? {}).flatMap((p) => p.rows as RawRow[]);
        const le = ledgerEditsOf(jr(beforeCollect), jr(lastAll), last.at);
        if (le) worklog.update((wl) => addLedgerEdit(wl, le)).catch(failed("업무일지에 기록하지 못했습니다"));
        beforeCollect = null;
        showCollectDiff(last);
        void backend.set(COLLECT_DIFF, last).catch(failed("수집 전후 달라진 것을 저장하지 못했습니다"));
      }
      return;
    }
    sawRunning = true;
    await new Promise((res) => setTimeout(res, 1000));
  }
}

const COLLECT_DIFF = "lastCollectDiff";
let failsBefore: Set<string> | null = null;
/** 본인 확인 점검 중 어긋남(점검 표 「불일치」): 메뉴 옆 숫자·수집 뒤 「새 문제」가 함께 쓴다. */
function ownFails() { return (own.state().data?.model.checks ?? []).filter((c) => c.status === "fail"); }
const failTitles = () => new Set(ownFails().map((c) => c.title));
/** 위 줄 자료 기준 시각 옆 「새 문제 n건」: 누르면 문제만 거른 점검으로. 누르거나 10분 지나면 사라진다. */
function showNewProblems(before: Set<string>) {
  failsBefore = null;
  const a = $("newprob") as HTMLAnchorElement, n = [...failTitles()].filter((t) => !before.has(t)).length;
  a.textContent = n ? `새 문제 ${cnt(n)}건` : "새 문제 없음";
  a.classList.toggle("ok", !n);
  a.hidden = false;
  clearTimeout(Number(a.dataset.timer));
  a.dataset.timer = String(setTimeout(() => { a.hidden = true; }, 10 * 60_000));
  a.onclick = () => { a.hidden = true; };
}
let beforeCollect: Captures | null = null;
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
/** only: 받을 확장 단계 이름(항목별 받기, 확장 0.11.0부터). 없으면 전부. */
async function collect(only?: string[]) {
  const btn = $("collect") as HTMLButtonElement;
  if (only && isOlder(extVersion, "0.11.0")) {
    $("status").textContent = `항목별 받기는 확장 0.11.0부터 됩니다(설치 ${extVersion || "확인 안 됨"}). 아래 「확장 다운로드」로 새 확장을 받아 바꾼 뒤 새로고침하세요. 위 「자료 수집」(전부 받기)은 지금도 됩니다.`;
    return;
  }
  if (only && !only.length) return;
  btn.disabled = true;
  syncSrcButtons();
  beforeCollect = lastAll;
  failsBefore = failTitles();
  const r = await ask<{ ok: boolean; started?: boolean; error?: string }>(only ? { type: "collect", only } : { type: "collect" });
  if (!r.ok || !r.value?.ok) {
    // 실패 까닭마다 다르게 알린다(예전: 무엇이든 「예전 확장」, 2026-12-02 점검 21).
    $("status").textContent = !r.ok && r.error === "없음" ? "확장 프로그램이 없습니다. 아래 「확장 다운로드」에서 내려받아 설치하고 새로고침하세요."
      : !r.ok ? `확장 프로그램과 연결하지 못했습니다(${r.error}). 크롬 확장 관리에서 켜져 있는지 보고 새로고침하세요.`
      : r.value == null ? "확장 프로그램이 예전 것입니다. 아래 「확장 다운로드」에서 새 확장을 내려받아 바꾼 뒤 새로고침하세요."
      : r.value.error ? `확장 프로그램이 모으기를 시작하지 못했습니다: ${r.value.error}`
      : "확장 프로그램이 모으기를 시작하지 못했습니다. 잠시 뒤 다시 누르세요.";
    btn.disabled = false;
    syncSrcButtons();
    return;
  }
  watchRun();
}

/** 「확장 받기」 칸: 설치·최신 버전과 내려받기 링크. 확장이 없어도 보인다. */
function showExtGet(installed: string) {
  $("extget-ver").textContent = `설치된 버전 ${installed} · 최신 ${EXPECTED_EXT_VERSION}`;
  const a = $("extget-link") as HTMLAnchorElement;
  a.href = EXT_ZIP_URL; a.download = extZipName(EXPECTED_EXT_VERSION);
}

/** 클라우드에서 받은 직접 정한 값을 이 브라우저에 더한 뒤, 그 값을 쓰는 칸이 다시 읽게 한다. */
async function applySaved(v: SavedValues | null, restore = false): Promise<MergeResult | null> {
  if (!v) return null;
  const r = await mergeSaved(backend.isView() ? backend : disk, v, { restore });   // 합치는 쪽이 시각도 직접 옮겨 적으므로 감싸지 않은 저장소로
  if (!mergedAny(r)) return r;
  if (r.edits) await reportPage.restoreEdits(await backend.get(EDITS_KEY));   // 못 읽으면 빈 값으로 덮지 않고 멈춘다(다시 받을 때 다시 한다)
  await own.loadFixes().catch(failed("점검에서 직접 정한 것을 읽지 못했습니다"));
  await payChecks.reload().catch(failed("금요일 출금 체크를 읽지 못했습니다"));
  own.reloadSettings(); reportPage.reload();
  if (r.transfers) await transfer.reloadLog();
  await transfer.reloadSplits();
  return r;
}

async function start() {
  // 사이트 데이터를 지운 브라우저라도 직접 정한 값(거래처 잇기·결산 답 등)을 클라우드 최신본에서 먼저 채운다.
  // 이것보다 먼저 클라우드에 올리면 빈 값이 최신본을 덮는다(2026-12-01 사고).
  // 못 받았으면(서버 오류) 올리기 전에 다시 받아 본다. 그래도 못 받으면 올리지 않는다(cloudBase).
  await cloudBase.ready();
  // 엑셀 올리기·백업은 확장이 없어도 쓸 수 있어야 한다(비상용).
  mountUpload($("upload"), () => { showOverview(extensionReady); }, store);
  mountDrop($("src-drop"), () => { showOverview(extensionReady); }, store);
  // 점검 줄 바로 처리(사용자 2026-12-02): [할 일로] = 업무일지 할 일(같은 줄은 한 번만), [지금 모으기] = 위 「자료 수집」, [파일 올리기] = 엑셀 올리기와 같은 길.
  own.setHooks({
    todo: (key, title) => worklog.update((wl) => {
      if (wl.todos.some((x) => !x.deleted && !x.doneOn && x.fromCheck === key)) return wl;
      const now = new Date().toISOString();
      return { ...wl, todos: [...wl.todos, { id: newId("t", new Date()), title, area: checkArea(key), kind: "이슈", fromCheck: key, createdAt: now, updatedAt: now }] };
    }).then(() => drawToday()),
    todoKeys: () => new Set(worklog.todos().open.map((x) => x.fromCheck ?? "").filter(Boolean)),
    collect: () => { ($("collect") as HTMLButtonElement).click(); },
    upload: async (files) => { const lines = await uploadFiles(files, store); showOverview(extensionReady); return lines; },
  });
  // 수집 자료 표(2026-12-08): 줄 「받기」 = 그 묶음만, 「받을 때 된 것 받기」 = 받을 때 된 묶음만, 매일·매주·매달 묶음 = 그 주기까지(전부는 위 「자료 수집」).
  $("sources").addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-collect-steps], button[data-collect-due]");
    if (!b || b.disabled) return;
    const steps = b.dataset.collectSteps ?? b.dataset.collectDue;
    void collect(steps === undefined ? undefined : steps.split(",").filter(Boolean));
  });
  mountBackup($("backup"), { backend, ask: (m) => ask(m), onRestored: () => { showOverview(extensionReady); }, store, edits: { restore: (v) => reportPage.restoreEdits(v) }, fixes: { restore: (v) => own.restoreFixes(v) },
    settings: { restore: async (v) => { await restoreSettings(backend, v); await payChecks.reload().catch(failed("금요일 출금 체크를 읽지 못했습니다")); await transfer.reloadSplits(); own.reloadSettings(); reportPage.reload(); } },
    // 저장 시점 되살리기: 체크·나누기·지급요청일도 바뀌므로 지급·업무일지까지 모두 다시 계산한다(코덱스 검토 업무일지 H02).
    saved: { apply: async (name, madeAt) => { const v = await fetchSaved(name); if (!v || v.madeAt !== madeAt) return null; const r = await applySaved(v, true); if (r && mergedAny(r)) { await recalc("data"); void saveCloudAgain(); } return r; } } });
  const ping = await ask<{ ok: boolean; version?: string }>({ type: "ping" });
  showExtGet(!ping.ok || !ping.value?.ok ? "설치 안 됨" : ping.value.version ?? "확인 안 됨");
  extVersion = ping.ok ? ping.value?.version ?? "" : "";
  if (!ping.ok || !ping.value?.ok) {
    $("status").textContent = "확장 프로그램이 없습니다. 아래 「확장 다운로드」에서 내려받아 설치하고 새로고침하세요. 급할 때는 「엑셀 업로드·백업」 탭에서 올리세요.";
    // 읽기 전용 보기: 내 구글 클라우드에 올려 둔 최신 자료와 정한 값으로 그린다. 이 기기 저장소와 클라우드는 바꾸지 않는다.
    const cv = await loadCloudView();
    if (cv.ok) {
      cloudView = cv.backup;
      backend.viewOnly(viewValues(cv.backup, { edits: EDITS_KEY, fixes: FIXES_KEY }));
      await payChecks.reload().catch(failed("금요일 출금 체크를 읽지 못했습니다"));
      await transfer.reloadSplits();
      own.reloadSettings(); reportPage.reload();
      const at = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(cv.backup.madeAt));
      $("status").textContent = `읽기 전용 보기입니다. 이 기기에는 수집 확장이 없어 내 구글 클라우드에 올려 둔 자료(${at} 저장)를 보여 줍니다. 여기서 바꾼 값은 저장되지 않습니다.`;
      $("cloud").textContent = "자료를 새로 모으거나 값을 바꾸려면 수집 확장이 있는 PC에서 여세요.";
    }
    await showOverview(false);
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
  $("status").textContent = "오류 있는 것부터 보입니다"; $("collect").title = "위하고·인트라넷에 로그인해 둔 뒤 누르세요.";
  // 확장 자료가 바뀌면(다른 탭 수집·평소 조회·수집 도중 단계) 새로고침 없이 다시 계산한다(제안서 2차 5-2 1번, 확장 0.11.14부터).
  const live = makeLiveSync({
    askRev: async () => { const r = await ask<{ ok: boolean; rev?: number }>({ type: "rev" }); return r.ok && r.value?.ok && typeof r.value.rev === "number" ? r.value.rev : null; },
    onChange: () => showOverview(),
    // 글을 적는 중(글자 칸에 커서·창이 열림)에는 미뤘다가 나온 뒤 다시 본다(적던 글이 다시 그려져 지워지지 않게). 체크 칸·고르기는 적는 중으로 보지 않는다.
    visible: () => document.visibilityState === "visible" && !document.querySelector("dialog[open]") && !typing(document.activeElement),
    // 어느 탭에서든 수집 중이면 끝날 때까지 미룬다(단계마다 버킷에 반쯤 모은 자료를 올리지 않게).
    hold: async () => { const r = await ask<RunStatus & { ok: boolean }>({ type: "status" }); return !!(r.ok && r.value?.running); },
  });
  await live.prime();
  // 확장이 답하지 않을 때만 멈춘다. 올린 자료만 못 읽었으면 수집 단추·바뀜 따라가기는 그대로 건다(다시 그리면 다시 읽음).
  await showOverview();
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

start();
