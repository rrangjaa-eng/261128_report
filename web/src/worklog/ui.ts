// 「업무일지」 메뉴: 기록 · 할 일 · 사안 · 업무 보고. 맨 위에 요약 숫자(서로 더하지 않음).
// 흐름(사용자 요청): 짧게 기록 → 같은 사안에 이어서 기록 → 기간 고르면 초안 → 고치기 → 확정(사본으로만 다시 고침).
import { esc } from "../report/format";
import type { Backend } from "../localstore";
import {
  AREAS, MONEY_IN, DECISION_OUTCOMES, EVIDENCE_KEYS, TRIGGERS, TRIGGER_NAME, IMPACTS, IMPACT_HINT, IMPACT_TITLE, KINDS, KIND_HINT, KIND_LABEL, WORK_KIND_NAME, WORK_KIND_SHORT, REDO_CAUSES, ROLES, emptyWorklog, entryKind, entryProblems, newId,
  type Area, type Case, type EvidenceKey, type MailNote, mailLabel, type Routine, type Todo, type Detail, type Entry, type Evidence, type Metric, type Qty, type Report, type ReportKind, type WorkKind, type Worklog,
} from "./model";
import { aggregate, ceoInvolved, confirmedText, confirmedWith, md, needsResultBy, pendingDecision, periodLabel, periodOf, addDays, stateAt, units, latestNext, type Unit } from "./aggregate";
import { doneBy, nestByThread, nextOf, rootOfThread, threadKeys, threads, type Thread } from "./thread";
import { fixEntryEvidence, isLink, joinCase, moveResult, tidyList } from "./tidy";
import { confirm, copyReport, editLine, isStale, lines, lint, newReport, orphanEdits, regenerate } from "./draft";
import { buildHtml, deadlineTable, reportHtml } from "./paper";
import { bindCandidates, completeTodoWith, dupOf, liveParts, mergeDone, partTodo, reopenGuard, reopenTodo, syncNextTodos, todoList } from "./todos";
import { candidates, checkSpan, entryFromEvent } from "./events";
import { makeWorklogStore, type WorklogStore } from "./store";
import { flowHtml } from "./flow";
import { checkVoucher, getLedger, voucherKey } from "./ledger";
import { advanceRoutine, leadText, routineLabel, todoLead, syncRoutineTodos, wrapUp, writtenLater } from "./measures";
import { setFacts, type FactsOf } from "./draft";
import { guessArea, learnArea, suggestAreas, type AreaGuess } from "./area";

type Part = "write" | "todo" | "case" | "flow" | "report";
const PARTS: [Part, string][] = [["write", "기록"], ["todo", "할 일"], ["case", "사안"], ["flow", "하루 흐름"], ["report", "업무 보고"]];
const opt = (v: string, label = v, sel = false) => `<option value="${esc(v)}"${sel ? " selected" : ""}>${esc(label)}</option>`;
const nf = (v: number) => v.toLocaleString("ko-KR");
/** 기한 칩: 내일 · 이번 주(금요일, 지났으면 오늘) · 다음 주(금요일). */
export function dueOf(k: string, t: string): string {
  const d = new Date(t + "T00:00:00Z"), dow = d.getUTCDay() || 7;   // 1=월 … 7=일
  const add = (n: number) => new Date(d.getTime() + n * 86400000).toISOString().slice(0, 10);
  return k === "1" ? add(1) : k === "week" ? (dow <= 5 ? add(5 - dow) : t) : add(12 - dow);
}
const isoNow = () => new Date().toISOString();
const todayIso = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date());

export interface WorklogPage { setData(f: FactsOf | null): void; store: WorklogStore; ready: Promise<void>; update(f: (wl: Worklog) => Worklog): Promise<void>; homeAlert(): string;
  /** 어느 화면에서든 일지 적기(서랍). 업무일지 기록 화면이면 그 칸으로 간다. */
  openDrawer(): void; closeDrawer(): void; todayCount(): number;
  /** 오늘 할 일 화면에 올릴 할 일(안 끝난 것)과 오늘 끝낸 수. */
  todos(): { open: Todo[]; doneToday: number };
  /** 할 일 끝내기: 서랍에 그 일을 채워 연다(저장하면 일지 하나 + 할 일 완료). */
  finishTodo(id: string): void;
  /** 그 지급일의 대량이체 파일을 이미 만들었는지(사이트 기록). */
  madeTransfer(payDate: string): boolean }
/** 일지 적기 서랍(사이트 틀, 2026-12-01). */
export interface LogDrawer { body: HTMLElement; show(on: boolean): void; saved(msg: string): void }

/** 관련 프로젝트 고르기 칸의 선택지. 비워 둘 수 있게 맨 앞은 「고르지 않음」. */
function projOptsHtml(ps: { id: string; name: string }[], cur?: string | null): string {
  const o = (v: string, t: string, on = false) => `<option value="${esc(v)}"${on ? " selected" : ""}>${esc(t)}</option>`;
  return o("", "고르지 않음") + ps.map((p) => o(p.id, p.name ? `${p.id} ${p.name}` : p.id, p.id === cur)).join("");
}

export function mountWorklog(el: HTMLElement, backend: Backend, opts: { today?: () => string; fetchFn?: typeof fetch; onChange?: () => void; drawer?: LogDrawer; projects?: () => { id: string; name: string }[] } = {}): WorklogPage {
  const today = opts.today ?? todayIso;
  const store = makeWorklogStore(backend, opts.fetchFn);
  let wl: Worklog = emptyWorklog();
  let note = "";
  let editing: string | null = null;           // 고치는 일지 id
  // todoId = 할 일을 끝내며 쓰는 기록(저장하면 그 할 일이 이 일지로 완료, 일지는 하나만).
  let prefill: Partial<Entry> & { detailOpen?: boolean; todoId?: string } = {};
  // 기록 화면 목록: null = 최근 30건, 날짜 = 그날 일지만(사용자 2026-11-30 「전날이나 지정한 날짜의 업무일지는?」).
  let wDay: string | null = null;
  let fDay = today(), rKind: ReportKind = "week", rDate = today(), rId: string | null = null, rEdit = false, prevKeys: Set<string> | undefined;
  let caseQ = "";
  let facts: FactsOf | null = null;
  const dr = opts.drawer?.body ?? null;
  let drOpen = false, drNote = "";

  const part = (): Part => { const s = location.hash.slice(1).split("/")[1] ?? ""; return (PARTS.map((p) => p[0]) as string[]).includes(s) ? (s as Part) : "write"; };
  const cases = () => wl.cases.filter((c) => !c.deleted);
  const caseOf = (id: string | null | undefined) => (id ? wl.cases.find((c) => c.id === id) ?? null : null);

  async function commit(next: Worklog, msg?: string) {
    next = syncRoutineTodos(syncNextTodos(next, isoNow(), () => newId("t", new Date())), today(), isoNow(), () => newId("t", new Date()));
    wl = next; render();
    const r = await store.save(next);
    wl = r.wl; note = msg && r.note === "저장했습니다." ? msg : r.note;
    render(); opts.onChange?.();
  }

  // ───────── 요약 ─────────
  function figs() {
    const t = today(), w = periodOf("week", t), m = periodOf("month", t);
    const weekN = aggregate(wl, "week", w.start, w.end).entries.length;
    const monthA = aggregate(wl, "month", m.start, m.end).achievements.length;
    const over = todoList(wl, t).overdue.length;
    return `<dl class="figs wl-figs">
<div class="fig"><dt>이번 주 기록<small>${md(w.start)}~${md(w.end)}</small></dt><dd>${nf(weekN)}건</dd></div>
<div class="fig"><dt>이번 달 주요 성과<small>결과까지 확인된 요청·이슈·개선</small></dt><dd>${nf(monthA)}건</dd></div>
<div class="fig${over ? " is-warn" : ""}"><dt>기한 지난 할 일<small>${over ? "할 일에서 확인" : "없음"}</small></dt><dd>${nf(over)}건</dd></div>
</dl>`;
  }

  // ───────── 기록 ─────────
  const qtyRow = (q?: Qty) => `<div class="wl-line"><input name="qi" list="wl-qitems" placeholder="항목(예: 전표)" value="${esc(q?.item ?? "")}" aria-label="처리 항목"><input name="qa" type="number" min="0" step="any" inputmode="decimal" placeholder="수량" value="${q ? q.amount : ""}" aria-label="수량"><input name="qu" list="wl-qunits" placeholder="단위(건)" value="${esc(q?.unit ?? "")}" aria-label="단위"></div>`;
  // 근거 한 칸(사용자 2026-12-01 「메일 링크 첨부가 안 됨」): 종류를 고르지 않으면 넣은 값으로 정한다(주소 → 링크, 날짜-번호 → 전표, 그 밖 → 글).
  // 메일은 대표가 열 수 없으니 날짜·상대·제목·요지를 적는다(보고서 붙임 「근거 메일」). 메일 주소는 본인 확인용(선택).
  const evRow = (x?: Evidence) => { const k = x?.mail ? "메일" : x?.key?.kind ?? "", m: Partial<MailNote> = x?.mail ?? {};
    return `<div class="wl-evrow"><div class="wl-line wl-ev"><select name="ek" aria-label="근거 종류">${opt("", "자동(링크·번호·글)", !k)}${opt("메일", "메일 요지", k === "메일")}${EVIDENCE_KEYS.map((v) => opt(v, `${v} 번호`, k === v)).join("")}</select><input name="eu" placeholder="${k === "메일" ? "메일 주소(선택, 본인 확인용·인쇄 안 함)" : "링크, 전표 번호(2026-11-03-12), 또는 글(예: 유선 지시)"}" value="${esc(x?.key?.id ?? x?.url ?? (x && !x.url && !x.key && !x.mail ? x.label : ""))}" aria-label="링크·번호·글"><input name="el" placeholder="이름(선택)" value="${esc(x?.url || x?.key ? (x.mail ? "" : x.label) : "")}" aria-label="근거 이름"${k === "메일" ? " hidden" : ""}></div>
<div class="wl-mail"${k === "메일" ? "" : " hidden"}><div class="wl-grid3"><label class="ed-field"><span>메일 날짜</span><input type="date" name="mdate" value="${esc(m.date ?? "")}"></label><label class="ed-field"><span>구분</span><select name="mdir">${opt("받음", "받은 메일", m.dir !== "보냄")}${opt("보냄", "보낸 메일", m.dir === "보냄")}</select></label><label class="ed-field"><span>상대</span><input name="mwho" value="${esc(m.who ?? "")}" placeholder="예: 기획2팀 담당자"></label></div>
<label class="ed-field"><span>메일 제목</span><input name="msub" value="${esc(m.subject ?? "")}"></label><label class="ed-field"><span>요지(대표가 이 글만 봅니다)</span><textarea name="mgist" rows="2" placeholder="예: 12/4까지 퇴직연금 서류 회신하겠다고 함">${esc(m.gist ?? "")}</textarea></label></div></div>`; };
  const mRow = (x?: Metric) => `<div class="wl-line"><input name="mn" placeholder="지표(예: 마감 소요)" value="${esc(x?.name ?? "")}" aria-label="지표 이름"><input name="mb" type="number" step="any" placeholder="전" value="${x?.before ?? ""}" aria-label="전"><input name="ma" type="number" step="any" placeholder="후(또는 값)" value="${x?.after ?? x?.value ?? ""}" aria-label="후"><input name="mu" placeholder="단위(일)" value="${esc(x?.unit ?? "")}" aria-label="지표 단위"></div>`;

  /** 이어서·할 일 완료로 쓸 때 위에 보이는 그 일의 지난 경과(최근 4건)와 남은 할 일. */
  function stepsHtml(th: Thread | null, max = 4) {
    if (!th?.entries.length) return "";
    const es = th.entries.slice(-max), more = th.entries.length - es.length;
    return `<ol class="wl-steps">${more ? `<li class="meta">앞의 ${more}건 생략</li>` : ""}${es.map((e) => { const d = e.detail ?? {}, fin = doneBy(wl, e.id); return `<li><span class="wl-date">${md(e.date)}</span> ${esc(e.text)}${fin.length ? ` <span class="wl-tag">할 일 완료</span>` : ""}${d.result?.trim() ? `<span class="meta wl-sub">결과: ${esc(d.result.trim())} (${esc(confirmedText(d))})</span>` : ""}${d.next?.what?.trim() ? `<span class="meta wl-sub">다음 할 일: ${esc(d.next.what.trim())}${d.next.due ? ` · ${md(d.next.due)}까지` : ""}</span>` : ""}</li>`; }).join("")}</ol>`;
  }
  const threadFor = (caseId: string | null | undefined, todo?: Todo): Thread | null => {
    const ts = threads(wl);
    if (caseId) return ts.find((x) => x.key === `c:${caseId}`) ?? null;
    const k = todo?.fromEntry ? threadKeys(wl).get(todo.fromEntry) : undefined;
    return k ? ts.find((x) => x.key === k) ?? null : null;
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
    const ctx = todo ? `<div class="wl-ctx"><p class="wl-ctx-h"><span class="wl-tag">할 일 끝내기</span> <strong>${esc(todo.title)}</strong>${todo.due ? ` <span class="meta">${md(todo.due)}까지</span>` : ""}</p>${stepsHtml(th)}
<p class="meta">한 일과 결과를 적고 저장하면 이 할 일이 완료되고 일지는 이것 하나만 남습니다.</p>${binds.length ? `<p class="meta">이미 적어 둔 일지가 이 일이면: ${binds.map((x) => `<button type="button" class="link-btn" data-bindto="${todo.id}|${x.id}">${md(x.date)} ${esc(x.text)}(으)로 완료</button>`).join(" ")}</p>` : ""}</div>`
      : cont ? `<div class="wl-ctx"><p class="wl-ctx-h"><span class="wl-tag">이어서</span> <strong>${esc(cont.title)}</strong></p>${stepsHtml(th)}</div>` : "";
    const caseBox = todo ? `<input type="hidden" name="caseId" value="${esc(todo.caseId ?? "")}">` : `<div class="ed-field"><span class="lab">어느 건인지 <small>여러 날 이어지는 일이면 고르기</small></span>
 <div class="wl-grid"><input type="search" id="wl-case-q" placeholder="사안 찾기" aria-label="사안 찾기">
 <select name="caseId" aria-label="사안">${opt("", "사안 없음")}${open.map((c) => opt(c.id, `${c.title} (${WORK_KIND_SHORT[c.kind ?? "이슈"]})`, c.id === e.caseId)).join("")}${opt("__new", "+ 새 사안 만들기")}</select></div>
 <input name="caseTitle" placeholder="새 사안 제목(비우면 한 일)" hidden aria-label="새 사안 제목"></div>`;
    // 입력 순서 = 일한 순서(사용자 2026-12-01 「순서대로 입력하지 못해 헷갈림」): 한 일 → 이 기록으로 끝낸 할 일 → 다음 할 일 → 결과 확인.
    // 할 일 끝내기에서는 결과가 그 완료의 내용이라 결과 확인을 먼저 둔다.
    const dueChips = [["1", "내일"], ["week", "이번 주"], ["next", "다음 주"]].map(([k, l]) => `<button type="button" class="chip" data-duechip="${k}" aria-pressed="false">${l}</button>`).join("");
    const nextBox = (n: number) => `<fieldset class="wl-sec wl-step"><legend>${n}. 다음 할 일 <small>있으면</small></legend>
 <label class="ed-field"><span>다음에 할 일</span><input name="nextWhat" value="${esc(d.next?.what ?? "")}" placeholder="예: 증빙 수령 확인 · 적으면 할 일에 올라가고, 끝낼 때 이 일과 이어집니다"></label>
 <div class="wl-grid"><div class="ed-field"><span class="lab">기한</span><div class="wl-chips wl-due" role="group" aria-label="기한">${dueChips}<input type="date" name="nextDue" value="${esc(d.next?.due ?? "")}" aria-label="날짜로 고르기"></div></div>
 <label class="ed-field"><span>담당·기다리는 곳</span><input name="nextWho" list="wl-who" value="${esc(d.next?.who ?? "")}" placeholder="나"><datalist id="wl-who">${["나", "담당자 회신", "거래처 회신", "대표 결재", "세무사"].map((v) => opt(v)).join("")}</datalist></label></div></fieldset>`;
    // 요청·안내처럼 보내면 끝나는 일은 결과를 그 자리에서 적을 수 없다(사용자 2026-12-01). 새로 적을 때는 접어 두고, 결과는 다음 할 일을 「끝내기」로 적는다.
    const resOpen = !!(todo || d.result || d.resultBy || d.resultDate || d.impact || d.evidence?.length);
    const resBox = (n: number) => `<details class="wl-sec wl-step wl-res"${resOpen ? " open" : ""}${todo ? " data-must" : ""}><summary>${n}. 결과 확인&nbsp; <small>${todo ? "필수" : "지금 몰라도 됩니다 · 나중에 「끝내기」로"}</small></summary>
 <div class="wl-grid3"><label class="ed-field"><span>결과${todo ? ": 무엇이 됐는지" : ""}</span><input name="result" value="${esc(d.result ?? "")}" placeholder="예: 기획2팀 재상신 확인"></label>
 <label class="ed-field"><span>확인해 준 사람${ceo && !todo ? " (대표께 알린·지시받은 일)" : ""}</span><input name="resultBy" list="wl-rby" value="${esc(d.resultBy ?? (ceo ? "대표이사" : ""))}" placeholder="예: 대표이사, 기획2팀, 본인"><datalist id="wl-rby">${[...new Set(["대표이사", "본인", ...wl.entries.map((x) => x.detail?.resultBy?.trim()).filter((x): x is string => !!x)])].map((v) => opt(v)).join("")}</datalist></label>
 <label class="ed-field"><span>확인한 날(비우면 날짜)</span><input type="date" name="resultDate" max="${today()}" value="${esc(d.resultDate ?? "")}"></label></div>
 <div class="ed-field"><span class="lab">효과(결과를 적을 때 하나)</span><div class="wl-grid">
  <select name="impType" aria-label="효과">${opt("", "고르지 않음")}${IMPACTS.map((x) => opt(x, IMPACT_TITLE[x], x === d.impact?.type)).join("")}</select>
  <select name="impSt" aria-label="금액 상태"${d.impact && MONEY_IN.includes(d.impact.type) ? "" : " hidden"}>${opt("", "금액 상태")}${opt("결정", "결정(아직 안 들어옴·신고 전 예상)", d.impact?.status === "결정")}${opt("확정", "확정(입금 전표·신고서 있음)", d.impact?.status === "확정")}</select>
  <input name="impAmt" type="number" min="0" step="1" inputmode="numeric" placeholder="금액(원, 원자료 값)" value="${d.impact?.amount ?? ""}" aria-label="금액">
  <input name="impBasis" placeholder="금액의 원자료(예: 이체 파일 12/5)" value="${esc(d.impact?.basis ?? "")}" aria-label="금액 근거"></div>
  <p class="meta" id="wl-imp-hint">${d.impact ? esc(IMPACT_HINT[d.impact.type]) : "보고서는 이 묶음으로 제목을 답니다. 금액은 절감·수익으로 바꾸지 않고 원자료 값 그대로."}</p></div>
 <div class="ed-field"><span class="lab">근거·증빙 링크</span><div id="wl-ev">${(d.evidence?.length ? d.evidence : [undefined]).map(evRow).join("")}</div><button type="button" class="link-btn" data-add="ev">+ 근거 더하기</button></div></details>`;
    // 사이트 틀 2(사용자 승인 시안 2026-12-01): 1. 한 일 → 2. 다음 할 일 → 3. 결과 확인(접힘). 관련 프로젝트는 1의 맨 아래 (선택).
    const issueOn = kind !== "정기";
    const projs = opts.projects?.() ?? [];
    const projOpts = [...(e.project && !projs.some((p) => p.id === e.project) ? [{ id: e.project, name: "" }] : []), ...projs];
    const one = `<fieldset class="wl-sec"><legend>1. 한 일</legend>
<div class="wl-grid wl-head">
 <div class="ed-field"><span class="lab">업무 구분</span><div class="wl-chips" role="group" aria-label="업무 구분">${KINDS.map((k) => `<button type="button" class="chip" data-kind="${k}" aria-pressed="${k === kind}">${WORK_KIND_NAME[k]}</button>`).join("")}</div>
 <input type="hidden" name="kind" value="${kind}"></div>
 <label class="ed-field wl-date"><span>날짜</span><input type="date" name="date" required value="${esc(e.date ?? today())}"></label>
</div>
<p class="meta" id="wl-kind-hint">${esc(KIND_HINT[kind])}${kind === "정기" ? "" : " · 결과까지 확인되면 성과로 셉니다."}</p>
<div class="ed-field"><span class="lab">계기 <small>(선택)</small></span><div class="wl-chips" role="group" aria-label="계기">${TRIGGERS.map((x) => `<button type="button" class="chip" data-trig="${esc(x)}" aria-pressed="${x === d.trigger}">${esc(TRIGGER_NAME[x])}</button>`).join("")}</div>
 <input type="hidden" name="trigger" value="${esc(d.trigger ?? "")}"></div>
<div class="ed-field"><span class="lab">업무 분야</span><div class="wl-chips" role="group" aria-label="업무 분야"><button type="button" class="chip" data-areachip="" aria-pressed="${!areaSel}">자동</button>${AREAS.map((a) => `<button type="button" class="chip" data-areachip="${esc(a)}" aria-pressed="${a === areaSel}">${esc(a)}</button>`).join("")}</div>
 <input type="hidden" name="area" value="${esc(areaSel)}"><span class="meta" id="wl-area-why">${esc(areaSel ? "직접 고름" : areaHint(e.text ?? "", e.caseId ?? null))}</span></div>
<label class="ed-field"><span>무엇을 했나</span><input name="text" required value="${esc(e.text ?? "")}" placeholder="예: 인트라넷 출금건 정리"></label>
<div class="wl-issue"${issueOn ? "" : " hidden"}>
 <div class="wl-grid"><label class="ed-field"><span>내 역할</span><select name="role">${opt("", "고르지 않음")}${ROLES.map((r) => opt(r, r, r === d.role)).join("")}</select></label></div>
 ${caseBox}
</div>
<label class="ed-field"><span>처리 내용</span><textarea name="action" rows="3" placeholder="무엇이 문제였고 어떻게 했는지. 대표 보고에 이 글이 그대로 나갑니다.">${esc(d.action ?? "")}</textarea></label>
<div class="ed-field wl-opt"><span class="lab">관련 프로젝트 <small>(선택) 비워 두어도 됩니다</small></span>
 <div class="wl-grid"><input type="search" id="wl-proj-q" placeholder="번호·이름으로 찾기" aria-label="프로젝트 찾기"><select name="project" aria-label="관련 프로젝트">${projOptsHtml(projOpts, e.project)}</select></div></div>
${editing || todo ? "" : caseTodos(e.caseId ?? null)}
</fieldset>`;
    return `<form class="wl-form" id="wl-form" novalidate data-ceocases="${esc(wl.cases.filter((c) => ceoInvolved(wl, { caseId: c.id })).map((c) => c.id).join(" "))}">
<h2>${editing ? "일지 고치기" : todo ? "할 일 끝내기" : cont ? "이어서 기록" : "오늘 한 일 기록"}</h2>
${ctx}${todo ? `<input type="hidden" name="todoId" value="${esc(todo.id)}">` : ""}
${one}
${todo ? resBox(2) + nextBox(3) : nextBox(2) + resBox(3)}
<datalist id="wl-qitems">${[...new Set(wl.entries.filter((x) => !x.deleted).flatMap((x) => x.qty.map((q) => q.item.trim())))].map((v) => opt(v)).join("")}</datalist>
<datalist id="wl-qunits">${[...new Set(["건", ...wl.entries.flatMap((x) => x.qty.map((q) => q.unit.trim()))])].map((v) => opt(v)).join("")}</datalist>
<details class="wl-more"${detailOpen ? " open" : ""}><summary>더 적기(선택): 처리량 · 대상과 범위 · 발견한 문제 · 대표께 알린 날 · 수치 · 결정 · 재작업</summary>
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
<p class="tool-msg wl-err" id="wl-err" role="alert"></p>
<div class="ed-btns wl-btns"><span class="meta">Ctrl+Enter로 저장</span><span class="wl-sp"></span>${editing || Object.keys(prefill).length ? `<button type="button" class="tool-btn" data-act="new">취소</button>` : ""}${editing || todo ? "" : `<button type="submit" name="more" value="1" class="tool-btn">저장하고 하나 더</button>`}<button type="submit" class="tool-btn primary">${todo ? "저장하고 할 일 완료" : "저장"}</button></div>
</form>`;
  }

  function readForm(f: HTMLFormElement): { entry: Entry; newCase: Case | null; picked: Area | null } | { errors: string[] } {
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
        return m.who || m.subject || m.gist || v ? { label: mailLabel(m), url: v && isLink(v) ? (/^https?:|^#/i.test(v) ? v : `https://${v}`) : "", mail: m } : null;
      }
      if (k) return { label: label || `${k} ${v}`, url: "", key: { kind: k, id: v, ...(k === "전표" ? seenOf(v) : {}) } };
      // 자동: 주소 → 링크, 날짜-번호 → 전표, 그 밖의 글(예: 유선 지시) → 이름 칸.
      if (!v) return label ? { label, url: "" } : null;
      if (/^\d{4}-\d{2}-\d{2}-\d+$/.test(v)) return { label: label || `전표 ${v}`, url: "", key: { kind: "전표", id: v, ...seenOf(v) } };
      if (isLink(v)) return { label: label || "링크", url: /^https?:|^#/i.test(v) ? v : `https://${v}` };
      return { label: label ? `${label}: ${v}` : v, url: "" };
    }).filter((x): x is Evidence => !!x);
    const mn = all("mn"), mb = all("mb"), ma = all("ma"), mu = all("mu");
    const metrics: Metric[] = mn.map((name, i) => ({ name, before: mb[i] ? Number(mb[i]) : null, after: ma[i] && mb[i] ? Number(ma[i]) : null, value: ma[i] && !mb[i] ? Number(ma[i]) : null, unit: mu[i] ?? "" })).filter((m) => m.name);
    const d: Detail = {};
    for (const k of ["scope", "problem", "action", "result", "resultDate", "decisionNeeded"] as const) if (s(k)) d[k] = s(k);
    if (s("role")) d.role = s("role") as Detail["role"];   // 요청·이슈 대응·개선일 때만 보이는 칸(아래에서 거름)
    if (metrics.length) d.metrics = metrics;
    if (evidence.length) d.evidence = evidence;
    if (s("nextWhat")) d.next = { what: s("nextWhat"), who: s("nextWho"), due: s("nextDue") };
    if (d.result && !d.resultDate && s("date") <= today()) d.resultDate = s("date");   // 결과 확인일을 비우면 그 날짜
    if (s("decBy") || s("decWhat") || s("decDate")) d.decision = { by: s("decBy"), what: s("decWhat"), outcome: s("decOut") as never, date: s("decDate") };
    const issueShown = !f.querySelector<HTMLElement>(".wl-issue")?.hidden;
    if (!issueShown) { delete d.role; }
    if (s("trigger")) d.trigger = s("trigger") as Detail["trigger"];
    if (s("toldOn")) d.toldOn = s("toldOn");
    if (s("askedOn")) d.askedOn = s("askedOn");
    if (s("result") && s("resultBy")) d.resultBy = s("resultBy");
    if (s("impType")) d.impact = { type: s("impType") as never, ...(s("impAmt") ? { amount: Number(s("impAmt")) } : {}), ...(s("impBasis") ? { basis: s("impBasis") } : {}), ...(s("impSt") && MONEY_IN.includes(s("impType") as never) ? { status: s("impSt") as "결정" | "확정" } : {}) };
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
      ...(old?.endedOn ? { endedOn: old.endedOn } : {}),
      ...(s("project") ? { project: s("project") } : {}),
      ...(Object.keys(d).length ? { detail: d } : {}), createdAt: old?.createdAt ?? now, updatedAt: now };
    const errors = entryProblems(entry, today());
    if (s("decBy") && !s("decWhat")) errors.push("받은 결정은 무엇을 결정했는지도 적으세요.");
    // 할 일을 끝낼 때는 무엇이 됐는지·누가 확인했는지를 꼭 적는다(사용자 2026-12-01 「완료되는 건들이 결과와 안 이어짐」).
    if (s("todoId") && !s("result")) errors.push("할 일을 끝내려면 결과(무엇이 됐는지)를 적으세요.");
    if (s("todoId") && s("result") && !s("resultBy")) errors.push("결과를 누가 확인했는지 「확인해 준 사람」에 적으세요(본인이 확인했으면 「본인」).");
    else if (needsResultBy(wl, entry)) errors.push("대표께 알렸거나 대표가 지시한 일입니다. 결과를 누구에게 확인받았는지 「확인해 준 사람」에 적으세요.");
    return errors.length ? { errors } : { entry, newCase, picked: s("area") ? (s("area") as Area) : null };
  }
  /** 이어서 기록할 때 그 사안의 남은 할 일: 체크하면 이 일지로 완료(할 일 완료가 일지를 또 만들지 않게, 사용자 2026-12-01). 사안을 바꾸면 그 사안 것만 보인다. */
  function caseTodos(caseId: string | null) {
    const ts = wl.todos.filter((x) => !x.deleted && !x.doneOn && x.caseId);
    if (!ts.length) return "";
    return `<fieldset class="ed-field wl-bind" id="wl-ctodo"${ts.some((x) => x.caseId === caseId) ? "" : " hidden"}><legend>이 기록으로 끝낸 할 일(체크하면 할 일이 완료되고 일지는 이것 하나만 남습니다)</legend>${ts.map((x) => `<label class="ed-check" data-tcase="${x.caseId}"${x.caseId === caseId ? "" : " hidden"}><input type="checkbox" name="doneTodo" value="${x.id}"> ${esc(x.title)}${x.due ? ` (${md(x.due)}까지)` : ""}</label>`).join("")}</fieldset>`;
  }
  /** 분야 칸 아래 한 줄: 자동이면 무엇으로 정할지와 근거. */
  function areaHint(text: string, caseId: string | null): string {
    if (!text.trim() && !caseId) return "적은 내용·사안·근거 번호로 정합니다.";
    const g = guessArea({ text, caseId }, wl);
    return g.area ? `자동: ${g.area} — ${g.why}` : "자동으로 못 정함 → 저장 뒤 추천 분야를 눌러 고르세요.";
  }
  /** 분야 고치기(일지 하나): 직접 고른 것으로 바꾸고 표현을 기억한다. */
  function setArea(id: string, area: Area, now: string): Worklog {
    const e = wl.entries.find((x) => x.id === id)!;
    const next = { ...wl, entries: wl.entries.map((x) => (x.id === id ? (({ areaWhy: _w, areaCheck: _c, ...rest }) => ({ ...rest, area, updatedAt: now }))(x) : x)) };
    return learnArea(next, e.text, area, now);
  }

  function writePart() {
    const t = today(), cand = candidates(wl, t, 30);
    const live = wl.entries.filter((e) => !e.deleted).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.createdAt < b.createdAt ? 1 : -1));
    const recent = wDay ? live.filter((e) => e.date === wDay) : live.slice(0, 30);
    const nav = `<div class="wl-period"><button type="button" class="tool-btn" data-wmove="-1" aria-label="전날">‹</button><input type="date" id="wl-wday" value="${wDay ?? ""}" max="${t}" aria-label="날짜 고르기"><button type="button" class="tool-btn" data-wmove="1" aria-label="다음 날"${(wDay ?? t) >= t ? " disabled" : ""}>›</button>${wDay ? `<button type="button" class="link-btn" data-wmove="0">최근 30건</button>` : ""}</div>`;
    const us = new Map(units(wl).flatMap((u) => u.entries.map((e) => [e.id, u] as const)));
    const candHtml = cand.length ? `<section class="block wl-cand"><div class="block-head"><h2>사이트에서 한 일(누르면 일지가 됩니다)</h2><span class="count">${cand.length}건</span></div>
<ul class="wl-list">${cand.map((c) => `<li><span class="wl-date">${md(c.date)}</span><span class="wl-text">${esc(c.label)}</span><span class="wl-acts"><button type="button" class="tool-btn" data-ev="${esc(c.id)}">일지로</button><button type="button" class="link-btn" data-evx="${esc(c.id)}">안 씀</button></span></li>`).join("")}</ul></section>` : "";
    // 같은 줄기(사안·다음 할 일로 이어진 일지)는 원래 건 아래에 들여 보인다. 원래 건이 목록 밖이면 원래 건 머리줄을 먼저 단다(사용자 2026-12-01).
    const shown = new Set(recent.map((e) => e.id)), heads = new Set<string>();
    const evLinks = (e: Entry) => { const xs = e.detail?.evidence ?? []; return xs.length ? `<span class="meta wl-sub">근거: ${xs.map((x) => x.url ? `<a href="${esc(x.url)}" target="${x.url.startsWith("#") ? "_self" : "_blank"}" rel="noopener">${esc(x.label)}</a>` : esc(x.label)).join(", ")}</span>` : ""; };
    const links = (e: Entry) => {
      const d = e.detail ?? {}, fin = doneBy(wl, e.id), nx = nextOf(wl, e.id), out: string[] = [];
      if (fin.length) out.push(`<span class="meta wl-sub">끝낸 할 일: ${fin.map((x) => esc(x.title)).join(", ")}</span>`);
      if (d.result?.trim()) out.push(`<span class="meta wl-sub wl-res">결과: ${esc(d.result.trim())} (${esc(confirmedText(d))})</span>`);
      if (nx) out.push(`<span class="meta wl-sub">다음 할 일: ${esc(nx.title)}${nx.due ? ` · ${md(nx.due)}까지` : ""} · ${nx.doneOn ? `${md(nx.doneOn)} 끝냄` : `<button type="button" class="link-btn" data-done="${nx.id}">끝내기</button>`}</span>`);
      return out.join("") + evLinks(e);
    };
    const list = recent.length ? `<ul class="wl-list">${nestByThread(wl, recent).map((e) => {
      const u = us.get(e.id), st = u ? stateAt(u, t) : null, c = caseOf(e.caseId), r = rootOfThread(wl, e);
      const head = r && !shown.has(r.id) && !heads.has(r.id) ? (heads.add(r.id), `<li class="wl-root"><span class="wl-date">${md(r.date)}</span><span class="wl-text"><span class="wl-tag">원래 건</span> ${esc(r.text)}${c ? `<span class="meta wl-sub">사안: ${esc(c.title)}</span>` : ""}</span></li>`) : "";
      return `${head}<li class="${[e.id === editing ? "is-editing" : "", r ? "wl-child" : ""].filter(Boolean).join(" ")}"><span class="wl-date">${md(e.date)}</span><span class="wl-text"><span class="wl-tag">${entryKind(e, c)}</span> ${esc(e.text)}${e.qty.length ? ` <span class="meta">(${e.qty.map((q) => `${esc(q.item)} ${nf(q.amount)}${esc(q.unit)}`).join(", ")})</span>` : ""}${e.redo ? ` <span class="wl-tag">재작업</span>` : ""}
${links(e)}<span class="meta wl-sub">${areaCell(e)}${c ? ` · 사안: ${esc(c.title)}` : ""}${e.project ? ` · 프로젝트 ${esc(e.project)}` : ""}${st && st !== "진행 중" ? ` · ${st}` : ""}${e.fromEvent ? " · 사이트 기록" : ""}${writtenLater(e) ? " · 나중에 적음" : ""}${needsResultBy(wl, e) ? ` · <strong class="wl-warn">결과 확인자 없음</strong>` : ""}</span>${factLines(e)}</span>
<span class="wl-acts"><button type="button" class="link-btn" data-edit="${e.id}">고치기</button>${c && !c.endedOn ? `<button type="button" class="link-btn" data-cont="${c.id}">이어서</button>` : ""}${!c && entryKind(e) !== "정기" && !e.detail?.result?.trim() ? `<button type="button" class="link-btn" data-eend="${e.id}">${e.endedOn ? "다시 열기" : "성과 없이 끝냄"}</button>` : ""}<button type="button" class="link-btn" data-del="${e.id}">지우기</button></span></li>`;
    }).join("")}</ul>` : (wDay ? `<p class="meta">${md(wDay)}에 적은 일지가 없습니다.</p>` : `<p class="meta">아직 적은 일지가 없습니다. 위 「1. 한 일」만 채워도 됩니다.</p>`);
    const chk = wl.entries.filter((e) => !e.deleted && e.areaCheck).length;
    return `${tidyHtml()}${candHtml}${nowHtml()}<section class="block">${writeForm()}</section><section class="block"><div class="block-head"><h2>${wDay ? `${md(wDay)} 일지` : "최근 일지"}</h2><span class="count">${wDay ? `${nf(recent.length)}건 · 전체 ` : ""}${nf(live.length)}건${chk ? ` · 분야 확인 필요 ${chk}` : ""}</span></div>${nav}${list}</section>`;
  }
  /** 진행 중인 일(기록 맨 위): 안 끝난 사안·할 일을 한 장씩. 끝내기·이어서는 아래 기록 칸을 그 일로 채운다(새 일지 하나, 할 일 완료까지). */
  function nowHtml() {
    const t = today(), L = todoList(wl, t), over = new Set(L.overdue.map((x) => x.id));
    const keyOf = new Map<string, string>(), ths = threads(wl);
    for (const th of ths) for (const x of th.todos) keyOf.set(x.id, th.key);
    const todoBtn = (x: Todo) => `<li class="${over.has(x.id) ? "is-over" : ""}"><span class="wl-text">${esc(x.title)}<span class="meta wl-sub">${x.due ? `${md(x.due)}까지${over.has(x.id) ? " · 기한 지남" : ""}` : "기한 없음"}</span></span><span class="wl-acts"><button type="button" class="tool-btn" data-done="${x.id}">끝내기</button></span></li>`;
    const cards = ths.filter((th) => { const st = th.case ? units(wl).find((u) => u.key === `c:${th.case!.id}`) : undefined; return th.todos.some((x) => !x.doneOn && !x.fromRoutine) || (th.case && !th.case.endedOn && st && !["결과 확인", "끝남"].includes(stateAt(st, t))); })
      .sort((a, b) => ((a.entries.at(-1)?.date ?? "") < (b.entries.at(-1)?.date ?? "") ? 1 : -1));
    const loose = L.open.filter((x) => !x.fromRoutine && !keyOf.has(x.id));
    const routine = L.open.filter((x) => x.fromRoutine && (!x.due || x.due <= addDays(t, 3)));
    if (!cards.length && !loose.length && !routine.length) return "";
    const card = (th: Thread) => { const open = th.todos.filter((x) => !x.doneOn && !x.fromRoutine), title = th.case?.title ?? th.root?.text ?? "";
      return `<li class="wl-card"><div class="wl-card-h"><strong>${esc(title)}</strong>${th.case ? ` <span class="wl-tag">${WORK_KIND_SHORT[th.case.kind ?? "이슈"]}</span>` : ""}</div>${stepsHtml(th, 3)}
${open.length ? `<ul class="wl-list wl-todos">${open.map(todoBtn).join("")}</ul>` : ""}${th.case && !th.case.endedOn ? `<div class="wl-acts"><button type="button" class="link-btn" data-cont="${th.case.id}">이어서 기록</button></div>` : ""}</li>`; };
    return `<section class="block wl-now"><div class="block-head"><h2>진행 중인 일</h2><span class="count">${cards.length + loose.length}건${routine.length ? ` · 곧 할 정기 ${routine.length}` : ""}</span></div>
<p class="meta">끝내기를 누르면 아래 기록 칸이 그 일로 채워집니다. 한 일·결과를 적어 저장하면 할 일이 완료되고 일지는 하나만 남습니다.</p>
${cards.length ? `<ul class="wl-cards">${cards.map(card).join("")}</ul>` : ""}
${loose.length ? `<h3 class="wl-h3">따로 더한 할 일</h3><ul class="wl-list wl-todos">${loose.map(todoBtn).join("")}</ul>` : ""}
${routine.length ? `<h3 class="wl-h3">곧 할 정기 업무</h3><ul class="wl-list wl-todos">${routine.map(todoBtn).join("")}</ul>` : ""}</section>`;
  }
  /** 한 번 정리: 새 흐름 전에 생긴 겹침·잃은 결과·잘못 넣은 근거. 고를 것은 본인이 고른다. */
  function tidyHtml() {
    const xs = tidyList(wl);
    if (!xs.length) return "";
    const open = cases().filter((c) => !c.endedOn);
    const act = (x: (typeof xs)[number]) => {
      if (x.kind === "겹침") return `<button type="button" class="link-btn" data-merge="${x.todoId}">하나로 합치기</button>`;
      if (x.kind === "잃은 결과") return `<select data-lostto="${x.id.slice(5)}" aria-label="결과를 옮길 일지">${opt("", "결과를 옮길 일지 고르기")}${x.entries.map((e) => opt(e.id, `${md(e.date)} ${e.text}`)).join("")}</select>`;
      if (x.kind === "같은 날 같은 일") return x.entries.map((e) => `<button type="button" class="link-btn" data-del="${e.id}">${md(e.date)} ${new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(e.createdAt))}에 적은 것 지우기</button>`).join(" ");
      if (x.kind === "근거 칸") return `<button type="button" class="link-btn" data-evfix="${x.entries[0]!.id}">칸 바로잡기</button>`;
      return `<select data-joincase="${x.todoId}" aria-label="이을 사안">${opt("", "이을 사안 고르기")}${open.map((c) => opt(c.id, c.title)).join("")}</select>`;
    };
    return `<section class="block wl-tidy"><div class="block-head"><h2>정리할 것</h2><span class="count">${xs.length}건</span></div>
<p class="meta">새 흐름 전에 적은 기록에서 겹치거나 끊긴 곳입니다. 저절로 고치지 않습니다. 고치거나 「그대로 둠」을 누르세요.</p>
<ul class="wl-list">${xs.map((x) => `<li><span class="wl-text"><span class="wl-tag is-warn">${x.kind}</span> ${esc(x.text)}</span><span class="wl-acts">${act(x)}<button type="button" class="link-btn" data-tidyx="${esc(x.id)}">그대로 둠</button></span></li>`).join("")}</ul></section>`;
  }
  /** 분야 칸: 고르기 상자(바꾸면 바로 저장·기억) + 정한 근거. 못 정한 것은 추천 단추. */
  function areaCell(e: Entry) {
    const sel = `<select class="wl-area" data-area="${e.id}" aria-label="분야: ${esc(e.text)}">${e.areaCheck ? opt("", "분야 확인 필요", true) : ""}${AREAS.map((a) => opt(a, a, !e.areaCheck && a === e.area)).join("")}</select>`;
    if (!e.areaCheck) return `${sel}${e.areaWhy ? ` <span class="wl-why">자동: ${esc(e.areaWhy)}</span>` : ""}`;
    const sg: AreaGuess[] = suggestAreas(e, wl);
    return `<span class="wl-tag is-warn">분야 확인 필요</span> ${sg.length ? `추천: ${sg.map((x) => `<button type="button" class="link-btn" data-aset="${e.id}|${esc(x.area!)}" title="${esc(x.why)}">${esc(x.area!)}</button> <span class="wl-why">(${esc(x.why)})</span>`).join(" ")} · ` : "추천할 근거 없음 · "}${sel}`;
  }

  // ───────── 할 일 ─────────
  function todoPart() {
    const t = today(), L = todoList(wl, t);
    const over = new Set(L.overdue.map((x) => x.id)), soon = new Set(L.soon.map((x) => x.id));
    // 자료 받을 곳이 있는 반복 업무: 자료 받은 날을 적으면 「받은 날 + 처리 날수」로 기한 준수를 판정한다.
    const rts = new Map((wl.routines ?? []).map((r) => [r.id, r]));
    const srcOf = (x: { fromRoutine?: string }) => { const r = x.fromRoutine ? rts.get(x.fromRoutine.split("|")[0]!) : undefined; return r?.source?.trim() ? r : undefined; };
    const got = (x: { id: string; title: string; fromRoutine?: string; gotOn?: string }) => { const r = srcOf(x); return r ? `<label class="wl-got meta">${esc(r.source!.trim())} 자료 받은 날 <input type="date" data-got="${x.id}" value="${x.gotOn ?? ""}" aria-label="${esc(x.title)}: 자료 받은 날"></label>` : ""; };
    const parts = (x: Todo) => { const ps = liveParts(wl, x); return ps.length ? `<span class="meta wl-sub">미리 일부 처리 ${ps.length}회: ${ps.map(md).join("·")}</span>` : ""; };
    const row = (x: (typeof L.open)[number]) => { const waitSrc = srcOf(x) && !x.gotOn && over.has(x.id); return `<li class="${over.has(x.id) && !waitSrc ? "is-over" : ""}"><button type="button" class="wl-box" data-done="${x.id}" aria-label="완료: ${esc(x.title)}"></button><span class="wl-text">${esc(x.title)}<span class="meta wl-sub">${x.due ? `${md(x.due)}까지${waitSrc ? " · 자료 대기" : over.has(x.id) ? " · 기한 지남" : soon.has(x.id) ? " · 곧" : ""}` : "기한 없음"}${x.kind ? ` · ${x.kind}` : ""}${caseOf(x.caseId) ? ` · 사안: ${esc(caseOf(x.caseId)!.title)}` : ""}${x.fromEntry ? " · 일지의 다음 조치" : ""}</span>${parts(x)}${got(x)}</span><span class="wl-acts">${x.fromRoutine ? `<button type="button" class="link-btn" data-part="${x.id}">일부 처리</button>` : ""}<button type="button" class="link-btn" data-tdel="${x.id}">지우기</button></span></li>`; };
    const done = L.done.slice(0, 10).map((x) => `<li class="is-done"><button type="button" class="wl-box is-on" data-undo="${x.id}" aria-label="완료 풀기: ${esc(x.title)}">✓</button><span class="wl-text">${esc(x.title)}<span class="meta wl-sub">${md(x.doneOn!)} 완료${x.doneFor && x.doneFor !== x.doneOn ? ` · 처리일 ${md(x.doneFor)}(고침)` : ""}${(() => { const d = todoLead(wl, x); return d === null ? "" : x.fromRoutine ? ` · 자료 받은 뒤 ${leadText(d)}` : ` · 등록 후 ${leadText(d)}`; })()}${x.entryId && !wl.entries.find((e) => e.id === x.entryId)?.deleted ? ` · 일지: ${esc(wl.entries.find((e) => e.id === x.entryId)?.text ?? "")}` : ""}</span>${dupOf(wl, x).length ? `<span class="meta wl-sub wl-dup"><strong class="wl-warn">같은 일을 일지에 따로 적어 두어 두 번 셉니다</strong> <button type="button" class="link-btn" data-merge="${x.id}">하나로 합치기</button></span>` : ""}${parts(x)}${got(x)}${x.fromRoutine ? `<label class="wl-got meta">기한 판정용 처리일 <input type="date" data-dfor="${x.id}" value="${x.doneFor ?? x.doneOn}" max="${x.doneOn}" aria-label="${esc(x.title)}: 처리일 고치기"></label>` : ""}</span></li>`).join("");
    return `<section class="block"><form class="wl-form" id="wl-todo-form"><h2>할 일 더하기</h2>
<div class="wl-grid"><label class="ed-field"><span>할 일</span><input name="title" required placeholder="예: 12월 법인카드 미확정 전표 확인"></label>
<label class="ed-field"><span>기한(선택)</span><input type="date" name="due"></label></div>
<div class="wl-grid"><label class="ed-field"><span>구분</span><select name="kind">${KINDS.map((k) => opt(k)).join("")}</select></label>
<label class="ed-field"><span>분야</span><select name="area">${opt("", "자동(사이트가 정함)")}${AREAS.map((a) => opt(a)).join("")}</select></label></div>
<p class="meta">끝낼 때 기록 칸에서 한 일·결과를 적으면 일지 하나로 남습니다. 할 일 자체는 성과로 세지 않습니다.</p>
<div class="ed-btns"><button type="submit" class="tool-btn primary">더하기</button></div></form></section>
<section class="block"><div class="block-head"><h2>할 일</h2><span class="count">${nf(L.open.length)}건${L.overdue.length ? ` · 기한 지남 ${L.overdue.length}` : ""}</span></div>
${L.open.length ? `<ul class="wl-list wl-todos">${L.open.map(row).join("")}</ul>` : `<p class="meta">남은 할 일이 없습니다.</p>`}
${done ? `<h3 class="wl-h3">최근 완료</h3><ul class="wl-list wl-todos">${done}</ul>` : ""}</section>
${routinePart()}`;
  }
  function routinePart() {
    const rs = (wl.routines ?? []).filter((r) => !r.deleted);
    return `<section class="block"><div class="block-head"><h2>반복 업무</h2><span class="count">${rs.length}가지</span></div>
<p class="meta">매주·매월·분기·매년 하는 일. 그날 할 일로 저절로 올라오고, 그날이 기한입니다(보고서 「정기 업무 기한 준수」). 다른 부서 자료가 있어야 하는 일은 자료 받을 곳을 적으세요. 자료가 기한보다 늦게 오면 받은 날 + 처리 날수까지를 기한으로 봅니다.</p>
${rs.length ? `<ul class="wl-list">${rs.map((r) => `<li><span class="wl-text">${esc(r.title)}<span class="meta wl-sub">${routineLabel(r)} · ${esc(r.area)}${r.source?.trim() ? ` · ${esc(r.source.trim())} 자료 받은 뒤 ${r.turnDays ?? 0}일` : ""}${r.ledger === "card" ? " · 장부 카드 전표와 연결" : ""}</span></span><span class="wl-acts"><button type="button" class="link-btn" data-rtedit="${r.id}">고치기</button><button type="button" class="link-btn" data-rtnext="${r.id}">다음 회차 미리 처리</button><button type="button" class="link-btn" data-rtdel="${r.id}">지우기</button></span></li>`).join("")}</ul>` : ""}
<form class="wl-form" id="wl-routine-form"><div class="wl-grid"><label class="ed-field"><span>반복 업무</span><input name="title" required placeholder="예: 주간 자금계획 보고"></label>
<label class="ed-field"><span>분야</span><select name="area">${opt("", "자동(사이트가 정함)")}${AREAS.map((a) => opt(a)).join("")}</select></label></div>
<div class="wl-grid3"><label class="ed-field"><span>주기</span><select name="every">${opt("week", "매주")}${opt("month", "매월")}${opt("quarter", "분기마다")}${opt("year", "매년")}</select></label>
<label class="ed-field"><span>달(분기·매년)</span><select name="month">${[1, 2, 3].map((m) => opt(String(m), `분기 ${["첫째", "둘째", "셋째"][m - 1]} 달 · ${m}월`)).join("")}${Array.from({ length: 9 }, (_, i) => opt(String(i + 4), `${i + 4}월(매년)`)).join("")}</select></label>
<label class="ed-field"><span>요일(매주) 또는 날짜</span><select name="day">${["월", "화", "수", "목", "금", "토", "일"].map((w, i) => opt(String(i + 1), `${w}요일 · ${i + 1}일`)).join("")}${Array.from({ length: 24 }, (_, i) => opt(String(i + 8), `${i + 8}일`)).join("")}</select></label></div>
<div class="wl-grid"><label class="ed-field"><span>자료 받을 곳(선택)</span><input name="source" placeholder="예: 기획팀"></label>
<label class="ed-field"><span>받은 뒤 처리 날수</span><input type="number" name="turnDays" min="0" max="31" inputmode="numeric" placeholder="예: 2"></label></div>
<div class="ed-field"><label class="ed-check"><input type="checkbox" name="ledgerCard"> 전월 사용분 카드 전표 처리(장부의 카드 전표 입력일로 미리 입력 건수를 셈)</label></div>
<div class="ed-btns"><button type="submit" class="tool-btn">반복 업무 더하기</button></div></form></section>`;
  }
  function factLines(e: Entry) {
    const evs = (e.detail?.evidence ?? []).filter((x) => x.key?.id.trim());
    // 지급요청: 인트라넷 값. 전표: 지금 장부 값과 처음 본 값 대조(장부 바뀜·삭제됨·장부에 없음), 적은 금액과 장부 금액이 다르면 알림.
    const xs = facts ? evs.filter((x) => x.key!.kind !== "전표").map((x) => facts!(x.key!.kind, x.key!.id)).filter((x): x is string => !!x) : [];
    const vs = evs.filter((x) => x.key!.kind === "전표").map((x) => checkVoucher(getLedger(), x.key!.id, x.key!.seen));
    for (const c of vs) if (c.text) xs.push(c.text);
    const warn = vs.map((c) => c.note).filter((x): x is string => !!x);
    const amt = e.detail?.impact?.amount;
    if (amt != null && vs.length && vs.every((c) => c.fact)) { const sum = vs.reduce((a, c) => a + c.fact!.amount, 0); if (sum !== amt) warn.push(`적은 금액 ${nf(amt)}원 · 장부 ${nf(sum)}원`); }
    return (xs.length ? `<span class="meta wl-sub">원자료: ${xs.map(esc).join("; ")}</span>` : "") + (warn.length ? `<span class="meta wl-sub"><strong class="wl-warn">${warn.map(esc).join(" · ")}</strong></span>` : "");
  }
  /** 보고서에 실린 사안·기간 일지의 근거 전표 → 지금 장부 값(확정할 때 남기고, 확정 뒤 바뀌면 알림). */
  function ledgerSnap(r: Report): Record<string, string> {
    const ks = new Set(r.items.map((x) => x.key.replace(/^[a-z0-9]+:/, "")));
    const es = units(wl).filter((u) => ks.has(u.key) || u.entries.some((e) => e.date >= r.start && e.date <= r.end)).flatMap((u) => u.entries).filter((e) => e.date <= r.end);
    const out: Record<string, string> = {};
    for (const e of es) for (const x of e.detail?.evidence ?? []) if (x.key?.kind === "전표") { const c = checkVoucher(getLedger(), x.key.id); if (c.key && c.text) out[c.key] = c.text; }
    return out;
  }

  // ───────── 사안 ─────────
  function casePart() {
    const t = today(), checks = Object.entries(wl.checks ?? {});
    const us = units(wl).filter((u) => u.case && (!caseQ || u.title.includes(caseQ)))
      .sort((a, b) => ({ "결정 대기": 0, "진행 중": 1, "결과 확인": 2, 끝남: 3 })[stateAt(a, t)] - ({ "결정 대기": 0, "진행 중": 1, "결과 확인": 2, 끝남: 3 })[stateAt(b, t)]);
    const row = (u: Unit) => {
      const c = u.case!, st = stateAt(u, t), need = pendingDecision(u, t), nx = latestNext(u, t), span = c.checkId ? checkSpan(wl, c.checkId) : null;
      const first = u.entries[0]?.date, last = u.entries.at(-1)?.date;
      return `<li><span class="wl-text"><strong>${esc(c.title)}</strong> <span class="wl-tag">${WORK_KIND_SHORT[c.kind ?? "이슈"]}</span> <span class="wl-tag${st === "결정 대기" ? " is-warn" : ""}">${st}</span>
<span class="meta wl-sub">${esc(c.area)} · 일지 ${u.entries.length}건${first ? ` · ${md(first)}${last !== first ? `~${md(last!)}` : ""}` : ""}${u.confirmedOn ? ` · 결과 확인 ${md(u.confirmedOn)}` : ""}${need ? ` · 필요한 결정: ${esc(need)}` : ""}${nx ? ` · 다음: ${esc(nx.what)}${nx.due ? `(${md(nx.due)})` : ""}` : ""}</span>
${span ? `<span class="meta wl-sub">점검 「${esc(span.title)}」: ${span.found ? `${md(span.found)} 어긋남` : "어긋난 기록 없음"}${span.resolved ? ` → ${md(span.resolved)} 다시 맞음` : ""}</span>` : ""}</span>
<span class="wl-acts">${!c.endedOn ? `<button type="button" class="tool-btn" data-cont="${c.id}">이어서 기록</button>` : ""}<button type="button" class="link-btn" data-crename="${c.id}">제목 고치기</button>${span?.resolved && !u.confirmedOn ? `<button type="button" class="link-btn" data-res="${c.id}">${md(span.resolved)}로 결과 적기</button>` : ""}
${checks.length ? `<select data-chk="${c.id}" aria-label="점검 잇기">${opt("", "점검 잇기 없음")}${checks.map(([id, v]) => opt(id, v.title, id === c.checkId)).join("")}</select>` : ""}
${c.endedOn ? `<button type="button" class="link-btn" data-end="${c.id}">다시 열기</button>` : u.confirmedOn ? "" : `<button type="button" class="link-btn" data-end="${c.id}">성과 없이 끝냄</button>`}</span></li>`;
    };
    return `<section class="block"><div class="block-head"><h2>사안</h2><span class="count">${nf(cases().length)}건</span></div>
<p class="meta">여러 날 이어지는 요청·이슈 대응·개선. 제목이 같아도 저절로 합치지 않습니다.</p>
<input type="search" id="wl-case-filter" placeholder="사안 찾기" value="${esc(caseQ)}" aria-label="사안 찾기">
${us.length ? `<ul class="wl-list wl-cases">${us.map(row).join("")}</ul>` : `<p class="meta">${caseQ ? "찾는 사안이 없습니다." : "아직 사안이 없습니다. 기록에서 「새 사안 만들기」를 고르면 생깁니다."}</p>`}</section>`;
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
    return `<section class="block no-print"><div class="wl-period"><button type="button" class="tool-btn" data-fmove="-1" aria-label="앞 날">‹</button><input type="date" id="wl-fday" value="${fDay}" max="${t}" aria-label="날짜"><button type="button" class="tool-btn" data-fmove="1" aria-label="다음 날"${fDay >= t ? " disabled" : ""}>›</button></div>
<div class="tool-row"><button type="button" class="tool-btn" data-ract="print">인쇄</button></div></section><div class="report-doc wl-paper">${flowHtml(wl, getLedger(), fDay, t)}</div>`;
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
      const st = !last ? "없음" : last.confirmed ? `확정 ${md(last.confirmed.at.slice(0, 10))}` : c ? `${last.version}판 초안` : "초안";
      return { value: s, label: `${periodLabel(rKind, s, periodOf(rKind, s).end)} · ${st}` };
    });
  }
  function reportPart() {
    const t = today(), { start, end } = periodOf(rKind, rDate), rs = reportsOf(rKind, start), r = curReport();
    const ch = periodChoices(t), nextStart = addDays(end, 1);
    const seg = `<div class="seg rv-kinds" role="group" aria-label="보고 종류">${(["week", "month", "year"] as const).map((k) => `<a href="#log/report" data-rk="${k}" aria-pressed="${k === rKind}">${KIND_LABEL[k]}</a>`).join("")}</div>`;
    const step = `<div class="rv-step"><button type="button" class="rv-btn" data-rmove="-1" aria-label="이전 기간">◀<span class="t"> 이전</span></button><label class="rv-per"><select id="wl-rper" aria-label="보고 기간">${ch.map((x) => opt(x.value, x.label, x.value === start)).join("")}</select></label><button type="button" class="rv-btn" data-rmove="1" aria-label="다음 기간"${nextStart > t ? " disabled" : ""}><span class="t">다음 </span>▶</button></div>`;
    const ver = rs.length > 1 ? `<label class="rv-ver">판 <select id="wl-rver" aria-label="판">${[...rs].reverse().map((x) => opt(x.id, `${x.version}판 ${x.confirmed ? `확정 ${md(x.confirmed.at.slice(0, 10))}` : "초안"}`, x.id === r?.id)).join("")}</select></label>` : "";
    const close = rKind === "month" ? `<form class="rv-close" id="wl-close-form"><label>${+start.slice(5, 7)}월 결산 소요일 <input name="closeDays" type="number" min="0" step="1" inputmode="numeric" value="${wl.months?.[start.slice(0, 7)]?.closeDays ?? ""}" aria-label="월 결산 소요일">일</label><button type="submit" class="rv-btn">저장</button></form>` : "";
    const head = `<div class="rv-head no-print"><a class="back" href="#reports/list">← 보고서 목록</a><h1>업무 보고</h1></div><div class="rv-ctl no-print">${seg}${step}${ver}${close}</div>`;
    const bar = (s: string, btns: string) => `<div class="rv-bar no-print">${head}<div class="rv-state no-print"><span class="s">${s}</span><a href="#log/write">업무일지로</a><span class="sp"></span>${btns}</div></div>`;
    const msg = note ? `<p class="tool-msg no-print" role="status">${esc(note)}</p>` : "";
    const inPeriod = wl.entries.filter((e) => !e.deleted && e.date >= start && e.date <= end).length;
    if (!r) return bar(`<b>초안 없음</b> · 이 기간 일지 ${nf(inPeriod)}건`, `<button type="button" class="rv-btn pri" data-ract="new">초안 만들기</button>`)
      + `${msg}<p class="rv-empty">이 기간 보고서가 아직 없습니다. 「초안 만들기」를 누르면 일지에서 다시 세어 만듭니다(주간을 이어 붙이지 않음).</p><dialog class="ed-dialog" id="wl-dialog"></dialog>`;
    const conf = !!r.confirmed;
    const after = conf ? wl.entries.filter((e) => e.date >= start && e.date <= end && e.updatedAt > r.confirmed!.at).length : 0;
    // 확정 뒤 장부 바뀜: 확정본은 그대로 두고 알림만(사용자 2026-11-30 「이미 입력된 전표가 나중에 수정되는 건?」).
    const lgMoved = conf && r.ledgerSeen && getLedger() ? Object.entries(r.ledgerSeen).map(([k, was]) => ({ was, now: checkVoucher(getLedger(), k).text })).filter((x) => x.now !== x.was) : [];
    const name = rs.length > 1 ? `${r.version}판 ` : "";
    const stale = !conf && isStale(r, wl);
    const state = conf
      ? `<b>${name}확정본</b> · ${md(r.confirmed!.at.slice(0, 10))} 확정${after ? ` · <span class="bad">확정 뒤 더하거나 고친 일지 ${after}건</span>(사본에 반영)` : ""}${lgMoved.length ? ` · <span class="bad">확정 뒤 장부 바뀜 ${lgMoved.length}건</span>` : ""} · 고치려면 사본을 만드세요`
      : stale ? `<b>${name}초안</b> · <span class="bad">초안 뒤 일지가 바뀜 → 다시 만들기</span>` : `<b>${name}초안</b> · 일지 ${nf(inPeriod)}건에서 · ${md(r.generatedAt.slice(0, 10))} 기준`;
    const btns = conf
      ? `<button type="button" class="rv-btn ink" data-ract="copy">사본 만들기</button><button type="button" class="rv-btn pri" data-ract="print">PDF·인쇄</button>`
      : `<button type="button" class="rv-btn" data-ract="edit" aria-pressed="${rEdit}">${rEdit ? "고치기 끝" : "줄 고치기"}</button><button type="button" class="rv-btn${stale ? " ink" : ""}" data-ract="regen">다시 만들기</button><button type="button" class="rv-btn ink" data-ract="confirm">확정</button><button type="button" class="rv-btn pri" data-ract="print">PDF·인쇄</button>`;
    const moved = lgMoved.length ? `<p class="rv-check no-print"><span class="bad">확정 뒤 장부 바뀜(확정본은 그대로)</span> ${lgMoved.map((x) => `${esc(x.was)} → ${x.now ? esc(x.now) : "장부에서 삭제됨"}`).join("; ")}</p>` : "";
    const pre = rKind === "week" && !conf ? wrapHtml(start) : "";
    const ls = lines(r, prevKeys);
    const entries = new Map(wl.entries.map((e) => [e.id, e]));
    const editor = !conf && rEdit ? `<section class="report-edits wl-edits no-print"><h2>줄 고치기</h2><p class="meta">고친 문장은 다시 만들어도 남습니다. 근거가 바뀌면 「원본 바뀜」으로 알려 드립니다.</p>
<ol class="wl-lines">${ls.map((l) => `<li data-key="${esc(l.item.key)}"><span class="wl-tag${l.state === "원본 바뀜" ? " is-warn" : ""}">${l.state}</span>
<textarea rows="${Math.min(6, Math.ceil(l.text.length / 60) + l.text.split("\n").length - 1)}" aria-label="보고 줄">${esc(l.text)}</textarea>
<span class="wl-acts"><label class="ed-check"><input type="checkbox" data-hide${l.hidden ? " checked" : ""}> 이 줄 빼기</label>${l.state !== "자동" && l.state !== "새 항목" ? `<button type="button" class="link-btn" data-orig>자동 문장으로</button>` : ""}</span>
${l.state === "원본 바뀜" ? `<span class="meta wl-sub">지금 자동 문장: ${esc(l.auto)}</span>` : ""}
${l.item.refs.length ? `<details class="wl-refs"><summary>근거 일지 ${l.item.refs.length}건</summary><ul>${l.item.refs.map((id) => entries.get(id)).filter((e): e is Entry => !!e).map((e) => `<li>${md(e.date)} ${esc(e.text)}${e.detail?.evidence?.length ? ` — ${e.detail.evidence.map((x) => x.url ? `<a href="${esc(x.url)}" target="${x.url.startsWith("#") ? "_self" : "_blank"}" rel="noopener">${esc(x.label)}</a>` : esc(x.label)).join(", ")}` : ""}</li>`).join("")}</ul></details>` : ""}</li>`).join("")}</ol>
${orphanEdits(r).length ? `<h3 class="wl-h3">근거가 없어진 고친 줄(지우지 않고 남겨 둠)</h3><ul>${orphanEdits(r).map((o) => `<li>${esc(o.text)}</li>`).join("")}</ul>` : ""}</section>` : "";
    const picks = rKind === "year" && !conf ? yearPicks(r) : "";
    const dl = deadlineTable(wl, start, end);
    return `${bar(state, btns)}${msg}${moved}${pre}${picks}<div class="report-doc wl-paper">${reportHtml(r, wl, t)}</div>${editor}
${dl ? `<section class="block no-print"><h2>정기 운영 기한표(사이트 기록)</h2>${dl}</section>` : ""}<dialog class="ed-dialog" id="wl-dialog"></dialog>`;
  }
  /** 금요일 마무리(나-2): 주간 초안 전에 한 화면. */
  function wrapHtml(start: string) {
    const t = today(), w = wrapUp(wl, start, t);
    if (!w.empty.length && !w.noResult.length && !w.overdue.length) return `<p class="rv-check no-print"><b>확정 전에</b><span>빠진 날·결과 안 적은 일·기한 지난 할 일 없음</span></p>`;
    return `<p class="rv-check no-print"><b>확정 전에</b>
${w.empty.length ? `<span>기록 없는 날 ${w.empty.map((d) => `<button type="button" class="link-btn" data-wday="${d}">${md(d)}</button>`).join(" ")}</span>` : ""}
${w.noResult.length ? `<span>결과 안 적은 일 ${w.noResult.map((u) => u.case ? `<button type="button" class="link-btn" data-cont="${u.case.id}">${esc(u.title)}</button>` : `<button type="button" class="link-btn" data-edit="${u.entries[0]!.id}">${esc(u.title)}</button>`).join(" ")}</span>` : ""}
${w.overdue.length ? `<span>기한 지난 할 일 ${w.overdue.length}건 <a href="#log/todo">할 일 보기</a></span>` : ""}</p>`;
  }
  function yearPicks(r: Report) {
    const p = aggregate(wl, "year", r.start, r.end);
    if (!p.achievements.length) return "";
    const order = r.picks ?? p.achievements.map((u) => u.key);
    const rest = p.achievements.filter((u) => !order.includes(u.key));
    const row = (u: Unit, on: boolean, i: number) => `<li><label class="ed-check"><input type="checkbox" data-pick="${esc(u.key)}"${on ? " checked" : ""}> ${esc(u.title)}</label>${on ? `<span class="wl-acts"><button type="button" class="link-btn" data-up="${i}" aria-label="위로">↑</button><button type="button" class="link-btn" data-down="${i}" aria-label="아래로">↓</button></span>` : ""}</li>`;
    const on = order.map((k) => p.achievements.find((u) => u.key === k)).filter((u): u is Unit => !!u);
    return `<details class="rv-picks no-print"><summary>대표 사례 고르기·순서 (${on.length}건 고름)</summary><ol class="wl-list">${on.map((u, i) => row(u, true, i)).join("")}${rest.map((u) => row(u, false, -1)).join("")}</ol></details>`;
  }

  // ───────── 그리기 ─────────
  function render() {
    const p = part();
    // 업무 보고는 대표 보고와 같은 조작 줄만(요약·부분 메뉴는 「업무일지로」 링크로, 2026-12-01 시안)
    if (p === "report") { el.innerHTML = `<div class="wl wl-rv">${reportPart()}</div>`; return; }
    el.innerHTML = `<div class="wl">${figs()}
<nav class="seg wl-parts no-print" aria-label="업무일지">${PARTS.map(([k, l]) => `<a class="seg-btn" href="#log/${k}" aria-pressed="${k === p}">${l}</a>`).join("")}</nav>
${note ? `<p class="tool-msg no-print" role="status">${esc(note)}</p>` : ""}
${p === "write" ? writePart() : p === "todo" ? todoPart() : p === "case" ? casePart() : p === "flow" ? flowPart() : reportPart()}</div>`;
  }

  function setReport(r: Report) { wl = { ...wl, reports: wl.reports.some((x) => x.id === r.id) ? wl.reports.map((x) => (x.id === r.id ? r : x)) : [...wl.reports, r] }; rId = r.id; }
  function dialog(html: string, onOk: (f: HTMLFormElement, btn?: HTMLButtonElement | null) => void, root: HTMLElement = el) {
    const d = root.querySelector<HTMLDialogElement>("#wl-dialog") ?? root.appendChild(Object.assign(document.createElement("dialog"), { className: "ed-dialog", id: "wl-dialog" }));
    d.innerHTML = `<form class="ed-form" method="dialog">${html}</form>`;
    const f = d.querySelector("form")!;
    f.addEventListener("submit", (ev) => { const btn = (ev as SubmitEvent).submitter as HTMLButtonElement | null; if (btn?.value === "ok") onOk(f, btn); });
    if (d.showModal) d.showModal(); else d.setAttribute("open", "");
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
  // ───────── 일지 적기 서랍(어느 화면에서든, 지금 화면을 떠나지 않음) ─────────
  function renderDrawer() {
    if (!dr) return;
    dr.innerHTML = drOpen ? `<div class="wl wl-drawer">${drNote ? `<p class="tool-msg" role="status">${esc(drNote)}</p>` : ""}${writeForm()}</div>` : "";
    if (drOpen) setTimeout(() => dr.querySelector<HTMLInputElement>("#wl-form [name=text]")?.focus(), 0);
  }
  function openDrawer(pre: typeof prefill = {}) {
    if (location.hash.startsWith("#log") && part() === "write") { goWrite(pre); return; }
    if (!dr) { goWrite(pre); return; }
    editing = null; prefill = pre; drNote = ""; drOpen = true; dr && opts.drawer!.show(true); renderDrawer();
  }
  function closeDrawer() { if (!dr || !drOpen) return; drOpen = false; drNote = ""; opts.drawer!.show(false); renderDrawer(); }
  function goWrite(pre: typeof prefill) { prefill = pre; editing = null; if (part() !== "write") location.hash = "#log/write"; else render(); setTimeout(() => el.querySelector<HTMLInputElement>("#wl-form [name=text]")?.focus(), 0); }

  /** 그린 뒤에 프로젝트 목록이 생겼으면(첫 화면이 자료 계산보다 먼저 그려진 경우) 고르기 칸을 다시 채운다. */
  function fillProjects(sel: HTMLSelectElement) {
    if (sel.options.length > 1) return;
    const ps = opts.projects?.() ?? [];
    if (ps.length) sel.innerHTML = projOptsHtml(ps, sel.value);
  }
  for (const r of [el, ...(dr ? [dr] : [])]) r.addEventListener("focusin", (ev) => { const t = ev.target as HTMLElement; if (t.id === "wl-proj-q" || (t as HTMLSelectElement).name === "project") { const sel = t.closest("form")?.querySelector<HTMLSelectElement>("[name=project]"); if (sel) fillProjects(sel); } });

  // ───────── 누르기 ─────────
  const roots = [el, ...(dr ? [dr] : [])];
  const on = (type: string, fn: (ev: Event, R: HTMLElement) => unknown) => { for (const r of roots) r.addEventListener(type, (ev) => fn(ev, r)); };
  on("click", async (ev, R) => {
    const b = (ev.target as HTMLElement).closest<HTMLElement>("button, a.seg-btn, a[data-rk]");
    if (!b) return;
    if (b.matches("a[data-rk]")) ev.preventDefault();
    const ds = b.dataset, now = isoNow(), t = today();
    if (ds.kind) {
      const f = b.closest("form")!; (f.querySelector("[name=kind]") as HTMLInputElement).value = ds.kind;
      f.querySelectorAll<HTMLElement>("[data-kind]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      f.querySelector("#wl-kind-hint")!.textContent = KIND_HINT[ds.kind as WorkKind] + (ds.kind === "정기" ? "" : " · 결과까지 확인되면 성과로 셉니다.");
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
    } else if (ds.duechip) {
      const f = b.closest("form")!;
      (f.querySelector("[name=nextDue]") as HTMLInputElement).value = dueOf(ds.duechip, t);
      f.querySelectorAll<HTMLElement>("[data-duechip]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    } else if (ds.add) {
      const box = R.querySelector(ds.add === "qty" ? "#wl-qty" : ds.add === "met" ? "#wl-met" : "#wl-ev")!;
      box.insertAdjacentHTML("beforeend", ds.add === "qty" ? qtyRow() : ds.add === "met" ? mRow() : evRow());
    } else if (ds.act === "new") { editing = null; prefill = {}; if (R === dr) closeDrawer(); else render(); }
    else if (ds.wday) goWrite({ date: ds.wday });
    else if (ds.rtnext) { const a = advanceRoutine(wl, ds.rtnext, t, now, () => newId("t", new Date())); if (a.due) await commit(a.wl, `다음 회차(${md(a.due)} 기한)를 할 일에 올렸습니다. 「일부 처리」나 완료를 누르세요.`); }
    else if (ds.part) {
      const td = wl.todos.find((x) => x.id === ds.part)!;
      dialog(`<h2>일부 처리: ${esc(td.title)}</h2>
<p class="meta">기록을 누른 지금(${md(t)})을 처리한 날로 남깁니다.</p>
<div class="ed-field"><label>한 것(선택)</label><input name="note" placeholder="예: 11월 1~15일 사용분 입력"></div>
<p class="meta">이 회차에 붙고 일지 1건이 남습니다. 완료는 나머지를 마친 날 누르세요.</p>
<div class="ed-btns"><button value="ok" class="tool-btn primary">기록</button><button value="cancel" class="tool-btn">취소</button></div>`, (f) => {
        const fd = new FormData(f);
        const id = newId("e", new Date());
        commit(autoArea(partTodo(wl, td.id, { date: today(), area: td.area ?? "기타", note: String(fd.get("note") ?? ""), now: isoNow(), entryId: id }), id, !td.area), "일부 처리를 이 회차에 붙이고 일지 1건을 남겼습니다.");
      });
    }
    else if (ds.rtdel) { const id = ds.rtdel; await commit({ ...wl, routines: (wl.routines ?? []).map((r) => (r.id === id ? { ...r, deleted: true as const, updatedAt: now } : r)) }, "반복 업무를 지웠습니다(이미 올라온 할 일은 그대로)."); }
    else if (ds.edit) { editing = ds.edit; prefill = {}; if (part() !== "write") location.hash = "#log/write"; else { render(); el.querySelector("#wl-form")?.scrollIntoView(); } }
    else if (ds.del) { const id = ds.del; await commit({ ...wl, entries: wl.entries.map((e) => (e.id === id ? { ...e, deleted: true as const, updatedAt: now } : e)) }, "지웠습니다(확정한 보고서 근거는 그대로 남습니다)."); }
    else if (ds.cont) { const c = caseOf(ds.cont)!; goWrite({ caseId: c.id, area: c.area, kind: c.kind ?? "이슈" }); }
    else if (ds.res) { const c = caseOf(ds.res)!, s = checkSpan(wl, c.checkId!)!; goWrite({ caseId: c.id, area: c.area, kind: c.kind ?? "이슈", detailOpen: true, detail: { resultDate: s.resolved!, evidence: [{ label: `점검 「${s.title}」 다시 맞음(${md(s.resolved!)})`, url: "#home" }] } }); }
    else if (ds.end) { const c = caseOf(ds.end)!; await commit({ ...wl, cases: wl.cases.map((x) => (x.id === c.id ? { ...x, endedOn: c.endedOn ? undefined : t, updatedAt: now } : x)) }); }
    else if (ds.ev) { const e = (wl.events ?? []).find((x) => x.id === ds.ev)!; await commit({ ...wl, entries: [...wl.entries, entryFromEvent(e, newId("e", new Date()), now)] }, "일지로 남겼습니다."); }
    else if (ds.evx) { await commit({ ...wl, dismissed: [...(wl.dismissed ?? []), ds.evx] }); }
    else if (ds.aset) { const [id, area] = ds.aset.split("|") as [string, Area]; await commit(setArea(id, area, now), `분야를 ${area}(으)로 정했습니다. 같은 표현은 다음부터 이 분야로 정합니다.`); }
    else if (ds.eend) { const id = ds.eend; await commit({ ...wl, entries: wl.entries.map((e) => (e.id === id ? (e.endedOn ? (({ endedOn: _x, ...rest }) => ({ ...rest, updatedAt: now }))(e) : { ...e, endedOn: t, updatedAt: now }) : e)) }, "바꿨습니다."); }
    else if (ds.crename) {
      const c = caseOf(ds.crename)!;
      dialog(`<h2>사안 제목 고치기</h2><div class="ed-field"><label>제목</label><input name="title" value="${esc(c.title)}" required></div><div class="ed-btns"><button value="ok" class="tool-btn primary">저장</button><button value="cancel" class="tool-btn">취소</button></div>`, (f) => {
        const v = String(new FormData(f).get("title") ?? "").trim();
        if (v && v !== c.title) commit({ ...wl, cases: wl.cases.map((x) => (x.id === c.id ? { ...x, title: v, updatedAt: isoNow() } : x)) }, "사안 제목을 고쳤습니다(확정한 보고서는 그대로).");
      });
    }
    else if (ds.rtedit) {
      const r = (wl.routines ?? []).find((x) => x.id === ds.rtedit)!;
      dialog(`<h2>반복 업무 고치기</h2><div class="ed-field"><label>제목</label><input name="title" value="${esc(r.title)}" required></div>
${r.every === "quarter" || r.every === "year" ? `<div class="ed-field"><label>${r.every === "quarter" ? "분기의 몇째 달(1~3)" : "월(1~12)"}</label><input name="month" type="number" min="1" max="${r.every === "quarter" ? 3 : 12}" value="${r.month ?? 1}"></div>` : ""}
<div class="ed-field"><label>${r.every === "week" ? "요일(1=월 ~ 7=일)" : "날짜(1~31)"}</label><input name="day" type="number" min="1" max="${r.every === "week" ? 7 : 31}" value="${r.day}"></div>
<p class="meta">기한을 바꾸면 아직 안 올라온 회차부터 적용합니다. 이미 올라온 할 일·지난 기록은 그대로입니다. 기한 준수는 제목이 바뀌어도 같은 업무로 셉니다.</p>
<div class="ed-btns"><button value="ok" class="tool-btn primary">저장</button><button value="cancel" class="tool-btn">취소</button></div>`, (f) => {
        const fd = new FormData(f), title = String(fd.get("title") ?? "").trim(), day = Math.round(Number(fd.get("day"))), month = Math.round(Number(fd.get("month") ?? r.month ?? 1));
        const maxD = r.every === "week" ? 7 : 31, maxM = r.every === "quarter" ? 3 : 12;
        if (!title || !(day >= 1 && day <= maxD) || ((r.every === "quarter" || r.every === "year") && !(month >= 1 && month <= maxM))) { note = "제목과 날짜를 확인하세요."; render(); return; }
        commit({ ...wl, routines: (wl.routines ?? []).map((x) => (x.id === r.id ? { ...x, title, day, ...(r.every === "quarter" || r.every === "year" ? { month } : {}), updatedAt: isoNow() } : x)) }, "반복 업무를 고쳤습니다.");
      });
    }
    else if (ds.done) {
      // 할 일 끝내기 = 기록 칸을 그 일로 채움(저장하면 일지 하나 + 할 일 완료). 따로 일지를 만드는 창은 없앰(사용자 2026-12-01 중복 지적).
      const td = wl.todos.find((x) => x.id === ds.done)!;
      goWrite({ todoId: td.id, text: td.title, caseId: td.caseId ?? null, ...(td.kind ? { kind: td.kind } : {}), ...(td.area ? { area: td.area } : {}) });
    }
    else if (ds.bindto) { const [tid, eid] = ds.bindto.split("|") as [string, string]; prefill = {}; await commit(completeTodoWith(wl, tid, eid, { date: t, now }), "적어 둔 일지로 완료했습니다(새 일지 없음)."); }
    else if (ds.evfix) { await commit(fixEntryEvidence(wl, ds.evfix, now), "근거 칸을 바로잡았습니다."); }
    else if (ds.tidyx) { await commit({ ...wl, dismissed: [...(wl.dismissed ?? []), `tidy:${ds.tidyx}`] }); }
    else if (ds.undo) {
      const id = ds.undo, why = reopenGuard(wl, id);
      if (!why) await commit(reopenTodo(wl, id, now), wl.todos.find((x) => x.id === id)?.bound ? "완료를 풀었습니다. 적어 둔 일지는 그대로입니다." : "완료를 풀고 그때 생긴 일지를 지웠습니다.");
      else dialog(`<h2>완료를 풀까요?</h2><p class="meta">그때 생긴 일지는 ${esc(why)}. 일지는 그대로 두고 할 일만 다시 엽니다.</p><div class="ed-btns"><button value="ok" class="tool-btn primary">할 일만 다시 열기</button><button value="cancel" class="tool-btn">취소</button></div>`,
        () => { commit(reopenTodo(wl, id, isoNow(), true), "할 일을 다시 열었습니다. 일지는 그대로 남겼습니다."); });
    }
    else if (ds.merge) {
      const td = wl.todos.find((x) => x.id === ds.merge)!, ds2 = dupOf(wl, td), gen = wl.entries.find((e) => e.id === td.entryId);
      dialog(`<h2>하나로 합치기: ${esc(td.title)}</h2><p class="meta">완료할 때 생긴 일지(${gen ? `${md(gen.date)} ${esc(gen.text)}` : "–"})를 지우고, 적어 둔 일지에 할 일 완료를 묶습니다. 결과를 적었으면 옮깁니다.</p>
<fieldset class="ed-field wl-bind"><legend>남길 일지</legend>${ds2.map((e, i) => `<label class="ed-check"><input type="radio" name="keep" value="${e.id}"${i === 0 ? " checked" : ""}> ${md(e.date)} ${esc(e.text)}${e.detail?.action?.trim() ? ` · 조치: ${esc(e.detail.action.trim())}` : ""}</label>`).join("")}</fieldset>
<div class="ed-btns"><button value="ok" class="tool-btn primary">합치기</button><button value="cancel" class="tool-btn">취소</button></div>`, (f) => {
        const k = String(new FormData(f).get("keep") ?? "");
        if (k) commit(mergeDone(wl, td.id, k, isoNow()), "하나로 합쳤습니다. 이제 한 번만 셉니다.");
      });
    }
    else if (ds.tdel) { const id = ds.tdel; await commit({ ...wl, todos: wl.todos.map((x) => (x.id === id ? { ...x, deleted: true as const, updatedAt: now } : x)) }); }
    else if (ds.rk) { rKind = ds.rk as ReportKind; rId = null; rEdit = false; prevKeys = undefined; render(); }
    else if (ds.wmove) { const m = Number(ds.wmove); if (!m) wDay = null; else { const nx = addDays(wDay ?? t, m); if (nx <= t) wDay = nx; } render(); }
    else if (ds.fmove) { const nx = addDays(fDay, Number(ds.fmove)); if (nx <= t) { fDay = nx; render(); } }
    else if (ds.rmove) { const { start, end } = periodOf(rKind, rDate); rDate = ds.rmove === "1" ? addDays(end, 1) : addDays(start, -1); rId = null; prevKeys = undefined; render(); }
    else if (ds.up || ds.down) {
      const r = curReport()!, p = aggregate(wl, "year", r.start, r.end), order = [...(r.picks ?? p.achievements.map((u) => u.key))];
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
      else if (ds.ract === "regen") { const x = regenerate(r, wl, now); prevKeys = x.prevKeys; setReport(x.report); await commit(wl, "일지에서 다시 셌습니다. 고친 줄은 그대로입니다."); }
      else if (ds.ract === "copy") { setReport(copyReport(r, wl, newId("r", new Date()), now)); await commit(wl, `${r.version + 1}판 사본을 만들었습니다.`); }
      else if (ds.ract === "confirm") {
        const warn = lint(r, wl);
        const go = () => { const snap = ledgerSnap(r); setReport({ ...confirm(r, buildHtml(r, wl, t, false), isoNow()), ...(Object.keys(snap).length ? { ledgerSeen: snap } : {}) }); rEdit = false; commit(wl, "확정했습니다. 이 판은 이제 바뀌지 않습니다."); };
        if (!warn.length) dialog(`<h2>확정할까요?</h2><p class="meta">확정하면 지금 문서 그대로 얼립니다. 나중에 고치려면 사본(다음 판)을 만듭니다.</p><div class="ed-btns"><button value="ok" class="tool-btn primary">확정</button><button value="cancel" class="tool-btn">취소</button></div>`, go);
        else dialog(`<h2>확정 전에 볼 문구 ${warn.length}개</h2><ul class="wl-lint">${warn.map((w) => `<li><strong>${esc(w.why)}</strong>${w.text ? `<span class="sub">${esc(w.text.slice(0, 120))}</span>` : ""}</li>`).join("")}</ul><div class="ed-btns"><button value="ok" class="tool-btn primary">그래도 확정</button><button value="cancel" class="tool-btn">돌아가서 고치기</button></div>`, go);
      }
    } else if (b.matches("[data-orig]")) {
      const r = curReport()!, key = b.closest<HTMLElement>("li[data-key]")!.dataset.key!, item = r.items.find((x) => x.key === key);
      const edits = { ...r.edits }; delete edits[key]; setReport({ ...r, edits }); if (item) await commit(wl);
    }
  });
  on("change", async (ev, R) => {
    const x = ev.target as HTMLInputElement | HTMLSelectElement, now = isoNow();
    if (x.name === "nextDue") x.form?.querySelectorAll<HTMLElement>("[data-duechip]").forEach((c) => c.setAttribute("aria-pressed", "false"));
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
    }
    else if (x.dataset.area !== undefined && x.value) { await commit(setArea(x.dataset.area, x.value as Area, now), `분야를 ${x.value}(으)로 고쳤습니다. 같은 표현은 다음부터 이 분야로 정합니다.`); }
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
      const r = curReport()!, p = aggregate(wl, "year", r.start, r.end), order = (r.picks ?? p.achievements.map((u) => u.key)).filter((k) => k !== x.dataset.pick);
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
    else if (x.id === "wl-proj-q") {
      // 프로젝트 목록은 자료 계산이 끝난 뒤에 생긴다. 화면을 먼저 그렸으면 찾을 때 채운다.
      const sel = R.querySelector<HTMLSelectElement>("[name=project]")!;
      fillProjects(sel);
      const q = x.value.trim().toLowerCase();
      for (const o of Array.from(sel.options)) o.hidden = !!q && !!o.value && !o.text.toLowerCase().includes(q);
      const first = Array.from(sel.options).find((o) => !o.hidden && o.value);
      sel.value = q ? first?.value ?? "" : sel.value;
    }
    else if (x.id === "wl-case-q") {
      const q = x.value.trim(), sel = R.querySelector<HTMLSelectElement>("[name=caseId]")!;
      for (const o of Array.from(sel.options)) o.hidden = !!q && !!o.value && o.value !== "__new" && !o.text.includes(q);
      const first = Array.from(sel.options).find((o) => !o.hidden && o.value && o.value !== "__new");
      if (q && first) sel.value = first.value;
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
      if ("errors" in r) { f.querySelector("#wl-err")!.textContent = r.errors.join(" "); if (r.errors.some((x) => x.includes("확인해 준 사람") || x.includes("결과"))) f.querySelector(".wl-res")?.setAttribute("open", ""); return; }
      const tid = String(new FormData(f).get("todoId") ?? "");
      const save = async (entry: Entry) => {
        const was = editing;
        editing = null; prefill = {};
        const u = units({ ...wl, entries: [...wl.entries.filter((e) => e.id !== entry.id), entry] }).find((x) => x.entries.some((e) => e.id === entry.id));
        const conf = u ? confirmedWith(wl, u.key) : [];
        const warn = conf.length ? ` 이 성과는 확정한 ${conf.map((c) => `${KIND_LABEL[c.kind]} ${periodLabel(c.kind, c.start, c.end)}`).join(", ")} 보고에 실려 있어 다른 기간에서 다시 세지 않습니다.` : "";
        // 직접 고른 분야가 사이트 판단과 다르면 이 표현을 기억한다(다음에 같은 표현이면 그 분야).
        const g = r.picked && !entry.caseId ? guessArea(entry, wl) : null;
        let next: Worklog = { ...wl, cases: r.newCase ? [...wl.cases, r.newCase] : wl.cases, entries: was ? wl.entries.map((e) => (e.id === was ? entry : e)) : [...wl.entries, entry] };
        if (r.picked && g && g.area !== r.picked) next = learnArea(next, entry.text, r.picked, isoNow());
        let bound = 0;
        if (!was && tid) { next = completeTodoWith(next, tid, entry.id, { date: today(), now: isoNow() }); bound++; }
        if (!was) for (const tid of new FormData(f).getAll("doneTodo").map(String)) { const t0 = next.todos.find((x) => x.id === tid); if (t0?.caseId === entry.caseId) { next = completeTodoWith(next, tid, entry.id, { date: entry.date, now: isoNow() }); bound++; } }
        const aw = entry.areaCheck ? " 분야를 못 정해 「분야 확인 필요」로 두었습니다. 최근 일지에서 추천 분야를 누르세요." : entry.areaWhy ? ` 분야: ${entry.area}(${entry.areaWhy}).` : "";
        await commit(next, (was ? "고쳤습니다." : `기록했습니다${entry.caseId ? "(사안에 이어짐)" : ""}.${bound ? ` 할 일 ${bound}건도 이 일지로 완료했습니다.` : ""}`) + aw + warn);
        if (R === dr) { if (more) { drNote = note; renderDrawer(); } else { closeDrawer(); opts.drawer!.saved(note); } }
        else if (more) setTimeout(() => el.querySelector<HTMLInputElement>("#wl-form [name=text]")?.focus(), 0);
      };
      // 구분이 정기인데 결과·성과 유형을 적으면 이슈·개선으로 바꿀지 묻는다(자동으로 바꾸지 않음, 검토 결정 라-4).
      const d0 = r.entry.detail;
      if (r.entry.kind === "정기" && !r.entry.caseId && (d0?.result?.trim() || d0?.impact)) {
        dialog(`<h2>구분을 바꿀까요?</h2><p class="meta">구분이 「정기」면 결과·성과 유형을 적어도 성과로 세지 않습니다(운영 실적으로만 셉니다).</p>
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
      if (every === "week" && day > 7) { note = "매주는 월~일요일 중에서 고르세요."; render(); return; }
      const month = Number(fd.get("month")) || 1;
      if (every === "quarter" && month > 3) { note = "분기는 첫째~셋째 달 중에서 고르세요(예: 부가세 = 첫째 달 25일)."; render(); return; }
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
    wl = r.wl; note = r.note;
    const next = syncRoutineTodos(syncNextTodos(wl, isoNow(), () => newId("t", new Date())), today(), isoNow(), () => newId("t", new Date()));
    if (next !== wl) await commit(next); else { render(); opts.onChange?.(); }
  });
  return {
    store, ready, openDrawer: () => openDrawer(), closeDrawer,
    todos: () => { const t = today(), L = todoList(wl, t); return { open: L.open.filter((x) => !x.fromRoutine || !x.due || x.due <= addDays(t, 7)), doneToday: L.done.filter((x) => x.doneOn === t).length }; },
    madeTransfer: (pd) => (wl.events ?? []).some((e) => e.type === "이체 파일" && e.due === pd),
    finishTodo(id) { const td = wl.todos.find((x) => x.id === id && !x.doneOn); if (td) openDrawer({ todoId: td.id, text: td.title, caseId: td.caseId ?? null, ...(td.kind ? { kind: td.kind } : {}), ...(td.area ? { area: td.area } : {}) }); },
    todayCount: () => wl.entries.filter((e) => !e.deleted && e.date === today()).length,
    setData(f: FactsOf | null) { facts = f; setFacts(f); if (location.hash.startsWith("#log")) render(); },
    async update(f) { await ready; const next = f(wl); if (next !== wl) await commit(next); },
    homeAlert() {
      const t = today(), L = todoList(wl, t);
      const late = units(wl).filter((u) => stateAt(u, t) !== "결과 확인" && stateAt(u, t) !== "끝남").map((u) => latestNext(u, t)).filter((n) => n?.due && n.due < t).length;
      const n = L.overdue.length;
      return n || late ? `<p class="wl-alert"><a href="#log/todo">기한 지난 할 일 ${n}건${late && late !== n ? ` · 사안 다음 조치 ${late}건` : ""}</a></p>` : "";
    },
  };
}
