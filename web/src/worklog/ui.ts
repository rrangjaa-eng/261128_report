// 「업무일지」 메뉴: 기록 · 할 일 · 사안 · 업무 보고. 맨 위에 요약 숫자(서로 더하지 않음).
// 흐름(사용자 요청): 짧게 기록 → 같은 사안에 이어서 기록 → 기간 고르면 초안 → 고치기 → 확정(사본으로만 다시 고침).
import { seoulDayOf, seoulHm, seoulIso } from "../calc/util";
import { esc } from "../report/format";
import type { Backend } from "../localstore";
import {
  AREAS, MONEY_IN, DECISION_OUTCOMES, TRIGGERS, TRIGGER_NAME, IMPACTS, IMPACT_HINT, IMPACT_TITLE, KINDS, KIND_HINT, KIND_LABEL, WORK_KIND_NAME, WORK_KIND_SHORT, REDO_CAUSES, ROLES, emptyWorklog, entryKind, entryProblems, newId,
  type Area, type Case, type EvidenceKey, type MailNote, mailLabel, type Routine, type Todo, type Detail, type Entry, type Evidence, type Metric, type Qty, type Report, type ReportKind, type WorkKind, type Worklog,
  nextsOf, packNexts, setEvOff, evDismissed, type SiteEvent,
} from "./model";
import { aggregate, ceoInvolved, confirmedText, confirmedWith, md, needsResultBy, pendingDecision, periodLabel, periodOf, addDays, stateAt, units, latestNext, type Unit } from "./aggregate";
import { doneBy, nestByThread, nextTodosOf, rootOfThread, threadIndex, type Thread } from "./thread";
import { fixEntryEvidence, isLink, joinCase, linkUrl, moveResult } from "./tidy";
import { confirm, copyReport, editLine, isStale, lines, lint, newReport, orphanEdits, regenerate, setProjectName, yearWorks } from "./draft";
import { buildHtml, deadlineTable, reportHtml } from "./paper";
import { bindCandidates, completeTodoWith, dupOf, liveParts, mergeDone, partTodo, editTodo, reopenGuard, reopenTodo, syncNextTodos, todoList } from "./todos";
import { candidates, checkSpan, entryFromEvent, madeTransfer } from "./events";
import { makeWorklogStore, type WorklogStore } from "./store";
import { importWorklog, IMPORT_MAX_MB } from "./importFile";
import { flowHtml } from "./flow";
import { minutesOf, timeFixHtml, timeHtml } from "./timePart";
import { setMinutes } from "./worktime";
import { guessType, setType, type WorkType } from "./worktype";
import { attachDraft, draftFields as draftEntry, draftsOf, entryFromDraft } from "./drafts";
import { getPayReviews } from "./payreview";
import { checkVoucher, getLedger, voucherKey } from "./ledger";
import { advanceRoutine, sourceRoutineOf, waitsForSource, leadText, todoLead, syncRoutineTodos, writtenLater, askKindChange, lateNexts, reviveNextTodo, textSuggestions } from "./measures";
import { setFacts, type FactsOf } from "./draft";
import { guessArea, learnArea } from "./area";
import { findProjects, recentProjects, type PickProject } from "./projpick";
import { evidenceLinks, missField, opt, dueOf, dueChips, pickDue, markDue, nextRow as nextRowOf, nCount, nCountText, projPickHtml, projListHtml, qtyRow, evRow, mRow, tabCounts, stepsHtmlOf, caseTodosHtml, nowHtmlOf, tidyHtmlOf, areaCellHtml, routinePartHtml, ledgerSnapOf, wrapHtmlOf, yearPicksHtml, draftsHtml } from "./uiParts";
import { cnt, withUnit, wonT } from "../calc/money";
import { pageTable, secTabs, stabReveal } from "../secTabs";
export { dueOf };

type Part = "write" | "todo" | "case" | "past" | "flow" | "report";
const PARTS: [Part, string][] = [["write", "기록"], ["todo", "할 일"], ["case", "사안"], ["past", "지난 일지"], ["flow", "하루 흐름"], ["report", "업무 보고"]];
/** 오른쪽 칸 부분(2026-12-01 사용자 승인 시안): 오늘 적은 것 · 이어지는 일(할 일·사안) · 지난 일지(하루 흐름은 그 안에서 엶). */
// 업무 보고도 업무일지 탭으로(사용자 2026-12-02 「업무일지 보고서는 업무일지 메뉴에서」). 보고서 목록에는 한 줄만 남아 여기로 온다.
// 휴대폰은 탭 4개가 한 줄에 들어가게 「오늘 적은 것」을 「오늘」로 줄여 보인다.
const SIDE: [Part, string][] = [["write", `<span class="t-long">오늘 작성분</span><span class="t-short">오늘</span>`], ["todo", "이어지는 일"], ["past", "지난 일지"], ["report", "업무 보고"]];
const sideOf = (p: Part): Part => (p === "case" ? "todo" : p);
const isoNow = () => new Date().toISOString();
/** 적은 시각(한국 시간 HH:MM). 오늘 적은 것 칸의 「때」. */
const hm = seoulHm;
const todayIso = () => seoulIso(Date.now());

export interface WorklogPage { setData(f: FactsOf | null): void; store: WorklogStore; ready: Promise<void>; update(f: (wl: Worklog) => Worklog): Promise<void>;
  /** 어느 화면에서든 일지 적기(서랍). 업무일지 기록 화면이면 그 칸으로 간다. */
  openDrawer(): void; closeDrawer(keep?: boolean): void; todayCount(): number;
  /** 오늘 할 일 화면에 올릴 할 일(안 끝난 것)과 오늘 끝낸 수. */
  todos(): { open: Todo[]; doneToday: number };
  /** 할 일 끝내기: 서랍에 그 일을 채워 연다(저장하면 일지 하나 + 할 일 완료). */
  finishTodo(id: string): void; partTodo(id: string): void; continueFrom(entryId: string, idx: number): void; lateNexts(): ReturnType<typeof lateNexts>;
  /** 그 지급일의 대량이체 파일을 이미 만들었는지(사이트 기록). */
  madeTransfer(payDate: string): boolean;
  /** 읽어 온 업무일지(경영 살핌이 이 값을 그대로 셈). 아직 못 읽었거나 서버에서 못 읽었으면 null. */
  current(): Worklog | null }
/** 일지 적기 서랍(사이트 틀, 2026-12-01). */
export interface LogDrawer { body: HTMLElement; show(on: boolean): void; saved(msg: string): void }


export function mountWorklog(el: HTMLElement, backend: Backend, opts: { today?: () => string; fetchFn?: typeof fetch; onChange?: () => void; drawer?: LogDrawer; projects?: () => PickProject[] } = {}): WorklogPage {
  const today = opts.today ?? todayIso;
  setProjectName((id) => { const p = opts.projects?.().find((x) => x.id === id); return p ? `${p.name}(${id})` : id; });
  const store = makeWorklogStore(backend, opts.fetchFn);
  let wl: Worklog = emptyWorklog(), loaded = false;
  let note = "";
  let editing: string | null = null;           // 고치는 일지 id
  let finishing = false;                       // 일지 완료 처리(결과 적기, 사용자 2026-12-07 「완료 처리 단추를 뜨게 해서 결과 확인을 기재하게」)
  // todoId = 할 일을 끝내며 쓰는 기록(저장하면 그 할 일이 이 일지로 완료, 일지는 하나만).
  let prefill: Partial<Entry> & { detailOpen?: boolean; todoId?: string } = {};
  // 기록 화면 목록: null = 최근 30건, 날짜 = 그날 일지만(사용자 2026-11-30 「전날이나 지정한 날짜의 업무일지는?」).
  let wDay: string | null = null;
  let tView: "list" | "draft" | "site" | "flow" = "list";        // 오늘 작성분 왼쪽 칸: 작성한 일지 | 확인할 초안 | 사이트에서 한 일 | 하루 흐름
  let fDay = today(), rKind: ReportKind = "week", rDate = today(), rId: string | null = null, rEdit = false, prevKeys: Set<string> | undefined;
  let rTime = false, tType: string | null = null;   // 업무 보고 탭: 보고서 | 업무 시간(주간·월간), 고른 업무 종류
  let caseQ = "";
  let facts: FactsOf | null = null;
  const dr = opts.drawer?.body ?? null;
  let drOpen = false, drNote = "", draft: [string, string][] | null = null;   // draft: Esc 로 닫은 새 기록의 칸 값(이름, 값) — 다시 열면 채움(제안서 2차 6-2 3번)

  const part = (): Part => { const s = location.hash.slice(1).split("/")[1] ?? ""; return (PARTS.map((p) => p[0]) as string[]).includes(s) ? (s as Part) : "write"; };
  const cases = () => wl.cases.filter((c) => !c.deleted);
  /** 자동 초안: 저장하지 않고 지금 일지와 받은 자료에서 셈한다. */
  const drafts = () => draftsOf(wl, getLedger(), getPayReviews(), today());
  const caseOf = (id: string | null | undefined) => (id ? wl.cases.find((c) => c.id === id) ?? null : null);

  async function commit(next: Worklog, msg?: string) {
    next = syncRoutineTodos(syncNextTodos(next, isoNow(), () => newId("t", new Date())), today(), isoNow(), () => newId("t", new Date()));
    wl = next; render();
    const r = await store.save(next);
    wl = r.wl; note = msg && r.note === "저장했습니다." ? msg : r.note;
    render(); opts.onChange?.();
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
  const threadFor = (caseId: string | null | undefined, todo?: Todo): Thread | null => {
    const { keys, byKey } = threadIndex(wl);
    const k = caseId ? `c:${caseId}` : todo?.fromEntry ? keys.get(todo.fromEntry) : undefined;
    return k ? byKey.get(k) ?? null : null;
  };

  function writeForm() {
    const e: Partial<Entry> = editing ? wl.entries.find((x) => x.id === editing) ?? {} : prefill;
    const d: Detail = e.detail ?? {};
    const kind: WorkKind = (e.kind ?? (e.caseId ? caseOf(e.caseId)?.kind : undefined) ?? "정기") as WorkKind;
    const open = cases().filter((c) => !c.endedOn);
    const todo = !editing && prefill.todoId ? wl.todos.find((x) => x.id === prefill.todoId && !x.doneOn) : undefined;
    const cont = !editing && !todo && e.caseId ? caseOf(e.caseId) : null;
    const detailOpen = !!(prefill.detailOpen || (editing && Object.keys(d).some((k) => !["result", "resultDate", "resultBy", "next", "evidence"].includes(k))));
    // 분야: 새로 쓸 때는 「자동」(사이트가 정함, 사용자 2026-11-30). 고칠 때는 그 일지의 분야(자동으로 정한 것이면 자동).
    const areaSel = editing ? (e.areaWhy ? "" : e.area ?? "") : prefill.area ?? "";
    const ceo = ceoInvolved(wl, e);
    // 머리: 무엇을 쓰는지(새 기록 / 이어서 / 할 일 끝내기)와 그 일의 지난 경과.
    const th = todo ? threadFor(todo.caseId, todo) : cont ? threadFor(cont.id) : null;
    const binds = todo ? bindCandidates(wl, todo) : [];
    const ctx = todo ? `<div class="wl-ctx"><p class="wl-ctx-h"><span class="wl-tag">할 일 완료 처리</span> <strong>${esc(todo.title)}</strong>${todo.due ? ` <span class="meta">${md(todo.due)}까지</span>` : ""}</p>${stepsHtml(th)}
<div class="wl-fin"><span class="lab">이 일은</span><div class="wl-chips" role="group" aria-label="이 일은"><button type="button" class="chip" data-fin="all" aria-pressed="true">완료</button><button type="button" class="chip" data-fin="part" aria-pressed="false">일부만 됨 · 이어서</button></div><input type="hidden" name="fin" value="all"></div>
<p class="meta" id="wl-fin-why">한 일과 결과를 적고 저장하면 이 할 일이 완료되고 일지는 이것 하나만 남습니다.</p>${binds.length ? `<p class="meta">이미 적어 둔 일지가 이 일이면: ${binds.map((x) => `<button type="button" class="link-btn" data-bindto="${todo.id}|${x.id}">${md(x.date)} ${esc(x.text)}(으)로 완료</button>`).join(" ")}</p>` : ""}</div>`
      : cont ? `<div class="wl-ctx"><p class="wl-ctx-h"><span class="wl-tag">이어서</span> <strong>${esc(cont.title)}</strong></p>${stepsHtml(th)}</div>` : "";
    const caseBox = todo ? `<input type="hidden" name="caseId" value="${esc(todo.caseId ?? "")}">` : `<div class="ed-field"><span class="lab">어느 건인지 <small>여러 날 이어지는 일이면 선택</small></span>
 <div class="wl-grid"><input type="search" id="wl-case-q" placeholder="사안 검색" aria-label="사안 검색">
 <select name="caseId" aria-label="사안">${opt("", "사안 없음")}${open.map((c) => opt(c.id, `${c.title} (${WORK_KIND_SHORT[c.kind ?? "이슈"]})`, c.id === e.caseId)).join("")}${opt("__new", "+ 새 사안 만들기")}</select></div>
 <input name="caseTitle" placeholder="새 사안 제목(비우면 한 일)" hidden aria-label="새 사안 제목"></div>`;
    // 입력 순서 = 일한 순서(사용자 2026-12-01 「순서대로 입력하지 못해 헷갈림」): 한 일 → 이 기록으로 끝낸 할 일 → 다음 할 일 → 결과 확인.
    // 할 일 끝내기도 같은 순서(사용자 2026-12-02 카드 「새로 적기와 같은 순서」). 끝내기에서는 결과 확인이 펼쳐져 있고 필수.
    // 시안: 새로 적을 때 기한은 「이번 주」가 기본. 다음 할 일을 안 적으면 저장되지 않는다(d.next 는 nextWhat 이 있을 때만).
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
    // 요청·안내처럼 보내면 끝나는 일은 결과를 그 자리에서 적을 수 없다(사용자 2026-12-01). 새로 적을 때는 접어 두고, 결과는 다음 할 일을 「끝내기」로 적는다.
    const fin = !!(editing && finishing), must = !!todo || fin;
    const resOpen = !!(must || (detailOpen && !todo) || d.result || d.resultBy || d.resultDate || d.impact || d.evidence?.length);
    const resBox = (n: number) => `<details class="wl-sec wl-step wl-res"${resOpen ? " open" : ""}${must ? " data-must" : ""}><summary>${n}. 결과 확인&nbsp; <small>${must ? "필수" : "지금 알 수 없어도 됩니다 · 나중에 「완료 처리」로"}</small></summary>
 <div class="wl-grid3"><label class="ed-field"><span>결과${must ? `<span data-req>(필수)</span>: 무엇이 됐는지` : ""}</span><input name="result" value="${esc(d.result ?? "")}" placeholder="예: 기획2팀 재상신 확인"></label>
 <label class="ed-field"><span>확인해 준 사람${must ? `<span data-req>(필수)</span>` : ceo ? " (대표께 알린·지시받은 일)" : ""}</span><input name="resultBy" list="wl-rby" value="${esc(d.resultBy ?? (ceo ? "대표이사" : ""))}" placeholder="예: 대표이사, 기획2팀, 본인"><datalist id="wl-rby">${[...new Set(["대표이사", "본인", ...wl.entries.map((x) => x.detail?.resultBy?.trim()).filter((x): x is string => !!x)])].map((v) => opt(v)).join("")}</datalist></label>
 <label class="ed-field"><span>확인한 날(비우면 날짜)</span><input type="date" name="resultDate" max="${today()}" value="${esc(d.resultDate ?? "")}"></label></div>
 <div class="ed-field"><span class="lab">효과(선택 · 비워 둬도 저장됩니다)</span><div class="wl-grid">
  <select name="impType" aria-label="효과">${opt("", "선택 안 함")}${IMPACTS.map((x) => opt(x, IMPACT_TITLE[x], x === d.impact?.type)).join("")}</select>
  <input name="impOther" maxlength="30" placeholder="효과를 직접 작성(예: 거래처 신뢰 회복)" value="${esc(d.impact?.other ?? "")}" aria-label="기타 효과"${d.impact?.type === "기타" ? "" : " hidden"}>
  <select name="impSt" aria-label="금액 상태"${d.impact && MONEY_IN.includes(d.impact.type) ? "" : " hidden"}>${opt("", "금액 상태")}${opt("결정", "결정(아직 안 입금·신고 전 예상)", d.impact?.status === "결정")}${opt("확정", "확정(입금 전표·신고서 있음)", d.impact?.status === "확정")}</select>
  <input name="impAmt" type="number" min="0" step="1" inputmode="numeric" placeholder="금액(원, 원자료 값)" value="${d.impact?.amount ?? ""}" aria-label="금액">
  <input name="impBasis" placeholder="금액의 원자료(예: 이체 파일 12/5)" value="${esc(d.impact?.basis ?? "")}" aria-label="금액 근거"></div>
  <p class="meta" id="wl-imp-hint">${d.impact ? esc(IMPACT_HINT[d.impact.type]) : "보고서는 이 묶음으로 제목을 답니다. 금액은 절감·수익으로 바꾸지 않고 원자료 값 그대로."}</p></div>
 <div class="ed-field"><span class="lab">근거·증빙 링크</span><div id="wl-ev">${(d.evidence?.length ? d.evidence : [undefined]).map(evRow).join("")}</div><button type="button" class="link-btn" data-add="ev">+ 근거 더하기</button></div></details>`;
    // 사이트 틀 2(사용자 승인 시안 2026-12-01): 1. 한 일 → 2. 다음 할 일 → 3. 결과 확인. 지금은 창 안 탭 셋(아래 formTabs).
    const issueOn = kind !== "정기";
    const projs = opts.projects?.() ?? [];
    const projCur = e.project ? projs.find((p) => p.id === e.project) ?? { id: e.project, name: "", client: "", team: "" } : null;
    // 적기 창 3탭(사용 편의성 5단계, 2026-12-17 코덱스 05): 한 일 탭은 내용(무엇을 했나·날짜 → 처리 내용 → 관련 프로젝트)이 먼저, 고르는 칸(구분·계기·분야)은 그 아래.
    const one = `<fieldset class="wl-sec"><legend>1. 한 일</legend>
<div class="wl-grid wl-head">
 <label class="ed-field"><span>무엇을 했나</span><input name="text" required value="${esc(e.text ?? "")}" placeholder="예: 인트라넷 출금건 정리" list="wl-text-list" autocomplete="off"></label>
 <label class="ed-field wl-date"><span>날짜</span><input type="date" name="date" required value="${esc(e.date ?? today())}"></label>
</div><datalist id="wl-text-list">${textSuggestions(wl).map((x) => `<option value="${esc(x)}">`).join("")}</datalist>
<label class="ed-field"><span>처리 내용</span><textarea name="action" rows="3" placeholder="무엇이 문제였고 어떻게 했는지. 대표 보고에 이 글이 그대로 나갑니다.">${esc(d.action ?? "")}</textarea></label>
<div class="ed-field wl-opt"><span class="lab">관련 프로젝트 <small>(선택) 비워 두어도 됩니다</small></span>
 ${projPickHtml(projCur, recentProjects(wl.entries, projs, 5))}</div>
<div class="ed-field"><span class="lab">업무 구분</span><div class="wl-chips" role="group" aria-label="업무 구분">${KINDS.map((k) => `<button type="button" class="chip" data-kind="${k}" aria-pressed="${k === kind}">${WORK_KIND_NAME[k]}</button>`).join("")}</div>
 <input type="hidden" name="kind" value="${kind}"></div>
<p class="meta vh" id="wl-kind-hint">${esc(KIND_HINT[kind])}${kind === "정기" ? "" : " · 결과까지 확인되면 성과로 계산합니다."}</p>
<div class="ed-field"><span class="lab">계기 <small>(선택)</small></span><div class="wl-chips" role="group" aria-label="계기">${TRIGGERS.map((x) => `<button type="button" class="chip" data-trig="${esc(x)}" aria-pressed="${x === d.trigger}">${esc(TRIGGER_NAME[x])}</button>`).join("")}</div>
 <input type="hidden" name="trigger" value="${esc(d.trigger ?? "")}"></div>
<div class="ed-field"><span class="lab">업무 분야</span><div class="wl-chips" role="group" aria-label="업무 분야"><button type="button" class="chip" data-areachip="" aria-pressed="${!areaSel}">자동</button>${AREAS.map((a) => `<button type="button" class="chip" data-areachip="${esc(a)}" aria-pressed="${a === areaSel}">${esc(a)}</button>`).join("")}</div>
 <input type="hidden" name="area" value="${esc(areaSel)}"><span class="meta" id="wl-area-why">${esc(areaSel ? "직접 고름" : areaHint(e.text ?? "", e.caseId ?? null))}</span></div>
<div class="wl-issue"${issueOn ? "" : " hidden"}>
 <div class="wl-grid"><label class="ed-field"><span>내 역할</span><select name="role">${opt("", "선택 안 함")}${ROLES.map((r) => opt(r, r, r === d.role)).join("")}</select></label></div>
 ${caseBox}
</div>
${editing || todo ? "" : caseTodos(e.caseId ?? null)}
${goNext(must ? "결과 확인은 3번 탭에 적습니다." : "후속 조치가 없으면 바로 저장할 수 있습니다.", "next", "다음 할 일 적기")}
</fieldset>`;
    return `<form class="wl-form" id="wl-form" novalidate data-ceocases="${esc(wl.cases.filter((c) => ceoInvolved(wl, { caseId: c.id })).map((c) => c.id).join(" "))}">
<h2>${fin ? "일지 완료 처리" : editing ? "일지 수정" : todo ? "할 일 완료 처리" : cont ? "이어서 기록" : "오늘 한 일 기록"}</h2>
${ctx}${todo ? `<input type="hidden" name="todoId" value="${esc(todo.id)}">` : ""}${fin ? `<input type="hidden" name="efin" value="1">` : ""}
<div class="wl-tabbox">${one}
${nextBox(2) + resBox(3).replace(/<\/details>$/, "")}
<datalist id="wl-qitems">${[...new Set(wl.entries.filter((x) => !x.deleted).flatMap((x) => x.qty.map((q) => q.item.trim())))].map((v) => opt(v)).join("")}</datalist>
<datalist id="wl-qunits">${[...new Set(["건", ...wl.entries.flatMap((x) => x.qty.map((q) => q.unit.trim()))])].map((v) => opt(v)).join("")}</datalist>
<details class="wl-more"${detailOpen ? " open" : ""}><summary>더 작성(선택): 처리량 · 대상과 범위 · 발견한 문제 · 대표께 알린 날 · 수치 · 결정 · 재작업</summary>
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
</details></details></div>
<p class="tool-msg wl-err" id="wl-err" role="alert"></p>
<div class="ed-btns wl-btns"><span class="meta">Ctrl+Enter로 저장</span><span class="wl-sp"></span>${editing || Object.keys(prefill).length ? `<button type="button" class="tool-btn" data-act="new">취소</button>` : ""}${editing || todo ? "" : `<button type="submit" name="more" value="1" class="tool-btn">저장하고 하나 더</button>`}<button type="submit" class="tool-btn primary">${todo ? "저장하고 할 일 완료" : "저장"}</button></div>
</form>`;
  }

  /** 할 일 끝내기: 「다 끝남」 ↔ 「일부만 됨 · 이어서」(결과는 선택, 남은 일이 필수). */
  function setFin(f: HTMLFormElement, part: boolean) {
    const res = f.querySelector<HTMLDetailsElement>(".wl-res"), nx = f.querySelector(".wl-next");
    f.querySelector("#wl-fin-why")!.textContent = part ? "오늘 한 일과 남은 일을 적고 저장하면 이 할 일은 「이어짐」으로 닫히고, 남은 일이 새 할 일로 올라가 이 일과 이어집니다. 결과는 다 끝났을 때 적습니다."
      : "한 일과 결과를 적고 저장하면 이 할 일이 완료되고 일지는 이것 하나만 남습니다.";
    if (nx) { nx.querySelector("legend small")!.textContent = part ? "필수 · 남은 일 · 여러 개 가능" : "있으면 · 여러 개 가능"; nx.querySelectorAll<HTMLInputElement>("[name=nextWhat]").forEach((x) => { x.placeholder = part ? "남은 일, 예: 나머지 증빙 받기" : "예: 증빙 수령 확인"; }); }
    if (res) { res.toggleAttribute("data-must", !part); if (!res.closest(".stab-body")) res.open = !part; res.querySelector("summary small")!.textContent = part ? "선택 · 다 끝나면 그때 적기" : "필수";
      res.querySelectorAll<HTMLElement>("[data-req]").forEach((x) => { x.hidden = part; }); }
    const btn = f.querySelector<HTMLButtonElement>(".wl-btns button.primary");
    if (btn) btn.textContent = part ? "저장하고 다음 할 일로 넘기기" : "저장하고 할 일 완료";
  }
  function readForm(f: HTMLFormElement): { entry: Entry; newCase: Case | null; picked: Area | null; part?: boolean } | { errors: string[] } {
    const fd = new FormData(f), s = (k: string) => String(fd.get(k) ?? "").trim(), all = (k: string) => fd.getAll(k).map((v) => String(v).trim());
    const now = isoNow(), old = editing ? wl.entries.find((x) => x.id === editing) : undefined;
    let kind = s("kind") as WorkKind;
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
    for (const k of ["scope", "problem", "action", "result", "resultDate", "decisionNeeded"] as const) if (s(k)) d[k] = s(k);
    if (s("role")) d.role = s("role") as Detail["role"];   // 요청·이슈 대응·개선일 때만 보이는 칸(아래에서 거름)
    if (metrics.length) d.metrics = metrics;
    if (evidence.length) d.evidence = evidence;
    // 다음 할 일 줄: 할 일을 적은 줄만(기한은 미리 채워져 있으므로 빈 줄은 버린다). 첫 줄 = next, 나머지 = nextMore.
    const nw = all("nextWhat"), nd = all("nextDue"), nwho = all("nextWho"), ni = all("nextIdx");
    Object.assign(d, packNexts(nw.map((what, i) => ({ idx: Number(ni[i] ?? i), what, who: nwho[i] ?? "", due: nd[i] ?? "" }))));
    const nxs = nextsOf(d);
    if (d.result && !d.resultDate && s("date") <= today()) d.resultDate = s("date");   // 결과 확인일을 비우면 그 날짜
    if (s("decBy") || s("decWhat") || s("decDate")) d.decision = { by: s("decBy"), what: s("decWhat"), outcome: s("decOut") as never, date: s("decDate") };
    const issueShown = !f.querySelector<HTMLElement>(".wl-issue")?.hidden;
    if (!issueShown) { delete d.role; }
    if (s("trigger")) d.trigger = s("trigger") as Detail["trigger"];
    if (s("toldOn")) d.toldOn = s("toldOn");
    if (s("askedOn")) d.askedOn = s("askedOn");
    if (s("result") && s("resultBy")) d.resultBy = s("resultBy");
    if (s("impType")) d.impact = { type: s("impType") as never, ...(s("impAmt") ? { amount: Number(s("impAmt")) } : {}), ...(s("impBasis") ? { basis: s("impBasis") } : {}), ...(s("impType") === "기타" && s("impOther") ? { other: s("impOther") } : {}), ...(s("impSt") && MONEY_IN.includes(s("impType") as never) ? { status: s("impSt") as "결정" | "확정" } : {}) };
    let caseId: string | null = s("caseId") || null, newCase: Case | null = null;
    if (caseId === "__new" && !issueShown) caseId = null;
    if (caseId === "__new") {
      if (kind === "정기") kind = "이슈";     // 사안은 이슈·개선만
      newCase = { id: newId("c", new Date()), title: s("caseTitle") || s("text"), area: s("area") as Area, kind, createdAt: now, updatedAt: now };
      caseId = newCase.id;
    } else if (caseId && kind === "정기") kind = caseOf(caseId)?.kind ?? "이슈";
    // 분야: 고르지 않으면 사이트가 정한다. 못 정하면 「분야 확인 필요」(임시로 기타).
    const g = s("area") ? null : guessArea({ text: s("text"), qty, ...(Object.keys(d).length ? { detail: d } : {}), caseId: newCase ? null : caseId }, wl);
    const area = (s("area") || g?.area || "기타") as Area;
    const areaMeta = g ? (g.area ? { areaWhy: g.why } : { areaCheck: true as const }) : {};
    const entry: Entry = { id: old?.id ?? newId("e", new Date()), kind, date: s("date"), area, ...areaMeta, text: s("text"), qty, caseId,
      ...(fd.get("redo") ? { redo: { cause: s("redoCause") as never, ...(s("redoDept") ? { dept: s("redoDept") } : {}), ...(s("redoMemo") ? { memo: s("redoMemo") } : {}) } } : {}),
      ...(old?.fromEvent ? { fromEvent: old.fromEvent } : prefill.fromEvent ? { fromEvent: prefill.fromEvent } : {}),
      ...(old ? (old.drafts ? { drafts: old.drafts } : {}) : prefill.drafts ? { drafts: prefill.drafts } : {}),
      ...(old?.endedOn ? { endedOn: old.endedOn } : {}),
      ...(s("project") ? { project: s("project") } : {}),
      ...(Object.keys(d).length ? { detail: d } : {}), createdAt: old?.createdAt ?? now, updatedAt: now };
    const errors = entryProblems(entry, today());
    if (s("decBy") && !s("decWhat")) errors.push("받은 결정은 무엇을 결정했는지도 입력하세요.");
    // 할 일을 끝낼 때는 무엇이 됐는지·누가 확인했는지를 꼭 적는다(사용자 2026-12-01 「완료되는 건들이 결과와 안 이어짐」).
    // 일부만 됨(사용자 2026-12-02 「만들어」): 결과 대신 남은 일을 받아 다음 할 일로 잇는다.
    const part = !!s("todoId") && s("fin") === "part";
    // 일지 완료 처리(목록의 「완료 처리」)는 할 일 끝내기처럼 결과·확인해 준 사람이 필수. 확인한 날을 비우면 일지 날짜.
    if (s("efin") && !s("result")) errors.push("일지를 완료하려면 결과(무엇이 됐는지)를 입력하세요.");
    if (part && !nxs.length) errors.push("남은 일을 「다음 할 일」에 입력하세요.");
    if (s("todoId") && !part && !s("result")) errors.push("할 일을 끝내려면 결과(무엇이 됐는지)를 입력하세요.");
    if ((s("todoId") || s("efin")) && s("result") && !s("resultBy")) errors.push("결과를 누가 확인했는지 「확인해 준 사람」에 입력하세요(본인이 확인했으면 「본인」).");
    else if (needsResultBy(wl, entry)) errors.push("대표께 알렸거나 대표가 지시한 일입니다. 결과를 누구에게 확인받았는지 「확인해 준 사람」에 입력하세요.");
    return errors.length ? { errors } : { entry, newCase, picked: s("area") ? (s("area") as Area) : null, part };
  }
  function caseTodos(caseId: string | null) { return caseTodosHtml(wl, caseId); }
  /** 분야 칸 아래 한 줄: 자동이면 무엇으로 정할지와 근거. */
  function areaHint(text: string, caseId: string | null): string {
    if (!text.trim() && !caseId) return "적은 내용·사안·근거 번호로 정합니다.";
    const g = guessArea({ text, caseId }, wl);
    return g.area ? `자동: ${g.area} — ${g.why}` : "자동으로 못 정함 → 저장 뒤 추천 분야를 눌러 선택하세요.";
  }
  /** 분야 고치기(일지 하나): 직접 고른 것으로 바꾸고 표현을 기억한다. */
  function setArea(id: string, area: Area, now: string): Worklog {
    const e = wl.entries.find((x) => x.id === id)!;
    const next = { ...wl, entries: wl.entries.map((x) => (x.id === id ? (({ areaWhy: _w, areaCheck: _c, ...rest }) => ({ ...rest, area, updatedAt: now }))(x) : x)) };
    return learnArea(next, e.text, area, now);
  }

  function writePart(mode: "today" | "past" = "past") {
    const t = today(), cand = candidates(wl, t, 30);
    const live = wl.entries.filter((e) => !e.deleted).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.createdAt < b.createdAt ? 1 : -1));
    const recent = mode === "today" ? live.filter((e) => e.date === t) : wDay ? live.filter((e) => e.date === wDay) : live.slice(0, 30);
    const nav = `<div class="wl-period"><button type="button" class="tool-btn" data-wmove="-1" aria-label="전날">‹</button><input type="date" id="wl-wday" value="${wDay ?? ""}" max="${t}" aria-label="날짜 선택"><button type="button" class="tool-btn" data-wmove="1" aria-label="다음 날"${(wDay ?? t) >= t ? " disabled" : ""}>›</button>${wDay ? `<button type="button" class="link-btn" data-wmove="0">최근 30건</button>` : ""}</div>`;
    const us = new Map(units(wl).flatMap((u) => u.entries.map((e) => [e.id, u] as const)));
    // 사이트에서 한 일: 0건이어도 탭은 늘 보인다. 「안 씀」을 눌러도 목록에 남기고 표시만(사용자 2026-12-08 「후보에서도 숨기지 말고」).
    const evRow = (c: SiteEvent) => { const off = evDismissed(wl, c.id);
      return `<li${off ? ' class="wl-off"' : ""}><span class="wl-date wl-dt">${md(c.date)} ${hm(c.at)}</span><span class="wl-text">${esc(c.label)}${off ? ` <span class="wl-tag">보고에서 뺌</span>` : ""}</span><span class="wl-acts"><button type="button" class="tool-btn" data-ev="${esc(c.id)}">일지로</button>${off ? `<button type="button" class="link-btn" data-evback="${esc(c.id)}">다시 셈</button>` : `<button type="button" class="link-btn" data-evx="${esc(c.id)}" title="하루 흐름·업무 보고에서 뺌(목록엔 남음)">안 씀</button>`}</span></li>`; };
    const siteBody = cand.length ? `<ul class="wl-list">${cand.map(evRow).join("")}</ul>` : `<p class="meta">최근 30일 동안 일지로 옮기지 않은 사이트 기록이 없습니다. 이체 파일·대표 보고 인쇄·경영관리 보고 인쇄·대표 보고 고침을 하면 여기에 뜹니다.</p>`;
    // 같은 줄기(사안·다음 할 일로 이어진 일지)는 원래 건 아래에 들여 보인다. 원래 건이 목록 밖이면 원래 건 머리줄을 먼저 단다(사용자 2026-12-01).
    const shown = new Set(recent.map((e) => e.id)), heads = new Set<string>();
    const evLinks = (e: Entry) => { const xs = e.detail?.evidence ?? []; return xs.length ? `<span class="meta wl-sub">근거: ${evidenceLinks(xs)}</span>` : ""; };
    const links = (e: Entry) => {
      const d = e.detail ?? {}, fin = doneBy(wl, e.id), out: string[] = [];
      if (fin.length) out.push(`<span class="meta wl-sub">끝낸 할 일: ${fin.map((x) => esc(x.title)).join(", ")}</span>`);
      if (d.result?.trim()) out.push(`<span class="meta wl-sub wl-res">결과: ${esc(d.result.trim())} (${esc(confirmedText(d))})</span>`);
      const nts = nextTodosOf(wl, e.id);
      for (const nx of nts) out.push(`<span class="meta wl-sub">다음 할 일: ${esc(nx.title)}${nx.due ? ` · ${md(nx.due)}까지` : ""} · ${nx.doneOn ? `${md(nx.doneOn)} 끝냄` : `<button type="button" class="link-btn" data-done="${nx.id}">완료 처리</button>`}</span>`);
      // 결과가 없고 이어지는 할 일 단추도 없는 일지에는 「완료 처리」를 늘 띄운다(사용자 2026-12-07). 누르면 결과 확인을 적는다.
      if (!d.result?.trim() && !e.endedOn && !nts.some((x) => !x.doneOn)) out.push(`<span class="meta wl-sub">결과 확인 전 · <button type="button" class="link-btn" data-efin="${e.id}">완료 처리</button></span>`);
      return out.join("") + evLinks(e);
    };
    const index = recent.length ? threadIndex(wl) : null;
    const list = index ? `<ul class="wl-list">${nestByThread(wl, recent, index.keys).map((e) => {
      const u = us.get(e.id), st = u ? stateAt(u, t) : null, c = caseOf(e.caseId), r = rootOfThread(wl, e, index);
      const head = r && !shown.has(r.id) && !heads.has(r.id) ? (heads.add(r.id), `<li class="wl-root"><span class="wl-date">${md(r.date)}</span><span class="wl-text"><span class="wl-tag">원래 건</span> ${esc(r.text)}${c ? `<span class="meta wl-sub">사안: ${esc(c.title)}</span>` : ""}</span></li>`) : "";
      return `${head}<li class="${[e.id === editing ? "is-editing" : "", r ? "wl-child" : ""].filter(Boolean).join(" ")}"><span class="wl-date">${mode === "today" ? hm(e.createdAt) : md(e.date)}</span><span class="wl-text"><span class="wl-tag">${entryKind(e, c)}</span> ${esc(e.text)}${e.qty.length ? ` <span class="meta">(${e.qty.map((q) => `${esc(q.item)} ${esc(withUnit(q.amount, q.unit))}`).join(", ")})</span>` : ""}${e.redo ? ` <span class="wl-tag">재작업</span>` : ""}
${links(e)}<span class="meta wl-sub">${areaCell(e)}${c ? ` · 사안: ${esc(c.title)}` : ""}${e.project ? ` · 프로젝트 ${esc(e.project)}` : ""}${st && st !== "진행 중" ? ` · ${st}` : ""}${e.fromEvent ? " · 사이트 기록" : ""}${e.drafts?.length ? " · 자동 초안" : ""}${writtenLater(e) ? " · 나중에 적음" : ""}${needsResultBy(wl, e) ? ` · <strong class="wl-warn">결과 확인자 없음</strong>` : ""}</span>${factLines(e)}</span>
<span class="wl-acts"><button type="button" class="link-btn" data-edit="${e.id}">수정</button>${c && !c.endedOn ? `<button type="button" class="link-btn" data-cont="${c.id}">이어서</button>` : ""}${!c && entryKind(e) !== "정기" && !e.detail?.result?.trim() ? `<button type="button" class="link-btn" data-eend="${e.id}">${e.endedOn ? "다시 열기" : "성과 없이 끝냄"}</button>` : ""}<button type="button" class="link-btn" data-del="${e.id}">삭제</button></span></li>`;
    }).join("")}</ul>` : (wDay ? `<p class="meta">${md(wDay)}에 적은 일지가 없습니다.</p>` : `<p class="meta">아직 작성한 일지가 없습니다. 위 「1. 한 일」만 채워도 됩니다.</p>`);
    const chk = wl.entries.filter((e) => !e.deleted && e.areaCheck).length;
    // 적은 일지가 먼저(왼쪽·넓게), 진행 중인 일·정리할 것은 오른쪽 좁은 칸(휴대폰은 아래). 사용자 2026-12-04 「진행 중인 일 때문에 적은 일지가 밀려 안 보임」.
    if (mode === "today") {
      // 오늘 작성분에서 하루 흐름을 바로 본다(사용자 2026-12-08 「이전 일지로 가서 봐야 하니까 불편」). 왼쪽 칸 작은 탭: 작성한 일지 | 하루 흐름.
      const logHtml = `${recent.length ? list : `<p class="meta">오늘 작성한 일지가 없습니다. 「+ 새로 작성」(J 키)에서 「1. 한 일」만 채워도 됩니다.</p>`}`;
      const dfs = drafts();
      const flowBody = `<div class="report-doc wl-paper wl-today-flow">${flowHtml(wl, getLedger(), t, t)}</div>`;
      const tabs = `<div class="stabs no-print" role="tablist"><button type="button" role="tab" data-tview="list" aria-pressed="${tView === "list"}" aria-selected="${tView === "list"}">작성한 일지 ${cnt(recent.length)}</button><button type="button" role="tab" data-tview="draft" aria-pressed="${tView === "draft"}" aria-selected="${tView === "draft"}">확인할 초안 ${cnt(dfs.filter((d) => !d.off).length)}</button><button type="button" role="tab" data-tview="site" aria-pressed="${tView === "site"}" aria-selected="${tView === "site"}">사이트에서 한 일 ${cnt(cand.length)}</button><button type="button" role="tab" data-tview="flow" aria-pressed="${tView === "flow"}" aria-selected="${tView === "flow"}">하루 흐름</button></div>`;
      const left = `<section class="block"><div class="block-head"><h2>오늘</h2></div>${tabs}${tView === "flow" ? flowBody : tView === "draft" ? draftsHtml(dfs, getLedger()) : tView === "site" ? siteBody : logHtml}</section>`;
      return `<div class="wl-cols wl-today"><div>${left}</div><div>${nowHtml()}${tidyHtml()}</div></div>`;
    }
    return `<section class="block"><div class="block-head"><h2>${wDay ? `${md(wDay)} 일지` : "최근 일지"}</h2><span class="count">${wDay ? `${cnt(recent.length)}건 · 전체 ` : ""}${cnt(live.length)}건${chk ? ` · 분야 확인 필요 ${chk}` : ""}</span><a class="btn sm" href="#log/flow">하루 흐름</a></div>${nav}${list}</section>`;
  }
  function nowHtml() { return nowHtmlOf(wl, today); }
  function tidyHtml() { return tidyHtmlOf(wl); }
  function areaCell(e: Entry) { return areaCellHtml(wl, e); }

  // ───────── 할 일 ─────────
  function todoPart() {
    const t = today(), L = todoList(wl, t);
    const over = new Set(L.overdue.map((x) => x.id)), soon = new Set(L.soon.map((x) => x.id));
    // 자료 받을 곳이 있는 반복 업무: 자료 받은 날을 적으면 「받은 날 + 처리 날수」로 기한 준수를 판정한다.
    const srcOf = (x: { fromRoutine?: string }) => sourceRoutineOf(wl, x);
    const got = (x: { id: string; title: string; fromRoutine?: string; gotOn?: string }) => { const r = srcOf(x); return r ? `<label class="wl-got meta">${esc(r.source!.trim())} 자료 받은 날 <input type="date" data-got="${x.id}" value="${x.gotOn ?? ""}" aria-label="${esc(x.title)}: 자료 받은 날"></label>` : ""; };
    const parts = (x: Todo) => { const ps = liveParts(wl, x); return ps.length ? `<span class="meta wl-sub">미리 일부 처리 ${cnt(ps.length)}회: ${ps.map(md).join("·")}</span>` : ""; };
    const row = (x: (typeof L.open)[number]) => { const waitSrc = waitsForSource(wl, x, t); return `<li class="${over.has(x.id) && !waitSrc ? "is-over" : ""}"><button type="button" class="wl-box" data-done="${x.id}" aria-label="완료: ${esc(x.title)}"></button><span class="wl-text">${esc(x.title)}<span class="meta wl-sub">${x.due ? `${md(x.due)}까지${waitSrc ? " · 자료 대기" : over.has(x.id) ? " · 기한 지남" : soon.has(x.id) ? " · 곧" : ""}` : "기한 없음"}${x.kind ? ` · ${x.kind}` : ""}${caseOf(x.caseId) ? ` · 사안: ${esc(caseOf(x.caseId)!.title)}` : ""}${x.fromEntry ? " · 일지의 다음 조치" : ""}</span>${parts(x)}${got(x)}</span><span class="wl-acts">${x.fromRoutine ? `<button type="button" class="link-btn" data-part="${x.id}">일부 처리</button>` : ""}<button type="button" class="link-btn" data-tedit="${x.id}">고치기</button><button type="button" class="link-btn" data-tdel="${x.id}">삭제</button></span></li>`; };
    const done = L.done.slice(0, 10).map((x) => `<li class="is-done"><button type="button" class="wl-box is-on" data-undo="${x.id}" aria-label="완료 풀기: ${esc(x.title)}">✓</button><span class="wl-text">${esc(x.title)}<span class="meta wl-sub">${md(x.doneOn!)} ${x.carried ? "일부 처리 · 남은 일로 이어짐" : "완료"}${x.doneFor && x.doneFor !== x.doneOn ? ` · 처리일 ${md(x.doneFor)}(고침)` : ""}${(() => { const d = todoLead(wl, x); return d === null ? "" : x.fromRoutine ? ` · 자료 받은 뒤 ${leadText(d)}` : ` · 등록 후 ${leadText(d)}`; })()}${x.entryId && !wl.entries.find((e) => e.id === x.entryId)?.deleted ? ` · 일지: ${esc(wl.entries.find((e) => e.id === x.entryId)?.text ?? "")}` : ""}</span>${dupOf(wl, x).length ? `<span class="meta wl-sub wl-dup"><strong class="wl-warn">같은 일을 일지에 따로 적어 두어 두 번 계산합니다</strong> <button type="button" class="link-btn" data-merge="${x.id}">하나로 합치기</button></span>` : ""}${parts(x)}${got(x)}${x.fromRoutine ? `<label class="wl-got meta">기한 판정용 처리일 <input type="date" data-dfor="${x.id}" value="${x.doneFor ?? x.doneOn}" max="${x.doneOn}" aria-label="${esc(x.title)}: 처리일 수정"></label>` : ""}</span></li>`).join("");
    return `<section class="block"><form class="wl-form" id="wl-todo-form"><h2>할 일 더하기</h2>
<div class="wl-grid"><label class="ed-field"><span>할 일</span><input name="title" required placeholder="예: 12월 법인카드 미확정 전표 확인"></label>
<label class="ed-field"><span>기한(선택)</span><input type="date" name="due"></label></div>
<div class="wl-grid"><label class="ed-field"><span>구분</span><select name="kind">${KINDS.map((k) => opt(k)).join("")}</select></label>
<label class="ed-field"><span>분야</span><select name="area">${opt("", "자동(사이트가 정함)")}${AREAS.map((a) => opt(a)).join("")}</select></label></div>
<p class="meta">끝낼 때 기록 칸에서 한 일·결과를 입력하면 일지 하나로 남습니다. </p>
<div class="ed-btns"><button type="submit" class="tool-btn primary">더하기</button></div></form></section>
<section class="block"><div class="block-head"><h2>할 일</h2><span class="count">${cnt(L.open.length)}건${L.overdue.length ? ` · 기한 지남 ${L.overdue.length}` : ""}</span></div>
${L.open.length ? `<ul class="wl-list wl-todos">${L.open.map(row).join("")}</ul>` : `<p class="meta">남은 할 일이 없습니다.</p>`}
${done ? `<h3 class="wl-h3">최근 완료</h3><ul class="wl-list wl-todos">${done}</ul>` : ""}</section>
${routinePart()}`;
  }
  function routinePart() { return routinePartHtml(wl); }
  function factLines(e: Entry) {
    const evs = (e.detail?.evidence ?? []).filter((x) => x.key?.id.trim());
    // 지급요청: 인트라넷 값. 전표: 지금 장부 값과 처음 본 값 대조(장부 바뀜·삭제됨·장부에 없음), 적은 금액과 장부 금액이 다르면 알림.
    const xs = facts ? evs.filter((x) => x.key!.kind !== "전표").map((x) => facts!(x.key!.kind, x.key!.id)).filter((x): x is string => !!x) : [];
    const vs = evs.filter((x) => x.key!.kind === "전표").map((x) => checkVoucher(getLedger(), x.key!.id, x.key!.seen));
    for (const c of vs) if (c.text) xs.push(c.text);
    const warn = vs.map((c) => c.note).filter((x): x is string => !!x);
    const amt = e.detail?.impact?.amount;
    if (amt != null && vs.length && vs.every((c) => c.fact)) { const sum = vs.reduce((a, c) => a + c.fact!.amount, 0); if (sum !== amt) warn.push(`적은 금액 ${wonT(amt)} · 장부 ${wonT(sum)}`); }
    return (xs.length ? `<span class="meta wl-sub">원자료: ${xs.map(esc).join("; ")}</span>` : "") + (warn.length ? `<span class="meta wl-sub"><strong class="wl-warn">${warn.map(esc).join(" · ")}</strong></span>` : "");
  }
  function ledgerSnap(r: Report): Record<string, string> { return ledgerSnapOf(wl, r); }

  // ───────── 사안 ─────────
  function casePart() {
    const t = today(), checks = Object.entries(wl.checks ?? {});
    const us = units(wl).filter((u) => u.case && (!caseQ || u.title.includes(caseQ)))
      .sort((a, b) => ({ "결정 대기": 0, "진행 중": 1, "결과 확인": 2, 끝남: 3 })[stateAt(a, t)] - ({ "결정 대기": 0, "진행 중": 1, "결과 확인": 2, 끝남: 3 })[stateAt(b, t)]);
    const row = (u: Unit) => {
      const c = u.case!, st = stateAt(u, t), need = pendingDecision(u, t), nx = latestNext(u, t), span = c.checkId ? checkSpan(wl, c.checkId) : null;
      const first = u.entries[0]?.date, last = u.entries.at(-1)?.date;
      return `<li><span class="wl-text"><strong>${esc(c.title)}</strong> <span class="wl-tag">${WORK_KIND_SHORT[c.kind ?? "이슈"]}</span> <span class="wl-tag${st === "결정 대기" ? " is-warn" : ""}">${st}</span>
<span class="meta wl-sub">${esc(c.area)} · 일지 ${cnt(u.entries.length)}건${first ? ` · ${md(first)}${last !== first ? `~${md(last!)}` : ""}` : ""}${u.confirmedOn ? ` · 결과 확인 ${md(u.confirmedOn)}` : ""}${need ? ` · 필요한 결정: ${esc(need)}` : ""}${nx ? ` · 다음: ${esc(nx.what)}${nx.due ? `(${md(nx.due)})` : ""}` : ""}</span>
${span ? `<span class="meta wl-sub">점검 「${esc(span.title)}」: ${span.found ? `${md(span.found)} 불일치` : "어긋난 기록 없음"}${span.resolved ? ` → ${md(span.resolved)} 다시 맞음` : ""}</span>` : ""}</span>
<span class="wl-acts">${!c.endedOn ? `<button type="button" class="tool-btn" data-cont="${c.id}">이어서 기록</button>` : ""}<button type="button" class="link-btn" data-crename="${c.id}">제목 수정</button>${span?.resolved && !u.confirmedOn ? `<button type="button" class="link-btn" data-res="${c.id}">${md(span.resolved)}로 결과 적기</button>` : ""}
${checks.length ? `<select data-chk="${c.id}" aria-label="점검 잇기">${opt("", "점검 잇기 없음")}${checks.map(([id, v]) => opt(id, v.title, id === c.checkId)).join("")}</select>` : ""}
${c.endedOn ? `<button type="button" class="link-btn" data-end="${c.id}">다시 열기</button>` : u.confirmedOn ? "" : `<button type="button" class="link-btn" data-end="${c.id}">성과 없이 완료</button>`}</span></li>`;
    };
    return `<section class="block"><div class="block-head"><h2>사안</h2><span class="count">${cnt(cases().length)}건</span></div>
<p class="meta">여러 날 이어지는 요청·이슈 대응·개선. 제목이 같아도 저절로 합치지 않습니다.</p>
<input type="search" id="wl-case-filter" placeholder="사안 검색" value="${esc(caseQ)}" aria-label="사안 검색">
${us.length ? `<ul class="wl-list wl-cases">${us.map(row).join("")}</ul>` : `<p class="meta">${caseQ ? "찾는 사안이 없습니다." : "아직 사안이 없습니다. 기록에서 「새 사안 만들기」를 선택하면 생깁니다."}</p>`}</section>`;
  }

  // ───────── 업무 보고 ─────────
  function reportsOf(kind: ReportKind, start: string) { return wl.reports.filter((r) => !r.deleted && r.kind === kind && r.start === start).sort((a, b) => a.version - b.version); }
  function curReport(): Report | null {
    const { start } = periodOf(rKind, rDate), rs = reportsOf(rKind, start);
    return rs.find((r) => r.id === rId) ?? rs.at(-1) ?? null;
  }
  // 하루 흐름(본인용 화면, 인쇄 가능). 시각이 남는 기록만.
  function flowPart() {
    const t = today();
    return `<section class="block no-print"><div class="wl-period"><button type="button" class="tool-btn" data-fmove="-1" aria-label="앞 날">‹</button><input type="date" id="wl-fday" value="${fDay}" max="${t}" aria-label="날짜"><button type="button" class="tool-btn" data-fmove="1" aria-label="다음 날"${fDay >= t ? " disabled" : ""}>›</button><button type="button" class="tool-btn wl-print" data-ract="print">인쇄</button></div></section><div class="report-doc wl-paper">${flowHtml(wl, getLedger(), fDay, t)}</div>`;
  }
  /** 업무 보고 조작 줄(대표 보고 조작 줄과 같은 틀, 2026-12-01 사용자 승인 시안). */
  function periodChoices(t: string): { value: string; label: string }[] {
    const n = rKind === "week" ? 12 : rKind === "month" ? 12 : 4, out: string[] = [];
    for (let s = periodOf(rKind, t).start, i = 0; i < n; i++, s = periodOf(rKind, addDays(s, -1)).start) out.push(s);
    for (const r of wl.reports) if (!r.deleted && r.kind === rKind && !out.includes(r.start)) out.push(r.start);
    const cur = periodOf(rKind, rDate).start;
    if (!out.includes(cur)) out.push(cur);
    return out.sort().reverse().map((s) => {
      const rs = reportsOf(rKind, s), last = rs.at(-1), c = [...rs].reverse().find((x) => x.confirmed);
      const st = !last ? "없음" : last.confirmed ? `확정 ${md(seoulDayOf(last.confirmed.at))}` : c ? `${last.version}판 초안` : "초안";
      return { value: s, label: `${periodLabel(rKind, s, periodOf(rKind, s).end)} · ${st}` };
    });
  }
  function reportPart() {
    const t = today(), { start, end } = periodOf(rKind, rDate), rs = reportsOf(rKind, start), r = curReport();
    const ch = periodChoices(t), nextStart = addDays(end, 1);
    const seg = `<div class="seg rv-kinds" role="group" aria-label="보고 종류">${(["week", "month", "year"] as const).map((k) => `<a href="#log/report" data-rk="${k}" aria-pressed="${k === rKind}">${KIND_LABEL[k]}</a>`).join("")}</div>`;
    const step = `<div class="rv-step"><button type="button" class="rv-btn" data-rmove="-1" aria-label="이전 기간">◀<span class="t"> 이전</span></button><label class="rv-per"><select id="wl-rper" aria-label="보고 기간">${ch.map((x) => opt(x.value, x.label, x.value === start)).join("")}</select></label><button type="button" class="rv-btn" data-rmove="1" aria-label="다음 기간"${nextStart > t ? " disabled" : ""}><span class="t">다음 </span>▶</button></div>`;
    const ver = rs.length > 1 ? `<label class="rv-ver">판 <select id="wl-rver" aria-label="판">${[...rs].reverse().map((x) => opt(x.id, `${x.version}판 ${x.confirmed ? `확정 ${md(seoulDayOf(x.confirmed.at))}` : "초안"}`, x.id === r?.id)).join("")}</select></label>` : "";
    const close = rKind === "month" ? `<form class="rv-close" id="wl-close-form"><label>${+start.slice(5, 7)}월 결산 소요일 <input name="closeDays" type="number" min="0" step="1" inputmode="numeric" value="${wl.months?.[start.slice(0, 7)]?.closeDays ?? ""}" aria-label="월 결산 소요일">일</label><button type="submit" class="rv-btn">저장</button></form>` : "";
    const time = rTime && rKind !== "year";
    const what = rKind === "year" ? "" : `<div class="seg" role="group" aria-label="볼 것">${([["", "보고서"], ["1", "업무 시간"]] as const).map(([v, n]) => `<a href="#log/report" data-rtime="${v}" aria-pressed="${!!v === time}">${n}</a>`).join("")}</div>`;
    const head = `<div class="rv-ctl no-print">${seg}${step}${what}${time ? "" : ver + close}</div>`;
    const bar = (s: string, btns: string) => `<div class="rv-bar no-print">${head}<div class="rv-state no-print"><span class="s">${s}</span><span class="sp"></span>${btns}</div></div>`;
    const msg = note ? `<p class="tool-msg no-print" role="status">${esc(note)}</p>` : "";
    if (time) return `<div class="rv-bar no-print">${head}</div>${msg}${timeHtml(wl, getLedger(), rKind, start, end, tType)}`;
    const inPeriod = aggregate(wl, rKind, start, end).entries.length;   // 보고서 요약과 같은 거르기(forReport)
    if (!r) return bar(`<b>초안 없음</b> · 이 기간 일지 ${cnt(inPeriod)}건`, `<button type="button" class="rv-btn pri" data-ract="new">초안 만들기</button>`)
      + `${msg}<p class="rv-empty">이 기간 보고서가 아직 없습니다. 「초안 만들기」를 누르면 일지에서 다시 세어 만듭니다(주간을 이어 붙이지 않음).</p><dialog class="ed-dialog" id="wl-dialog"></dialog>`;
    const conf = !!r.confirmed;
    const after = conf ? wl.entries.filter((e) => e.date >= start && e.date <= end && e.updatedAt > r.confirmed!.at).length : 0;
    // 확정 뒤 장부 바뀜: 확정본은 그대로 두고 알림만(사용자 2026-11-30 「이미 입력된 전표가 나중에 수정되는 건?」).
    const lgMoved = conf && r.ledgerSeen && getLedger() ? Object.entries(r.ledgerSeen).map(([k, was]) => ({ was, now: checkVoucher(getLedger(), k).text })).filter((x) => x.now !== x.was) : [];
    const name = rs.length > 1 ? `${r.version}판 ` : "";
    const stale = !conf && isStale(r, wl);
    const state = conf
      ? `<b>${name}확정본</b> · ${md(seoulDayOf(r.confirmed!.at))} 확정${after ? ` · <span class="bad">확정 뒤 더하거나 고친 일지 ${cnt(after)}건</span>(사본에 반영)` : ""}${lgMoved.length ? ` · <span class="bad">확정 뒤 장부 바뀜 ${cnt(lgMoved.length)}건</span>` : ""} · 수정하려면 사본을 만드세요`
      : stale ? `<b>${name}초안</b> · <span class="bad">초안 뒤 일지가 바뀜 → 다시 만들기</span>` : `<b>${name}초안</b> · 일지 ${cnt(inPeriod)}건에서 · ${md(seoulDayOf(r.generatedAt))} 기준`;
    const btns = conf
      ? `<button type="button" class="rv-btn ink" data-ract="copy">사본 만들기</button><button type="button" class="rv-btn pri" data-ract="print">PDF·인쇄</button>`
      : `<button type="button" class="rv-btn" data-ract="edit" aria-pressed="${rEdit}">${rEdit ? "수정 끝" : "행 수정"}</button><button type="button" class="rv-btn${stale ? " ink" : ""}" data-ract="regen">다시 만들기</button><button type="button" class="rv-btn ink" data-ract="confirm">확정</button><button type="button" class="rv-btn pri" data-ract="print">PDF·인쇄</button>`;
    const moved = lgMoved.length ? `<p class="rv-check no-print"><span class="bad">확정 뒤 장부 변경(확정본은 그대로)</span> ${lgMoved.map((x) => `${esc(x.was)} → ${x.now ? esc(x.now) : "장부에서 삭제됨"}`).join("; ")}</p>` : "";
    const pre = rKind === "week" && !conf ? wrapHtml(start) : "";
    const ls = lines(r, prevKeys);
    const entries = new Map(wl.entries.map((e) => [e.id, e]));
    const editor = !conf && rEdit ? `<section class="report-edits wl-edits no-print"><h2>행 수정</h2><p class="meta">수정한 문장은 다시 만들어도 남습니다. 근거가 바뀌면 「원본 변경」으로 알려 드립니다.</p>
<ol class="wl-lines">${ls.map((l) => `<li data-key="${esc(l.item.key)}"><span class="wl-tag${l.state === "원본 바뀜" ? " is-warn" : ""}">${l.state}</span>
<textarea rows="${Math.min(6, Math.ceil(l.text.length / 60) + l.text.split("\n").length - 1)}" aria-label="보고 행">${esc(l.text)}</textarea>
<span class="wl-acts"><label class="ed-check"><input type="checkbox" data-hide${l.hidden ? " checked" : ""}> 이 행 빼기</label>${l.state !== "자동" && l.state !== "새 항목" ? `<button type="button" class="link-btn" data-orig>자동 문장으로</button>` : ""}</span>
${l.state === "원본 바뀜" ? `<span class="meta wl-sub">지금 자동 문장: ${esc(l.auto)}</span>` : ""}
${l.item.refs.length ? `<details class="wl-refs"><summary>근거 일지 ${cnt(l.item.refs.length)}건</summary><ul>${l.item.refs.map((id) => entries.get(id)).filter((e): e is Entry => !!e).map((e) => `<li>${md(e.date)} ${esc(e.text)}${e.detail?.evidence?.length ? ` — ${evidenceLinks(e.detail.evidence)}` : ""}</li>`).join("")}</ul></details>` : ""}</li>`).join("")}</ol>
${orphanEdits(r).length ? `<h3 class="wl-h3">근거가 없어진 수정한 줄(지우지 않고 남겨 둠)</h3><ul>${orphanEdits(r).map((o) => `<li>${esc(o.text)}</li>`).join("")}</ul>` : ""}</section>` : "";
    const picks = rKind === "year" && !conf ? yearPicks(r) : "";
    const dl = deadlineTable(wl, start, end);
    return `${bar(state, btns)}${msg}${moved}${pre}${picks}<div class="report-doc wl-paper">${reportHtml(r, wl, t)}</div>${editor}
${dl ? `<section class="block no-print"><h2>정기 운영 기한표(사이트 기록)</h2>${dl}</section>` : ""}<dialog class="ed-dialog" id="wl-dialog"></dialog>`;
  }
  function wrapHtml(start: string) { return wrapHtmlOf(wl, start, today); }
  function yearPicks(r: Report) { return yearPicksHtml(wl, r); }

  // ───────── 그리기 ─────────
  function render() {
    const p = part();
    // 업무 보고: 업무일지 탭 줄 아래에 대표 보고와 같은 조작 줄(2026-12-02, 보고서 메뉴에서 옮김)
    if (p === "report") { el.innerHTML = `<div class="wl wl-rv">${wideHead("report")}${reportPart()}</div>`; return; }
    if (p === "flow") { el.innerHTML = `<div class="wl"><p class="wl-back no-print"><a class="btn sm" href="#log/past">← 지난 일지</a></p>${flowPart()}</div>`; return; }
    // 목록을 넓게(사용자 2026-12-02 「오른쪽 목록이 좁다」): 적기·고치기·끝내기는 가운데 팝업에서, 업무일지 화면은 목록만 화면 너비로.
    // 팝업이 없는 곳(테스트 등)만 예전 두 칸(시안): 왼쪽 새로 적기, 오른쪽 목록.
    const sp = sideOf(p);
    if (dr) {
      el.innerHTML = `<div class="wl wl-wide">${wideHead(sp)}
${note ? `<p class="tool-msg no-print" role="status">${esc(note)}</p>` : ""}${sp === "write" ? writePart("today") : sp === "todo" ? `<div class="wl-cols">${todoPart()}${casePart()}</div>` : writePart("past")}</div>`;
      return;
    }
    el.innerHTML = `<div class="wl wl-two">
<div class="wl-left"><h2 class="wl-h">${editing ? "수정" : "새로 작성"}</h2>${note ? `<p class="tool-msg no-print" role="status">${esc(note)}</p>` : ""}${writeForm()}</div>
<div class="wl-right"><nav class="seg wl-parts no-print" aria-label="업무일지">${tabLinks(sp)}</nav>
${sp === "write" ? writePart("today") : sp === "todo" ? todoPart() + casePart() : writePart("past")}</div></div>`;
    formTabs(el);
  }

  function wideHead(sp: Part) { return `<div class="wl-wide-head no-print"><nav class="seg wl-parts" aria-label="업무일지">${tabLinks(sp)}</nav><button type="button" class="tool-btn" data-act="import" title="업무일지 파일(JSON)의 새 일지만 더함, 있는 일지는 그대로">파일 가져오기</button><button type="button" class="tool-btn primary" data-act="write">+ 새로 작성</button></div>`; }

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
<ul><li>새 일지 <b>${cnt(r.added.entries)}</b>건 · 사안 ${cnt(r.added.cases)}건 · 할 일 ${cnt(r.added.todos)}건을 더합니다.</li>
<li>이미 있는 ${cnt(r.skipped)}건은 건너뜁니다(지금 일지를 덮어쓰지 않음).</li>
${r.nexts ? `<li>일지의 다음 할 일 ${cnt(r.nexts)}줄이 「이어지는 일」의 할 일로 생깁니다.</li>` : ""}
<li>저장 크기 ${cnt(r.bytes / 1048576, 2)}MB / ${cnt(IMPORT_MAX_MB)}MB</li></ul>
${r.bad.length ? `<p><strong>칸 검사에 걸려 넣지 않는 ${cnt(r.bad.length)}건</strong></p><ul class="meta">${badList}${r.bad.length > 10 ? `<li>…외 ${cnt(r.bad.length - 10)}건</li>` : ""}</ul>` : ""}
<div class="ed-btns"><button type="submit" value="cancel" class="tool-btn">취소</button><button type="submit" value="ok" class="tool-btn primary"${r.added.entries + r.added.cases + r.added.todos ? "" : " disabled"}>넣기</button></div>`,
        async () => {
          // 넣기 직전에 서버 최신본을 다시 받아 그것에 대고 다시 가린다(다른 기기가 그사이 저장했어도 그 일지를 덮어쓰지 않게, 검토 2026-12-11).
          try {
            const cur = await store.load(); wl = cur.wl;
            const again = importWorklog(wl, raw, today());
            if (!again.ok) { note = `가져오지 않았습니다: ${again.why}`; render(); return; }
            await commit(again.wl, `파일에서 일지 ${cnt(again.added.entries)}건을 넣었습니다.`);
          } catch (e) { note = `가져오지 않았습니다: ${(e as Error).message}`; render(); }
        });
    }
    inp.click();
  }

  function setReport(r: Report) { wl = { ...wl, reports: wl.reports.some((x) => x.id === r.id) ? wl.reports.map((x) => (x.id === r.id ? r : x)) : [...wl.reports, r] }; rId = r.id; }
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
  /** 일부 처리(반복 업무 회차): 오늘을 처리한 날로 남기고 일지 1건(할 일 화면·오늘 할 일 같이 씀). */
  function partDialog(id: string) {
    const td = wl.todos.find((x) => x.id === id && !x.doneOn); if (!td) return;
    dialog(`<h2>일부 처리: ${esc(td.title)}</h2>
<p class="meta">기록을 누른 지금(${md(today())})을 처리한 날로 남깁니다.</p>
<div class="ed-field"><label>한 것(선택)</label><input name="note" placeholder="예: 11월 1~15일 사용분 입력"></div>
<p class="meta">이 회차에 붙고 일지 1건이 남습니다. 완료는 나머지를 마친 날 누르세요.</p>
<div class="ed-btns"><button value="ok" class="tool-btn primary">기록</button><button value="cancel" class="tool-btn">취소</button></div>`, (f) => {
      const fd = new FormData(f);
      const eid = newId("e", new Date());
      commit(autoArea(partTodo(wl, td.id, { date: today(), area: td.area ?? "기타", note: String(fd.get("note") ?? ""), now: isoNow(), entryId: eid }), eid, !td.area), "일부 처리를 이 회차에 붙이고 일지 1건을 남겼습니다.");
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
<div class="ed-btns"><button value="ok" class="tool-btn primary">저장</button><button value="cancel" class="tool-btn">취소</button></div>`, (f) => {
      const fd = new FormData(f);
      commit(editTodo(wl, td.id, { title: String(fd.get("title") ?? ""), ...(fixed ? {} : { due: String(fd.get("due") ?? "") }) }, isoNow()), "할 일을 고쳤습니다.");
    });
    const box = document.querySelector("body > #wl-modal [data-duebox]");
    box?.querySelectorAll<HTMLElement>("[data-duechip]").forEach((b) => b.addEventListener("click", () => pickDue(b, t)));
    box?.querySelector<HTMLInputElement>("[name=due]")?.addEventListener("change", (ev) => markDue(ev.target as HTMLInputElement));
  }
  /** 기한 지난 다음 조치 끝내기(제안서 2차 6-2 8번): 그 조치의 할 일을 되살리거나 올리고, 그 할 일 끝내기로 서랍을 연다(저장하면 조치도 끝남). */
  async function continueFrom(entryId: string, idx: number) {
    const r = reviveNextTodo(wl, entryId, idx, isoNow(), () => newId("t", new Date()));
    if (!r.id) return;
    if (r.wl !== wl) await commit(r.wl);
    const td = wl.todos.find((x) => x.id === r.id);
    if (td) openDrawer({ todoId: td.id, text: td.title, caseId: td.caseId ?? null, ...(td.kind ? { kind: td.kind } : {}), ...(td.area ? { area: td.area } : {}) });
  }
  /** 분야 없는 할 일에서 생긴 일지: 사이트가 분야를 정한다(못 정하면 확인 필요). */
  function autoArea(next: Worklog, entryId: string, on: boolean): Worklog {
    if (!on) return next;
    return { ...next, entries: next.entries.map((x) => {
      if (x.id !== entryId) return x;
      const g = guessArea(x, next);
      return g.area ? { ...x, area: g.area, areaWhy: g.why } : { ...x, area: "기타" as Area, areaCheck: true as const };
    }) };
  }
  /** 적기 창 3탭(사용 편의성 5단계, 코덱스 05): 공용 작은 탭(secTabs)으로 한 번에 한 단계만. 열 때마다 한 일부터, 결과가 꼭 필요한 창(일지 완료 처리·할 일 끝내기)은 결과 확인부터.
   *  저장 단추·안내(#wl-err)는 탭 밖이라 늘 보인다. */
  function formTabs(R: HTMLElement) {
    const box = R.querySelector<HTMLElement>("#wl-form > .wl-tabbox");
    if (!box) return;
    secTabs(box, "wl-form", [{ title: "1. 한 일", start: "fieldset.wl-sec:not(.wl-step)" }, { title: "2. 다음 할 일", start: ".wl-next" }, { title: "3. 결과 확인", start: ".wl-res" }], false);
    if (box.querySelector(".wl-res[data-must]")) stabReveal(box.querySelector(".wl-res")!);
  }
  /** 창을 열 때 초점: 결과가 꼭 필요한 창(3탭부터 엶)은 결과, 아니면 무엇을 했나. */
  const firstField = (R: ParentNode) => R.querySelector<HTMLInputElement>(`#wl-form [name=${R.querySelector("#wl-form .wl-res[data-must]") ? "result" : "text"}]`);
  // ───────── 일지 적기 서랍(어느 화면에서든, 지금 화면을 떠나지 않음) ─────────
  function renderDrawer() {
    if (!dr) return;
    dr.innerHTML = drOpen ? `<div class="wl wl-drawer">${drNote ? `<p class="tool-msg" role="status">${esc(drNote)}</p>` : ""}${writeForm()}</div>` : "";
    formTabs(dr);
    if (drOpen) setTimeout(() => firstField(dr)?.focus(), 0);
  }
  function openDrawer(pre: typeof prefill = {}, edit: string | null = null, fin = false) {
    if (!dr) { goWrite(pre); return; }
    // Esc 로 닫았던 새 기록은 다시 열면 적던 그대로 보인다(다른 일지 고치기·할 일 끝내기로 열면 새로 그림).
    const restore = draft && !edit && !fin && !Object.keys(pre).length ? draft : null;
    draft = null;
    editing = edit; finishing = fin; prefill = pre; drNote = ""; drOpen = true; opts.drawer!.show(true); renderDrawer();
    if (restore) fillDraft(restore);
  }
  /** 글을 적는 칸(글자·날짜·고르기)의 값만. 숨은 칸·체크 칸은 다시 그린 것을 쓴다. */
  const draftFields = (f: HTMLFormElement) => Array.from(f.elements).filter((x): x is HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement =>
    (x instanceof HTMLInputElement && !["hidden", "checkbox", "radio", "button", "submit", "file"].includes(x.type)) || x instanceof HTMLTextAreaElement || x instanceof HTMLSelectElement).filter((x) => !!x.name);
  function fillDraft(vals: [string, string][]) {
    const f = dr?.querySelector<HTMLFormElement>("#wl-form"); if (!f) return;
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
    if (!dr || !drOpen) return;
    const f = dr.querySelector<HTMLFormElement>("#wl-form");
    const fs = f ? draftFields(f) : [];
    draft = keep && !editing && !finishing && !prefill.todoId && !prefill.drafts && fs.some((x) => x.name !== "date" && x.value.trim() !== "" && x.value !== (x instanceof HTMLSelectElement ? x.querySelector<HTMLOptionElement>("option[selected]")?.value ?? x.options[0]?.value : x.defaultValue)) ? fs.map((x) => [x.name, x.value] as [string, string]) : null;
    drOpen = false; drNote = ""; opts.drawer!.show(false); renderDrawer();
  }
  function goWrite(pre: typeof prefill) { if (dr) { openDrawer(pre); return; } prefill = pre; editing = null; finishing = false; if (part() !== "write") location.hash = "#log/write"; else render(); setTimeout(() => firstField(el)?.focus(), 0); }

  // ───────── 누르기 ─────────
  const roots = [el, ...(dr ? [dr] : [])];
  const on = (type: string, fn: (ev: Event, R: HTMLElement) => unknown) => { for (const r of roots) r.addEventListener(type, (ev) => fn(ev, r)); };
  // 초안 근거 목록은 펼칠 때 쪽으로 나눈다(하루 전표 100건이 넘기도 함). toggle 은 위로 올라오지 않아 내려갈 때 받는다.
  el.addEventListener("toggle", (ev) => { const d = ev.target as HTMLElement; if (d.matches?.(".wl-today .wl-list details.wl-vlist[open]")) pageTable(d.querySelector("table"), 12); }, true);
  on("click", async (ev, R) => {
    const b = (ev.target as HTMLElement).closest<HTMLElement>("button, a.seg-btn, a[data-rk], a[data-rtime]");
    if (!b) return;
    if (b.matches("a[data-rk], a[data-rtime]")) ev.preventDefault();
    const ds = b.dataset, now = isoNow(), t = today();
    if (ds.wlgo) {   // 「다음 할 일 적기 →」「결과 확인 적기 →」: 그 탭을 열고 첫 칸으로
      const f = b.closest("form")!, sec = f.querySelector<HTMLElement>(ds.wlgo === "res" ? ".wl-res" : ".wl-next");
      if (sec) { stabReveal(sec); sec.querySelector<HTMLInputElement>(ds.wlgo === "res" ? "[name=result]" : "[name=nextWhat]")?.focus(); }
      return;
    }
    if (ds.kind) {
      const f = b.closest("form")!; (f.querySelector("[name=kind]") as HTMLInputElement).value = ds.kind;
      f.querySelectorAll<HTMLElement>("[data-kind]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      f.querySelector("#wl-kind-hint")!.textContent = KIND_HINT[ds.kind as WorkKind] + (ds.kind === "정기" ? "" : " · 결과까지 확인되면 성과로 계산합니다.");
      const iss = f.querySelector<HTMLElement>(".wl-issue"); if (iss) iss.hidden = ds.kind === "정기";
    } else if (ds.trig !== undefined) {
      // 계기: 다시 누르면 고르지 않음
      const f = b.closest("form")!, inp = f.querySelector("[name=trigger]") as HTMLInputElement, on = b.getAttribute("aria-pressed") !== "true";
      inp.value = on ? ds.trig : "";
      f.querySelectorAll<HTMLElement>("[data-trig]").forEach((x) => x.setAttribute("aria-pressed", String(on && x === b)));
    } else if (ds.areachip !== undefined) {
      const f = b.closest("form")!; (f.querySelector("[name=area]") as HTMLInputElement).value = ds.areachip;
      f.querySelectorAll<HTMLElement>("[data-areachip]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      f.querySelector("#wl-area-why")!.textContent = ds.areachip ? "직접 고름" : areaHint((f.querySelector("[name=text]") as HTMLInputElement).value, (f.querySelector("[name=caseId]") as HTMLInputElement | null)?.value || null);
    } else if (ds.fin) {
      const f = b.closest("form")!, part = ds.fin === "part";
      (f.querySelector("[name=fin]") as HTMLInputElement).value = ds.fin;
      f.querySelectorAll<HTMLElement>("[data-fin]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      setFin(f, part);
      const nw = part ? f.querySelector<HTMLInputElement>("[name=nextWhat]") : null;
      if (nw) { stabReveal(nw); nw.focus(); }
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
    } else if (ds.act === "new") { editing = null; finishing = false; prefill = {}; if (R === dr) closeDrawer(); else render(); }
    else if (ds.wday) goWrite({ date: ds.wday });
    else if (ds.rtnext) { const a = advanceRoutine(wl, ds.rtnext, t, now, () => newId("t", new Date())); if (a.due) await commit(a.wl, `다음 회차(${md(a.due)} 기한)를 할 일에 올렸습니다. 「일부 처리」나 완료를 누르세요.`); }
    else if (ds.part) partDialog(ds.part);
    else if (ds.tedit) editDialog(ds.tedit);
    else if (ds.rtdel) { const id = ds.rtdel; await commit({ ...wl, routines: (wl.routines ?? []).map((r) => (r.id === id ? { ...r, deleted: true as const, updatedAt: now } : r)) }, "반복 업무를 지웠습니다(이미 올라온 할 일은 그대로)."); }
    else if (ds.efin && dr) openDrawer({}, ds.efin, true);
    else if (ds.efin) { editing = ds.efin; finishing = true; prefill = {}; if (part() !== "write") location.hash = "#log/write"; else render(); setTimeout(() => el.querySelector<HTMLInputElement>("#wl-form [name=result]")?.focus(), 0); }
    else if (ds.edit && dr) openDrawer({}, ds.edit);
    else if (ds.edit) { editing = ds.edit; finishing = false; prefill = {}; if (part() !== "write") location.hash = "#log/write"; else { render(); el.querySelector("#wl-form")?.scrollIntoView(); } }
    else if (ds.del) { const id = ds.del; await commit({ ...wl, entries: wl.entries.map((e) => (e.id === id ? { ...e, deleted: true as const, updatedAt: now } : e)) }, "지웠습니다(확정한 보고서 근거는 그대로 남습니다)."); }
    else if (ds.cont) { const c = caseOf(ds.cont)!; goWrite({ caseId: c.id, area: c.area, kind: c.kind ?? "이슈" }); }
    else if (ds.res) { const c = caseOf(ds.res)!, s = checkSpan(wl, c.checkId!)!; goWrite({ caseId: c.id, area: c.area, kind: c.kind ?? "이슈", detailOpen: true, detail: { resultDate: s.resolved!, evidence: [{ label: `점검 「${s.title}」 다시 맞음(${md(s.resolved!)})`, url: "#home" }] } }); }
    else if (ds.end) { const c = caseOf(ds.end)!; await commit({ ...wl, cases: wl.cases.map((x) => (x.id === c.id ? { ...x, endedOn: c.endedOn ? undefined : t, updatedAt: now } : x)) }); }
    else if (ds.ev) { const e = (wl.events ?? []).find((x) => x.id === ds.ev)!; await commit({ ...wl, entries: [...wl.entries, entryFromEvent(e, newId("e", new Date()), now)] }, "일지로 남겼습니다."); }
    else if (ds.dfok || ds.dfedit || ds.dfjoin) {
      const d = drafts().find((x) => x.id === (ds.dfok ?? ds.dfedit ?? ds.dfjoin));
      if (!d) { note = "그 사이 자료가 바뀌어 초안을 다시 만들었습니다. 다시 눌러 주세요."; render(); }
      else if (ds.dfedit) goWrite(draftEntry(d));
      else if (ds.dfjoin) await commit(attachDraft(wl, d, ds.to!, now), "적어 둔 일지에 근거로 붙였습니다(글은 그대로).");
      else await commit({ ...wl, entries: [...wl.entries, entryFromDraft(d, newId("e", new Date()), now)] }, `${md(d.date)} 일지로 남겼습니다.`);
    }
    else if (ds.evx) { await commit(setEvOff(wl, [ds.evx], true, now), ds.evx.startsWith("초안|") ? "일지에 넣지 않습니다(목록엔 남음)." : "하루 흐름·업무 보고에서 뺐습니다(목록엔 남음)."); }
    else if (ds.evback) { await commit(setEvOff(wl, [ds.evback], false, now), ds.evback.startsWith("초안|") ? "확인할 초안으로 되돌렸습니다." : "다시 셉니다."); }
    else if (ds.aset) { const [id, area] = ds.aset.split("|") as [string, Area]; await commit(setArea(id, area, now), `분야를 ${area}(으)로 정했습니다. 같은 표현은 다음부터 이 분야로 정합니다.`); }
    else if (ds.eend) { const id = ds.eend; await commit({ ...wl, entries: wl.entries.map((e) => (e.id === id ? (e.endedOn ? (({ endedOn: _x, ...rest }) => ({ ...rest, updatedAt: now }))(e) : { ...e, endedOn: t, updatedAt: now }) : e)) }, "바꿨습니다."); }
    else if (ds.crename) {
      const c = caseOf(ds.crename)!;
      dialog(`<h2>사안 제목 수정</h2><div class="ed-field"><label>제목</label><input name="title" value="${esc(c.title)}" required></div><div class="ed-btns"><button value="ok" class="tool-btn primary">저장</button><button value="cancel" class="tool-btn">취소</button></div>`, (f) => {
        const v = String(new FormData(f).get("title") ?? "").trim();
        if (v && v !== c.title) commit({ ...wl, cases: wl.cases.map((x) => (x.id === c.id ? { ...x, title: v, updatedAt: isoNow() } : x)) }, "사안 제목을 수정했습니다(확정한 보고서는 그대로).");
      });
    }
    else if (ds.rtedit) {
      const r = (wl.routines ?? []).find((x) => x.id === ds.rtedit)!;
      dialog(`<h2>반복 업무 수정</h2><div class="ed-field"><label>제목</label><input name="title" value="${esc(r.title)}" required></div>
${r.every === "quarter" || r.every === "year" ? `<div class="ed-field"><label>${r.every === "quarter" ? "분기의 몇째 달(1~3)" : "월(1~12)"}</label><input name="month" type="number" min="1" max="${r.every === "quarter" ? 3 : 12}" value="${r.month ?? 1}"></div>` : ""}
<div class="ed-field"><label>${r.every === "week" ? "요일(1=월 ~ 7=일)" : "날짜(1~31)"}</label><input name="day" type="number" min="1" max="${r.every === "week" ? 7 : 31}" value="${r.day}"></div>
<p class="meta">기한을 바꾸면 아직 안 올라온 회차부터 적용합니다. 이미 올라온 할 일·지난 기록은 그대로입니다. 기한 준수는 제목이 바뀌어도 같은 업무로 계산합니다.</p>
<div class="ed-btns"><button value="ok" class="tool-btn primary">저장</button><button value="cancel" class="tool-btn">취소</button></div>`, (f) => {
        const fd = new FormData(f), title = String(fd.get("title") ?? "").trim(), day = Math.round(Number(fd.get("day"))), month = Math.round(Number(fd.get("month") ?? r.month ?? 1));
        const maxD = r.every === "week" ? 7 : 31, maxM = r.every === "quarter" ? 3 : 12;
        if (!title || !(day >= 1 && day <= maxD) || ((r.every === "quarter" || r.every === "year") && !(month >= 1 && month <= maxM))) { note = "제목과 날짜를 확인하세요."; render(); return; }
        commit({ ...wl, routines: (wl.routines ?? []).map((x) => (x.id === r.id ? { ...x, title, day, ...(r.every === "quarter" || r.every === "year" ? { month } : {}), updatedAt: isoNow() } : x)) }, "반복 업무를 수정했습니다.");
      });
    }
    else if (ds.done) {
      // 할 일 끝내기 = 기록 칸을 그 일로 채움(저장하면 일지 하나 + 할 일 완료). 따로 일지를 만드는 창은 없앰(사용자 2026-12-01 중복 지적).
      const td = wl.todos.find((x) => x.id === ds.done)!;
      goWrite({ todoId: td.id, text: td.title, caseId: td.caseId ?? null, ...(td.kind ? { kind: td.kind } : {}), ...(td.area ? { area: td.area } : {}) });
    }
    else if (ds.bindto) { const [tid, eid] = ds.bindto.split("|") as [string, string]; prefill = {}; await commit(completeTodoWith(wl, tid, eid, { date: t, now }), "적어 둔 일지로 완료했습니다(새 일지 없음)."); }
    else if (ds.evfix) { await commit(fixEntryEvidence(wl, ds.evfix, now), "근거 항목을 바로잡았습니다."); }
    else if (ds.tidyx) { await commit({ ...wl, dismissed: [...(wl.dismissed ?? []), `tidy:${ds.tidyx}`] }); }
    else if (ds.undo) {
      const id = ds.undo, why = reopenGuard(wl, id);
      if (!why) await commit(reopenTodo(wl, id, now), wl.todos.find((x) => x.id === id)?.bound ? "완료를 풀었습니다. 적어 둔 일지는 그대로입니다." : "완료를 풀고 그때 생긴 일지를 지웠습니다.");
      else dialog(`<h2>완료를 풀까요?</h2><p class="meta">그때 생긴 일지는 ${esc(why)}. 일지는 그대로 두고 할 일만 다시 엽니다.</p><div class="ed-btns"><button value="ok" class="tool-btn primary">할 일만 다시 열기</button><button value="cancel" class="tool-btn">취소</button></div>`,
        () => { commit(reopenTodo(wl, id, isoNow(), true), "할 일을 다시 열었습니다. 일지는 그대로 남겼습니다."); });
    }
    else if (ds.merge) {
      const td = wl.todos.find((x) => x.id === ds.merge)!, ds2 = dupOf(wl, td), gen = wl.entries.find((e) => e.id === td.entryId);
      dialog(`<h2>하나로 합치기: ${esc(td.title)}</h2><p class="meta">완료할 때 생긴 일지(${gen ? `${md(gen.date)} ${esc(gen.text)}` : "—"})를 지우고, 적어 둔 일지에 할 일 완료를 묶습니다. 결과를 적었으면 옮깁니다.</p>
<fieldset class="ed-field wl-bind"><legend>남길 일지</legend>${ds2.map((e, i) => `<label class="ed-check"><input type="radio" name="keep" value="${e.id}"${i === 0 ? " checked" : ""}> ${md(e.date)} ${esc(e.text)}${e.detail?.action?.trim() ? ` · 조치: ${esc(e.detail.action.trim())}` : ""}</label>`).join("")}</fieldset>
<div class="ed-btns"><button value="ok" class="tool-btn primary">합치기</button><button value="cancel" class="tool-btn">취소</button></div>`, (f) => {
        const k = String(new FormData(f).get("keep") ?? "");
        if (k) commit(mergeDone(wl, td.id, k, isoNow()), "하나로 합쳤습니다. 이제 한 번만 계산합니다.");
      });
    }
    else if (ds.tdel) { const id = ds.tdel; await commit({ ...wl, todos: wl.todos.map((x) => (x.id === id ? { ...x, deleted: true as const, updatedAt: now } : x)) }); }
    else if (ds.rtime !== undefined) { rTime = !!ds.rtime; render(); }
    else if (ds.ttype) { tType = ds.ttype; render(); }
    else if (ds.tfix) {
      const e = wl.entries.find((x) => x.id === ds.tfix); if (!e) return;
      dialog(timeFixHtml(wl, e), (f) => {
        const d = new FormData(f), get = (k: string) => String(d.get(k) ?? "");
        const typed = get("type") === guessType(e, wl).type ? wl : setType(wl, e.id, get("type") as WorkType, isoNow());
        void commit(setMinutes(typed, e.id, minutesOf(get("h"), get("m")), isoNow()), "고쳤습니다.");
      });
    }
    else if (ds.rk) { rKind = ds.rk as ReportKind; rId = null; rEdit = false; prevKeys = undefined; render(); }
    else if (ds.wmove) { const m = Number(ds.wmove); if (!m) wDay = null; else { const nx = addDays(wDay ?? t, m); if (nx <= t) wDay = nx; } render(); }
    else if (ds.tview) { tView = ds.tview === "flow" || ds.tview === "site" || ds.tview === "draft" ? ds.tview : "list"; render(); }
    else if (ds.fmove) { const nx = addDays(fDay, Number(ds.fmove)); if (nx <= t) { fDay = nx; render(); } }
    else if (ds.rmove) { const { start, end } = periodOf(rKind, rDate); rDate = ds.rmove === "1" ? addDays(end, 1) : addDays(start, -1); rId = null; prevKeys = undefined; render(); }
    else if (ds.up || ds.down) {
      const r = curReport()!, order = yearWorks(wl, r.start, r.end, r.picks).on.map((w) => w.key);
      const i = Number(ds.up ?? ds.down), j = ds.up ? i - 1 : i + 1;
      if (j < 0 || j >= order.length) return;
      [order[i], order[j]] = [order[j]!, order[i]!];
      const { report } = regenerate({ ...r, picks: order }, wl, now); setReport(report); await commit(wl);
    } else if (ds.ract) {
      const r = curReport();
      if (ds.ract === "new") { setReport(newReport(wl, rKind, rDate, newId("r", new Date()), now)); await commit(wl, "초안을 만들었습니다."); }
      else if (!r) return;
      else if (ds.ract === "print") window.print();
      else if (ds.ract === "edit") { rEdit = !rEdit; render(); }
      else if (ds.ract === "regen") { const x = regenerate(r, wl, now); prevKeys = x.prevKeys; setReport(x.report); await commit(wl, "일지에서 다시 셌습니다. 수정한 행은 그대로입니다."); }
      else if (ds.ract === "copy") { setReport(copyReport(r, wl, newId("r", new Date()), now)); await commit(wl, `${r.version + 1}판 사본을 만들었습니다.`); }
      else if (ds.ract === "confirm") {
        const warn = lint(r, wl);
        const go = () => { const snap = ledgerSnap(r); setReport({ ...confirm(r, buildHtml(r, wl, t, false), isoNow()), ...(Object.keys(snap).length ? { ledgerSeen: snap } : {}) }); rEdit = false; commit(wl, "확정했습니다. 이 판은 이제 바뀌지 않습니다."); };
        if (!warn.length) dialog(`<h2>확정할까요?</h2><p class="meta">확정하면 지금 문서 그대로 얼립니다. 나중에 수정하려면 사본(다음 판)을 만듭니다.</p><div class="ed-btns"><button value="ok" class="tool-btn primary">확정</button><button value="cancel" class="tool-btn">취소</button></div>`, go);
        else dialog(`<h2>확정 전에 볼 문구 ${cnt(warn.length)}개</h2><ul class="wl-lint">${warn.map((w) => `<li><strong>${esc(w.why)}</strong>${w.text ? `<span class="sub">${esc(w.text.slice(0, 120))}</span>` : ""}</li>`).join("")}</ul><div class="ed-btns"><button value="ok" class="tool-btn primary">그래도 확정</button><button value="cancel" class="tool-btn">돌아가서 수정</button></div>`, go);
      }
    } else if (b.matches("[data-orig]")) {
      const r = curReport()!, key = b.closest<HTMLElement>("li[data-key]")!.dataset.key!, item = r.items.find((x) => x.key === key);
      const edits = { ...r.edits }; delete edits[key]; setReport({ ...r, edits }); if (item) await commit(wl);
    }
  });
  on("change", async (ev, R) => {
    const x = ev.target as HTMLInputElement | HTMLSelectElement, now = isoNow();
    if (x.name === "nextDue") markDue(x as HTMLInputElement);
    if (x.name === "redo") R.querySelector<HTMLElement>(".wl-redo")!.hidden = !(x as HTMLInputElement).checked;
    else if (x.name === "caseId") {
      (R.querySelector("[name=caseTitle]") as HTMLInputElement).hidden = x.value !== "__new";
      const box = R.querySelector<HTMLElement>("#wl-ctodo");
      if (box) { let any = false; box.querySelectorAll<HTMLElement>("[data-tcase]").forEach((l) => { const on = l.dataset.tcase === x.value; l.hidden = !on; any ||= on; if (!on) l.querySelector("input")!.checked = false; }); box.hidden = !any; }
    }
    else if (x.name === "ek") {
      const row = x.closest<HTMLElement>(".wl-evrow")!, mail = x.value === "메일";
      row.querySelector<HTMLElement>(".wl-mail")!.hidden = !mail; row.querySelector<HTMLInputElement>("[name=el]")!.hidden = mail;
      row.querySelector<HTMLInputElement>("[name=eu]")!.placeholder = mail ? "메일 주소(선택, 본인 확인용·인쇄 안 함)" : "링크, 전표 번호(2026-11-03-12), 또는 글(예: 유선 지시)";
    }
    else if (x.dataset.lostto !== undefined && x.value) { await commit(moveResult(wl, x.dataset.lostto, x.value, now), "지운 일지의 결과를 옮겼습니다."); }
    else if (x.dataset.joincase !== undefined && x.value) { await commit(joinCase(wl, x.dataset.joincase, x.value, now), "사안에 이었습니다."); }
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
    else if (x.dataset.chk) { const id = x.dataset.chk; await commit({ ...wl, cases: wl.cases.map((c) => (c.id === id ? { ...c, checkId: x.value || undefined, updatedAt: now } : c)) }); }
    else if (x.id === "wl-wday") { wDay = x.value ? (x.value > today() ? today() : x.value) : null; render(); }
    else if (x.id === "wl-fday") { if (x.value) { fDay = x.value > today() ? today() : x.value; render(); } }
    else if (x.id === "wl-rver") { rId = x.value; render(); }
    else if (x.id === "wl-rper") { rDate = x.value; rId = null; rEdit = false; prevKeys = undefined; render(); }
    else if (x.dataset.pick !== undefined) {
      const r = curReport()!, order = yearWorks(wl, r.start, r.end, r.picks).on.map((w) => w.key).filter((k) => k !== x.dataset.pick);
      if ((x as HTMLInputElement).checked) order.push(x.dataset.pick!);
      const { report } = regenerate({ ...r, picks: order }, wl, now); setReport(report); await commit(wl);
    } else if (x.matches("[data-hide]") || x.matches(".wl-lines textarea")) {
      const li = x.closest<HTMLElement>("li[data-key]")!, r = curReport()!;
      const text = li.querySelector("textarea")!.value, hide = li.querySelector<HTMLInputElement>("[data-hide]")!.checked;
      setReport(editLine(r, li.dataset.key!, text, now, hide)); await commit(wl);
    }
  });
  on("input", (ev, R) => {
    const x = ev.target as HTMLInputElement;
    if (x.name === "text" && x.form?.id === "wl-form") { const h = R.querySelector("#wl-area-why"); if (h && !(x.form.querySelector("[name=area]") as HTMLInputElement).value) h.textContent = areaHint(x.value, (x.form.querySelector("[name=caseId]") as HTMLSelectElement).value || null); }
    else if (x.id === "wl-case-filter") { caseQ = x.value.trim(); const pos = x.selectionStart; render(); const y = el.querySelector<HTMLInputElement>("#wl-case-filter")!; y.focus(); y.setSelectionRange(pos, pos); }
    else if (x.id === "wl-proj-q") ppOpen(R, true);
    else if (x.id === "wl-case-q") {
      const q = x.value.trim(), sel = R.querySelector<HTMLSelectElement>("[name=caseId]")!;
      for (const o of Array.from(sel.options)) o.hidden = !!q && !!o.value && o.value !== "__new" && !o.text.includes(q);
      const first = Array.from(sel.options).find((o) => !o.hidden && o.value && o.value !== "__new");
      if (q && first) sel.value = first.value;
    }
  });
  // ───────── 관련 프로젝트 고르기(projpick.ts) ─────────
  // 치면 저장 값은 비우고 목록만 다시 그린다. 눌러(또는 ↑↓·Enter) 고를 때만 저장 값이 생긴다.
  const ppAll = (): PickProject[] => opts.projects?.() ?? [];
  function projectFields(R: HTMLElement) {
    const q = R.querySelector<HTMLInputElement>("#wl-proj-q"), list = R.querySelector<HTMLElement>("#wl-pp-list"), val = R.querySelector<HTMLInputElement>("#wl-form [name=project]");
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
  function ppMark(R: HTMLElement) { const v = R.querySelector<HTMLInputElement>("#wl-form [name=project]")?.value ?? ""; R.querySelectorAll<HTMLElement>(".wl-pp-recent [data-pp]").forEach((c) => c.setAttribute("aria-pressed", String(c.dataset.pp === v))); }
  function ppPick(R: HTMLElement, id: string) {
    const q = R.querySelector<HTMLInputElement>("#wl-proj-q")!, val = R.querySelector<HTMLInputElement>("#wl-form [name=project]")!;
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
      const val = R.querySelector<HTMLInputElement>("#wl-form [name=project]")!;
      if (list.hidden) { if (q.value.trim() && !val.value) { k.preventDefault(); ppOpen(R, false); } return; }   // 고르지 않은 글자로 저장되지 않게 목록을 다시 연다
      k.preventDefault(); const li = cur >= 0 ? items[cur] : items.length === 1 ? items[0] : null; if (li) ppPick(R, li.dataset.pp!);
    } else if (k.key === "Escape") {
      // 열려 있으면 목록만 닫는다. 닫혀 있으면 검색 칸 기본 동작(글자 지우기)으로 고른 값이 지워지지 않게 막고 창 닫기에 맡긴다.
      if (!list.hidden) { k.preventDefault(); k.stopPropagation(); ppClose(R); } else k.preventDefault();
    }
  });
  // Ctrl+Enter로 저장(시안)
  on("keydown", (ev) => { const k = ev as KeyboardEvent, f = (k.target as HTMLElement).closest?.("form"); if (k.key === "Enter" && (k.ctrlKey || k.metaKey) && f?.id === "wl-form") { k.preventDefault(); (f as HTMLFormElement).requestSubmit(); } });
  on("submit", async (ev, R) => {
    const f = ev.target as HTMLFormElement;
    if (f.id === "wl-form") {
      ev.preventDefault();
      const more = ((ev as SubmitEvent).submitter as HTMLButtonElement | null)?.name === "more";
      const r = readForm(f);
      if ("errors" in r) { f.querySelector("#wl-err")!.textContent = r.errors.join(" ");
        // 빠진 칸으로 바로 데려간다(사용자 2026-12-02 「효과를 안 적으니 저장이 안 된다」 — 실제로 막힌 칸은 결과·확인해 준 사람).
        // 막힌 칸이 든 탭을 열고 그 칸에 초점(적기 창 3탭). 오류 글 → 칸 이름은 MISS_FIELD 한 곳. 못 가리면 지금 탭 그대로.
        const miss = r.errors.map(missField).find(Boolean);
        const fld = miss ? f.querySelector<HTMLInputElement>(`[name=${miss}]`) : null;
        if (fld) { stabReveal(fld); if (fld.closest("details.wl-more")) (fld.closest("details.wl-more") as HTMLDetailsElement).open = true; fld.focus(); }
        return; }
      const tid = String(new FormData(f).get("todoId") ?? "");
      const save = async (entry: Entry) => {
        const was = editing, wasFin = finishing && !!was;
        editing = null; finishing = false; prefill = more ? { date: entry.date } : {};   // 「하나 더」는 같은 날짜로(제안서 2차 6-2 2번)
        const u = units({ ...wl, entries: [...wl.entries.filter((e) => e.id !== entry.id), entry] }).find((x) => x.entries.some((e) => e.id === entry.id));
        const conf = u ? confirmedWith(wl, u) : [];
        const warn = conf.length ? ` 이 성과는 확정한 ${conf.map((c) => `${KIND_LABEL[c.kind]} ${periodLabel(c.kind, c.start, c.end)}`).join(", ")} 보고에 실려 있어 다른 기간에서 다시 세지 않습니다.` : "";
        // 직접 고른 분야가 사이트 판단과 다르면 이 표현을 기억한다(다음에 같은 표현이면 그 분야).
        const g = r.picked && !entry.caseId ? guessArea(entry, wl) : null;
        let next: Worklog = { ...wl, cases: r.newCase ? [...wl.cases, r.newCase] : wl.cases, entries: was ? wl.entries.map((e) => (e.id === was ? entry : e)) : [...wl.entries, entry] };
        if (r.picked && g && g.area !== r.picked) next = learnArea(next, entry.text, r.picked, isoNow());
        let bound = 0;
        if (!was && tid) { next = completeTodoWith(next, tid, entry.id, { date: today(), now: isoNow(), ...(r.part ? { carried: true } : {}) }); bound++; }
        if (!was) for (const tid of new FormData(f).getAll("doneTodo").map(String)) { const t0 = next.todos.find((x) => x.id === tid); if (t0?.caseId === entry.caseId) { next = completeTodoWith(next, tid, entry.id, { date: entry.date, now: isoNow() }); bound++; } }
        const aw = entry.areaCheck ? " 분야를 못 정해 「분야 확인 필요」로 두었습니다. 최근 일지에서 추천 분야를 누르세요." : entry.areaWhy ? ` 분야: ${entry.area}(${entry.areaWhy}).` : "";
        await commit(next, (wasFin ? "완료 처리했습니다." : was ? "고쳤습니다." : (r.part && tid ? `기록했습니다. 남은 일 「${nextsOf(entry.detail).map((x) => x.what).join("」「")}」을 할 일에 올리고 이 일과 이었습니다.` : `기록했습니다${entry.caseId ? "(사안에 이어짐)" : ""}.${bound ? ` 할 일 ${cnt(bound)}건도 이 일지로 완료했습니다.` : ""}`)) + aw + warn);
        if (R === dr) { if (more) { drNote = note; renderDrawer(); } else { closeDrawer(); opts.drawer!.saved(note); } }
        else if (more) setTimeout(() => el.querySelector<HTMLInputElement>("#wl-form [name=text]")?.focus(), 0);
      };
      // 구분이 정기인데 결과·성과 유형을 적으면 이슈·개선으로 바꿀지 묻는다(자동으로 바꾸지 않음, 검토 결정 라-4).
      if (askKindChange(wl, r.entry, tid)) {
        dialog(`<h2>구분을 바꿀까요?</h2><p class="meta">구분이 「정기」면 결과·성과 유형을 적어도 성과로 세지 않습니다(운영 실적으로만 계산합니다).</p>
<div class="ed-btns"><button value="ok" name="k" class="tool-btn primary" data-k="이슈">요청·이슈 대응으로 저장</button><button value="ok" class="tool-btn" data-k="개선">개선으로 저장</button><button value="ok" class="tool-btn" data-k="정기">정기 그대로 저장</button><button value="cancel" class="tool-btn">돌아가기</button></div>`, (_f, btn) => {
          const k = (btn?.dataset.k ?? "정기") as WorkKind;
          save({ ...r.entry, kind: k });
        }, R);
        return;
      }
      await save(r.entry);
    } else if (f.id === "wl-routine-form") {
      ev.preventDefault();
      const fd = new FormData(f), title = String(fd.get("title") ?? "").trim(), every = fd.get("every") as Routine["every"], day = Number(fd.get("day"));
      if (!title) return;
      if (every === "week" && day > 7) { note = "매주는 월~일요일 중에서 선택하세요."; render(); return; }
      const month = Number(fd.get("month")) || 1;
      if (every === "quarter" && month > 3) { note = "분기는 첫째~셋째 달 중에서 선택하세요(예: 부가세 = 첫째 달 25일)."; render(); return; }
      const now = isoNow(), source = String(fd.get("source") ?? "").trim(), turnDays = Math.max(0, Math.min(31, Math.round(Number(fd.get("turnDays")) || 0)));
      const ra = (String(fd.get("area") ?? "") || guessArea({ text: title }, wl).area || "기타") as Area;
      await commit({ ...wl, routines: [...(wl.routines ?? []), { id: newId("rt", new Date()), title, area: ra, every, day, ...(every === "quarter" || every === "year" ? { month } : {}), ...(source ? { source, turnDays } : {}), ...(fd.get("ledgerCard") ? { ledger: "card" as const } : {}), createdAt: now, updatedAt: now }] }, "반복 업무를 더했습니다. 이번 할 날이 할 일에 올라왔습니다.");
    } else if (f.id === "wl-close-form") {
      ev.preventDefault();
      const v = String(new FormData(f).get("closeDays") ?? "").trim(), m = periodOf("month", rDate).start.slice(0, 7), now = isoNow();
      const months = { ...(wl.months ?? {}) };
      if (v === "") delete months[m]; else months[m] = { closeDays: Math.max(0, Math.round(Number(v))), updatedAt: now };
      await commit({ ...wl, months }, "월 결산 소요일을 저장했습니다.");
    } else if (f.id === "wl-todo-form") {
      ev.preventDefault();
      const fd = new FormData(f), title = String(fd.get("title") ?? "").trim(), due = String(fd.get("due") ?? ""), area = String(fd.get("area") ?? "");
      if (!title) return;
      const now = isoNow();
      // 분야를 고르지 않으면 완료할 때 사이트가 정한다.
      await commit({ ...wl, todos: [...wl.todos, { id: newId("t", new Date()), title, ...(due ? { due } : {}), ...(area ? { area: area as Area } : {}), kind: fd.get("kind") as WorkKind, createdAt: now, updatedAt: now }] }, "더했습니다.");
    }
  });
  window.addEventListener("hashchange", () => { if (location.hash.startsWith("#log")) { note = ""; if (part() === "write") closeDrawer(); render(); } });

  render();
  const ready = store.load().then(async (r) => {
    wl = r.wl; note = r.note; loaded = r.read;   // 서버에서 못 읽었으면 경영 살핌은 「못 읽음」으로(0건으로 보이지 않게)
    const next = syncRoutineTodos(syncNextTodos(wl, isoNow(), () => newId("t", new Date())), today(), isoNow(), () => newId("t", new Date()));
    if (next !== wl) await commit(next); else { render(); opts.onChange?.(); }
  });
  return {
    store, ready, openDrawer: () => openDrawer(), closeDrawer,
    todos: () => { const t = today(), L = todoList(wl, t); return { open: L.shown, doneToday: L.done.filter((x) => x.doneOn === t).length }; },
    current: () => (loaded ? wl : null),
    madeTransfer: (pd) => madeTransfer(wl, pd),
    partTodo: (id) => partDialog(id), continueFrom: (id, idx) => { void continueFrom(id, idx); }, lateNexts: () => lateNexts(wl, today()),
    finishTodo(id) { const td = wl.todos.find((x) => x.id === id && !x.doneOn); if (td) openDrawer({ todoId: td.id, text: td.title, caseId: td.caseId ?? null, ...(td.kind ? { kind: td.kind } : {}), ...(td.area ? { area: td.area } : {}) }); },
    todayCount: () => wl.entries.filter((e) => !e.deleted && e.date === today()).length,
    setData(f: FactsOf | null) { facts = f; setFacts(f); if (location.hash.startsWith("#log")) render(); },
    async update(f) { await ready; const next = f(wl); if (next !== wl) await commit(next); },
  };
}
