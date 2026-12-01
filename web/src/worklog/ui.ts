// 「업무일지」 메뉴: 기록 · 할 일 · 사안 · 업무 보고. 맨 위에 요약 숫자(서로 더하지 않음).
// 흐름(사용자 요청): 짧게 기록 → 같은 사안에 이어서 기록 → 기간 고르면 초안 → 고치기 → 확정(사본으로만 다시 고침).
import { esc } from "../report/format";
import type { Backend } from "../localstore";
import {
  AREAS, MONEY_IN, DECISION_OUTCOMES, EVIDENCE_KEYS, TRIGGERS, IMPACTS, IMPACT_HINT, IMPACT_TITLE, KINDS, KIND_HINT, KIND_LABEL, REDO_CAUSES, ROLES, emptyWorklog, entryKind, entryProblems, newId,
  type Area, type Case, type EvidenceKey, type Routine, type Todo, type Detail, type Entry, type Evidence, type Metric, type Qty, type Report, type ReportKind, type WorkKind, type Worklog,
} from "./model";
import { aggregate, confirmedWith, md, nestByCase, pendingDecision, periodLabel, periodOf, addDays, rootOf, stateAt, units, latestNext, type Unit } from "./aggregate";
import { confirm, copyReport, editLine, isStale, lines, lint, newReport, orphanEdits, regenerate } from "./draft";
import { buildHtml, deadlineTable, reportHtml } from "./paper";
import { bindCandidates, completeTodo, completeTodoWith, dupOf, liveParts, mergeDone, partTodo, reopenGuard, reopenTodo, syncNextTodos, todoList } from "./todos";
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
const isoNow = () => new Date().toISOString();
const todayIso = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date());

export interface WorklogPage { setData(f: FactsOf | null): void; store: WorklogStore; ready: Promise<void>; update(f: (wl: Worklog) => Worklog): Promise<void>; homeAlert(): string }

export function mountWorklog(el: HTMLElement, backend: Backend, opts: { today?: () => string; fetchFn?: typeof fetch; onChange?: () => void } = {}): WorklogPage {
  const today = opts.today ?? todayIso;
  const store = makeWorklogStore(backend, opts.fetchFn);
  let wl: Worklog = emptyWorklog();
  let note = "";
  let editing: string | null = null;           // 고치는 일지 id
  let prefill: Partial<Entry> & { detailOpen?: boolean } = {};
  // 기록 화면 목록: null = 최근 30건, 날짜 = 그날 일지만(사용자 2026-11-30 「전날이나 지정한 날짜의 업무일지는?」).
  let wDay: string | null = null;
  let fDay = today(), rKind: ReportKind = "week", rDate = today(), rId: string | null = null, rEdit = false, prevKeys: Set<string> | undefined;
  let caseQ = "";
  let facts: FactsOf | null = null;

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
<div class="fig"><dt>이번 달 주요 성과<small>결과까지 확인된 이슈·개선</small></dt><dd>${nf(monthA)}건</dd></div>
<div class="fig${over ? " is-warn" : ""}"><dt>기한 지난 할 일<small>${over ? "할 일에서 확인" : "없음"}</small></dt><dd>${nf(over)}건</dd></div>
</dl>`;
  }

  // ───────── 기록 ─────────
  const qtyRow = (q?: Qty) => `<div class="wl-line"><input name="qi" list="wl-qitems" placeholder="항목(예: 전표)" value="${esc(q?.item ?? "")}" aria-label="처리 항목"><input name="qa" type="number" min="0" step="any" inputmode="decimal" placeholder="수량" value="${q ? q.amount : ""}" aria-label="수량"><input name="qu" list="wl-qunits" placeholder="단위(건)" value="${esc(q?.unit ?? "")}" aria-label="단위"></div>`;
  const evRow = (x?: Evidence) => `<div class="wl-line wl-ev"><select name="ek" aria-label="근거 종류">${opt("", "링크·이름", !x?.key)}${EVIDENCE_KEYS.map((k) => opt(k, `${k} 번호`, x?.key?.kind === k)).join("")}</select><input name="eu" placeholder="번호 또는 링크(전표는 날짜-번호, 예: 2026-11-03-12)" value="${esc(x?.key?.id ?? x?.url ?? "")}" aria-label="번호 또는 링크"><input name="el" placeholder="이름(선택)" value="${esc(x?.label ?? "")}" aria-label="근거 이름"></div>`;
  const mRow = (x?: Metric) => `<div class="wl-line"><input name="mn" placeholder="지표(예: 마감 소요)" value="${esc(x?.name ?? "")}" aria-label="지표 이름"><input name="mb" type="number" step="any" placeholder="전" value="${x?.before ?? ""}" aria-label="전"><input name="ma" type="number" step="any" placeholder="후(또는 값)" value="${x?.after ?? x?.value ?? ""}" aria-label="후"><input name="mu" placeholder="단위(일)" value="${esc(x?.unit ?? "")}" aria-label="지표 단위"></div>`;

  function writeForm() {
    const e: Partial<Entry> = editing ? wl.entries.find((x) => x.id === editing) ?? {} : prefill;
    const d: Detail = e.detail ?? {};
    const kind: WorkKind = (e.kind ?? (e.caseId ? caseOf(e.caseId)?.kind : undefined) ?? "정기") as WorkKind;
    const open = cases().filter((c) => !c.endedOn);
    const detailOpen = !!(prefill.detailOpen || (editing && Object.keys(d).length));
    // 분야: 새로 쓸 때는 「자동」(사이트가 정함, 사용자 2026-11-30). 고칠 때는 그 일지의 분야(자동으로 정한 것이면 자동).
    const areaSel = editing ? (e.areaWhy ? "" : e.area ?? "") : prefill.area ?? "";
    return `<form class="wl-form" id="wl-form" novalidate>
<h2>${editing ? "일지 고치기" : "오늘 한 일 기록"}</h2>
<div class="wl-grid">
 <label class="ed-field"><span>날짜</span><input type="date" name="date" required value="${esc(e.date ?? today())}"></label>
 <label class="ed-field"><span>분야</span><select name="area">${opt("", "자동(사이트가 정함)", !areaSel)}${AREAS.map((a) => opt(a, a, a === areaSel)).join("")}</select><span class="meta" id="wl-area-why">${esc(areaHint(e.text ?? "", e.caseId ?? null))}</span></label>
</div>
<div class="ed-field"><span class="lab">구분</span><div class="seg wl-seg" role="group" aria-label="구분">${KINDS.map((k) => `<button type="button" class="seg-btn" data-kind="${k}" aria-pressed="${k === kind}">${k}</button>`).join("")}</div>
<input type="hidden" name="kind" value="${kind}"><p class="meta" id="wl-kind-hint">${esc(KIND_HINT[kind])}${kind === "정기" ? "" : " · 결과까지 확인되면 성과로 셉니다."}</p></div>
<label class="ed-field"><span>오늘 한 일</span><input name="text" required value="${esc(e.text ?? "")}" placeholder="예: 12월 2주 지급 대량이체 파일 작성"></label>
<datalist id="wl-qitems">${[...new Set(wl.entries.filter((x) => !x.deleted).flatMap((x) => x.qty.map((q) => q.item.trim())))].map((v) => opt(v)).join("")}</datalist>
<datalist id="wl-qunits">${[...new Set(["건", ...wl.entries.flatMap((x) => x.qty.map((q) => q.unit.trim()))])].map((v) => opt(v)).join("")}</datalist>
<div class="ed-field"><span class="lab">처리량(선택, 전에 쓴 항목에서 고르세요. 글자가 같은 항목·단위끼리만 합칩니다)</span><div id="wl-qty">${(e.qty?.length ? e.qty : [undefined]).map(qtyRow).join("")}</div><button type="button" class="link-btn" data-add="qty">+ 처리량 더하기</button></div>
<div class="ed-field"><span class="lab">사안(이슈·개선을 여러 날 이어 쓸 때)</span>
 <div class="wl-grid"><input type="search" id="wl-case-q" placeholder="사안 찾기" aria-label="사안 찾기">
 <select name="caseId" aria-label="사안">${opt("", "사안 없음")}${open.map((c) => opt(c.id, `${c.title} (${c.kind ?? "이슈"})`, c.id === e.caseId)).join("")}${opt("__new", "+ 새 사안 만들기")}</select></div>
 <input name="caseTitle" placeholder="새 사안 제목(비우면 오늘 한 일)" hidden aria-label="새 사안 제목"></div>
${editing ? "" : caseTodos(e.caseId ?? null)}
<label class="ed-field ed-check"><input type="checkbox" name="redo"${e.redo ? " checked" : ""}> 재작업(남의 잘못·원자료 오류 등으로 다시 한 작업)</label>
<div class="wl-redo"${e.redo ? "" : " hidden"}><div class="wl-grid">
 <label class="ed-field"><span>원인</span><select name="redoCause">${REDO_CAUSES.map((c) => opt(c, c, c === e.redo?.cause)).join("")}</select></label>
 <label class="ed-field"><span>부서(선택)</span><input name="redoDept" value="${esc(e.redo?.dept ?? "")}" placeholder="예: 영업팀"></label></div>
 <label class="ed-field"><span>메모(보고서·인쇄에 안 나감)</span><input name="redoMemo" value="${esc(e.redo?.memo ?? "")}"></label></div>
<details class="wl-more"${detailOpen ? " open" : ""}><summary>상세 기록(선택)</summary>
 <label class="ed-field"><span>대상과 범위</span><input name="scope" value="${esc(d.scope ?? "")}" placeholder="예: 12월 지급요청 48건"></label>
 <label class="ed-field"><span>발견한 문제·판단이 필요했던 이유</span><textarea name="problem" rows="2">${esc(d.problem ?? "")}</textarea></label>
 <div class="wl-grid"><label class="ed-field"><span>내 판단·조치</span><textarea name="action" rows="2">${esc(d.action ?? "")}</textarea></label>
 <label class="ed-field"><span>내 역할</span><select name="role">${opt("", "고르지 않음")}${ROLES.map((r) => opt(r, r, r === d.role)).join("")}</select></label></div>
 <div class="wl-grid"><label class="ed-field"><span>확인된 결과</span><input name="result" value="${esc(d.result ?? "")}" placeholder="확인한 것만"></label>
 <label class="ed-field"><span>결과 확인일</span><input type="date" name="resultDate" max="${today()}" value="${esc(d.resultDate ?? "")}"></label></div>
 <div class="wl-grid3"><label class="ed-field"><span>시작 계기(선택)</span><select name="trigger">${opt("", "고르지 않음")}${TRIGGERS.map((x) => opt(x, x === "스스로" ? "스스로(지시·요청 없이 찾거나 먼저 처리)" : x, x === d.trigger)).join("")}</select></label>
 <label class="ed-field"><span>대표께 알린 날</span><input type="date" name="toldOn" value="${esc(d.toldOn ?? "")}"></label>
 <label class="ed-field"><span>대표가 묻거나 지시한 날</span><input type="date" name="askedOn" value="${esc(d.askedOn ?? "")}"></label></div>
 <div class="ed-field"><span class="lab">성과 유형(결과를 적을 때 하나)</span><div class="wl-grid">
  <select name="impType" aria-label="성과 유형">${opt("", "고르지 않음")}${IMPACTS.map((x) => opt(x, IMPACT_TITLE[x], x === d.impact?.type)).join("")}</select>
  <select name="impSt" aria-label="금액 상태"${d.impact && MONEY_IN.includes(d.impact.type) ? "" : " hidden"}>${opt("", "금액 상태")}${opt("결정", "결정(아직 안 들어옴·신고 전 예상)", d.impact?.status === "결정")}${opt("확정", "확정(입금 전표·신고서 있음)", d.impact?.status === "확정")}</select>
  <input name="impAmt" type="number" min="0" step="1" inputmode="numeric" placeholder="금액(원, 원자료 값)" value="${d.impact?.amount ?? ""}" aria-label="금액">
  <input name="impBasis" placeholder="금액의 원자료(예: 이체 파일 12/5)" value="${esc(d.impact?.basis ?? "")}" aria-label="금액 근거"></div>
  <p class="meta" id="wl-imp-hint">${d.impact ? esc(IMPACT_HINT[d.impact.type]) : "보고서는 이 묶음으로 제목을 답니다. 금액은 절감·수익으로 바꾸지 않고 원자료 값 그대로."}</p></div>
 <div class="ed-field"><span class="lab">수치(전→후)</span><div id="wl-met">${(d.metrics?.length ? d.metrics : [undefined]).map(mRow).join("")}</div><button type="button" class="link-btn" data-add="met">+ 수치 더하기</button></div>
 <div class="ed-field"><span class="lab">근거</span><div id="wl-ev">${(d.evidence?.length ? d.evidence : [undefined]).map(evRow).join("")}</div><button type="button" class="link-btn" data-add="ev">+ 근거 더하기</button></div>
 <div class="wl-grid3"><label class="ed-field"><span>다음 조치</span><input name="nextWhat" value="${esc(d.next?.what ?? "")}"></label>
 <label class="ed-field"><span>담당</span><input name="nextWho" value="${esc(d.next?.who ?? "")}" placeholder="나"></label>
 <label class="ed-field"><span>기한</span><input type="date" name="nextDue" value="${esc(d.next?.due ?? "")}"></label></div>
 <label class="ed-field"><span>필요한 경영진 결정</span><input name="decisionNeeded" value="${esc(d.decisionNeeded ?? "")}"></label>
 <div class="wl-grid4"><label class="ed-field"><span>받은 결정: 누가</span><input name="decBy" value="${esc(d.decision?.by ?? "")}" placeholder="대표이사"></label>
 <label class="ed-field"><span>무엇을</span><input name="decWhat" value="${esc(d.decision?.what ?? "")}"></label>
 <label class="ed-field"><span>결과</span><select name="decOut">${DECISION_OUTCOMES.map((x) => opt(x, x, x === d.decision?.outcome)).join("")}</select></label>
 <label class="ed-field"><span>날짜</span><input type="date" name="decDate" value="${esc(d.decision?.date ?? "")}"></label></div>
</details>
<p class="tool-msg wl-err" id="wl-err" role="alert"></p>
<div class="ed-btns"><button type="submit" class="tool-btn primary">저장</button>${editing || Object.keys(prefill).length ? `<button type="button" class="tool-btn" data-act="new">새로 쓰기</button>` : ""}</div>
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
    const evidence: Evidence[] = el.map((label, i) => {
      const k = ek[i] as EvidenceKey | "", v = eu[i] ?? "";
      return k ? { label: label || `${k} ${v}`, url: "", key: { kind: k, id: v, ...(k === "전표" ? seenOf(v) : {}) } } : { label: label || (v ? "링크" : ""), url: v };
    }).filter((x) => x.label || x.url);
    const mn = all("mn"), mb = all("mb"), ma = all("ma"), mu = all("mu");
    const metrics: Metric[] = mn.map((name, i) => ({ name, before: mb[i] ? Number(mb[i]) : null, after: ma[i] && mb[i] ? Number(ma[i]) : null, value: ma[i] && !mb[i] ? Number(ma[i]) : null, unit: mu[i] ?? "" })).filter((m) => m.name);
    const d: Detail = {};
    for (const k of ["scope", "problem", "action", "result", "resultDate", "decisionNeeded"] as const) if (s(k)) d[k] = s(k);
    if (s("role")) d.role = s("role") as Detail["role"];
    if (metrics.length) d.metrics = metrics;
    if (evidence.length) d.evidence = evidence;
    if (s("nextWhat")) d.next = { what: s("nextWhat"), who: s("nextWho"), due: s("nextDue") };
    if (s("decBy") || s("decWhat") || s("decDate")) d.decision = { by: s("decBy"), what: s("decWhat"), outcome: s("decOut") as never, date: s("decDate") };
    if (s("trigger")) d.trigger = s("trigger") as Detail["trigger"];
    if (s("toldOn")) d.toldOn = s("toldOn");
    if (s("askedOn")) d.askedOn = s("askedOn");
    if (s("impType")) d.impact = { type: s("impType") as never, ...(s("impAmt") ? { amount: Number(s("impAmt")) } : {}), ...(s("impBasis") ? { basis: s("impBasis") } : {}), ...(s("impSt") && MONEY_IN.includes(s("impType") as never) ? { status: s("impSt") as "결정" | "확정" } : {}) };
    let caseId: string | null = s("caseId") || null, newCase: Case | null = null;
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
      ...(Object.keys(d).length ? { detail: d } : {}), createdAt: old?.createdAt ?? now, updatedAt: now };
    const errors = entryProblems(entry, today());
    if (s("decBy") && !s("decWhat")) errors.push("받은 결정은 무엇을 결정했는지도 적으세요.");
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
    // 「이어서 기록」한 일지는 원래 건 아래에 들여 보인다. 원래 건이 목록 밖이면 원래 건 머리줄을 먼저 단다(사용자 2026-12-01).
    const shown = new Set(recent.map((e) => e.id)), heads = new Set<string>();
    const list = recent.length ? `<ul class="wl-list">${nestByCase(recent).map((e) => {
      const u = us.get(e.id), st = u ? stateAt(u, t) : null, c = caseOf(e.caseId), r = rootOf(wl, e);
      const head = r && !shown.has(r.id) && !heads.has(r.id) ? (heads.add(r.id), `<li class="wl-root"><span class="wl-date">${md(r.date)}</span><span class="wl-text"><span class="wl-tag">원래 건</span> ${esc(r.text)}${c ? `<span class="meta wl-sub">사안: ${esc(c.title)}</span>` : ""}</span></li>`) : "";
      return `${head}<li class="${[e.id === editing ? "is-editing" : "", r ? "wl-child" : ""].filter(Boolean).join(" ")}"><span class="wl-date">${md(e.date)}</span><span class="wl-text"><span class="wl-tag">${entryKind(e, c)}</span> ${esc(e.text)}${e.qty.length ? ` <span class="meta">(${e.qty.map((q) => `${esc(q.item)} ${nf(q.amount)}${esc(q.unit)}`).join(", ")})</span>` : ""}${e.redo ? ` <span class="wl-tag">재작업</span>` : ""}
<span class="meta wl-sub">${areaCell(e)}${c ? ` · 사안: ${esc(c.title)}` : ""}${st && st !== "진행 중" ? ` · ${st}` : ""}${e.fromEvent ? " · 사이트 기록" : ""}${writtenLater(e) ? " · 나중에 적음" : ""}</span>${factLines(e)}</span>
<span class="wl-acts"><button type="button" class="link-btn" data-edit="${e.id}">고치기</button>${c && !c.endedOn ? `<button type="button" class="link-btn" data-cont="${c.id}">이어서</button>` : ""}${!c && entryKind(e) !== "정기" && !e.detail?.result?.trim() ? `<button type="button" class="link-btn" data-eend="${e.id}">${e.endedOn ? "다시 열기" : "성과 없이 끝냄"}</button>` : ""}<button type="button" class="link-btn" data-del="${e.id}">지우기</button></span></li>`;
    }).join("")}</ul>` : (wDay ? `<p class="meta">${md(wDay)}에 적은 일지가 없습니다.</p>` : `<p class="meta">아직 적은 일지가 없습니다. 위 세 칸만 채워도 됩니다.</p>`);
    const chk = wl.entries.filter((e) => !e.deleted && e.areaCheck).length;
    return `${candHtml}<section class="block">${writeForm()}</section><section class="block"><div class="block-head"><h2>${wDay ? `${md(wDay)} 일지` : "최근 일지"}</h2><span class="count">${wDay ? `${nf(recent.length)}건 · 전체 ` : ""}${nf(live.length)}건${chk ? ` · 분야 확인 필요 ${chk}` : ""}</span></div>${nav}${list}</section>`;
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
    const done = L.done.slice(0, 10).map((x) => `<li class="is-done"><button type="button" class="wl-box is-on" data-undo="${x.id}" aria-label="완료 풀기: ${esc(x.title)}">✓</button><span class="wl-text">${esc(x.title)}<span class="meta wl-sub">${md(x.doneOn!)} 완료${x.doneFor && x.doneFor !== x.doneOn ? ` · 처리일 ${md(x.doneFor)}(고침)` : ""}${(() => { const d = todoLead(wl, x); return d === null ? "" : x.fromRoutine ? ` · 자료 받은 뒤 ${leadText(d)}` : ` · 등록 후 ${leadText(d)}`; })()} · 일지 1건</span>${dupOf(wl, x).length ? `<span class="meta wl-sub wl-dup"><strong class="wl-warn">같은 일을 일지에 따로 적어 두어 두 번 셉니다</strong> <button type="button" class="link-btn" data-merge="${x.id}">하나로 합치기</button></span>` : ""}${parts(x)}${got(x)}${x.fromRoutine ? `<label class="wl-got meta">기한 판정용 처리일 <input type="date" data-dfor="${x.id}" value="${x.doneFor ?? x.doneOn}" max="${x.doneOn}" aria-label="${esc(x.title)}: 처리일 고치기"></label>` : ""}</span></li>`).join("");
    return `<section class="block"><form class="wl-form" id="wl-todo-form"><h2>할 일 더하기</h2>
<div class="wl-grid"><label class="ed-field"><span>할 일</span><input name="title" required placeholder="예: 12월 법인카드 미확정 전표 확인"></label>
<label class="ed-field"><span>기한(선택)</span><input type="date" name="due"></label></div>
<div class="wl-grid"><label class="ed-field"><span>구분</span><select name="kind">${KINDS.map((k) => opt(k)).join("")}</select></label>
<label class="ed-field"><span>분야</span><select name="area">${opt("", "자동(사이트가 정함)")}${AREAS.map((a) => opt(a)).join("")}</select></label></div>
<p class="meta">체크하면 그날 일지 1건이 생깁니다. 할 일 자체는 성과로 세지 않습니다.</p>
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
      return `<li><span class="wl-text"><strong>${esc(c.title)}</strong> <span class="wl-tag">${c.kind ?? "이슈"}</span> <span class="wl-tag${st === "결정 대기" ? " is-warn" : ""}">${st}</span>
<span class="meta wl-sub">${esc(c.area)} · 일지 ${u.entries.length}건${first ? ` · ${md(first)}${last !== first ? `~${md(last!)}` : ""}` : ""}${u.confirmedOn ? ` · 결과 확인 ${md(u.confirmedOn)}` : ""}${need ? ` · 필요한 결정: ${esc(need)}` : ""}${nx ? ` · 다음: ${esc(nx.what)}${nx.due ? `(${md(nx.due)})` : ""}` : ""}</span>
${span ? `<span class="meta wl-sub">점검 「${esc(span.title)}」: ${span.found ? `${md(span.found)} 어긋남` : "어긋난 기록 없음"}${span.resolved ? ` → ${md(span.resolved)} 다시 맞음` : ""}</span>` : ""}</span>
<span class="wl-acts">${!c.endedOn ? `<button type="button" class="tool-btn" data-cont="${c.id}">이어서 기록</button>` : ""}<button type="button" class="link-btn" data-crename="${c.id}">제목 고치기</button>${span?.resolved && !u.confirmedOn ? `<button type="button" class="link-btn" data-res="${c.id}">${md(span.resolved)}로 결과 적기</button>` : ""}
${checks.length ? `<select data-chk="${c.id}" aria-label="점검 잇기">${opt("", "점검 잇기 없음")}${checks.map(([id, v]) => opt(id, v.title, id === c.checkId)).join("")}</select>` : ""}
${c.endedOn ? `<button type="button" class="link-btn" data-end="${c.id}">다시 열기</button>` : u.confirmedOn ? "" : `<button type="button" class="link-btn" data-end="${c.id}">성과 없이 끝냄</button>`}</span></li>`;
    };
    return `<section class="block"><div class="block-head"><h2>사안</h2><span class="count">${nf(cases().length)}건</span></div>
<p class="meta">여러 날 이어지는 이슈·개선. 제목이 같아도 저절로 합치지 않습니다.</p>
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
  function reportPart() {
    const t = today(), { start, end } = periodOf(rKind, rDate), rs = reportsOf(rKind, start), r = curReport();
    const nav = `<div class="seg" role="group" aria-label="보고 종류">${(["week", "month", "year"] as const).map((k) => `<button type="button" class="seg-btn" data-rk="${k}" aria-pressed="${k === rKind}">${KIND_LABEL[k]}</button>`).join("")}</div>
<div class="wl-period"><button type="button" class="tool-btn" data-rmove="-1" aria-label="앞 기간">‹</button><strong>${periodLabel(rKind, start, end)}</strong><button type="button" class="tool-btn" data-rmove="1" aria-label="다음 기간">›</button>
${rs.length > 1 ? `<select id="wl-rver" aria-label="판">${rs.map((x) => opt(x.id, `${x.version}판 ${x.confirmed ? `확정 ${md(x.confirmed.at.slice(0, 10))}` : "초안"}`, x.id === r?.id)).join("")}</select>` : ""}</div>`;
    const extra = rKind === "week" ? wrapHtml(start) : rKind === "month" ? `<form class="wl-form wl-close no-print" id="wl-close-form"><label class="ed-field"><span>${+start.slice(5, 7)}월 결산 소요일(달에 한 번, 월별 관리 지표에 씀)</span><span class="wl-inline"><input name="closeDays" type="number" min="0" step="1" inputmode="numeric" value="${wl.months?.[start.slice(0, 7)]?.closeDays ?? ""}" aria-label="월 결산 소요일"><button type="submit" class="tool-btn">저장</button></span></label></form>` : "";
    if (!r) return `<section class="block no-print">${nav}${extra}<p class="meta">이 기간 보고서가 아직 없습니다. 일지에서 다시 세어 초안을 만듭니다(주간을 이어 붙이지 않음).</p><div class="ed-btns"><button type="button" class="tool-btn primary" data-ract="new">초안 만들기</button></div></section><dialog class="ed-dialog" id="wl-dialog"></dialog>`;
    const conf = !!r.confirmed;
    const after = conf ? wl.entries.filter((e) => e.date >= start && e.date <= end && e.updatedAt > r.confirmed!.at).length : 0;
    // 확정 뒤 장부 바뀜: 확정본은 그대로 두고 알림만(사용자 2026-11-30 「이미 입력된 전표가 나중에 수정되는 건?」).
    const lgMoved = conf && r.ledgerSeen && getLedger() ? Object.entries(r.ledgerSeen).map(([k, was]) => ({ was, now: checkVoucher(getLedger(), k).text })).filter((x) => x.now !== x.was) : [];
    const tools = `<div class="tool-row wl-rtools">${conf ? `<span class="meta">${md(r.confirmed!.at.slice(0, 10))} 확정본 · 고치려면 사본을 만드세요${after ? ` · <strong class="wl-warn">확정 뒤 더하거나 고친 기록 ${after}건</strong>(사본에 반영)` : ""}</span><button type="button" class="tool-btn" data-ract="copy">사본 만들기</button>${lgMoved.length ? `<p class="meta"><strong class="wl-warn">확정 뒤 장부 바뀜 ${lgMoved.length}건</strong>(확정본은 그대로): ${lgMoved.map((x) => `${esc(x.was)} → ${x.now ? esc(x.now) : "장부에서 삭제됨"}`).join("; ")}</p>` : ""}`
      : `<button type="button" class="tool-btn" data-ract="edit" aria-pressed="${rEdit}">${rEdit ? "고치기 끝" : "줄 고치기"}</button>${isStale(r, wl) ? `<strong class="wl-warn">초안 뒤 일지가 바뀜 · 다시 만들기 필요</strong>` : ""}<button type="button" class="tool-btn" data-ract="regen">다시 만들기</button><button type="button" class="tool-btn primary" data-ract="confirm">확정</button>`}
<button type="button" class="tool-btn" data-ract="print">인쇄</button></div>`;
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
    return `<section class="block no-print">${nav}${tools}${extra}</section>${picks}<div class="report-doc wl-paper">${reportHtml(r, wl, t)}</div>${editor}
${dl ? `<section class="block no-print"><h2>정기 운영 기한표(사이트 기록)</h2>${dl}</section>` : ""}<dialog class="ed-dialog" id="wl-dialog"></dialog>`;
  }
  /** 금요일 마무리(나-2): 주간 초안 전에 한 화면. */
  function wrapHtml(start: string) {
    const t = today(), w = wrapUp(wl, start, t);
    if (!w.empty.length && !w.noResult.length && !w.overdue.length) return `<p class="meta wl-wrap">이번 주 마무리: 빠진 날·결과 안 적은 일·기한 지난 할 일 없음.</p>`;
    return `<div class="wl-wrap"><h3 class="wl-h3">이번 주 마무리(초안 전에)</h3><ul>
${w.empty.length ? `<li>기록 없는 날: ${w.empty.map((d) => `<button type="button" class="link-btn" data-wday="${d}">${md(d)}</button>`).join(" ")}</li>` : ""}
${w.noResult.length ? `<li>결과 안 적은 이슈·개선: ${w.noResult.map((u) => u.case ? `<button type="button" class="link-btn" data-cont="${u.case.id}">${esc(u.title)}</button>` : `<button type="button" class="link-btn" data-edit="${u.entries[0]!.id}">${esc(u.title)}</button>`).join(" ")}</li>` : ""}
${w.overdue.length ? `<li>기한 지난 할 일 ${w.overdue.length}건: <a href="#log/todo">할 일 보기</a></li>` : ""}</ul></div>`;
  }
  function yearPicks(r: Report) {
    const p = aggregate(wl, "year", r.start, r.end);
    if (!p.achievements.length) return "";
    const order = r.picks ?? p.achievements.map((u) => u.key);
    const rest = p.achievements.filter((u) => !order.includes(u.key));
    const row = (u: Unit, on: boolean, i: number) => `<li><label class="ed-check"><input type="checkbox" data-pick="${esc(u.key)}"${on ? " checked" : ""}> ${esc(u.title)}</label>${on ? `<span class="wl-acts"><button type="button" class="link-btn" data-up="${i}" aria-label="위로">↑</button><button type="button" class="link-btn" data-down="${i}" aria-label="아래로">↓</button></span>` : ""}</li>`;
    const on = order.map((k) => p.achievements.find((u) => u.key === k)).filter((u): u is Unit => !!u);
    return `<section class="block no-print"><h2>대표 사례 고르기·순서</h2><ol class="wl-list">${on.map((u, i) => row(u, true, i)).join("")}${rest.map((u) => row(u, false, -1)).join("")}</ol></section>`;
  }

  // ───────── 그리기 ─────────
  function render() {
    const p = part();
    el.innerHTML = `<div class="wl">${figs()}
<nav class="seg wl-parts no-print" aria-label="업무일지">${PARTS.map(([k, l]) => `<a class="seg-btn" href="#log/${k}" aria-pressed="${k === p}">${l}</a>`).join("")}</nav>
${note ? `<p class="tool-msg no-print" role="status">${esc(note)}</p>` : ""}
${p === "write" ? writePart() : p === "todo" ? todoPart() : p === "case" ? casePart() : p === "flow" ? flowPart() : reportPart()}</div>`;
  }

  function setReport(r: Report) { wl = { ...wl, reports: wl.reports.some((x) => x.id === r.id) ? wl.reports.map((x) => (x.id === r.id ? r : x)) : [...wl.reports, r] }; rId = r.id; }
  function dialog(html: string, onOk: (f: HTMLFormElement, btn?: HTMLButtonElement | null) => void) {
    const d = el.querySelector<HTMLDialogElement>("#wl-dialog") ?? el.appendChild(Object.assign(document.createElement("dialog"), { className: "ed-dialog", id: "wl-dialog" }));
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
  function goWrite(pre: typeof prefill) { prefill = pre; editing = null; if (part() !== "write") location.hash = "#log/write"; else render(); setTimeout(() => el.querySelector<HTMLInputElement>("#wl-form [name=text]")?.focus(), 0); }

  // ───────── 누르기 ─────────
  el.addEventListener("click", async (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLElement>("button, a.seg-btn");
    if (!b) return;
    const ds = b.dataset, now = isoNow(), t = today();
    if (ds.kind) {
      const f = b.closest("form")!; (f.querySelector("[name=kind]") as HTMLInputElement).value = ds.kind;
      f.querySelectorAll<HTMLElement>("[data-kind]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
      f.querySelector("#wl-kind-hint")!.textContent = KIND_HINT[ds.kind as WorkKind] + (ds.kind === "정기" ? "" : " · 결과까지 확인되면 성과로 셉니다.");
    } else if (ds.add) {
      const box = el.querySelector(ds.add === "qty" ? "#wl-qty" : ds.add === "met" ? "#wl-met" : "#wl-ev")!;
      box.insertAdjacentHTML("beforeend", ds.add === "qty" ? qtyRow() : ds.add === "met" ? mRow() : evRow());
    } else if (ds.act === "new") { editing = null; prefill = {}; render(); }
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
      const td = wl.todos.find((x) => x.id === ds.done)!, cands = bindCandidates(wl, td);
      dialog(`<h2>완료: ${esc(td.title)}</h2>
<p class="meta">완료를 누른 지금(${md(t)})을 완료일로 기록합니다.</p>
${cands.length ? `<fieldset class="ed-field wl-bind"><legend>이 일을 이미 일지에 적었나요? 한 일은 한 번만 셉니다.</legend>${cands.map((e, i) => `<label class="ed-check"><input type="radio" name="bind" value="${e.id}"${i === 0 ? " checked" : ""}> 적어 둔 일지로 완료: ${md(e.date)} ${esc(e.text)}</label>`).join("")}<label class="ed-check"><input type="radio" name="bind" value=""> 새 일지로 적기</label></fieldset>` : ""}
<div class="ed-field"><label>확인된 결과(선택)</label><input name="result" placeholder="확인한 것만"><span class="sub">적으면 ${td.kind && td.kind !== "정기" ? "성과로 셉니다" : "그 일지에 결과로 남습니다(정기 업무는 성과로 세지 않음)"}.</span></div>
<div class="ed-btns"><button value="ok" class="tool-btn primary">완료</button><button value="cancel" class="tool-btn">취소</button></div>`, (f) => {
        const fd = new FormData(f), bind = String(fd.get("bind") ?? "");
        if (bind) { commit(completeTodoWith(wl, td.id, bind, { date: today(), result: String(fd.get("result") ?? ""), now: isoNow() }), "적어 둔 일지로 완료했습니다(새 일지 없음)."); return; }
        const id = newId("e", new Date());
        commit(autoArea(completeTodo(wl, td.id, { date: today(), area: td.area ?? "기타", result: String(fd.get("result") ?? ""), now: isoNow(), entryId: id }), id, !td.area), "완료하고 일지 1건을 남겼습니다.");
      });
    } else if (ds.undo) {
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
  el.addEventListener("change", async (ev) => {
    const x = ev.target as HTMLInputElement | HTMLSelectElement, now = isoNow();
    if (x.name === "redo") el.querySelector<HTMLElement>(".wl-redo")!.hidden = !(x as HTMLInputElement).checked;
    else if (x.name === "caseId") {
      (el.querySelector("[name=caseTitle]") as HTMLInputElement).hidden = x.value !== "__new";
      const box = el.querySelector<HTMLElement>("#wl-ctodo");
      if (box) { let any = false; box.querySelectorAll<HTMLElement>("[data-tcase]").forEach((l) => { const on = l.dataset.tcase === x.value; l.hidden = !on; any ||= on; if (!on) l.querySelector("input")!.checked = false; }); box.hidden = !any; }
    }
    else if (x.name === "impType") {
      el.querySelector("#wl-imp-hint")!.textContent = x.value ? IMPACT_HINT[x.value as keyof typeof IMPACT_HINT] : "";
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
  el.addEventListener("input", (ev) => {
    const x = ev.target as HTMLInputElement;
    if (x.name === "text" && x.form?.id === "wl-form") { const h = el.querySelector("#wl-area-why"); if (h) h.textContent = areaHint(x.value, (x.form.querySelector("[name=caseId]") as HTMLSelectElement).value || null); }
    else if (x.id === "wl-case-filter") { caseQ = x.value.trim(); const pos = x.selectionStart; render(); const y = el.querySelector<HTMLInputElement>("#wl-case-filter")!; y.focus(); y.setSelectionRange(pos, pos); }
    else if (x.id === "wl-case-q") {
      const q = x.value.trim(), sel = el.querySelector<HTMLSelectElement>("[name=caseId]")!;
      for (const o of Array.from(sel.options)) o.hidden = !!q && !!o.value && o.value !== "__new" && !o.text.includes(q);
      const first = Array.from(sel.options).find((o) => !o.hidden && o.value && o.value !== "__new");
      if (q && first) sel.value = first.value;
    }
  });
  el.addEventListener("submit", async (ev) => {
    const f = ev.target as HTMLFormElement;
    if (f.id === "wl-form") {
      ev.preventDefault();
      const r = readForm(f);
      if ("errors" in r) { f.querySelector("#wl-err")!.textContent = r.errors.join(" "); return; }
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
        if (!was) for (const tid of new FormData(f).getAll("doneTodo").map(String)) { const t0 = next.todos.find((x) => x.id === tid); if (t0?.caseId === entry.caseId) { next = completeTodoWith(next, tid, entry.id, { date: entry.date, now: isoNow() }); bound++; } }
        const aw = entry.areaCheck ? " 분야를 못 정해 「분야 확인 필요」로 두었습니다. 최근 일지에서 추천 분야를 누르세요." : entry.areaWhy ? ` 분야: ${entry.area}(${entry.areaWhy}).` : "";
        await commit(next, (was ? "고쳤습니다." : `기록했습니다${entry.caseId ? "(사안에 이어짐)" : ""}.${bound ? ` 할 일 ${bound}건도 이 일지로 완료했습니다.` : ""}`) + aw + warn);
      };
      // 구분이 정기인데 결과·성과 유형을 적으면 이슈·개선으로 바꿀지 묻는다(자동으로 바꾸지 않음, 검토 결정 라-4).
      const d0 = r.entry.detail;
      if (r.entry.kind === "정기" && !r.entry.caseId && (d0?.result?.trim() || d0?.impact)) {
        dialog(`<h2>구분을 바꿀까요?</h2><p class="meta">구분이 「정기」면 결과·성과 유형을 적어도 성과로 세지 않습니다(운영 실적으로만 셉니다).</p>
<div class="ed-btns"><button value="ok" name="k" class="tool-btn primary" data-k="이슈">이슈로 저장</button><button value="ok" class="tool-btn" data-k="개선">개선으로 저장</button><button value="ok" class="tool-btn" data-k="정기">정기 그대로 저장</button><button value="cancel" class="tool-btn">돌아가기</button></div>`, (_f, btn) => {
          const k = (btn?.dataset.k ?? "정기") as WorkKind;
          save({ ...r.entry, kind: k });
        });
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
  window.addEventListener("hashchange", () => { if (location.hash.startsWith("#log")) { note = ""; render(); } });

  render();
  const ready = store.load().then(async (r) => {
    wl = r.wl; note = r.note;
    const next = syncRoutineTodos(syncNextTodos(wl, isoNow(), () => newId("t", new Date())), today(), isoNow(), () => newId("t", new Date()));
    if (next !== wl) await commit(next); else { render(); opts.onChange?.(); }
  });
  return {
    store, ready,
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
