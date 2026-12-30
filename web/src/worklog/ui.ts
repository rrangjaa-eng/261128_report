// 「업무일지」 메뉴: 기록 · 할 일 · 업무 보고. 맨 위에 요약 숫자(서로 더하지 않음).
// 흐름(사용자 요청): 짧게 기록 → 남은 일은 다음 할 일로 잇기 → 기간 고르면 초안 → 고치기 → 확정(사본으로만 다시 고침).
import { linesOf, sayHtml, say } from "../calc/how";
import { seoulDayOf, seoulHm, seoulIso } from "../calc/util";
import { esc } from "../report/format";
import type { Backend } from "../localstore";
import {
  AREAS, MONEY_IN, DECISION_OUTCOMES, TRIGGERS, TRIGGER_NAME, IMPACTS, IMPACT_HINT, IMPACT_TITLE, KINDS, KIND_LABEL, WORK_KIND_NAME, REDO_CAUSES, ROLES, ROLE_NAME, emptyWorklog, entryProblems, newId,
  type Area, type EvidenceKey, type MailNote, mailLabel, type Role, type Routine, type Stage, type Todo, type Trigger, type Detail, type Entry, type Evidence, type Metric, type Qty, type Report, type ReportKind, type WorkKind, type Worklog,
  nextsOf, packNexts, setEvOff, evDismissed, type SiteEvent,
} from "./model";
import { aggregate, confirmedWith, md, periodLabel, periodOf, addDays, units } from "./aggregate";
import { threadIndex, type Thread } from "./thread";
import { fixEntryEvidence, isLink, linkUrl, moveResult } from "./tidy";
import { confirm, copyReport, editLine, freshReport, isNewIn, lines, lint, newReport, orphanEdits, regenerate, reportId, setProjectName, pickYear, setFacts, type FactsOf, type Line, type YearPick } from "./draft";
import { buildHtml, deadlineTable, reportPaper, type Paper } from "./paper";
import { growParts } from "./sheet";
import { toast } from "../toast";
import { josa } from "../calc/str";
import { completeTodoWith, partTodo, editTodo, reopenGuard, justDeleted, reopenTodo, revive, syncNextTodos, todoList } from "./todos";
import { candidates, entryFromEvent, madeTransfer } from "./events";
import { makeWorklogStore, type WorklogStore } from "./store";
import { fillFresh } from "./fill";
import type { WorklogBackup } from "../backup/ui";
import { importWorklog, IMPORT_MAX_MB } from "./importFile";
import { dayVouchersHtml, dayVouchersSheet } from "./voucherPart";
import { printSheet } from "../closing/printsheet";
import { minutesOf, timeFixHtml, timeHtml } from "./timePart";
import { setMinutes } from "./worktime";
import { guessType, setType, type WorkType } from "./worktype";
import { doneReportsHtml } from "./doneReports";
import { addDraft, attachDraft, draftsOf } from "./drafts";
import { getPayReviews } from "./payreview";
import type { PlanLogSource } from "../planchg/log";
import { planEntries, type PlanEntry } from "./planentry";
import { getProjReviews, keepKnownDays } from "./projreview";
import { checkVoucher, getLedger, ledgerCutNote, voucherKey } from "./ledger";
import { advanceRoutine, leadText, todoLead, syncRoutineTodos, lateNexts, reviveNextTodo, textSuggestions } from "./measures";
import { autoArea, guessArea, learnArea } from "./area";
import { setKind } from "./kind";
import { guessRole, guessTrigger, setRole, setTrigger } from "./duty";
import { addEntryLine, addTodoLine, editLineEntry, putEntry, resultDay } from "./quick";
import { boardCards, dropLine, finishTodo, lineEntryId, linesToLog, logLine, moveCard } from "./board";
import { addCandidate, routineCandidates, skipCandidate } from "./monthboard";
import { askDays, DAYOFF_ETC, dayOffText, getListTimes, setDayOff } from "./dayoff";
import { blankDigest, digestFor, takeDigest, type Digest } from "./digest";
import { putReport, shownReport } from "./reportMerge";
import { digestAct, digestBox, digestFromForm, findRows, moveFolds, type DigestAct } from "./digestPart";
import { nonOpByRemark } from "./periodFacts";
import { fillFromInbox, inboxOf, inboxRowId, readInbox, takeInbox, type InboxItem } from "./inbox";
import { askRun, newLines, runHtml, runState, type InboxRun } from "./inboxRun";
import { askDaysHtml, askHtml, askRows, dayOffForm, logList, TODO_ADD, todoHtml, weekHtml, type RowCtx } from "./dayPart";
import { calHtml, continueOf, listHtml, PAST0, pastAt, pastFind, pastHtml } from "./pastPart";
import { findWords } from "../find";
import { markWords } from "../report/filterTable";
import { monthHtml } from "./monthPart";
import { boardHtml } from "./boardPart";
import { formKeeper } from "./formKeep";
import { findProjects, projectValue, recentProjects, type PickProject } from "./projpick";
import type { Who } from "../report/who";
import { evidenceLinks, whoHtml, whoOf, missField, opt, dueOf, dueChips, pickDue, markDue, nextRow as nextRowOf, nCount, nCountText, projPickHtml, projListHtml, qtyRow, evRow, mRow, tabCounts, stepsHtmlOf, tidyHtmlOf, todoRowHtml, todoTailHtml, routinePartHtml, ledgerSnapOf, wrapHtmlOf, yearPicksHtml, dutyPicksHtml } from "./uiParts";
import { cnt, wonT } from "../calc/money";
import { moreList, moreTable, secTabs, stabReveal } from "../secTabs";
export { dueOf };

type Part = "write" | "week" | "month" | "board" | "todo" | "past" | "report";
const PARTS: readonly Part[] = ["write", "week", "month", "board", "todo", "past", "report"];
/** 위쪽 탭(2026-12-25 승인 설계): 매일 보는 오늘·한 주, 매달 보는 이달, 이어지는 일은 진행 건. 할 일 전체는 진행 건 안에서 연다. */
const SIDE: [Part, string][] = [["write", "오늘"], ["week", "한 주"], ["month", "이달"], ["board", "진행 건"], ["past", "지난 일지"], ["report", "업무 보고"]];
const sideOf = (p: Part): Part => (p === "todo" ? "board" : p);
const isoNow = () => new Date().toISOString();
const todayIso = () => seoulIso(Date.now());

const FIN_ALL = "한 일을 적고 저장하면 이 할 일이 끝나고 일지는 이것 하나만 남습니다.";

export interface WorklogPage { setData(f: FactsOf | null): void; store: WorklogStore; ready: Promise<void>; update(f: (wl: Worklog) => Worklog): Promise<void>; updateRead(f: (wl: Worklog) => Worklog): Promise<void>;
  /** 못 읽었거나 못 보낸 일지를 다시 한다. */
  again(): Promise<void>;
  /** 어느 화면에서든 일지 적기(서랍). 업무일지 기록 화면이면 그 칸으로 간다. */
  openDrawer(): void; closeDrawer(keep?: boolean): void; todayCount(): number;
  /** 오늘 할 일 화면에 올릴 할 일(안 끝난 것)과 오늘 끝낸 수. */
  todos(): { open: Todo[]; doneToday: number };
  /** 할 일 끝내기: 바로 끝내고, 일지에 넣을지는 「오늘」의 확인할 줄에서 고른다. */
  finishTodo(id: string): void; partTodo(id: string): void; continueFrom(entryId: string, idx: number): void; lateNexts(): ReturnType<typeof lateNexts>;
  /** 그 지급일의 대량이체 파일을 이미 만들었는지(사이트 기록). */
  madeTransfer(payDate: string): boolean;
  /** 내려받는 백업에 담을 일지 읽기와, 백업의 일지로 없는 것만 채우기(backup/ui.ts). 서버의 일지를 읽지 못하면 null. */
  backup: WorklogBackup;
  /** 읽어 온 업무일지(경영 살핌이 이 값을 그대로 셈). 아직 못 읽었거나 서버에서 못 읽었으면 null. */
  current(): Worklog | null;
  /** 보고서에 적을 작성·수신 이름(업무 보고와 대표 보고가 한 값). known 이 false 면 서버의 이름을 읽지 못해 지금 이름을 믿을 수 없다. */
  who(): { paper: Who; known: boolean };
  /** 이름을 다 읽을 때까지 기다린 값. 서버가 답하지 않으면 5초까지만(known: false). */
  settleWho(): Promise<{ paper: Who; known: boolean }>;
  /** 다른 화면(대표 보고)에서 작성·수신 정보 창 열기. done 에 저장 결과나 열지 못한 까닭을 넘긴다. */
  editWho(done: (note: string) => void): Promise<void> }
/** 일지 적기 서랍(사이트 틀, 2026-12-01). */
export interface LogDrawer { body: HTMLElement; show(on: boolean): void; saved(msg: string): void }


export function mountWorklog(el: HTMLElement, backend: Backend, opts: { drawer: LogDrawer; today?: () => string; fetchFn?: typeof fetch; planLog?: PlanLogSource; onChange?: () => void; /** 작성·수신 이름이 달라졌을 수 있음 */ onWho?: () => void; projects?: () => PickProject[] }): WorklogPage {
  const today = opts.today ?? todayIso;
  setProjectName((id) => { const p = opts.projects?.().find((x) => x.id === id); return p ? `${p.name}(${id})` : id; });
  const store = makeWorklogStore(backend, opts.fetchFn);
  let wl: Worklog = emptyWorklog(), loaded = false, tried = false, everRead = false;   // everRead: 이 창에서 서버의 일지를 한 번이라도 읽음
  let note = "";
  let editing: string | null = null;           // 고치는 일지 id
  // todoId = 할 일을 끝내며 쓰는 기록(저장하면 그 할 일이 이 일지로 완료, 일지는 하나만).
  let prefill: Partial<Entry> & { todoId?: string } = {};
  let past = PAST0;                            // 지난 일지: 찾는 말·보는 달·고른 날·펼친 줄(pastPart.ts)
  const forms = formKeeper();                  // 다시 그리거나 다른 탭에 다녀와도 적던 글을 지킴
  let openId: string | null = null;            // 목록에서 펼친 일지
  let tView: "list" | "site" = "list";        // 오늘 오른쪽 칸: 오늘 일지 | 사이트에서 한 일
  let wkDate = today(), wkTime = false, moDate = today(), moView: "board" | "routine" | "time" = "board";   // 한 주 · 이달
  let rKind: ReportKind = "week", rDate = today(), rId: string | null = null, rEdit = false;
  /** 화면을 켜 둔 채 날짜가 바뀌면 「오늘」을 보던 한 주·이달·업무 보고를 새 오늘로. 본인이 옮겨 둔 기간과 고치는 중인 보고서는 그대로. 보는 중에 바뀌지 않게 탭·보고 종류를 옮길 때만 부른다. */
  let heldDay = today();
  const followDay = () => {
    const t = today(), was = heldDay; if (t === was) return;
    heldDay = t;
    if (wkDate === was) wkDate = t;
    if (moDate === was) moDate = t;
    if (rDate === was && !rId && !rEdit) rDate = t;
  };
  let dgEdit = false;   // 요약 글 고치는 칸을 폈나
  const foldsOpen = new Set<string>();   // 업무 보고에서 펼쳐 둔 칸(확정한 보고 · 전표 내역 · 날짜별 내역 따로 기억)
  let tType: string | null = null;   // 업무 시간에서 고른 업무 종류
  let facts: FactsOf | null = null;
  const dr = opts.drawer.body;
  let drOpen = false, drNote = "", draft: [string, string][] | null = null;   // draft: Esc 로 닫은 새 기록의 칸 값(이름, 값) — 다시 열면 채움(제안서 2차 6-2 3번)

  const part = (): Part => { const s = location.hash.slice(1).split("/")[1] ?? ""; return (PARTS as readonly string[]).includes(s) ? (s as Part) : "write"; };

  /** 자동 초안: 저장하지 않고 지금 일지와 받은 자료에서 셈한다. */
  const drafts = () => draftsOf(wl, getLedger(), getPayReviews(), today(), getProjReviews(), plans);
  /** 메일·드라이브 초안(inbox.ts). 업무일지를 다시 열 때 10분이 지났으면 새로 읽는다. 못 읽으면 앞서 읽은 목록을 두고 알린다. */
  let briefs: Digest[] = [];   // 월간·연간 업무 보고의 글 초안
  let inbox: InboxItem[] = [], inboxBad = false, inboxAt = 0, readAt: string | undefined;   // readAt: 메일·드라이브를 어디까지 다 읽었나
  let run: InboxRun | null = null, runBusy = false, runMsg = "", runFrom: InboxItem[] | null = null, runTimer = 0, inboxTurn = 0;   // 「지금 읽기」(inboxRun.ts). runFrom: 읽기 시작할 때 있던 줄(새 줄을 세려고)
  const runNow = () => runState(run, readAt, Date.now());
  async function loadInbox(now = false) {
    if (!now && runNow() !== "reading" && Date.now() - inboxAt < 600_000) return;
    inboxAt = Date.now();
    const turn = ++inboxTurn, seen = () => JSON.stringify([runLine(), inboxBad, inbox]), was = seen(), x = await readInbox(opts.fetchFn);
    if (turn !== inboxTurn) return;   // 더 늦게 시작한 읽기가 있으면 그 답만 쓴다
    inboxBad = !x;
    if (x) { inbox = x.items; readAt = x.readAt; briefs = x.briefs; run = x.run ?? null; } else inboxAt = 0;
    const s = runNow();
    if (s === "reading") { runFrom ??= inbox; clearTimeout(runTimer); runTimer = window.setTimeout(() => void loadInbox(true), 20_000); }
    else if (s === "idle" && runFrom) { runMsg = newLines(runFrom, inbox); runFrom = null; }
    if (x) void updateRead((w) => fillFromInbox(keepKnownDays(w, x.projSeen), x.items));   // 지난 백업에서 찾은 프로젝트 승인 확인일, 먼저 넣은 일지의 빈 까닭·방법
    if (now && was === seen()) return;   // 읽는 중에 되풀이해 볼 때는 달라진 것이 있을 때만 다시 그린다
    if (briefs.length && location.hash.startsWith("#log") && part() === "report") render(); else showAsks();
  }
  const runLine = () => runHtml({ run, readAt, now: Date.now(), busy: runBusy, msg: runMsg });
  /** 지금 읽기: 예약 작업을 시작하고, 다 읽을 때까지 20초마다 다시 본다. */
  async function readNow() {
    if (runBusy) return;
    runBusy = true; runMsg = ""; showAsks();
    const r = await askRun(opts.fetchFn);
    runBusy = false; runMsg = r.msg;
    if (r.run) { run = r.run; runFrom = inbox; }
    showAsks();
    await loadInbox(true);
    if (!r.run && runNow() === "reading") { runMsg = ""; showAsks(); }   // 답은 못 받았지만 시작돼 있음
  }
  /** 자금계획 등록(planentry.ts): 서버의 자금계획 줄 기록에서. 기록은 「자금계획 변동」과 한 번 받아 함께 쓴다. 못 받으면 앞서 받은 것을 둔다. */
  let plans: PlanEntry[] | null = null, plansOf: unknown = null, planBad = false;
  async function loadPlans() {
    if (!location.hash.startsWith("#log")) return;
    if (!opts.planLog) return;
    const { log, error } = await opts.planLog.get(), was = planBad;
    planBad = !log || !!error;   // 끝까지 못 채운 기록도 알린다
    if (log && log !== plansOf) { plansOf = log; plans = planEntries(log); } else if (planBad === was) return;
    showAsks();
  }
  /** 확인할 줄과 그 건수가 있는 곳만 다시 그린다: 다른 부분에서 적던 글을 건드리지 않는다. */
  const showAsks = () => { if (location.hash.startsWith("#log") && ["write", "week"].includes(part())) render(); };
  /** 적어 둔 일지를 읽은 뒤에만 초안을 보인다(읽기 전에는 이미 넣은 줄인지 알 수 없다). */
  const asks = () => (loaded ? askRows(wl, drafts(), inboxOf(wl, inbox, today())) : askRows(wl, [], []));


  /** 사유를 물을 날: 일지·초안·자금계획 기록을 모두 읽은 뒤에만(못 읽은 날을 「기록 없음」으로 묻지 않게). */
  const offAsks = (rows: ReturnType<typeof asks>) => (loaded && !inboxBad && !planBad && (plans || !opts.planLog) ? askDays(wl, { today: today(), lg: getLedger(), lists: getListTimes(), inbox: { items: inbox, readAt }, asks: rows }) : []);
  const saveDayOff = (day: string, why: string, note: string) => { const next = setDayOff(wl, day, why, note, isoNow()); return commit(next, why ? `${md(day)} 사유를 「${dayOffText(next, day)}」로 적었습니다. 「한 주」에서 고칠 수 있습니다.` : `${md(day)} 사유를 지웠습니다.`); };
  const dayOffDialog = (day: string, why?: string) => dialog(dayOffForm(wl, day, why), (f, btn) => { const fd = new FormData(f); void saveDayOff(day, btn?.name === "del" ? "" : String(fd.get("why") ?? ""), String(fd.get("note") ?? "")); });

  /** undo = 아래 알림에 「되돌리기」를 함께 보인다. true 는 지운 것을 되살리고, 함수는 그대로 부른다. */
  async function commit(next: Worklog, msg?: string, undo: boolean | (() => void) = false) {
    next = syncRoutineTodos(syncNextTodos(next, isoNow(), () => newId("t", new Date())), today(), isoNow(), () => newId("t", new Date()));
    const gone = undo === true ? justDeleted(wl, next) : null;   // 일지와 함께 지워진 다음 할 일까지
    wl = next; render(); opts.onWho?.();   // 저장이 끝나기 전에도 보고서가 고친 이름을 쓰게
    const r = await store.save(next);
    wl = r.wl; loaded = r.read; everRead ||= r.read; opts.onWho?.(); note = msg && r.note === "저장했습니다." ? msg : r.note;
    render(); opts.onChange?.();
    if (typeof undo === "function") toast(note, undo);
    else if (gone?.size) toast(note, () => { void commit(revive(wl, gone), "지운 것을 되돌렸습니다."); });
  }

  // ───────── 요약 ─────────
  /** 탭 옆 작은 숫자(0이면 안 보임). */
  function tabLinks(sp: Part) {
    const counts = tabCounts(wl, today);
    return SIDE.map(([k, label]) => {
      const c = counts[k];
      const badge = c?.n ? `<span class="sn${c.bad ? " bad" : ""}" title="${esc(c.title)}" aria-label="${esc(c.title)}">${c.label ?? cnt(c.n)}</span>` : "";
      return `<a class="seg-btn" href="#log/${k}" aria-pressed="${k === sp}">${label}${badge}</a>`;
    }).join("");
  }

  // ───────── 기록 ─────────

  function stepsHtml(th: Thread | null, max = 4) { return stepsHtmlOf(wl, th, max); }
  const threadFor = (todo: Todo): Thread | null => {
    const { keys, byKey } = threadIndex(wl), k = todo.fromEntry ? keys.get(todo.fromEntry) : undefined;
    return k ? byKey.get(k) ?? null : null;
  };

  function writeForm() {
    const e: Partial<Entry> = editing ? wl.entries.find((x) => x.id === editing) ?? {} : prefill;
    const d: Detail = e.detail ?? {};
    // 구분: 「자동」이 기본(시스템이 정함, 사용자 2026-12-25). 직접 고른 일지를 고칠 때만 그 구분이 골라져 있다.
    const kindSel = editing ? (e.kindWhy ? "" : e.kind ?? "") : prefill.kind ?? "";
    const todo = !editing && prefill.todoId ? wl.todos.find((x) => x.id === prefill.todoId && !x.doneOn) : undefined;
    const moreOpen = !!editing;
    // 분야: 새로 쓸 때는 「자동」(사이트가 정함, 사용자 2026-11-30). 고칠 때는 그 일지의 분야(자동으로 정한 것이면 자동).
    const areaSel = editing ? (e.areaWhy ? "" : e.area ?? "") : prefill.area ?? "";
    const ceo = !!(d.toldOn || d.askedOn);
    // 머리: 무엇을 쓰는지(새 기록 / 할 일 끝내기)와 그 일의 지난 경과.
    const th = todo ? threadFor(todo) : null;
    const ctx = todo ? `<div class="wl-ctx"><p class="wl-ctx-h"><span class="wl-tag">할 일 완료 처리</span> <strong>${esc(todo.title)}</strong>${todo.due ? ` <span class="meta">${md(todo.due)}까지</span>` : ""}</p>${stepsHtml(th)}
<div class="wl-fin"><span class="lab">이 일은</span><div class="wl-chips" role="group" aria-label="이 일은"><button type="button" class="chip" data-fin="all" aria-pressed="true">완료</button><button type="button" class="chip" data-fin="part" aria-pressed="false">일부만 됨 · 이어서</button></div><input type="hidden" name="fin" value="all"></div>
<p class="meta" id="wl-fin-why">${FIN_ALL}</p></div>` : "";
    // 다음 할 일은 여러 줄(사용자 2026-12-07 시안 「시안대로 만들기」): 줄마다 할 일 하나로 따로 올라가고, 각각 끝낼 때 이 일지와 이어진다.
    // 줄 번호는 처음 생길 때 정해져 바뀌지 않는다(지우고 더해도 이미 올라간 할 일과 섞이지 않게). 새 줄 번호 = 쓴 적 있는 번호 다음.
    // 탭 아래 「다음 탭 적기 →」(코덱스 05): 누르면 그 탭을 열고 첫 칸으로.
    const goNext = (why: string, to: "next" | "res", label: string) => `<p class="wl-go no-print"><span class="meta">${esc(why)}</span><button type="button" class="link-btn" data-wlgo="${to}">${label} →</button></p>`;
    const nexts = nextsOf(d), used = [...nexts.map((x) => x.idx), ...(d.nextMore ? [d.nextMore.length] : []), ...(editing ? wl.todos.filter((x) => x.fromEntry === editing).map((x) => x.fromIdx ?? 0) : [])];
    const nIdx = used.length ? Math.max(...used) + 1 : 0;
    const nextBox = (n: number) => `<fieldset class="wl-sec wl-step wl-next"><legend>${n}. 다음 할 일 <small>있으면 · 여러 개 가능</small></legend>
 <div class="wl-nhead" aria-hidden="true"><span>할 일</span><span>기한</span><span>기다리는 것</span><span></span></div>
 <div id="wl-nrows" data-nidx="${nexts.length ? nIdx : nIdx + 1}">${nexts.length ? nexts.map((x) => nextRowOf(today(), x.idx, x, !editing)).join("") : nextRowOf(today(), nIdx, undefined, !editing)}</div>
 <button type="button" class="link-btn" data-add="next">+ 다음 할 일 더하기</button><p class="meta" id="wl-ncount"${nexts.length > 1 ? "" : " hidden"}>${nexts.length > 1 ? nCountText(nexts.length) : ""}</p>
${goNext("", "res", "결과 확인 적기")}</fieldset>`;
    const ph = (k: "role" | "trigger", v: string | undefined) => { const g = editing && !v ? (k === "role" ? guessRole(e as Entry, wl).role : guessTrigger(e as Entry, wl).trigger) : null; return g ? `자동(${k === "role" ? ROLE_NAME[g as Role] : TRIGGER_NAME[g as Trigger]})` : "자동"; };
    const resBox = (n: number) => `<fieldset class="wl-sec wl-step wl-res"><legend>${n}. 결과 확인 <small>비워도 됩니다</small></legend>
 <div class="wl-grid"><label class="ed-field"><span>확인해 준 사람</span><input name="resultBy" list="wl-rby" value="${esc(d.resultBy ?? (ceo ? "대표이사" : ""))}" placeholder="예: 대표이사, 기획2팀, 본인"><datalist id="wl-rby">${[...new Set(["대표이사", "본인", ...wl.entries.map((x) => x.detail?.resultBy?.trim()).filter((x): x is string => !!x)])].map((v) => opt(v)).join("")}</datalist></label>
 <label class="ed-field"><span>확인한 날(비우면 ${editing ? "오늘" : "날짜"})</span><input type="date" name="resultDate" max="${today()}" value="${esc(d.resultDate ?? "")}"></label></div>
 <div class="ed-field"><span class="lab">효과(선택 · 비워 둬도 저장됩니다)</span><div class="wl-grid">
  <select name="impType" aria-label="효과">${opt("", "선택 안 함")}${IMPACTS.map((x) => opt(x, IMPACT_TITLE[x], x === d.impact?.type)).join("")}</select>
  <input name="impOther" maxlength="30" placeholder="효과를 직접 작성(예: 거래처 신뢰 회복)" value="${esc(d.impact?.other ?? "")}" aria-label="기타 효과"${d.impact?.type === "기타" ? "" : " hidden"}>
  <select name="impSt" aria-label="금액 상태"${d.impact && MONEY_IN.includes(d.impact.type) ? "" : " hidden"}>${opt("", "금액 상태")}${opt("결정", "결정(아직 안 입금·신고 전 예상)", d.impact?.status === "결정")}${opt("확정", "확정(입금 전표·신고서 있음)", d.impact?.status === "확정")}</select>
  <input name="impAmt" type="number" min="0" step="1" inputmode="numeric" placeholder="금액(원, 원자료 값)" value="${d.impact?.amount ?? ""}" aria-label="금액">
  <input name="impBasis" placeholder="금액의 원자료(예: 이체 파일 12/5)" value="${esc(d.impact?.basis ?? "")}" aria-label="금액 근거"></div>
  <p class="meta" id="wl-imp-hint">${d.impact ? esc(IMPACT_HINT[d.impact.type]) : "보고서는 이 묶음으로 제목을 답니다. 금액은 절감·수익으로 바꾸지 않고 원자료 값 그대로."}</p></div>
 <div class="ed-field"><span class="lab">근거·증빙 링크</span><div id="wl-ev">${(d.evidence?.length ? d.evidence : [undefined]).map(evRow).join("")}</div><button type="button" class="link-btn" data-add="ev">+ 근거 더하기</button></div></fieldset>`;
    const projs = opts.projects?.() ?? [];
    const projCur = e.project ? projs.find((p) => p.id === e.project) ?? { id: e.project, name: "", client: "", team: "" } : null;
    const one = `<fieldset class="wl-sec"><legend>1. 자세히</legend>
<label class="ed-field"><span>처리 내용</span><textarea name="action" rows="3" placeholder="무엇이 문제였고 어떻게 했는지. 대표 보고에 이 글이 그대로 나갑니다.">${esc(d.action ?? "")}</textarea></label>
<label class="ed-field"><span>시작한 까닭</span><input name="cause" value="${esc(d.cause ?? "")}" placeholder="예: 공단의 자료 제출 요청" autocomplete="off"></label>
<div class="wl-grid"><label class="ed-field"><span>무엇을 했나</span><select name="role">${opt("", ph("role", d.role))}${ROLES.map((r) => opt(r, ROLE_NAME[r], r === d.role)).join("")}</select></label>
<label class="ed-field"><span>왜 시작했나</span><select name="trigger">${opt("", ph("trigger", d.trigger))}${TRIGGERS.map((x) => opt(x, TRIGGER_NAME[x], x === d.trigger)).join("")}</select></label></div>
<div class="ed-field"><span class="lab">업무 구분</span><div class="wl-chips" role="group" aria-label="업무 구분">${(["", ...KINDS] as const).map((k) => `<button type="button" class="chip" data-kind="${k}" aria-pressed="${k === kindSel}">${k ? WORK_KIND_NAME[k] : "자동"}</button>`).join("")}</div>
 <input type="hidden" name="kind" value="${kindSel}"></div>
<div class="ed-field"><span class="lab">업무 분야</span><div class="wl-chips" role="group" aria-label="업무 분야"><button type="button" class="chip" data-areachip="" aria-pressed="${!areaSel}">자동</button>${AREAS.map((a) => `<button type="button" class="chip" data-areachip="${esc(a)}" aria-pressed="${a === areaSel}">${esc(a)}</button>`).join("")}</div>
 <input type="hidden" name="area" value="${esc(areaSel)}"><span class="meta" id="wl-area-why">${esc(areaSel ? "직접 고름" : areaHint(e.text ?? ""))}</span></div>
${goNext("", "next", "다음 할 일 적기")}
</fieldset>`;
    return `<form class="wl-form" id="wl-form" novalidate>
<h2>${editing ? "일지 고치기" : todo ? "적고 끝내기" : "한 일 기록"}</h2>
${ctx}${todo ? `<input type="hidden" name="todoId" value="${esc(todo.id)}">` : ""}
<div class="wl-grid wl-head">
 <label class="ed-field"><span>한 일</span><input name="text" required value="${esc(e.text ?? "")}" placeholder="예: 인트라넷 출금건 정리" list="wl-text-list" autocomplete="off"></label>
 <label class="ed-field wl-date"><span>날짜</span><input type="date" name="date" required value="${esc(e.date ?? today())}"></label>
</div><datalist id="wl-text-list">${textSuggestions(wl).map((x) => `<option value="${esc(x)}">`).join("")}</datalist>
<label class="ed-field"><span>결과 <small>비워도 됩니다</small></span><input name="result" value="${esc(d.result ?? "")}" placeholder="예: 기획2팀 재상신 확인" autocomplete="off"></label>
<div class="ed-field wl-opt"><span class="lab">프로젝트 <small>비워도 됩니다</small></span>
 ${projPickHtml(projCur, recentProjects(wl.entries, projs, 5))}</div>
<details class="wl-deep"${moreOpen ? " open" : ""}><summary>보고에 쓸 내용 더 적기</summary><div class="wl-tabbox">${one}
<details class="wl-more"><summary>더 작성(선택): 처리량 · 대상과 범위 · 발견한 문제 · 대표께 알린 날 · 수치 · 결정 · 재작업</summary>
 <div class="ed-field"><span class="lab">처리량</span><div id="wl-qty">${(e.qty?.length ? e.qty : [undefined]).map(qtyRow).join("")}</div><button type="button" class="link-btn" data-add="qty">+ 처리량 더하기</button></div>
 <label class="ed-field"><span>대상과 범위</span><input name="scope" value="${esc(d.scope ?? "")}" placeholder="예: 12월 지급요청 48건"></label>
 <label class="ed-field"><span>발견한 문제·판단이 필요했던 이유</span><textarea name="problem" rows="2">${esc(d.problem ?? "")}</textarea></label>
 <div class="wl-grid"><label class="ed-field"><span>대표께 알린 날</span><input type="date" name="toldOn" value="${esc(d.toldOn ?? "")}"></label>
 <label class="ed-field"><span>대표가 묻거나 지시한 날</span><input type="date" name="askedOn" value="${esc(d.askedOn ?? "")}"></label></div>
 <div class="ed-field"><span class="lab">수치(전→후)</span><div id="wl-met">${(d.metrics?.length ? d.metrics : [undefined]).map(mRow).join("")}</div><button type="button" class="link-btn" data-add="met">+ 수치 더하기</button></div>
 <label class="ed-field"><span>필요한 경영진 결정</span><input name="decisionNeeded" value="${esc(d.decisionNeeded ?? "")}" placeholder="예: 대표 결재가 필요함"></label>
 <div class="wl-grid4"><label class="ed-field"><span>받은 결정: 누가</span><input name="decBy" value="${esc(d.decision?.by ?? "")}" placeholder="대표이사"></label>
 <label class="ed-field"><span>무엇을</span><input name="decWhat" value="${esc(d.decision?.what ?? "")}"></label>
 <label class="ed-field"><span>결과</span><select name="decOut">${DECISION_OUTCOMES.map((x) => opt(x, x, x === d.decision?.outcome)).join("")}</select></label>
 <label class="ed-field"><span>날짜</span><input type="date" name="decDate" value="${esc(d.decision?.date ?? "")}"></label></div>
 <label class="ed-field ed-check"><input type="checkbox" name="redo"${e.redo ? " checked" : ""}> 재작업(남의 잘못·원자료 오류 등으로 다시 한 작업)</label>
 <div class="wl-redo"${e.redo ? "" : " hidden"}><div class="wl-grid">
 <label class="ed-field"><span>원인</span><select name="redoCause">${REDO_CAUSES.map((c) => opt(c, c, c === e.redo?.cause)).join("")}</select></label>
 <label class="ed-field"><span>부서(선택)</span><input name="redoDept" value="${esc(e.redo?.dept ?? "")}" placeholder="예: 영업팀"></label></div>
 <label class="ed-field"><span>메모(보고서·인쇄에 안 나감)</span><input name="redoMemo" value="${esc(e.redo?.memo ?? "")}"></label></div>
</details>
${nextBox(2)}
${resBox(3)}</div></details>
<datalist id="wl-qitems">${[...new Set(wl.entries.filter((x) => !x.deleted).flatMap((x) => x.qty.map((q) => q.item.trim())))].map((v) => opt(v)).join("")}</datalist>
<datalist id="wl-qunits">${[...new Set(["건", ...wl.entries.flatMap((x) => x.qty.map((q) => q.unit.trim()))])].map((v) => opt(v)).join("")}</datalist>
<p class="tool-msg wl-err" id="wl-err" role="alert"></p>
<div class="ed-btns wl-btns"><span class="meta">Ctrl+Enter로 저장</span><span class="wl-sp"></span>${editing || Object.keys(prefill).length ? `<button type="button" class="tool-btn" data-act="new">취소</button>` : ""}${editing || todo ? "" : `<button type="submit" name="more" value="1" class="tool-btn">저장하고 하나 더</button>`}<button type="submit" class="tool-btn primary">${todo ? "저장하고 끝내기" : "저장"}</button></div>
</form>`;
  }

  /** 적고 끝내기: 「완료」 ↔ 「일부만 됨 · 이어서」(남은 일이 필수). */
  function setFin(f: HTMLFormElement, part: boolean) {
    const nx = f.querySelector(".wl-next");
    f.querySelector("#wl-fin-why")!.textContent = part ? "오늘 한 일과 남은 일을 적고 저장하면 이 할 일은 「이어짐」으로 닫히고, 남은 일이 새 할 일로 올라가 이 일과 이어집니다." : FIN_ALL;
    if (nx) { nx.querySelector("legend small")!.textContent = part ? "필수 · 남은 일 · 여러 개 가능" : "있으면 · 여러 개 가능"; nx.querySelectorAll<HTMLInputElement>("[name=nextWhat]").forEach((x) => { x.placeholder = part ? "남은 일, 예: 나머지 증빙 받기" : "예: 증빙 수령 확인"; }); }
    f.querySelector<HTMLButtonElement>(".wl-btns button.primary")!.textContent = part ? "저장하고 다음 할 일로 넘기기" : "저장하고 끝내기";
  }
  function readForm(f: HTMLFormElement): { entry: Entry; areaPicked: boolean; part: boolean } | { errors: string[] } {
    const fd = new FormData(f), s = (k: string) => String(fd.get(k) ?? "").trim(), all = (k: string) => fd.getAll(k).map((v) => String(v).trim());
    const now = isoNow(), old = editing ? wl.entries.find((x) => x.id === editing) : undefined;
    const project = pickedProject(f, old?.project);
    let kind = s("kind") as WorkKind | "";   // 빈 값 = 자동(putEntry 가 정함)
    const qi = all("qi"), qa = all("qa"), qu = all("qu");
    const qty: Qty[] = qi.map((item, i) => ({ item, amount: Number(qa[i]), unit: qu[i] ?? "" })).filter((q, i) => q.item || qa[i] || q.unit);
    const el = all("el"), eu = all("eu"), ek = all("ek");
    // 전표 번호: 처음 연결할 때 본 장부 값을 남긴다(같은 전표면 전에 남긴 값 유지). 나중에 장부가 바뀌면 화면에 알린다.
    const oldSeen = new Map((old?.detail?.evidence ?? []).filter((x) => x.key?.kind === "전표" && x.key.seen).map((x) => [voucherKey(x.key!.id), x.key!.seen!] as const));
    const seenOf = (v: string) => { const vk = voucherKey(v); if (!vk) return {}; const o = oldSeen.get(vk); if (o) return { seen: o }; const c = checkVoucher(getLedger(), v); return c.text ? { seen: { text: c.text, at: now } } : {}; };
    const md_ = all("mdate"), mdir = all("mdir"), mwho = all("mwho"), msub = all("msub"), mgist = all("mgist");
    const evidence: Evidence[] = el.map((label, i): Evidence | null => {
      const k = ek[i] as EvidenceKey | "메일" | "", v = eu[i] ?? "";
      if (k === "메일") {
        const m: MailNote = { date: md_[i] ?? "", dir: mdir[i] === "보냄" ? "보냄" : "받음", who: mwho[i] ?? "", subject: msub[i] ?? "", gist: mgist[i] ?? "" };
        return m.who || m.subject || m.gist || v ? { label: mailLabel(m), url: v && isLink(v) ? linkUrl(v) : "", mail: m } : null;
      }
      if (k) return { label: label || `${k} ${v}`, url: "", key: { kind: k, id: v, ...(k === "전표" ? seenOf(v) : {}) } };
      // 자동: 주소 → 링크, 날짜-번호(숫자·점·줄표만, 띄어 쓴 글은 아님) → 전표, 그 밖의 글(예: 유선 지시) → 이름 칸.
      if (!v) return label ? { label, url: "" } : null;
      if (/^[\d.-]+$/.test(v) && voucherKey(v)) return { label: label || `전표 ${v}`, url: "", key: { kind: "전표", id: v, ...seenOf(v) } };
      if (isLink(v)) return { label: label || "링크", url: linkUrl(v) };
      return { label: label ? `${label}: ${v}` : v, url: "" };
    }).filter((x): x is Evidence => !!x);
    const mn = all("mn"), mb = all("mb"), ma = all("ma"), mu = all("mu");
    const metrics: Metric[] = mn.map((name, i) => ({ name, before: mb[i] ? Number(mb[i]) : null, after: ma[i] && mb[i] ? Number(ma[i]) : null, value: ma[i] && !mb[i] ? Number(ma[i]) : null, unit: mu[i] ?? "" })).filter((m) => m.name);
    const d: Detail = {};
    for (const k of ["scope", "problem", "cause", "action", "result", "resultDate", "decisionNeeded"] as const) if (s(k)) d[k] = s(k);
    if (s("role")) d.role = s("role") as Detail["role"];
    if (metrics.length) d.metrics = metrics;
    if (evidence.length) d.evidence = evidence;
    // 다음 할 일 줄: 할 일을 적은 줄만(기한은 미리 채워져 있으므로 빈 줄은 버린다). 첫 줄 = next, 나머지 = nextMore.
    const nw = all("nextWhat"), nd = all("nextDue"), nwho = all("nextWho"), ni = all("nextIdx");
    Object.assign(d, packNexts(nw.map((what, i) => ({ idx: Number(ni[i] ?? i), what, who: nwho[i] ?? "", due: nd[i] ?? "" }))));
    const nxs = nextsOf(d);
    if (d.result && !d.resultDate) d.resultDate = resultDay(s("date"), !old, today());
    if (s("decBy") || s("decWhat") || s("decDate")) d.decision = { by: s("decBy"), what: s("decWhat"), outcome: s("decOut") as never, date: s("decDate") };
    if (s("trigger")) d.trigger = s("trigger") as Detail["trigger"];
    if (s("toldOn")) d.toldOn = s("toldOn");
    if (s("askedOn")) d.askedOn = s("askedOn");
    if (s("result") && s("resultBy")) d.resultBy = s("resultBy");
    if (s("impType")) d.impact = { type: s("impType") as never, ...(s("impAmt") ? { amount: Number(s("impAmt")) } : {}), ...(s("impBasis") ? { basis: s("impBasis") } : {}), ...(s("impType") === "기타" && s("impOther") ? { other: s("impOther") } : {}), ...(s("impSt") && MONEY_IN.includes(s("impType") as never) ? { status: s("impSt") as "결정" | "확정" } : {}) };
    const entry: Entry = { id: old?.id ?? newId("e", new Date()), ...(kind ? { kind } : {}), date: s("date"), area: (s("area") || "기타") as Area, text: s("text"), qty,
      ...(fd.get("redo") ? { redo: { cause: s("redoCause") as never, ...(s("redoDept") ? { dept: s("redoDept") } : {}), ...(s("redoMemo") ? { memo: s("redoMemo") } : {}) } } : {}),
      ...(project ? { project } : {}),
      ...(Object.keys(d).length ? { detail: d } : {}), createdAt: old?.createdAt ?? now, updatedAt: now };
    const errors = entryProblems(entry, today());
    if (s("decBy") && !s("decWhat")) errors.push("받은 결정은 무엇을 결정했는지도 입력하세요.");
    // 일부만 됨(사용자 2026-12-02 「만들어」): 남은 일을 받아 다음 할 일로 잇는다.
    const part = !!s("todoId") && s("fin") === "part";
    if (part && !nxs.length) errors.push("남은 일을 「다음 할 일」에 입력하세요.");
    return errors.length ? { errors } : { entry, areaPicked: !!s("area"), part };
  }
  /** 분야 칸 아래 한 줄: 자동이면 무엇으로 정할지와 근거. */
  function areaHint(text: string): string {
    if (!text.trim()) return "적은 내용·근거 번호로 정합니다.";
    const g = guessArea({ text }, wl);
    return g.area ? `자동: ${g.area} — ${g.why}` : "자동으로 못 정함 → 저장 뒤 추천 분야를 눌러 선택하세요.";
  }
  /** 분야 고치기(일지 하나): 직접 고른 것으로 바꾸고 표현을 기억한다. */
  function setArea(id: string, area: Area, now: string): Worklog {
    const e = wl.entries.find((x) => x.id === id)!;
    const next = { ...wl, entries: wl.entries.map((x) => (x.id === id ? (({ areaWhy: _w, areaCheck: _c, ...rest }) => ({ ...rest, area, updatedAt: now }))(x) : x)) };
    return learnArea(next, e.text, area, now);
  }

  /** 줄 그리기에 드는 값(dayPart.ts). 오늘·지난 일지가 같은 줄을 쓴다. */
  const ctx = (): RowCtx => ({ wl, today: today(), openId, projects: opts.projects?.() ?? [], warn: warnLine, proof: proofLine });
  const seg = (label: string, xs: readonly (readonly [string, string, boolean])[], attr: string) => `<div class="stabs no-print" role="tablist" aria-label="${label}">${xs.map(([v, n, on]) => `<button type="button" role="tab" ${attr}="${v}" aria-pressed="${on}" aria-selected="${on}">${n}</button>`).join("")}</div>`;
  const step = (attr: string, label: string, unit: string, last: boolean) => `<div class="wl-period no-print"><button type="button" class="tool-btn" ${attr}="-1" aria-label="앞 ${unit}">‹</button><b>${label}</b><button type="button" class="tool-btn" ${attr}="1" aria-label="다음 ${unit}"${last ? " disabled" : ""}>›</button></div>`;

  // ───────── 오늘: 왼쪽 할 일 | 오른쪽 오늘 일지(사용자 2026-12-25 시안 B) ─────────
  function todayPart() {
    const t = today(), rows = asks(), cand = candidates(wl, t, 30), L = todoList(wl, t);
    const mine = wl.entries.filter((e) => !e.deleted && e.date === t).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
    // 사이트에서 한 일: 0건이어도 탭은 늘 보인다. 「안 씀」을 눌러도 목록에 남기고 표시만(사용자 2026-12-08 「후보에서도 숨기지 말고」).
    const evLi = (c: SiteEvent) => { const off = evDismissed(wl, c.id);
      return `<li${off ? ' class="wl-off"' : ""}><span class="wl-date wl-dt">${md(c.date)} ${seoulHm(c.at)}</span><span class="wl-text">${esc(c.label)}${off ? ` <span class="wl-tag">보고에서 뺌</span>` : ""}</span><span class="wl-acts"><button type="button" class="tool-btn" data-ev="${esc(c.id)}">일지로</button>${off ? `<button type="button" class="link-btn" data-evback="${esc(c.id)}">다시 셈</button>` : `<button type="button" class="link-btn" data-evx="${esc(c.id)}" title="업무 보고에서 뺌(목록엔 남음)">안 씀</button>`}</span></li>`; };
    const body = tView === "site" ? (cand.length ? `<ul class="wl-list" data-long="site">${cand.map(evLi).join("")}</ul>` : `<p class="meta">${sayHtml(`최근 30일 동안 일지로 옮기지 않은 사이트 기록이 없습니다. 이체 파일·대표 보고 인쇄·경영관리 보고 인쇄·대표 보고 고침을 하면 여기에 뜹니다.`)}</p>`)
      : `<form class="wl-one" id="wl-log-add" data-keep="log"><input name="text" autocomplete="off" aria-label="한 일 적기" placeholder="한 일 한 줄, 예: 카드 증빙 확인"><button type="submit" class="tool-btn primary">적기</button></form>
${loaded || !tried ? "" : `<p class="meta">${sayHtml(`적어 둔 일지를 읽지 못해 전표·승인·메일 초안을 보이지 않습니다. 새로고침하면 다시 읽습니다.`)}</p>`}${!inboxBad ? "" : `<p class="meta">${sayHtml(`메일·드라이브 초안을 읽지 못했습니다. 업무일지를 다시 열면 새로 읽습니다.`)}</p>`}${!planBad ? "" : `<p class="meta">${sayHtml(`자금계획 기록을 읽지 못해 새로 등록한 자금계획이 빠졌을 수 있습니다. 잠시 뒤 업무일지를 다시 열면 새로 읽습니다.`)}</p>`}${loaded || !tried ? runLine() : ""}${askDaysHtml(offAsks(rows))}${askHtml(rows, getLedger())}${mine.length ? `<h3 class="wl-h3">오늘 적은 일 ${cnt(mine.length)}건</h3>${logList(mine, ctx(), "time")}` : `<p class="meta">${sayHtml(`오늘 적은 일이 없습니다. 한 줄만 적어도 하루가 끝납니다.`)}</p>`}`;
    return `<div class="wl-cols wl-day2"><section class="block"><div class="block-head"><h2>할 일</h2><span class="count">${cnt(L.shown.length)}건${L.overdue.length ? ` · <span class="bad">기한 지남 ${cnt(L.overdue.length)}</span>` : ""}</span></div>${todoHtml(wl, t)}${tidyHtml()}</section>
<section class="block">${seg("오늘", [["list", "오늘 일지", tView === "list"], ["site", `사이트에서 한 일 ${cnt(cand.length)}`, tView === "site"]], "data-tview")}${body}</section></div>`;
  }
  // ───────── 한 주·이달 ─────────
  const timeSeg = (on: boolean) => seg("볼 것", [["", "한 주 기록", !on], ["1", "업무 시간", on]], "data-wktime");
  function weekPart() {
    const { start, end } = periodOf("week", wkDate);
    return `<section class="block">${step("data-wkmove", periodLabel("week", start, end), "주", end >= today())}${timeSeg(wkTime)}${wkTime ? timeHtml(wl, getLedger(), "week", start, end, tType) : weekHtml(ctx(), start, asks())}</section>`;
  }
  function monthPart() {
    const { start, end } = periodOf("month", moDate), m = start.slice(0, 7);
    return `<section class="block">${step("data-momove", periodLabel("month", start, end), "달", end >= today())}${seg("볼 것", [["board", "업무표", moView === "board"], ["routine", "반복 업무 관리", moView === "routine"], ["time", "업무 시간", moView === "time"]], "data-moview")}${moView === "routine" ? routinePart() : moView === "time" ? timeHtml(wl, getLedger(), "month", start, end, tType) : monthHtml(wl, m, today())}</section>`;
  }
  // ───────── 진행 건: 칸반 | 할 일 전체 ─────────
  function boardTab(p: Part) {
    const links = ([["board", "칸반"], ["todo", "할 일 전체"]] as const).map(([k, n]) => `<a class="seg-btn" href="#log/${k}" aria-pressed="${k === p}">${n}</a>`).join("");
    return `<nav class="seg wl-views no-print" aria-label="진행 건">${links}</nav>${p === "todo" ? todoPart() : `<section class="block">${boardHtml(wl, today())}</section>`}`;
  }
  // ───────── 지난 일지 ─────────
  /** 지난 일지에서 누르거나 찾는 말을 친 뒤: 찾기 칸은 그대로 두고(한글 조합이 끊기지 않게) 달력과 목록만 다시 그린다. 고치던 칸의 글은 지킨다. */
  function drawPast(next: typeof past) {
    past = next;
    const side = el.querySelector<HTMLElement>(".wl-pcalbox"), list = el.querySelector<HTMLElement>(".wl-plist");
    if (!side || !list) return render();
    const q = el.querySelector<HTMLInputElement>("#wl-past-find [name=q]")!;
    if (q.value !== past.q) q.value = q.defaultValue = past.q;   // 한 주에서 날짜를 눌러 와 찾는 말이 비워졌을 때
    const c = ctx(), f = pastFind(c, past), back = forms.keep(list), act = document.activeElement as HTMLElement | null;
    const on = act && el.contains(act) ? (["pday", "pmon", "pyear", "see"] as const).find((k) => act.dataset[k] !== undefined) : undefined;
    const attr = on === "see" ? "row" : on, val = on === "see" ? act!.closest<HTMLElement>("[data-row]")?.dataset.row : on && (act!.dataset[on] || past.day);
    side.innerHTML = calHtml(c, past, f); list.innerHTML = noteHtml() + listHtml(c, past, f);
    back(list); if (openId) ppMark(list); pastRows();
    // 누른 단추를 새로 그렸으니 초점을 같은 단추로
    const again = attr && Array.from(el.querySelectorAll<HTMLElement>(`[data-${attr}]`)).find((x) => x.dataset[attr] === val);
    (on === "see" ? again?.querySelector<HTMLElement>("[data-see]") : again)?.focus({ preventScroll: true });
  }
  /** 달·날·찾는 말이 바뀌면 목록 처음부터. */
  const pastTop = () => { const b = el.querySelector(".wl-past")?.closest(".fit-scroll"); if (b) b.scrollTop = 0; };
  /** 목록을 그린 뒤: 휴대폰 「더 보기」와 찾은 글자 표시. */
  function pastRows() {
    const list = el.querySelector<HTMLElement>(".wl-plist"); if (!list) return;
    moreList(list.querySelector<HTMLElement>("ul[data-long]"), { key: `log-past-${past.month}-${past.day}-${past.q}` });
    markWords(list, Array.from(list.querySelectorAll<HTMLElement>("[data-row]")), findWords(past.q));
  }
  function tidyHtml() { return tidyHtmlOf(wl); }

  // ───────── 할 일 ─────────
  function todoPart() {
    const t = today(), L = todoList(wl, t);
    const done = L.done.slice(0, 10).map((x) => `<li class="is-done"><span class="wl-text">${esc(x.title)}<span class="meta wl-sub">${md(x.doneOn!)} ${x.carried ? "일부 처리 · 남은 일로 이어짐" : "완료"}${x.doneFor && x.doneFor !== x.doneOn ? ` · 처리일 ${md(x.doneFor)}(고침)` : ""}${(() => { const d = todoLead(wl, x); return d === null ? "" : x.fromRoutine ? ` · 자료 받은 뒤 ${leadText(d)}` : ` · 등록 후 ${leadText(d)}`; })()}${x.entryId && !wl.entries.find((e) => e.id === x.entryId)?.deleted ? ` · 일지: ${esc(wl.entries.find((e) => e.id === x.entryId)?.text ?? "")}` : ""}</span>${todoTailHtml(wl, x)}${x.fromRoutine ? `<label class="wl-got meta">기한 판정용 처리일 <input type="date" data-dfor="${x.id}" value="${x.doneFor ?? x.doneOn}" max="${x.doneOn}" aria-label="${esc(x.title)}: 처리일 수정"></label>` : ""}</span><span class="wl-acts"><button type="button" class="link-btn" data-undo="${x.id}" aria-label="되돌리기: ${esc(x.title)}">되돌리기</button></span></li>`).join("");
    return `<section class="block"><div class="block-head"><h2>할 일 전체</h2><span class="count">${cnt(L.open.length)}건${L.overdue.length ? ` · 기한 지남 ${L.overdue.length}` : ""}</span></div>${TODO_ADD}
${L.open.length ? `<ul class="wl-list wl-todos" data-long="todoall">${L.open.map((x) => todoRowHtml(wl, x, t, L, true)).join("")}</ul>` : `<p class="meta">남은 할 일이 없습니다.</p>`}
${done ? `<h3 class="wl-h3">최근 완료</h3><ul class="wl-list wl-todos" data-long="todoold">${done}</ul>` : ""}</section>`;
  }
  function routinePart() { return routinePartHtml(wl); }
  /** 근거 번호의 원자료 값과 알릴 것. 지급요청: 인트라넷 값. 전표: 지금 장부 값과 처음 본 값 대조(장부 바뀜·삭제됨·장부에 없음), 적은 금액과 장부 금액이 다르면 알림. */
  function factsOf(e: Entry): { raw: string[]; warn: string[] } {
    const evs = (e.detail?.evidence ?? []).filter((x) => x.key?.id.trim());
    const raw = facts ? evs.filter((x) => x.key!.kind !== "전표").map((x) => facts!(x.key!.kind, x.key!.id)).filter((x): x is string => !!x) : [];
    const vs = evs.filter((x) => x.key!.kind === "전표").map((x) => checkVoucher(getLedger(), x.key!.id, x.key!.seen));
    for (const c of vs) if (c.text) raw.push(c.text);
    const warn = vs.map((c) => c.note).filter((x): x is string => !!x);
    const amt = e.detail?.impact?.amount;
    if (amt != null && vs.length && vs.every((c) => c.fact)) { const sum = vs.reduce((a, c) => a + c.fact!.amount, 0); if (sum !== amt) warn.push(`적은 금액 ${wonT(amt)} · 장부 ${wonT(sum)}`); }
    return { raw, warn };
  }
  const warnLine = (e: Entry) => { const { warn } = factsOf(e); return warn.length ? `<span class="meta wl-sub"><strong class="wl-warn">${warn.map(esc).join(" · ")}</strong></span>` : ""; };
  const proofLine = (e: Entry) => { const { raw } = factsOf(e); return raw.length ? `<p class="meta">원자료: ${raw.map(esc).join("; ")}</p>` : ""; };
  function ledgerSnap(r: Report): Record<string, string> { return ledgerSnapOf(wl, r); }

  // ───────── 업무 보고 ─────────
  function reportsOf(kind: ReportKind, start: string) { return wl.reports.filter((r) => !r.deleted && r.kind === kind && r.start === start).sort((a, b) => a.version - b.version); }
  function savedReport(): Report | null {
    const { start } = periodOf(rKind, rDate), rs = reportsOf(rKind, start);
    return rs.find((r) => r.id === rId) ?? rs.at(-1) ?? null;
  }
  /** 보고 있는 보고서: 확정 전이면 지금 일지로 새로 만든 것(줄은 저장하지 않는다, model.ts storedReport). */
  function curReport(): Report | null { const r = savedReport(); return r && freshReport(r, wl, isoNow()); }
  /** 업무 보고 조작 줄(대표 보고 조작 줄과 같은 틀, 2026-12-01 사용자 승인 시안). */
  function periodChoices(t: string): { value: string; label: string }[] {
    const n = rKind === "day" ? 14 : rKind === "week" ? 12 : rKind === "month" ? 12 : 4, out: string[] = [];
    for (let s = periodOf(rKind, t).start, i = 0; i < n; i++, s = periodOf(rKind, addDays(s, -1)).start) out.push(s);
    for (const r of wl.reports) if (!r.deleted && r.kind === rKind && !out.includes(r.start)) out.push(r.start);
    const cur = periodOf(rKind, rDate).start;
    if (!out.includes(cur)) out.push(cur);
    return out.sort().reverse().map((s) => {
      const rs = reportsOf(rKind, s), last = rs.at(-1), c = [...rs].reverse().find((x) => x.confirmed);
      const st = !last ? "" : last.confirmed ? `확정 ${md(seoulDayOf(last.confirmed.at))}` : c ? `${last.version}판 초안` : "초안";
      // 휴대폰에서도 끝이 잘리지 않게 올해의 주에는 해를 떼고, 보고서가 없는 기간에는 상태를 적지 않는다
      const name = periodLabel(rKind, s, periodOf(rKind, s).end), short = rKind === "week" && s.slice(0, 4) === t.slice(0, 4) ? name.replace(/^\d{4}\. /, "") : name;
      return { value: s, label: st ? `${short} · ${st}` : short };
    });
  }
  /** 보고서 아래 본인 화면에만 펼쳐 보는 칸(인쇄 안 됨). */
  const foldHtml = (key: "전표" | "날짜별", name: string, body: string) => (body ? `<details class="block wl-detail no-print" data-fold="${key}"${foldsOpen.has(key) ? " open" : ""}><summary>${name}</summary>${body}</details>` : "");
  function reportPart() {
    const t = today(), { start, end } = periodOf(rKind, rDate), rs = reportsOf(rKind, start), r = curReport();
    // 그날 입력·고친·지운 전표(사용자 2026-12-28 하루 흐름을 없애며 옮김). 초안이 없어도 볼 수 있다.
    const vs = rKind === "day" ? dayVouchersHtml(wl, getLedger(), start) : "";
    const vouchers = foldHtml("전표", "전표 내역 보기(업무 보고 인쇄에는 안 나옴)", vs && `<p><button type="button" class="tool-btn" data-vprint>전표 내역 인쇄</button></p>${vs}`);
    const ch = periodChoices(t), nextStart = addDays(end, 1);
    const kinds = `<div class="seg rv-kinds" role="group" aria-label="보고 종류">${(["day", "week", "month", "year"] as const).map((k) => `<a href="#log/report" data-rk="${k}" aria-pressed="${k === rKind}">${KIND_LABEL[k]}</a>`).join("")}</div>`;
    const stepper = `<div class="rv-step"><button type="button" class="rv-btn" data-rmove="-1" aria-label="이전 기간">◀<span class="t"> 이전</span></button><label class="rv-per"><select id="wl-rper" aria-label="보고 기간">${ch.map((x) => opt(x.value, x.label, x.value === start)).join("")}</select></label><button type="button" class="rv-btn" data-rmove="1" aria-label="다음 기간"${nextStart > t ? " disabled" : ""}><span class="t">다음 </span>▶</button></div>`;
    const ver = rs.length > 1 ? `<label class="rv-ver">판 <select id="wl-rver" aria-label="판">${[...rs].reverse().map((x) => opt(x.id, `${x.version}판 ${x.confirmed ? `확정 ${md(seoulDayOf(x.confirmed.at))}` : "초안"}`, x.id === r?.id)).join("")}</select></label>` : "";
    const close = rKind === "month" ? `<form class="rv-close" id="wl-close-form" data-keep="close-${start.slice(0, 7)}"><label>${+start.slice(5, 7)}월 결산 소요일 <input name="closeDays" type="number" min="0" step="1" inputmode="numeric" value="${wl.months?.[start.slice(0, 7)]?.closeDays ?? ""}" aria-label="월 결산 소요일">일</label><button type="submit" class="rv-btn">저장</button></form>` : "";
    const head = `<div class="rv-ctl no-print">${kinds}${stepper}${ver}${close}</div>`;
    const bar = (s: string, btns: string) => `<div class="rv-bar no-print">${head}<div class="rv-state no-print"><span class="s">${s}</span><span class="sp"></span>${btns}</div></div>${doneReportsHtml(wl.reports, r?.id ?? null, foldsOpen.has("확정"))}`;
    const msg = note ? `<p class="tool-msg no-print" role="status">${esc(note)}</p>` : "";
    const inPeriod = aggregate(wl, rKind, start, end).entries.length;   // 보고서 요약과 같은 거르기(forReport)
    if (!r) return bar(`<b>초안 없음</b> · 이 기간 일지 ${cnt(inPeriod)}건`, `<button type="button" class="rv-btn pri" data-ract="new">초안 만들기</button>`)
      + `${msg}<p class="rv-empty">${sayHtml(linesOf("이 기간 보고서가 아직 없습니다.", "「초안 만들기」를 누르면 일지에서 다시 세어 만듭니다.", (rKind === "month" || rKind === "year") && "주간 보고서를 이어 붙인 것이 아니라 그 기간 일지 전체를 봅니다."))}</p>${vouchers}<dialog class="ed-dialog" id="wl-dialog"></dialog>`;
    const conf = !!r.confirmed;
    const after = conf ? wl.entries.filter((e) => e.date >= start && e.date <= end && e.updatedAt > r.confirmed!.at).length : 0;
    // 확정 뒤 장부 바뀜: 확정본은 그대로 두고 알림만(사용자 2026-11-30 「이미 입력된 전표가 나중에 수정되는 건?」).
    const lgMoved = conf && r.ledgerSeen && getLedger() ? Object.entries(r.ledgerSeen).map(([k, was]) => ({ was, now: checkVoucher(getLedger(), k).text })).filter((x) => x.now !== x.was) : [];
    const name = rs.length > 1 ? `${r.version}판 ` : "";
    const state = conf
      ? `<b>${name}확정본</b> · ${md(seoulDayOf(r.confirmed!.at))} 확정${after ? ` · <span class="bad">확정 뒤 더하거나 고친 일지 ${cnt(after)}건</span>(사본에 반영)` : ""}${lgMoved.length ? ` · <span class="bad">확정 뒤 장부 바뀜 ${cnt(lgMoved.length)}건</span>` : ""} · 수정하려면 사본을 만드세요`
      : `<b>${name}초안</b> · 일지 ${cnt(inPeriod)}건에서 · ${md(seoulDayOf(r.generatedAt))} 기준`;
    const btns = conf
      ? `<button type="button" class="rv-btn ink" data-ract="copy">사본 만들기</button><button type="button" class="rv-btn pri" data-ract="print">PDF·인쇄</button>`
      : `<button type="button" class="rv-btn" data-ract="who">작성·수신 정보</button><button type="button" class="rv-btn" data-ract="edit" aria-pressed="${rEdit}">${rEdit ? "수정 끝" : "행 수정"}</button><button type="button" class="rv-btn ink" data-ract="confirm">확정</button><button type="button" class="rv-btn pri" data-ract="print">PDF·인쇄</button>`;
    const moved = lgMoved.length ? `<p class="rv-check no-print"><span class="bad">확정 뒤 장부 변경(확정본은 그대로)</span> ${lgMoved.map((x) => `${esc(x.was)} → ${x.now ? esc(x.now) : "장부에서 삭제됨"}`).join("; ")}</p>` : "";
    const pre = rKind === "week" && !conf ? wrapHtml(start) : "";
    const ls = lines(r, isNewIn(savedReport(), wl));
    const entries = new Map(wl.entries.map((e) => [e.id, e])), refs = (l: Line) => l.item.refs.flatMap((id) => entries.get(id) ?? []);
    const editor = !conf && rEdit ? `<section class="report-edits wl-edits no-print"><h2>행 수정</h2><p class="meta">${sayHtml(`보고서는 열 때마다 지금 일지로 새로 만들고, 수정한 문장은 그대로 남습니다. 근거가 바뀌면 「원본 변경」으로 알려 드립니다.`)}</p>
<form data-keep="lines-${esc(r.id)}"><ol class="wl-lines">${ls.map((l) => `<li data-key="${esc(l.item.key)}"><span class="wl-tag${l.state === "원본 바뀜" ? " is-warn" : ""}">${l.state}</span>
<textarea name="${esc(l.item.key)}" rows="${Math.min(6, Math.ceil(l.text.length / 60) + l.text.split("\n").length - 1)}" aria-label="보고 행">${esc(l.text)}</textarea>
<span class="wl-acts"><label class="ed-check"><input type="checkbox" data-hide${l.hidden ? " checked" : ""}> 이 행 빼기</label>${l.state !== "자동" && l.state !== "새 항목" ? `<button type="button" class="link-btn" data-orig>자동 문장으로</button>` : ""}</span>
${l.state === "원본 바뀜" ? `<span class="meta wl-sub">지금 자동 문장: ${esc(l.auto)}</span>` : ""}
${refs(l).length ? `<details class="wl-refs"><summary>근거 일지 ${cnt(refs(l).length)}건</summary><ul>${refs(l).map((e) => `<li>${md(e.date)} ${esc(e.text)}${e.detail?.evidence?.length ? ` — ${evidenceLinks(e.detail.evidence)}` : ""}</li>`).join("")}</ul></details>` : ""}</li>`).join("")}</ol></form>
${orphanEdits(r).length ? `<h3 class="wl-h3">근거가 없어진 수정한 줄(지우지 않고 남겨 둠)</h3><ul>${orphanEdits(r).map((o) => `<li>${say(o.text)}</li>`).join("")}</ul>` : ""}</section>` : "";
    const cut = conf ? "" : ledgerCutNote(getLedger(), end, t), cutHtml = cut ? `<p class="rv-check no-print"><b>확정 전에</b><span>${esc(cut)}</span></p>` : "";
    const dl = deadlineTable(wl, start, end), paper = reportPaper(withDigest(r), wl, t);
    const picks = conf ? "" : cutHtml + dutyPicksHtml(wl, r, t) + picksOf(r, paper);
    const dg = !conf && loaded && isRead(r) ? dgHtml(r) : "";
    const detail = paper.detail ? foldHtml("날짜별", `날짜별 내역 보기(본인 화면에만, 인쇄 안 됨${r.confirmed ? ", 지금 일지 기준" : ""})`, `<div class="report-doc wl-paper">${paper.detail}</div>`) : vouchers;
    return `${bar(state, btns)}${msg}${moved}${pre}${dg}${picks}<div class="report-doc wl-paper">${paper.html}</div>${detail}${editor}
${dl ? `<section class="block no-print"><h2>정기 운영 기한표(사이트 기록)</h2>${dl}</section>` : ""}<dialog class="ed-dialog" id="wl-dialog"></dialog>`;
  }
  // ───────── 월간·연간의 요약 글(digest.ts) ─────────
  /** 연간에 실을 업무를 고르는 칸: 무엇을 실었는지는 보이는 문서(paper)의 것을 읽는다. 문서를 다시 그리면 함께 다시 그린다(dgKeep). */
  const picksOf = (r: Report, paper: Paper) => (r.kind === "year" ? yearPicksHtml(wl, r, paper.first) : "");
  const isRead = (r: Report): r is Report & { kind: "month" | "year" } => r.kind === "month" || r.kind === "year";
  /** 저장한 글이 없으면 받아 둔 초안을 붙여 그린다. */
  const withDigest = (r: Report) => shownReport(r, briefs);
  function digestEntries(r: Report) { return aggregate(wl, r.kind, r.start, r.end).entries; }
  function digestBooks(r: Report) { return nonOpByRemark(getLedger()?.nonOp ?? [], r.start, r.end, wl.paper?.from?.dept)?.rows.map((x) => x.head) ?? []; }
  const dgHtml = (r: Report) => digestBox({ ...digestFor(r, briefs), entries: digestEntries(r), books: digestBooks(r), id: r.id, edit: dgEdit, folds: foldsOpen, kind: r.kind as "month" | "year" });
  const dgForm = () => el.querySelector<HTMLFormElement>("form.wl-dg");
  /** 지금 칸에 적힌 글(칸이 닫혀 있으면 보고서의 글이나 초안). */
  function dgNow(r: Report): Digest {
    const f = dgForm(), base = digestFor(r, briefs).digest ?? blankDigest(r.kind as "month" | "year", r.start);
    return f ? digestFromForm(base, new FormData(f)) : base;
  }
  /** 글을 고쳐도 이미 확인한 보고서는 확인한 그대로다. */
  const dgPut = (r: Report, d: Digest) => setReport(takeDigest(r, d, isoNow(), !!r.digest?.ok));
  function dgFind(x: HTMLInputElement) { const r = curReport(), to = x.dataset.dgq!; if (r) el.querySelector(`[data-dgr="${to}"]`)!.innerHTML = findRows(dgNow(r), to, x.value, digestEntries(r)); }
  /** 찾던 말이 남은 칸마다 찾은 일지를 다시 보인다(화면을 다시 그린 뒤). */
  function dgLists() { for (const x of Array.from(el.querySelectorAll<HTMLInputElement>("[data-dgq]"))) if (x.value) dgFind(x); }
  /** 화면의 한 칸을 새 글로 바꾼다. 그 안을 누르는 중이면 뗀 뒤에 바꾼다(누르려던 단추가 사라지지 않게). */
  function swap(sel: string, html: () => string, then?: (was: HTMLElement) => void) {
    const box = el.querySelector<HTMLElement>(sel); if (!box) return;
    if (box.matches(":active")) { document.addEventListener("pointerup", () => setTimeout(() => swap(sel, html, then)), { once: true }); return; }
    const t = document.createElement("template"); t.innerHTML = html(); const now = t.content.querySelector(sel); if (now) box.replaceWith(now); else box.remove();
    then?.(box);
  }
  /** 칸을 나갈 때 저장한다. 고치던 칸은 그대로 두고, 그 글로 달라지는 것(문서 · 연간 업무 고르는 칸 · 상태 줄)만 다시 그린다. */
  async function dgKeep() {
    const r = curReport(); if (!r) return;
    for (const x of Array.from(dgForm()!.elements)) { if (x instanceof HTMLTextAreaElement || (x instanceof HTMLInputElement && x.type !== "checkbox" && !x.dataset.dgq)) x.defaultValue = x.value; else if (x instanceof HTMLInputElement && !x.dataset.dgq) x.defaultChecked = x.checked; }
    dgPut(r, dgNow(r));
    const now = curReport()!, paper = reportPaper(withDigest(now), wl, today());
    el.querySelector(".report-doc.wl-paper")!.innerHTML = paper.html; growParts(el);
    swap(".rv-picks", () => picksOf(now, paper), (was) => {
      const key = was.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.pick : undefined;
      yearPickInit((was as HTMLDetailsElement).open); if (key) el.querySelector<HTMLElement>(`[data-pick="${key}"]`)?.focus({ preventScroll: true });
    });
    const s = await store.save(wl); wl = s.wl; loaded = s.read;
    if (s.note !== "저장했습니다.") { note = s.note; render(); }
    else swap(".wl-dgbar", () => { const x = curReport(); return x ? dgHtml(x) : ""; });   // 직접 쓰기 시작하면 「확인했음」이 생긴다
    opts.onChange?.();
  }
  async function dgDo(b: HTMLElement) {
    const r = curReport(), act = b.dataset.dg!; if (!r || r.confirmed) return;
    if (act === "edit") { dgEdit = !dgEdit; render(); return; }
    if (act === "fresh") {
      const x = digestFor(r, briefs).newer; if (!x) return;
      dialog(`<h2>새 초안으로 바꿀까요?</h2><p class="meta">${say("지금 보고서에 둔 요약 글과 직접 고친 것이 새 초안으로 바뀝니다. 바꾼 뒤 다시 확인해 주세요.")}</p><div class="ed-btns"><button value="ok" class="tool-btn primary">바꾸기</button><button value="cancel" class="tool-btn">취소</button></div>`, () => { const r = curReport(); if (!r) return; dgDrop(); setReport(takeDigest(r, x, isoNow(), false)); void commit(wl, "새 초안으로 바꿨습니다."); });
      return;
    }
    const d = dgNow(r);
    if (act === "ok" || act === "off" || act === "on") { dgDrop(); setReport(takeDigest(r, d, isoNow(), act === "ok", act === "off")); await commit(wl, act === "ok" ? "요약 글을 확인했습니다. 확정본에도 실립니다." : act === "off" ? "이 보고서에는 요약 글을 쓰지 않습니다." : undefined); return; }
    // 넣기·빼기는 차례가 그대로라 찾던 말을 두고, 나머지는 차례가 바뀌어 적던 칸이 어긋나므로 보관을 지운다(적던 것은 d 에 들어 있다).
    const q = act === "in" || act === "out" ? Array.from(el.querySelectorAll<HTMLInputElement>("[data-dgq]")).map((x) => [x.name, x.value] as const) : [];
    const open = moveFolds(foldsOpen, { act: act as DigestAct["act"], at: b.dataset.at ?? "" }, d.topics.length); foldsOpen.clear(); open.forEach((x) => foldsOpen.add(x));
    dgDrop(); dgPut(r, digestAct(d, { act: act as DigestAct["act"], ...(b.dataset.at ? { at: b.dataset.at } : {}), ...(b.dataset.ids ? { ids: JSON.parse(b.dataset.ids) as string[] } : {}) }, digestEntries(r)));
    const saving = commit(wl), back = () => { for (const [n, v] of q) { const x = el.querySelector<HTMLInputElement>(`[name="${n}"]`); if (x) x.value = v; } dgLists(); };
    back(); await saving;   // 저장 뒤 다시 그릴 때는 그 사이 친 말을 formKeep 이 되살리고 목록은 render 가 다시 찾는다
  }
  function dgDrop() { const f = dgForm(); if (f) forms.drop(f); }
  function wrapHtml(start: string) { return wrapHtmlOf(wl, start, today); }
  /** 연간에 실을 업무를 고치고 줄을 다시 만든다(고르기·차례가 모두 이 길). */
  async function pick(how: YearPick) { const r = curReport()!, x = pickYear(r, wl, how); if (x === r) return; setReport(regenerate(x, wl, isoNow()).report); await commit(wl); }

  // ───────── 그리기 ─────────
  const noteHtml = () => (note ? `<p class="tool-msg no-print" role="status">${esc(note)}</p>` : "");
  function render() {
    const p = part();
    // 지난 일지는 저장 뒤에도 보던 자리가 남게 틀(찾기 칸·스크롤 칸)을 두고 안쪽만 다시 그린다(적던 글은 drawPast 가 지킨다).
    if (p === "past" && el.querySelector(".wl-plist")) { el.querySelector(".wl-parts")!.innerHTML = tabLinks("past"); drawPast(past); return; }
    // 어느 탭을 그리든 먼저 적던 글·초점을 떠 두고 그린 뒤 되살린다(formKeep.ts). 이 앞에서 화면을 바꾸면 적던 글이 사라진다.
    const back = forms.keep(el);
    // 업무 보고: 업무일지 탭 줄 아래에 대표 보고와 같은 조작 줄(2026-12-02, 보고서 메뉴에서 옮김)
    if (p === "report") { const open = !!el.querySelector<HTMLDetailsElement>(".rv-picks")?.open; el.innerHTML = `<div class="wl wl-rv">${wideHead("report")}${reportPart()}</div>`; back(el); growParts(el); dgLists(); yearPickInit(open); el.querySelectorAll<HTMLElement>(".wl-done ul").forEach((ul, i) => moreList(ul, { key: `log-done-${i}` })); return; }
    const sp = sideOf(p);
    el.innerHTML = `<div class="wl wl-wide">${wideHead(sp)}
${sp === "past" ? "" : noteHtml()}${sp === "week" ? weekPart() : sp === "month" ? monthPart() : sp === "board" ? boardTab(p) : sp === "past" ? pastHtml(ctx(), past, noteHtml()) : todayPart()}</div>`;
    back(el); if (openId) ppMark(el);
    if (sp === "past") pastRows();
    else el.querySelectorAll<HTMLElement>("ul[data-long]").forEach((ul) => moreList(ul, { key: `log-${p}-${ul.dataset.long}` }));
  }
  /** 연간 업무 고르기: 하나 고를 때마다 접히지 않게 하고, 긴 목록은 휴대폰에서 15건씩. */
  function yearPickInit(open: boolean) {
    const box = el.querySelector<HTMLDetailsElement>(".rv-picks"); if (!box) return;
    box.open = open; moreList(box.querySelector("ol"), { key: `log-report-yearpick-${curReport()?.id}` });
  }
  /** 그날 일지 목록에서 한 줄을 펼쳐 보인다(오늘이면 「오늘」, 지난 날이면 「지난 일지」). */
  function showEntry(date: string, id: string | null) {
    openId = id;
    const to: Part = date === today() ? "write" : "past";
    if (to === "past") past = { ...PAST0, month: date.slice(0, 7), day: date }; else tView = "list";
    if (part() === to) render(); else location.hash = `#log/${to}`;
  }

  function wideHead(sp: Part) { return `<div class="wl-wide-head no-print"><nav class="seg wl-parts" aria-label="업무일지">${tabLinks(sp)}</nav><button type="button" class="tool-btn" data-act="import" title="업무일지 파일(JSON)의 새 일지만 더함, 고친 일지는 그대로">파일 가져오기</button><button type="button" class="tool-btn primary" data-act="write">+ 일지 작성</button></div>`; }

  // 업무일지 파일 가져오기(2026-12-11): 고른 파일의 새 id만 더한다(importFile.ts). 넣기 전에 건수를 보이고 확인받는다.
  function importDialog() {
    const inp = Object.assign(document.createElement("input"), { type: "file", accept: ".json,application/json" });
    inp.addEventListener("change", () => { void pick().catch((e) => { note = `가져오지 않았습니다: ${(e as Error).message}`; render(); }); });
    async function pick() {
      const f = inp.files?.[0]; if (!f) return;
      let raw: unknown;
      try { raw = JSON.parse(await f.text()); } catch { note = "JSON 파일이 아닙니다."; render(); return; }
      const r = importWorklog(wl, raw, today());
      if (!r.ok) { note = `가져오지 않았습니다: ${r.why}`; render(); return; }
      const badList = r.bad.slice(0, 10).map((b) => `<li>${esc(b.id)}: ${esc(b.why)}</li>`).join("");
      dialog(`<h2>업무일지 파일 가져오기</h2><p>${esc(f.name)}</p>
<ul><li>새 일지 <b>${cnt(r.added.entries)}</b>건 · 할 일 ${cnt(r.added.todos)}건을 더합니다.</li>
${r.replaced.off ? `<li>예전에 한꺼번에 넣은 일지 <b>${cnt(r.replaced.off)}</b>건을 지우고 위의 새 일지로 바꿉니다.</li>` : ""}
${r.replaced.kept ? `<li>바꿀 목록에 있지만 직접 고쳤거나 할 일과 이어진 ${cnt(r.replaced.kept)}건은 그대로 둡니다.</li>` : ""}
<li>이미 있는 ${cnt(r.skipped)}건은 건너뜁니다(지금 일지를 덮어쓰지 않음).</li>
${r.nexts ? `<li>일지의 다음 할 일 ${cnt(r.nexts)}줄이 「이어지는 일」의 할 일로 생깁니다.</li>` : ""}
<li>저장 크기 ${cnt(r.bytes / 1048576, 2)}MB / ${cnt(IMPORT_MAX_MB)}MB</li></ul>
${r.bad.length ? `<p><strong>칸 검사에 걸려 넣지 않는 ${cnt(r.bad.length)}건</strong></p><ul class="meta">${badList}${r.bad.length > 10 ? `<li>…외 ${cnt(r.bad.length - 10)}건</li>` : ""}</ul>` : ""}
<div class="ed-btns"><button type="submit" value="cancel" class="tool-btn">취소</button><button type="submit" value="ok" class="tool-btn primary"${r.added.entries + r.added.todos + r.replaced.off ? "" : " disabled"}>넣기</button></div>`,
        async () => {
          // 넣기 직전에 서버 최신본을 다시 받아 그것에 대고 다시 가린다(다른 기기가 그사이 저장했어도 그 일지를 덮어쓰지 않게, 검토 2026-12-11).
          try {
            const cur = await store.load(); wl = cur.wl;
            const again = importWorklog(wl, raw, today());
            if (!again.ok) { note = `가져오지 않았습니다: ${again.why}`; render(); return; }
            await commit(again.wl, `파일에서 일지 ${cnt(again.added.entries)}건을 넣었습니다.${again.replaced.off ? `\n예전 일지 ${cnt(again.replaced.off)}건은 지웠습니다.` : ""}`);
          } catch (e) { note = `가져오지 않았습니다: ${(e as Error).message}`; render(); }
        });
    }
    inp.click();
  }

  /** 보고서를 고치는 길은 모두 여기를 지난다: 보이던 것과 달라진 칸에 고친 때를 적는다(reportMerge.ts). */
  function setReport(x: Report) { wl = putReport(wl, x, briefs, isoNow()); rId = x.id; }
  function dialog(html: string, onOk: (f: HTMLFormElement, btn?: HTMLButtonElement | null) => void, _root: HTMLElement = el) {
    // 물음 창은 body 바로 아래 하나만 둔다. 화면 안에 두면 다시 그리기·한 칸 스크롤(fit.ts)이 창을 옮길 때 모달이 풀려
    // 페이지 아래(화면 밖)에 열린 채 남는다 → 「저장하고 할 일 완료」를 눌러도 아무 일도 없어 보임(사용자 2026-12-02 「효과를 안 적으니 저장이 안 된다」).
    const d = document.querySelector<HTMLDialogElement>("body > #wl-modal") ?? document.body.appendChild(Object.assign(document.createElement("dialog"), { className: "ed-dialog", id: "wl-modal" }));
    if (d.open) d.close();
    d.innerHTML = `<form class="ed-form" method="dialog">${html}</form>`;
    const f = d.querySelector("form")!;
    f.addEventListener("submit", (ev) => { const btn = (ev as SubmitEvent).submitter as HTMLButtonElement | null; if (btn?.value === "ok") onOk(f, btn); });
    if (d.showModal) d.showModal(); else d.setAttribute("open", "");
  }
  /** 작성·수신 정보 창: 업무 보고와 대표 보고가 함께 쓴다. 일지를 못 읽었으면 열지 않는다(적어 둔 이름을 빈칸으로 덮지 않게). */
  function whoDialog(done: (note: string) => void) {
    if (!everRead) { done("업무일지를 읽지 못해 작성·수신 정보를 열 수 없습니다. 새로고침한 뒤 다시 누르세요."); return; }
    const was = wl.paper;   // 창에 보인 값. 창을 연 사이 다른 기기에서 온 이름은 손대지 않은 쪽이면 그대로 둔다.
    dialog(whoHtml(wl), (f) => { void commit({ ...wl, paper: whoOf(new FormData(f), isoNow(), was, wl.paper) }, "작성·수신 정보를 저장했습니다.").then(() => done(note)); });
  }
  /** 일부 처리(반복 업무 회차): 오늘을 처리한 날로 남기고 일지 1건(할 일 화면·오늘 할 일 같이 씀). */
  function partDialog(id: string) {
    const td = wl.todos.find((x) => x.id === id && !x.doneOn); if (!td) return;
    dialog(`<h2>일부 처리: ${esc(td.title)}</h2>
<p class="meta">기록을 누른 지금(${md(today())})을 처리한 날로 남깁니다.</p>
<div class="ed-field"><label>한 것(선택)</label><input name="note" placeholder="예: 11월 1~15일 사용분 입력"></div>
<p class="meta">${sayHtml(`이 회차에 붙고 일지 1건이 남습니다. 완료는 나머지를 마친 날 누르세요.`)}</p>
<div class="ed-btns"><button value="ok" class="tool-btn primary">기록</button><button value="cancel" class="tool-btn">취소</button></div>`, (f) => {
      const fd = new FormData(f);
      const eid = newId("e", new Date());
      const next = partTodo(wl, td.id, { date: today(), area: td.area ?? "기타", note: String(fd.get("note") ?? ""), now: isoNow(), entryId: eid });
      commit(td.area ? next : autoArea(next, eid), "일부 처리를 이 회차에 붙이고 일지 1건을 남겼습니다.");
    });
  }
  /** 할 일 고치기·미루기(제안서 2차 6-2 5번): 제목, 기한(내일·다음 주·기한 없음 칩). 반복 업무 할 일은 기한이 약속한 날이라 제목만. */
  function editDialog(id: string) {
    const td = wl.todos.find((x) => x.id === id && !x.doneOn); if (!td) return;
    const t = today(), fixed = !!td.fromRoutine;
    dialog(`<h2>할 일 고치기</h2>
<label class="ed-field"><span>할 일</span><input name="title" required value="${esc(td.title)}"></label>
${fixed ? `<p class="meta">반복 업무의 기한(${td.due ? md(td.due) : "—"})은 약속한 날이라 바꾸지 않습니다.</p>` : `<div class="ed-field"><span class="lab">기한</span><div class="wl-grid" data-duebox><input type="date" name="due" value="${esc(td.due ?? "")}" aria-label="기한">
<div class="wl-chips" role="group" aria-label="기한 미루기">${dueChips(["1", "next", "none"], td.due ? "" : "none")}</div></div></div>`}
<div class="ed-btns"><button value="ok" class="tool-btn primary">저장</button><button value="cancel" class="tool-btn" formnovalidate>취소</button><span class="wl-sp"></span><button value="ok" data-k="fin" class="link-btn" title="한 일을 자세히 적거나, 일부만 된 일을 남은 일로 넘길 때">적고 끝내기</button>${fixed ? `<button value="ok" data-k="part" class="link-btn">일부 처리</button>` : ""}<button value="ok" data-k="del" class="link-btn">삭제</button></div>`, (f, btn) => {
      const fd = new FormData(f), k = btn?.dataset.k;
      if (k === "fin") { openTodo(td); return; }
      if (k === "part") { setTimeout(() => partDialog(td.id), 0); return; }   // 이 창이 닫힌 뒤 연다
      if (k === "del") { const now = isoNow(); commit({ ...wl, todos: wl.todos.map((x) => (x.id === td.id ? { ...x, deleted: true as const, updatedAt: now } : x)) }, "할 일을 지웠습니다.", true); return; }
      commit(editTodo(wl, td.id, { title: String(fd.get("title") ?? ""), ...(fixed ? {} : { due: String(fd.get("due") ?? "") }) }, isoNow()), "할 일을 고쳤습니다.");
    });
    const box = document.querySelector("body > #wl-modal [data-duebox]");
    box?.querySelectorAll<HTMLElement>("[data-duechip]").forEach((b) => b.addEventListener("click", () => pickDue(b, t)));
    box?.querySelector<HTMLInputElement>("[name=due]")?.addEventListener("change", (ev) => markDue(ev.target as HTMLInputElement));
  }
  /** 적고 끝내기: 큰 적기 창을 그 할 일로 연다(저장하면 일지 하나 + 할 일 끝). */
  function openTodo(td: Todo) { openDrawer({ todoId: td.id, text: td.title, ...(td.project ? { project: td.project } : {}), ...(td.kind && !td.fromRoutine ? { kind: td.kind } : {}), ...(td.area ? { area: td.area } : {}) }); }
  /** 할 일 끝내기: 바로 끝낸다. 일지에 넣을지는 「오늘」의 확인할 줄에서 고른다(사용자 2026-12-25). */
  async function finishNow(id: string) {
    await finishWith(wl, id, isoNow());
  }
  /** 현황에서 눌러도 보이게 아래 한 줄로 알리고, 그 자리에서 되돌린다. 그사이 다시 열거나 다시 끝낸 할 일은 건드리지 않는다. */
  async function finishWith(base: Worklog, id: string, now: string) {
    const next = finishTodo(base, id, today(), now), title = base.todos.find((t) => t.id === id)?.title ?? "";
    if (next !== base) await commit(next, `「${title}」${josa(title, "을", "를")} 끝냈습니다. 일지에 넣을지는 「오늘」의 확인할 줄에서 고르세요.`,
      () => { if (wl.todos.find((t) => t.id === id)?.doneAt === now) void commit(reopenTodo(wl, id, isoNow()), "할 일을 다시 열었습니다.").then(() => toast(note)); });
  }
  /** 기한 지난 다음 조치 끝내기(제안서 2차 6-2 8번): 그 조치의 할 일을 되살리거나 올리고 끝낸다(조치도 끝남). */
  async function continueFrom(entryId: string, idx: number) {
    const now = isoNow(), r = reviveNextTodo(wl, entryId, idx, now, () => newId("t", new Date()));
    if (r.id) await finishWith(r.wl, r.id, now);
  }
  /** 적기 창의 「보고에 쓸 내용 더 적기」 안 3탭(사용 편의성 5단계, 코덱스 05): 공용 작은 탭(secTabs)으로 한 번에 한 단계만. 열 때마다 첫 탭부터. */
  function formTabs(R: HTMLElement) {
    const box = R.querySelector<HTMLElement>("#wl-form .wl-tabbox");
    if (box) secTabs(box, "wl-form", [{ title: "1. 자세히", start: "fieldset.wl-sec:not(.wl-step)" }, { title: "2. 다음 할 일", start: ".wl-next" }, { title: "3. 결과 확인", start: ".wl-res" }], false);
  }
  /** 접힌 곳(더 적기·탭·더 작성) 안의 칸을 보이게 하고 초점을 준다. */
  function reveal(x: HTMLElement | null) { if (!x) return; for (let d = x.closest("details"); d; d = d.parentElement?.closest("details") ?? null) d.open = true; stabReveal(x); x.focus(); }
  const firstField = (R: ParentNode) => R.querySelector<HTMLInputElement>("#wl-form [name=text]");
  // ───────── 일지 적기 서랍(어느 화면에서든, 지금 화면을 떠나지 않음) ─────────
  function renderDrawer() {
    dr.innerHTML = drOpen ? `<div class="wl wl-drawer">${drNote ? `<p class="tool-msg" role="status">${esc(drNote)}</p>` : ""}${writeForm()}</div>` : "";
    formTabs(dr);
    if (drOpen) setTimeout(() => firstField(dr)?.focus(), 0);
  }
  function openDrawer(pre: typeof prefill = {}, edit: string | null = null) {
    // Esc 로 닫았던 새 기록은 다시 열면 적던 그대로 보인다(다른 일지 고치기·할 일 끝내기로 열면 새로 그림).
    const restore = draft && !edit && !Object.keys(pre).length ? draft : null;
    draft = null;
    editing = edit; prefill = pre; drNote = ""; drOpen = true; opts.drawer.show(true); renderDrawer();
    if (restore) fillDraft(restore);
  }
  /** 글을 적는 칸(글자·날짜·고르기)의 값만. 숨은 칸·체크 칸은 다시 그린 것을 쓴다. */
  const draftFields = (f: HTMLFormElement) => Array.from(f.elements).filter((x): x is HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement =>
    (x instanceof HTMLInputElement && !["hidden", "checkbox", "radio", "button", "submit", "file"].includes(x.type)) || x instanceof HTMLTextAreaElement || x instanceof HTMLSelectElement).filter((x) => !!x.name);
  function fillDraft(vals: [string, string][]) {
    const f = dr.querySelector<HTMLFormElement>("#wl-form"); if (!f) return;
    const seen: Record<string, number> = {};
    for (const [n, v] of vals) {
      const i = (seen[n] = (seen[n] ?? -1) + 1);
      const x = draftFields(f).filter((y) => y.name === n)[i];
      if (!x || x.value === v) continue;
      x.value = v;
      if (n === "nextDue") markDue(x as HTMLInputElement);
    }
  }
  /** keep(Esc): 새 기록(할 일 끝내기·고치기 아님)에 적던 글이 있으면 칸 값을 남겨 두었다가 다시 열 때 채운다. 서랍은 비운다. */
  function closeDrawer(keep = false) {
    if (!drOpen) return;
    const f = dr.querySelector<HTMLFormElement>("#wl-form");
    const fs = f ? draftFields(f) : [];
    draft = keep && !editing && !prefill.todoId && fs.some((x) => x.name !== "date" && x.value.trim() !== "" && x.value !== (x instanceof HTMLSelectElement ? x.querySelector<HTMLOptionElement>("option[selected]")?.value ?? x.options[0]?.value : x.defaultValue)) ? fs.map((x) => [x.name, x.value] as [string, string]) : null;
    drOpen = false; drNote = ""; opts.drawer.show(false); renderDrawer();
  }

  /** 진행 건 카드를 옮긴다. 회신 기다림은 누구를 기다리는지 묻는다(비워도 됨). */
  async function moveTo(key: string, to: Stage) {
    const go = (who?: string) => { const c = boardCards(wl, today()).find((x) => x.key === key); return c ? commit(moveCard(wl, c, to, { today: today(), now: isoNow(), ...(who ? { who } : {}) }), "옮겼습니다. 일지에 넣을지는 「오늘」의 확인할 줄에서 고르세요.") : Promise.resolve(); };
    const c = boardCards(wl, today()).find((x) => x.key === key);
    if (!c || c.stage === to) return;
    if (to !== "회신 기다림") { await go(); return; }
    render();   // 취소하면 고르기 칸이 제자리로
    dialog(`<h2>누구의 회신을 기다리나요?</h2><label class="ed-field"><span>상대 <small>비워도 됩니다</small></span><input name="who" autocomplete="off" value="${esc(c.who ?? "")}" placeholder="예: 기획2팀, 세무 대리인"></label>
<div class="ed-btns"><button value="ok" class="tool-btn primary">옮기기</button><button value="cancel" class="tool-btn">취소</button></div>`, (f) => { void go(String(new FormData(f).get("who") ?? "").trim()); });
  }
  const pickedProject = (f: HTMLFormElement, was: string | undefined) => projectValue(f.querySelector<HTMLInputElement>("[name=project]")?.value ?? "", f.querySelector<HTMLInputElement>("#wl-proj-q")?.value ?? "", was ?? "");
  const lineVals = (f: HTMLFormElement) => { const d = new FormData(f), g = (k: string) => String(d.get(k) ?? ""); return { text: g("text"), project: pickedProject(f, wl.entries.find((e) => e.id === f.dataset.id)?.project), result: g("result") }; };

  // ───────── 누르기 ─────────
  const roots = [el, dr];
  const on = (type: string, fn: (ev: Event, R: HTMLElement) => unknown) => { for (const r of roots) r.addEventListener(type, (ev) => fn(ev, r)); };
  // 초안 근거 목록도 휴대폰에서 15건씩(하루 전표 100건이 넘기도 함). toggle 은 위로 올라오지 않아 내려갈 때 받는다.
  el.addEventListener("toggle", (ev) => { const d = ev.target as HTMLElement; if (d.matches?.("details[data-fold]")) foldsOpen[(d as HTMLDetailsElement).open ? "add" : "delete"](d.dataset.fold!); if (d.matches?.("details.wl-vlist[open], .wl-detail[open]")) d.querySelectorAll<HTMLTableElement>(":scope > .tw > .grid").forEach((x) => moreTable(x)); }, true);
  on("click", async (ev, R) => {
    const b = (ev.target as HTMLElement).closest<HTMLElement>("button, a.seg-btn, a[data-rk], a[data-rid]");
    if (!b) return;
    if (b.matches("a[data-rk], a[data-rid]")) ev.preventDefault();
    const ds = b.dataset, now = isoNow(), t = today();
    if (ds.wlgo) {   // 「다음 할 일 적기 →」「결과 확인 적기 →」: 그 탭을 열고 첫 칸으로
      reveal(b.closest("form")!.querySelector<HTMLInputElement>(ds.wlgo === "res" ? "[name=resultBy]" : "[name=nextWhat]"));
      return;
    }
    const line = b.closest<HTMLFormElement>("#wl-line-form");
    if (line && (ds.lrole ?? ds.ltrig ?? ds.lkind) !== undefined) {   // 이름표: 적던 칸 값과 함께 바로 저장하고 기억. 다시 누르면 비움(역할·계기)
      const id = line.dataset.id!, on = b.getAttribute("aria-pressed") !== "true", base = editLineEntry(wl, id, lineVals(line), t, now);
      forms.drop(line);
      await commit(ds.lrole ? setRole(base, id, on ? ds.lrole as Role : null, now) : ds.ltrig ? setTrigger(base, id, on ? ds.ltrig as Trigger : null, now) : setKind(base, id, ds.lkind as WorkKind, now), "고쳤습니다. 같은 표현은 다음부터 이렇게 정합니다.");
      return;
    }
    if (ds.kind !== undefined) {
      const f = b.closest("form")!; (f.querySelector("[name=kind]") as HTMLInputElement).value = ds.kind;
      f.querySelectorAll<HTMLElement>("[data-kind]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    } else if (ds.areachip !== undefined) {
      const f = b.closest("form")!; (f.querySelector("[name=area]") as HTMLInputElement).value = ds.areachip;
      f.querySelectorAll<HTMLElement>("[data-areachip]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      f.querySelector("#wl-area-why")!.textContent = ds.areachip ? "직접 고름" : areaHint((f.querySelector("[name=text]") as HTMLInputElement).value);
    } else if (ds.fin) {
      const f = b.closest("form")!, part = ds.fin === "part";
      (f.querySelector("[name=fin]") as HTMLInputElement).value = ds.fin;
      f.querySelectorAll<HTMLElement>("[data-fin]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      setFin(f, part);
      if (part) reveal(f.querySelector<HTMLInputElement>("[name=nextWhat]"));
    } else if (ds.duechip) {
      pickDue(b, t);
    } else if (ds.nxdel !== undefined) {
      const rows = b.closest("#wl-nrows")!, row = b.closest(".wl-nrow")!;
      if (rows.children.length > 1) row.remove();
      else { (row.querySelector("[name=nextWhat]") as HTMLInputElement).value = ""; (row.querySelector("[name=nextWho]") as HTMLSelectElement).value = ""; }
      nCount(rows); (rows.querySelector<HTMLInputElement>(".wl-nrow:last-child [name=nextWhat]"))?.focus();
    } else if (ds.add === "next") {
      const rows = b.closest("fieldset")!.querySelector("#wl-nrows")!;
      const idx = Number((rows as HTMLElement).dataset.nidx ?? rows.children.length); (rows as HTMLElement).dataset.nidx = String(idx + 1);
      const part = (b.closest("form")?.querySelector("[name=fin]") as HTMLInputElement | null)?.value === "part";
      rows.insertAdjacentHTML("beforeend", nextRowOf(t, idx, undefined, true, part ? "남은 일, 예: 나머지 증빙 받기" : undefined)); nCount(rows);
      rows.querySelector<HTMLInputElement>(".wl-nrow:last-child [name=nextWhat]")!.focus();
    } else if (ds.add) {
      const box = R.querySelector(ds.add === "qty" ? "#wl-qty" : ds.add === "met" ? "#wl-met" : "#wl-ev")!;
      box.insertAdjacentHTML("beforeend", ds.add === "qty" ? qtyRow() : ds.add === "met" ? mRow() : evRow());
    } else if (ds.act === "import") { importDialog();
    } else if (ds.act === "write") { openDrawer(); 
    } else if (ds.act === "new") closeDrawer();
    else if (ds.wday) openDrawer({ date: ds.wday });
    else if (ds.dayoff) { if (ds.why === DAYOFF_ETC) dayOffDialog(ds.dayoff, ds.why); else await saveDayOff(ds.dayoff, ds.why!, ""); }
    else if (ds.dayoffedit) dayOffDialog(ds.dayoffedit);
    else if (ds.rtnext) { const a = advanceRoutine(wl, ds.rtnext, t, now, () => newId("t", new Date())); if (a.due) await commit(a.wl, `다음 회차(${md(a.due)} 기한)를 할 일에 올렸습니다. 「일부 처리」나 완료를 누르세요.`); }
    else if (ds.part) partDialog(ds.part);
    else if (ds.tedit) editDialog(ds.tedit);
    else if (ds.rtdel) { const id = ds.rtdel; await commit({ ...wl, routines: (wl.routines ?? []).map((r) => (r.id === id ? { ...r, deleted: true as const, updatedAt: now } : r)) }, "반복 업무를 지웠습니다(이미 올라온 할 일은 그대로).", true); }
    else if (ds.open !== undefined) { if (line) forms.drop(line); openId = ds.open || null; render(); if (openId) el.querySelector<HTMLInputElement>("#wl-line-form [name=text]")?.focus(); }
    else if (ds.goday) showEntry(ds.goday, ds.to ?? null);
    else if (ds.edit) {   // 펼친 줄에서 적던 칸을 먼저 저장하고 큰 창으로
      const id = ds.edit, next = line ? editLineEntry(wl, id, lineVals(line), t, now) : wl;
      if (line) forms.drop(line);
      openId = null; if (next !== wl) void commit(next); else render();
      openDrawer({}, id);
    }
    else if (ds.del) { const id = ds.del; await commit({ ...wl, entries: wl.entries.map((e) => (e.id === id ? { ...e, deleted: true as const, updatedAt: now } : e)) }, "지웠습니다(확정한 보고서 근거는 그대로 남습니다).", true); }
    else if (ds.ev) { const e = (wl.events ?? []).find((x) => x.id === ds.ev)!; await commit({ ...wl, entries: [...wl.entries, entryFromEvent(e, newId("e", new Date()), now)] }, "일지로 남겼습니다."); }
    else if (ds.ask) {
      const r = asks().find((x) => x.id === ds.id), l = linesToLog(wl).find((x) => x.key === ds.id);
      if (!r) { note = "그 사이 자료가 바뀌어 확인할 줄을 다시 만들었습니다. 다시 눌러 주세요."; render(); }
      else if (ds.ask === "off") await commit(l ? dropLine(wl, l) : setEvOff(wl, [r.id], true, now), l ? "일지에 넣지 않습니다." : "일지에 넣지 않습니다(「뺀 줄」에 남음).");
      else if (ds.ask === "join") await commit(attachDraft(wl, r.draft!, ds.to!, now), "적어 둔 일지에 근거로 붙였습니다(글은 그대로).");
      else {
        const x = r.inbox, todo = x?.kind === "할 일", id = l ? lineEntryId(l) : x ? inboxRowId(x) : r.draft!.entryId;
        const saved = commit(l ? logLine(wl, l, now) : x ? takeInbox(wl, x, { now, projects: opts.projects?.() ?? [] }) : addDraft(wl, r.draft!, now), todo ? "할 일에 넣었습니다." : `${md(r.date)} 일지로 남겼습니다.`);
        if (ds.ask === "edit" && todo) editDialog(id);
        else if (ds.ask === "edit") { showEntry(r.date, id); el.querySelector<HTMLInputElement>("#wl-line-form [name=text]")?.focus(); }
        await saved;
      }
    }
    else if (ds.inboxrun !== undefined) await readNow();
    else if (ds.evx) { await commit(setEvOff(wl, [ds.evx], true, now), "업무 보고에서 뺐습니다(목록엔 남음)."); }
    else if (ds.evback) { await commit(setEvOff(wl, [ds.evback], false, now), ds.evback.startsWith("초안|") ? "확인할 줄로 되돌렸습니다." : "다시 셉니다."); }
    else if (ds.aset) { const [id, area] = ds.aset.split("|") as [string, Area]; await commit(setArea(id, area, now), `분야를 ${area}(으)로 정했습니다. 같은 표현은 다음부터 이 분야로 정합니다.`); }
    else if (ds.eend) { const id = ds.eend; await commit({ ...wl, entries: wl.entries.map((e) => (e.id === id ? (e.endedOn ? (({ endedOn: _x, ...rest }) => ({ ...rest, updatedAt: now }))(e) : { ...e, endedOn: t, updatedAt: now }) : e)) }, "바꿨습니다."); }
    else if (ds.rtedit) {
      const r = (wl.routines ?? []).find((x) => x.id === ds.rtedit)!;
      dialog(`<h2>반복 업무 수정</h2><div class="ed-field"><label>제목</label><input name="title" value="${esc(r.title)}" required></div>
${r.every === "quarter" || r.every === "year" ? `<div class="ed-field"><label>${r.every === "quarter" ? "분기의 몇째 달(1~3)" : "월(1~12)"}</label><input name="month" type="number" min="1" max="${r.every === "quarter" ? 3 : 12}" value="${r.month ?? 1}"></div>` : ""}
<div class="ed-field"><label>${r.every === "week" ? "요일(1=월 ~ 7=일)" : "날짜(1~31)"}</label><input name="day" type="number" min="1" max="${r.every === "week" ? 7 : 31}" value="${r.day}"></div>
<p class="meta">${sayHtml(`기한을 바꾸면 아직 안 올라온 회차부터 적용합니다. 이미 올라온 할 일·지난 기록은 그대로입니다. 기한 준수는 제목이 바뀌어도 같은 업무로 계산합니다.`)}</p>
<div class="ed-btns"><button value="ok" class="tool-btn primary">저장</button><button value="cancel" class="tool-btn">취소</button></div>`, (f) => {
        const fd = new FormData(f), title = String(fd.get("title") ?? "").trim(), day = Math.round(Number(fd.get("day"))), month = Math.round(Number(fd.get("month") ?? r.month ?? 1));
        const maxD = r.every === "week" ? 7 : 31, maxM = r.every === "quarter" ? 3 : 12;
        if (!title || !(day >= 1 && day <= maxD) || ((r.every === "quarter" || r.every === "year") && !(month >= 1 && month <= maxM))) { note = "제목과 날짜를 확인하세요."; render(); return; }
        commit({ ...wl, routines: (wl.routines ?? []).map((x) => (x.id === r.id ? { ...x, title, day, ...(r.every === "quarter" || r.every === "year" ? { month } : {}), updatedAt: isoNow() } : x)) }, "반복 업무를 수정했습니다.");
      });
    }
    else if (ds.done) await finishNow(ds.done);
    else if (ds.cadd || ds.cskip) {
      const c = routineCandidates(wl, t).find((x) => x.name === (ds.cadd ?? ds.cskip));
      if (c) await commit(ds.cadd ? addCandidate(wl, c, newId("rt", new Date()), now) : skipCandidate(wl, c.name, now), ds.cadd ? `「${c.name}」을(를) 반복 업무로 등록했습니다.` : "다시 제안하지 않습니다.");
    }
    else if (ds.evfix) { await commit(fixEntryEvidence(wl, ds.evfix, now), "근거 항목을 바로잡았습니다."); }
    else if (ds.tidyx) { await commit({ ...wl, dismissed: [...(wl.dismissed ?? []), `tidy:${ds.tidyx}`] }); }
    else if (ds.undo) {
      const id = ds.undo, why = reopenGuard(wl, id);
      if (!why) await commit(reopenTodo(wl, id, now), wl.todos.find((x) => x.id === id)?.bound ? "완료를 풀었습니다. 적어 둔 일지는 그대로입니다." : "완료를 풀고 그때 생긴 일지를 지웠습니다.");
      else dialog(`<h2>완료를 풀까요?</h2><p class="meta">${sayHtml(`그때 생긴 일지는 ${esc(why)}. 일지는 그대로 두고 할 일만 다시 엽니다.`)}</p><div class="ed-btns"><button value="ok" class="tool-btn primary">할 일만 다시 열기</button><button value="cancel" class="tool-btn">취소</button></div>`,
        () => { commit(reopenTodo(wl, id, isoNow()), "할 일을 다시 열었습니다. 일지는 그대로 남겼습니다."); });
    }
    else if (ds.wktime !== undefined) { wkTime = !!ds.wktime; render(); }
    else if (ds.wkmove) { wkDate = addDays(periodOf("week", wkDate).start, 7 * Number(ds.wkmove)); render(); }
    else if (ds.moview) { moView = ds.moview as typeof moView; render(); }
    else if (ds.momove) { const { start, end } = periodOf("month", moDate); moDate = ds.momove === "1" ? addDays(end, 1) : addDays(start, -1); render(); }
    else if (ds.ttype) { tType = ds.ttype; render(); }
    else if (ds.tfix) {
      const e = wl.entries.find((x) => x.id === ds.tfix); if (!e) return;
      dialog(timeFixHtml(wl, e), (f) => {
        const d = new FormData(f), get = (k: string) => String(d.get(k) ?? "");
        const typed = get("type") === guessType(e, wl).type ? wl : setType(wl, e.id, get("type") as WorkType, isoNow());
        void commit(setMinutes(typed, e.id, minutesOf(get("h"), get("m")), isoNow()), "고쳤습니다.");
      });
    }
    else if (ds.rid) { const r = wl.reports.find((x) => x.id === ds.rid); if (r) { rKind = r.kind; rDate = r.start; rId = r.id; rEdit = dgEdit = false; render(); } }
    else if (ds.rk) { rKind = ds.rk as ReportKind; rId = null; rEdit = dgEdit = false; followDay(); render(); }
    else if (ds.see !== undefined) { if (!ds.see && b.closest(".is-editing")) openId = null; drawPast(pastAt(ctx(), past, { see: ds.see || null })); }
    else if (ds.pday !== undefined) { drawPast(pastAt(ctx(), past, { day: ds.pday })); pastTop(); }
    else if (ds.pmon) { drawPast(pastAt(ctx(), past, { month: ds.pmon })); pastTop(); }
    else if (ds.pyear) { drawPast(pastAt(ctx(), past, { year: ds.pyear })); pastTop(); }
    else if (ds.cont) { const to = continueOf(wl, ds.cont); if (to) { if ("todo" in to) openTodo(to.todo); else openDrawer(to.pre); } }
    else if (ds.tview) { tView = ds.tview === "site" ? "site" : "list"; render(); }
    else if (ds.rmove) { const { start, end } = periodOf(rKind, rDate); rDate = ds.rmove === "1" ? addDays(end, 1) : addDays(start, -1); rId = null; dgEdit = false; render(); }
    else if (ds.up || ds.down) {
      const i = Number(ds.up ?? ds.down);
      await pick({ move: i, to: ds.up ? i - 1 : i + 1 });
    } else if (ds.pickauto !== undefined) { await pick("auto");
    } else if (ds.pickout !== undefined) { await pick({ key: ds.pickout, on: false });
    } else if (ds.vprint !== undefined) printSheet(dayVouchersSheet(wl, getLedger(), periodOf(rKind, rDate).start));
    else if (ds.dg) await dgDo(b);
    else if (ds.ract) {
      const r = curReport();
      if (ds.ract === "new") { setReport(newReport(wl, rKind, rDate, reportId(wl, rKind, periodOf(rKind, rDate).start), now)); await commit(wl, "초안을 만들었습니다."); }
      else if (!r) return;
      else if (ds.ract === "print") window.print();
      else if (ds.ract === "who") whoDialog((x) => { note = x; render(); });
      else if (ds.ract === "edit") { rEdit = !rEdit; render(); }
      else if (ds.ract === "copy") { setReport(copyReport(r, wl, reportId(wl, r.kind, r.start), now)); await commit(wl, `${r.version + 1}판 사본을 만들었습니다.`); }
      else if (ds.ract === "confirm") {
        const warn = lint(r, wl), dg = digestFor(r, briefs).digest;
        if (dg && !dg.ok && !dg.off) warn.unshift({ key: "", why: "요약 글을 아직 확인하지 않아 확정본에서 빠집니다. 실으려면 돌아가서 「확인했음」을 누르세요.", text: "" });
        const go = () => { const r = curReport(); if (!r) return; const snap = ledgerSnap(r); setReport({ ...confirm(r, buildHtml(r, wl, t, false), isoNow()), ...(Object.keys(snap).length ? { ledgerSeen: snap } : {}) }); rEdit = false; commit(wl, "확정했습니다. 이 판은 이제 바뀌지 않습니다."); };
        if (!warn.length) dialog(`<h2>확정할까요?</h2><p class="meta">${sayHtml(`확정하면 지금 문서 그대로 얼립니다. 나중에 수정하려면 사본(다음 판)을 만듭니다.`)}</p><div class="ed-btns"><button value="ok" class="tool-btn primary">확정</button><button value="cancel" class="tool-btn">취소</button></div>`, go);
        else dialog(`<h2>확정 전에 볼 문구 ${cnt(warn.length)}개</h2><ul class="wl-lint">${warn.map((w) => `<li><strong>${esc(w.why)}</strong>${w.text ? `<span class="sub">${esc(w.text.slice(0, 120))}</span>` : ""}</li>`).join("")}</ul><div class="ed-btns"><button value="ok" class="tool-btn primary">그래도 확정</button><button value="cancel" class="tool-btn">돌아가서 수정</button></div>`, go);
      }
    } else if (b.matches("[data-orig]")) {
      const r = curReport()!, key = b.closest<HTMLElement>("li[data-key]")!.dataset.key!, item = r.items.find((x) => x.key === key);
      const edits = { ...r.edits }; delete edits[key]; setReport({ ...r, edits }); if (item) await commit(wl);
    }
  });
  on("change", async (ev, R) => {
    const x = ev.target as HTMLInputElement | HTMLSelectElement, now = isoNow();
    if (x.closest("form.wl-dg")) { if (!x.dataset.dgq) await dgKeep(); return; }
    if (x.name === "nextDue") markDue(x as HTMLInputElement);
    if (x.name === "redo") R.querySelector<HTMLElement>(".wl-redo")!.hidden = !(x as HTMLInputElement).checked;
    else if (x.name === "ek") {
      const row = x.closest<HTMLElement>(".wl-evrow")!, mail = x.value === "메일";
      row.querySelector<HTMLElement>(".wl-mail")!.hidden = !mail; row.querySelector<HTMLInputElement>("[name=el]")!.hidden = mail;
      row.querySelector<HTMLInputElement>("[name=eu]")!.placeholder = mail ? "메일 주소(선택, 본인 확인용·인쇄 안 함)" : "링크, 전표 번호(2026-11-03-12), 또는 글(예: 유선 지시)";
    }
    else if (x.dataset.lostto !== undefined && x.value) { await commit(moveResult(wl, x.dataset.lostto, x.value, now), "지운 일지의 결과를 옮겼습니다."); }
    else if (x.dataset.move) {   // 카드 옮기기
      const key = x.dataset.move, to = x.value as Stage; await moveTo(key, to);
    }
    else if (x.dataset.dpick !== undefined) {
      const r = curReport()!, duty = x.dataset.dpick, ids = Array.from(el.querySelectorAll<HTMLSelectElement>("[data-dpick]")).filter((y) => y.dataset.dpick === duty && y.value).map((y) => y.value);
      const { [duty]: _was, ...rest } = r.dutyPicks ?? {};
      setReport({ ...r, dutyPicks: ids.length ? { ...rest, [duty]: [...new Set(ids)] } : rest }); await commit(wl);
    }
    else if (x.name === "impType") {
      R.querySelector("#wl-imp-hint")!.textContent = x.value ? IMPACT_HINT[x.value as keyof typeof IMPACT_HINT] : "";
      const st = x.form?.querySelector<HTMLSelectElement>("[name=impSt]"); if (st) st.hidden = !MONEY_IN.includes(x.value as never);
      const ot = x.form?.querySelector<HTMLInputElement>("[name=impOther]"); if (ot) { ot.hidden = x.value !== "기타"; if (!ot.hidden) ot.focus(); }
    }
    else if (x.dataset.dfor !== undefined) {
      // 판정용 처리일만 바꾼다. 완료를 누른 시각·날짜는 그대로(검토 결정 라-3). 누른 날 뒤로는 못 옮긴다.
      const id = x.dataset.dfor, td = wl.todos.find((t) => t.id === id)!, v = x.value && x.value <= td.doneOn! ? x.value : undefined;
      await commit({ ...wl, todos: wl.todos.map((t) => (t.id === id ? (v && v !== t.doneOn ? { ...t, doneFor: v, updatedAt: now } : (({ doneFor: _d, ...rest }) => ({ ...rest, updatedAt: now }))(t)) : t)) }, v && v !== td.doneOn ? `처리일을 ${md(v)}로 고쳤습니다(완료를 누른 ${md(td.doneOn!)}은 기록에 남음).` : "처리일을 완료를 누른 날로 되돌렸습니다.");
    }
    else if (x.dataset.got !== undefined) { const id = x.dataset.got, v = x.value || undefined; await commit({ ...wl, todos: wl.todos.map((t) => (t.id === id ? { ...t, gotOn: v, updatedAt: now } : t)) }, v ? `자료 받은 날을 ${md(v)}로 적었습니다.` : undefined); }
    else if (x.id === "wl-rver") { rId = x.value; dgEdit = false; render(); }
    else if (x.id === "wl-rper") { rDate = x.value; rId = null; rEdit = dgEdit = false; render(); }
    else if (x.dataset.pick !== undefined) {
      await pick({ key: x.dataset.pick, on: (x as HTMLInputElement).checked });
    } else if (x.matches("[data-hide]") || x.matches(".wl-lines textarea")) {
      const li = x.closest<HTMLElement>("li[data-key]")!, r = curReport()!;
      const box = li.querySelector("textarea")!, text = box.value, hide = li.querySelector<HTMLInputElement>("[data-hide]")!.checked;
      box.defaultValue = text;   // 여기서 저장하므로 적던 글이 아님(다시 그릴 때 저장된 문장을 덮지 않게)
      setReport(editLine(r, li.dataset.key!, text, now, hide)); await commit(wl);
    }
  });
  on("input", (ev, R) => {
    const x = ev.target as HTMLInputElement;
    if (x.name === "text" && x.form?.id === "wl-form") { const h = R.querySelector("#wl-area-why"); if (h && !(x.form.querySelector("[name=area]") as HTMLInputElement).value) h.textContent = areaHint(x.value); }
    else if (x.id === "wl-proj-q") ppOpen(R, true);
    else if (x.dataset.dgq) dgFind(x);
    else if (x.form?.id === "wl-past-find") { x.defaultValue = x.value; drawPast(pastAt(ctx(), past, { q: x.value })); pastTop(); }   // 친 말은 past.q 가 지킨다(formKeep 이 옛 말을 되살리지 않게)
  });
  // ───────── 관련 프로젝트 고르기(projpick.ts) ─────────
  // 치면 저장 값은 비우고 목록만 다시 그린다. 눌러(또는 ↑↓·Enter) 고를 때만 저장 값이 생긴다.
  const ppAll = (): PickProject[] => opts.projects?.() ?? [];
  function projectFields(R: HTMLElement) {
    const q = R.querySelector<HTMLInputElement>("#wl-proj-q"), list = R.querySelector<HTMLElement>("#wl-pp-list"), val = R.querySelector<HTMLInputElement>(".wl-pp [name=project]");
    return { q, list, val };
  }
  function ppOpen(R: HTMLElement, typed: boolean) {
    const { q, list, val } = projectFields(R);
    if (!q || !list || !val) return;
    if (typed) { val.value = ""; ppMark(R); }
    const text = val.value ? "" : q.value, all = ppAll();
    const recent = text.trim() ? [] : recentProjects(wl.entries, all, 5);
    // 빈 칸이면 최근 쓴 것 먼저, 이어 최근 번호. 맞는 것은 50개까지 보이고(목록 안에서 내려 봄) 넘으면 더 쳐서 줄이라고 한 줄.
    const top = recent.slice(0, 3), hit = findProjects(all.filter((p) => !top.some((r) => r.id === p.id)), text), shown = [...top, ...hit].slice(0, 50), more = top.length + hit.length - shown.length;
    list.innerHTML = (all.length || top.length ? projListHtml(shown) : `<li class="wl-pp-none" role="presentation">프로젝트 목록을 아직 못 읽었습니다.</li>`) + (more > 0 ? `<li class="wl-pp-none" role="presentation">${cnt(more)}개 더 있음 · 더 쳐서 줄이세요</li>` : "");
    list.hidden = false; q.setAttribute("aria-expanded", "true"); q.removeAttribute("aria-activedescendant");
    list.scrollIntoView?.({ block: "nearest" });   // 창 맨 아래 칸이라 목록이 가려지지 않게
    R.querySelector("#wl-pp-note")!.textContent = "";
  }
  function ppClose(R: HTMLElement) {
    const { q, list, val } = projectFields(R);
    if (!q || !list || !val) return;
    list.hidden = true; q.setAttribute("aria-expanded", "false"); q.removeAttribute("aria-activedescendant");
    R.querySelector("#wl-pp-note")!.textContent = q.value.trim() && !val.value ? "목록에서 눌러 골라야 저장됩니다. 비워 두어도 됩니다." : "";
  }
  /** 최근 칩의 눌림 표시를 저장 값에 맞춘다. */
  function ppMark(R: HTMLElement) { const v = R.querySelector<HTMLInputElement>(".wl-pp [name=project]")?.value ?? ""; R.querySelectorAll<HTMLElement>(".wl-pp-recent [data-pp]").forEach((c) => c.setAttribute("aria-pressed", String(c.dataset.pp === v))); }
  function ppPick(R: HTMLElement, id: string) {
    const q = R.querySelector<HTMLInputElement>("#wl-proj-q")!, val = R.querySelector<HTMLInputElement>(".wl-pp [name=project]")!;
    const p = ppAll().find((x) => x.id === id) ?? recentProjects(wl.entries, [], 5).find((x) => x.id === id) ?? { id, name: "", client: "", team: "" };
    val.value = p.id; q.value = p.name ? `${p.id} ${p.name}` : p.id; ppMark(R); ppClose(R);
  }
  on("focusin", (ev, R) => { if ((ev.target as HTMLElement).id === "wl-proj-q") ppOpen(R, false); });
  on("focusout", (ev, R) => { if ((ev.target as HTMLElement).id === "wl-proj-q") setTimeout(() => { if (document.activeElement?.id !== "wl-proj-q") ppClose(R); }, 0); });
  // 누르기는 mousedown 으로(칸에서 포커스가 떠나 목록이 닫히기 전에 고른다)
  // 목록 안 어디를 눌러도(스크롤바·「N개 더 있음」 줄) 칸 포커스를 지켜 목록이 닫히지 않게 한다. 고르기는 줄을 누를 때만.
  on("mousedown", (ev, R) => { const t = ev.target as HTMLElement; if (!t.closest("#wl-pp-list")) return; ev.preventDefault(); const li = t.closest<HTMLElement>("[data-pp]"); if (li) ppPick(R, li.dataset.pp!); });
  on("click", (ev, R) => { const c = (ev.target as HTMLElement).closest<HTMLElement>(".wl-pp-recent [data-pp]"); if (c) ppPick(R, c.dataset.pp!); });
  on("keydown", (ev, R) => {
    const k = ev as KeyboardEvent, q = k.target as HTMLInputElement;
    if (q.id !== "wl-proj-q") return;
    const list = R.querySelector<HTMLElement>("#wl-pp-list")!, items = Array.from(list.querySelectorAll<HTMLElement>("[data-pp]"));
    const cur = items.findIndex((li) => li.getAttribute("aria-selected") === "true");
    if (k.key === "ArrowDown" || k.key === "ArrowUp") {
      k.preventDefault(); if (list.hidden) ppOpen(R, false);
      const all = Array.from(list.querySelectorAll<HTMLElement>("[data-pp]")); if (!all.length) return;
      const n = k.key === "ArrowDown" ? (cur + 1) % all.length : (cur <= 0 ? all.length - 1 : cur - 1);
      all.forEach((li, i) => li.setAttribute("aria-selected", String(i === n))); q.setAttribute("aria-activedescendant", all[n].id); all[n].scrollIntoView({ block: "nearest" });
    } else if (k.key === "Enter" && !k.ctrlKey && !k.metaKey) {
      const val = R.querySelector<HTMLInputElement>(".wl-pp [name=project]")!;
      if (list.hidden) { if (q.value.trim() && !val.value) { k.preventDefault(); ppOpen(R, false); } return; }   // 고르지 않은 글자로 저장되지 않게 목록을 다시 연다
      k.preventDefault(); const li = cur >= 0 ? items[cur] : items.length === 1 ? items[0] : null; if (li) ppPick(R, li.dataset.pp!);
    } else if (k.key === "Escape") {
      // 열려 있으면 목록만 닫는다. 닫혀 있으면 검색 칸 기본 동작(글자 지우기)으로 고른 값이 지워지지 않게 막고 창 닫기에 맡긴다.
      if (!list.hidden) { k.preventDefault(); k.stopPropagation(); ppClose(R); } else k.preventDefault();
    }
  });
  // Ctrl+Enter로 저장(시안)
  on("keydown", (ev) => { const k = ev as KeyboardEvent, f = (k.target as HTMLElement).closest?.("form"); if (k.key === "Enter" && (k.ctrlKey || k.metaKey) && (f?.id === "wl-form" || f?.id === "wl-line-form")) { k.preventDefault(); (f as HTMLFormElement).requestSubmit(); } });
  on("submit", async (ev, R) => {
    const f = ev.target as HTMLFormElement;
    if (f.id === "wl-past-find" || f.classList.contains("wl-dg")) { ev.preventDefault(); return; }   // 찾기는 칠 때마다
    if (f.dataset.keep?.startsWith("lines-")) { ev.preventDefault(); return; }   // 행 수정은 칸을 나갈 때 저장
    if (f.id === "wl-form") {
      ev.preventDefault();
      const more = ((ev as SubmitEvent).submitter as HTMLButtonElement | null)?.name === "more";
      const r = readForm(f);
      if ("errors" in r) { f.querySelector("#wl-err")!.innerHTML = say(r.errors);
        // 막힌 칸이 든 곳을 열고 그 칸에 초점. 오류 글 → 칸 이름은 MISS_FIELD 한 곳. 못 가리면 지금 자리 그대로.
        const miss = r.errors.map(missField).find(Boolean);
        if (miss) reveal(f.querySelector<HTMLInputElement>(`[name=${miss}]`));
        return; }
      const fd = new FormData(f), tid = String(fd.get("todoId") ?? ""), was = !!editing, { entry } = r, now = isoNow(), t = today();
      editing = null; prefill = more ? { date: entry.date } : {};   // 「하나 더」는 같은 날짜로(제안서 2차 6-2 2번)
      let next = putEntry(wl, { entry, areaPicked: r.areaPicked, today: t, now });
      if (!was && tid) { next = completeTodoWith(next, tid, entry.id, { date: t, now, ...(r.part ? { carried: true } : {}) }); }
      const put = next.entries.find((e) => e.id === entry.id)!, u = units(next).find((x) => x.entries.some((e) => e.id === entry.id)), conf = u ? confirmedWith(wl, u) : [];
      const tail = (put.areaCheck ? "\n분야를 못 정해 「분야 확인 필요」로 두었습니다. 그 줄을 펼쳐 추천 분야를 누르세요." : "") + (conf.length ? `\n확정한 ${conf.map((c) => `${KIND_LABEL[c.kind]} ${periodLabel(c.kind, c.start, c.end)}`).join(", ")} 보고는 그대로입니다.` : "");
      await commit(next, (was ? "고쳤습니다." : r.part && tid ? `기록했습니다. 남은 일 「${nextsOf(entry.detail).map((x) => x.what).join("」「")}」을 할 일에 올리고 이 일과 이었습니다.` : `기록했습니다.${!was && tid ? "\n할 일도 이 일지로 끝냈습니다." : ""}`) + tail);
      if (more) { drNote = note; renderDrawer(); } else { closeDrawer(); opts.drawer.saved(note); }
    } else if (f.id === "wl-line-form") {
      ev.preventDefault();
      const id = f.dataset.id!, v = lineVals(f);
      if (!v.text.trim()) { f.querySelector(".wl-err")!.textContent = "한 일을 입력하세요."; return; }
      openId = null; forms.drop(f);
      const next = editLineEntry(wl, id, v, today(), isoNow());
      if (next !== wl) await commit(next, "고쳤습니다."); else render();
      if (part() === "past") el.querySelector(`[data-row="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "nearest" });   // 긴 고치는 칸이 접혀도 고친 줄이 눈앞에
    } else if (f.id === "wl-log-add" || f.id === "wl-todo-add") {
      ev.preventDefault();
      const log = f.id === "wl-log-add", raw = String(new FormData(f).get(log ? "text" : "title") ?? ""), a = { now: isoNow(), projects: opts.projects?.() ?? [] };
      if (!raw.trim()) return;
      forms.drop(f);
      const saved = commit(log ? addEntryLine(wl, raw, { ...a, date: today(), id: newId("e", new Date()) }) : addTodoLine(wl, raw, { ...a, today: today(), id: newId("t", new Date()) }), log ? "적었습니다." : "더했습니다.");
      el.querySelector<HTMLInputElement>(`#${f.id} input`)?.focus();   // 이어서 또 적게
      await saved;
    } else if (f.id === "wl-routine-form") {
      ev.preventDefault();
      const fd = new FormData(f), title = String(fd.get("title") ?? "").trim(), every = fd.get("every") as Routine["every"], day = Number(fd.get("day"));
      if (!title) return;
      if (every === "week" && day > 7) { note = "매주는 월~일요일 중에서 선택하세요."; render(); return; }
      const month = Number(fd.get("month")) || 1;
      if (every === "quarter" && month > 3) { note = "분기는 첫째~셋째 달 중에서 선택하세요(예: 부가세 = 첫째 달 25일)."; render(); return; }
      const now = isoNow(), source = String(fd.get("source") ?? "").trim(), turnDays = Math.max(0, Math.min(31, Math.round(Number(fd.get("turnDays")) || 0)));
      const ra = (String(fd.get("area") ?? "") || guessArea({ text: title }, wl).area || "기타") as Area;
      forms.drop(f);
      await commit({ ...wl, routines: [...(wl.routines ?? []), { id: newId("rt", new Date()), title, area: ra, every, day, ...(every === "quarter" || every === "year" ? { month } : {}), ...(source ? { source, turnDays } : {}), ...(fd.get("ledgerCard") ? { ledger: "card" as const } : {}), createdAt: now, updatedAt: now }] }, "반복 업무를 더했습니다. 이번 할 날이 할 일에 올라왔습니다.");
    } else if (f.id === "wl-close-form") {
      ev.preventDefault();
      const v = String(new FormData(f).get("closeDays") ?? "").trim(), m = periodOf("month", rDate).start.slice(0, 7), now = isoNow();
      const months = { ...(wl.months ?? {}) };
      months[m] = { ...(v === "" ? {} : { closeDays: Math.max(0, Math.round(Number(v))) }), updatedAt: now };   // 비운 것도 비운 때를 남긴다(다른 기기나 백업의 옛 값이 되살아나지 않게)
      forms.drop(f);
      await commit({ ...wl, months }, "월 결산 소요일을 저장했습니다.");
    }
  });
  // 진행 건 카드 끌어 옮기기(고르기 칸과 같은 길 moveTo)
  let drag = "";
  el.addEventListener("dragstart", (ev) => { const c = (ev.target as HTMLElement).closest<HTMLElement>("[data-card]"); drag = c?.dataset.card ?? ""; if (drag) ev.dataTransfer?.setData("text/plain", drag); });
  el.addEventListener("dragover", (ev) => { if (drag && (ev.target as HTMLElement).closest("[data-stage]")) ev.preventDefault(); });
  el.addEventListener("drop", (ev) => { const to = (ev.target as HTMLElement).closest<HTMLElement>("[data-stage]")?.dataset.stage, key = drag; drag = ""; if (to && key) { ev.preventDefault(); void moveTo(key, to as Stage); } });
  window.addEventListener("hashchange", () => { if (location.hash.startsWith("#log")) { followDay(); if (!runFrom) runMsg = ""; void loadInbox(); void loadPlans(); note = "";
    if (part() === "write") closeDrawer(true);
    if (!["write", "past"].includes(part()) && openId && !forms.has(el, openId)) openId = null;   // 고치던 글이 있으면 돌아왔을 때 펼친 채로
    render(); } });

  render();
  void loadInbox();
  void loadPlans(); opts.planLog?.onRenew(() => { void loadPlans(); });
  const read = store.load().then((r) => { wl = r.wl; note = r.note; loaded = everRead = r.read; tried = true; opts.onWho?.(); });
  const ready = read.then(async () => {
    // 서버에서 못 읽었으면 경영 살핌은 「못 읽음」으로(0건으로 보이지 않게)
    const next = syncRoutineTodos(syncNextTodos(wl, isoNow(), () => newId("t", new Date())), today(), isoNow(), () => newId("t", new Date()));
    if (next !== wl) await commit(next); else { render(); opts.onChange?.(); }
  });
  /** 서버의 최신 일지를 다시 받는다. */
  async function pull() { const r = await store.load(); wl = r.wl; loaded = r.read; everRead ||= r.read; opts.onWho?.(); return r; }
  /** 못 읽었거나 못 보낸 것을 다시 한다(main.ts 가 연결이 돌아왔을 때 부름). 여전히 안 되면 화면을 다시 그리지 않는다. */
  async function again() {
    const was = note, r = await pull();
    note = store.behind() ? r.note : r.note || "서버와 다시 이어졌습니다.";
    if (note !== was) { render(); opts.onChange?.(); }
  }
  const who = () => ({ paper: wl.paper, known: everRead });
  async function update(f: (wl: Worklog) => Worklog) { await ready; const next = f(wl); if (next !== wl) await commit(next); }
  /** 적어 둔 것과 견주어 「처음」「전부터」를 가리는 기록은 서버의 일지를 읽었을 때만. 못 읽은 빈 일지에 적으면 합칠 때 알던 것을 덮는다. 다음에 읽었을 때 다시 적힌다. */
  async function updateRead(f: (wl: Worklog) => Worklog) { await ready; if (loaded) await update(f); }
  return {
    store, ready, again, openDrawer: () => openDrawer(), closeDrawer,
    todos: () => { const t = today(), L = todoList(wl, t); return { open: L.shown, doneToday: L.done.filter((x) => x.doneOn === t).length }; },
    current: () => (loaded ? wl : null),
    backup: {
      async read() { await ready; const r = await pull(); render(); return r.fresh ? wl : null; },
      async fill(w) {
        await ready;
        return fillFresh(w, { pull, save: (x) => commit(x, "백업에 있던 일지를 채웠습니다."), show: render, behind: () => store.behind() });
      },
    },
    who,
    settleWho: async () => { await Promise.race([read, new Promise<void>((r) => { setTimeout(r, 5000); })]); return who(); },
    async editWho(done) { await this.settleWho(); whoDialog(done); },
    madeTransfer: (pd) => madeTransfer(wl, pd),
    partTodo: (id) => partDialog(id), continueFrom: (id, idx) => { void continueFrom(id, idx); }, lateNexts: () => lateNexts(wl, today()),
    finishTodo(id) { void finishNow(id); },
    todayCount: () => wl.entries.filter((e) => !e.deleted && e.date === today()).length,
    setData(f: FactsOf | null) { facts = f; setFacts(f); void loadPlans(); if (location.hash.startsWith("#log")) render(); },
    update, updateRead,
  };
}
