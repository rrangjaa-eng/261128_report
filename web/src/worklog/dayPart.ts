// 「오늘」·「한 주」·「지난 일지」가 함께 쓰는 그리기(2026-12-25 승인 설계). 일지 한 줄은 logRow 하나로만 그린다.
// 적는 사람이 볼 칸은 셋(한 일·프로젝트·결과)이고, 역할·무엇을 했나·왜 시작했나·구분은 시스템이 정한 것을 한 번 눌러 고친다.
import { isOffDay } from "../calc/bizday";
import { mdDot, seoulHm } from "../calc/util";
import { cnt, withUnit } from "../calc/money";
import { dowOf, esc } from "../report/format";
import { addDays, confirmedText, md, stateAt, units, weekday } from "./aggregate";
import { linesToLog } from "./board";
import { DAYOFF_WHY, dayOffText } from "./dayoff";
import type { Draft } from "./drafts";
import { foldedFacts, foundIn, projectText } from "./entryFacts";
import { DUTIES, dutyOf, dutyCounts, guessRole, guessTrigger } from "./duty";
import type { InboxItem, InboxRow } from "./inbox";
import type { Ledger } from "./ledger";
import { todoLead, writtenLater, leadText } from "./measures";
import { entryKind, KINDS, ROLES, ROLE_NAME, TRIGGERS, TRIGGER_NAME, WORK_KIND_NAME, type Entry, type Worklog } from "./model";
import { recentProjects, type PickProject } from "./projpick";
import { doneBy, nestByThread, nextTodosOf, rootOfThread, threadIndex } from "./thread";
import { todoList } from "./todos";
import { guessType } from "./worktype";
import { areaCellHtml, draftProof, evidenceLinks, projPickHtml, srcLink, todoRowHtml } from "./uiParts";

/** 그리는 데 드는 바깥 값. warn·proof 는 장부·인트라넷 대조(proof 는 원자료 줄)(ui.ts factLines). */
export interface RowCtx { wl: Worklog; today: string; openId: string | null; projects: PickProject[]; warn: (e: Entry) => string; proof: (e: Entry) => string;
  /** 「지난 일지」에서만: 찾는 낱말과 펼친 줄(pastPart.ts). */
  past?: { words: readonly string[]; seeId: string | null } }
/** time = 오늘(적은 시각), past = 지난 일지(날짜 머리줄 아래). */
type When = "time" | "past";

const chips = (label: string, attr: string, xs: readonly (readonly [string, string])[], cur: string | null, why: string) =>
  `<div class="ed-field"><span class="lab">${label} <small>${esc(why)}</small></span><div class="wl-chips" role="group" aria-label="${label}">${xs.map(([v, n]) => `<button type="button" class="chip" ${attr}="${esc(v)}" aria-pressed="${v === cur}">${esc(n)}</button>`).join("")}</div></div>`;

/** 펼친 줄: 칸 셋 + 이름표 고르기. 이름표는 누르면 적던 칸과 함께 바로 저장한다(ui.ts). */
function lineForm(e: Entry, c: RowCtx): string {
  const { wl } = c, d = e.detail ?? {}, kind = entryKind(e);
  const role = guessRole(e, wl), trig = guessTrigger(e, wl), cur = e.project ? c.projects.find((p) => p.id === e.project) ?? { id: e.project, name: "", client: "", team: "" } : null;
  const unit = units(wl).find((u) => u.entries.some((x) => x.id === e.id)), st = unit ? stateAt(unit, c.today) : null, fin = doneBy(wl, e.id);
  const about = [st && st !== "진행 중" ? st : "", e.fromEvent ? "사이트 기록" : "", e.drafts?.length ? "자동 초안" : "", e.src ? srcLink(e.src) : "", writtenLater(e) ? "나중에 적음" : ""].filter(Boolean).join(" · ");
  return `<form class="wl-form wl-lform" id="wl-line-form" data-keep="${esc(e.id)}" data-id="${esc(e.id)}" novalidate>
<label class="ed-field"><span>한 일</span><input name="text" value="${esc(e.text)}" autocomplete="off"></label>
<label class="ed-field"><span>결과 <small>비워도 됩니다</small></span><input name="result" value="${esc(d.result ?? "")}" autocomplete="off"></label>
<div class="ed-field"><span class="lab">프로젝트 <small>비워도 됩니다</small></span>${projPickHtml(cur, recentProjects(wl.entries, c.projects, 5))}</div>
${chips("무엇을 했나", "data-lrole", ROLES.map((r) => [r, ROLE_NAME[r]] as const), role.role, role.role ? role.why : "")}
${chips("왜 시작했나", "data-ltrig", TRIGGERS.map((t) => [t, TRIGGER_NAME[t]] as const), trig.trigger, trig.trigger ? trig.why : "")}
${chips("구분", "data-lkind", KINDS.map((k) => [k, WORK_KIND_NAME[k]] as const), kind, e.kindWhy ?? "")}
<p class="meta">역할: ${esc(dutyOf(e, wl))} <button type="button" class="link-btn" data-tfix="${esc(e.id)}">업무 종류·시간 고치기</button> · ${areaCellHtml(wl, e)}${about ? ` · ${about}` : ""}</p>
${fin.length ? `<p class="meta">끝낸 할 일: ${fin.map((x) => esc(x.title)).join(", ")}</p>` : ""}${d.evidence?.length ? `<p class="meta">근거: ${evidenceLinks(d.evidence)}</p>` : ""}${c.proof(e)}
<p class="tool-msg wl-err" role="alert"></p>
<div class="ed-btns"><button type="submit" class="tool-btn primary">저장</button><button type="button" class="tool-btn" data-open="">닫기</button><span class="wl-sp"></span><button type="button" class="link-btn" data-edit="${esc(e.id)}">보고에 쓸 내용 더 적기</button>${kind !== "정기" ? `<button type="button" class="link-btn" data-eend="${esc(e.id)}">${e.endedOn ? "다시 열기" : "끝남"}</button>` : ""}<button type="button" class="link-btn" data-del="${esc(e.id)}">삭제</button></div></form>`;
}

/** 이름표 한 줄: 역할 · 무엇을 했나 · 왜 시작했나. 모르는 것은 뺀다. */
function tags(e: Entry, wl: Worklog): string {
  const r = guessRole(e, wl).role, t = guessTrigger(e, wl).trigger;
  return [dutyOf(e, wl), r ? ROLE_NAME[r] : "", t ? TRIGGER_NAME[t] : ""].filter(Boolean).join(" · ");
}

/** 지난 일지에서 펼친 줄: 적힌 것을 읽는 칸. 고치는 칸(lineForm)은 「고치기」를 눌러야 열린다. */
function readHtml(e: Entry, c: RowCtx): string {
  const { wl } = c, d = e.detail ?? {}, id = esc(e.id), facts = foldedFacts(e, c.projects).filter(([k]) => k !== "근거" && k !== "프로젝트 번호").map(([k, v]) => [k, esc(v)] as const);
  const rows = [...facts, ["결과", d.result?.trim() ? `${esc(d.result.trim())} <span class="meta">(${esc(confirmedText(d))})</span>` : "적은 결과 없음"], ["업무", esc([guessType(e, wl).type, tags(e, wl)].filter(Boolean).join(" · "))], ["프로젝트", esc([...new Set([projectText(e, c.projects), e.project ?? ""])].filter(Boolean).join(" · ")) || "이어 둔 프로젝트 없음"], ["근거", d.evidence?.length ? evidenceLinks(d.evidence) + d.evidence.map((x) => (x.mail?.gist ? `<span class="meta wl-sub">요지: ${esc(x.mail.gist)}</span>` : "")).join("") : "적은 근거 없음"]] as const;
  return `<dl class="wl-pread">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>${c.proof(e)}<div class="ed-btns"><button type="button" class="tool-btn" data-open="${id}" aria-expanded="false">고치기</button><button type="button" class="tool-btn" data-cont="${id}">이어서 적기</button></div>`;
}

function logRow(e: Entry, c: RowCtx, when: When, child: boolean): string {
  const { wl } = c, d = e.detail ?? {}, open = e.id === c.openId, id = esc(e.id), see = !open && e.id === c.past?.seeId;
  const qty = e.qty.length ? ` <span class="meta">(${e.qty.map((q) => `${esc(q.item)} ${esc(withUnit(q.amount, q.unit))}`).join(", ")})</span>` : "", redo = e.redo ? ` <span class="wl-tag">재작업</span>` : "", check = e.areaCheck ? `<span class="wl-warn">분야 확인 필요</span>` : "";
  const nexts = nextTodosOf(wl, e.id).map((n) => `<span class="meta wl-sub">다음 할 일: ${esc(n.title)}${n.due ? ` · ${md(n.due)}까지` : ""} · ${n.doneOn ? `${md(n.doneOn)} 끝냄` : `<button type="button" class="link-btn" data-done="${esc(n.id)}">끝남</button>`}</span>`).join("");
  const li = `<li class="${[open || see ? "is-sel" : "", open ? "is-editing" : "", child ? "wl-child" : ""].filter(Boolean).join(" ")}" data-row="${id}">`;
  if (when === "past") {   // 날짜는 머리줄에 있다: 한 일 · 결과 | 업무 종류 | 프로젝트, 누르면 읽는 칸
    const found = open || see ? [] : foundIn(e, wl, c.projects, c.past?.words ?? []);
    return `${li}<button type="button" class="wl-pbtn" data-mark="" data-see="${see || open ? "" : id}" aria-expanded="${see || open}"><span class="wl-pt">${esc(e.text)}${qty}${redo}${d.result?.trim() && d.result.trim() !== e.text.trim() ? ` <span class="meta">· ${esc(d.result.trim())}</span>` : ""}</span><span class="wl-pk">${esc(guessType(e, wl).type)}</span><span class="wl-pk">${esc(projectText(e, c.projects))}</span></button>${found.map(([k, v]) => `<span class="meta wl-sub wl-pfound">${k}: ${esc(v)}</span>`).join("")}${check || nexts || c.warn(e) ? `<div class="wl-pnote">${check}${nexts}${c.warn(e)}</div>` : ""}${see ? readHtml(e, c) : ""}${open ? lineForm(e, c) : ""}</li>`;
  }
  return `${li}<span class="wl-date">${seoulHm(e.createdAt)}</span><span class="wl-text">${esc(e.text)}${qty}${redo}${d.result?.trim() ? `<span class="wl-sub">결과: ${esc(d.result.trim())} <span class="meta">(${esc(confirmedText(d))})</span></span>` : ""}${nexts}<span class="meta wl-sub">${tags(e, wl)}${check ? ` · ${check}` : ""}</span>${c.warn(e)}</span>${open ? lineForm(e, c) : `<span class="wl-acts"><button type="button" class="link-btn" data-open="${id}" aria-expanded="false">고치기</button></span>`}</li>`;
}

/** 일지 목록. 같은 줄기(다음 할 일로 이어진 일지)는 원래 건 아래에 들여 보이고, 원래 건이 목록 밖이면 머리줄을 먼저 단다(사용자 2026-12-01).
 *  지난 일지는 날짜마다 머리줄(요일·건수)을 달고 그 날 안에서 잇는다. 머리줄(data-lead)은 휴대폰 「더 보기」 건수에 세지 않는다. */
export function logList(es: Entry[], c: RowCtx, when: When): string {
  if (!es.length) return "";
  const { wl } = c, index = threadIndex(wl);
  const group = (xs: Entry[]) => {
    const shown = new Set(xs.map((e) => e.id)), heads = new Set<string>();
    return nestByThread(wl, xs, index.keys).map((e) => {
      const r = rootOfThread(wl, e, index);
      const head = r && !shown.has(r.id) && !heads.has(r.id) ? (heads.add(r.id), `<li class="wl-root" data-lead=""><span class="wl-date">${md(r.date)}</span><span class="wl-text"><span class="wl-tag">원래 건</span> ${esc(r.text)}</span></li>`) : "";
      return head + logRow(e, c, when, !!r);
    }).join("");
  };
  const days = when === "past" ? [...new Set(es.map((e) => e.date))].map((d) => es.filter((e) => e.date === d)) : [];
  return `<ul class="wl-list wl-log" data-long="log">${when === "past" ? days.map((xs) => `<li class="wl-dayh" data-lead=""><b>${mdDot(xs[0]!.date)} ${dowOf(xs[0]!.date)}요일</b><span>${cnt(xs.length)}건</span></li>${group(xs)}`).join("") : group(es)}</ul>`;
}

// ───────── 확인할 줄: 끝낸 할 일·옮긴 진행 건·자동 초안. 「넣기」를 누른 것만 일지가 된다 ─────────
export interface AskRow { id: string; date: string; time: string; text: string; why: string; off: boolean; join: Entry[]; draft?: Draft; inbox?: InboxItem }
export function askRows(wl: Worklog, drafts: Draft[], inbox: InboxRow[]): AskRow[] {
  return [...linesToLog(wl).map((l): AskRow => ({ id: l.key, date: l.date, time: seoulHm(l.at), text: l.text, why: l.todoId ? "할 일을 끝냄" : "진행 건을 옮김", off: false, join: [] })),
    ...drafts.map((d): AskRow => ({ id: d.id, date: d.date, time: "", text: d.text, why: d.basis, off: d.off, join: d.off ? [] : d.same, draft: d })),
    ...inbox.map(({ id, off, item: x }): AskRow => ({ id, date: x.date, time: seoulHm(x.at), text: x.text, why: x.kind === "할 일" ? `할 일 후보${x.due ? ` · ${md(x.due)}까지` : ""}` : x.from === "메일" ? "보낸 메일" : "고친 문서", off, join: [], inbox: x }))];
}
export function askHtml(rows: AskRow[], lg: Ledger | null): string {
  const on = rows.filter((r) => !r.off), off = rows.filter((r) => r.off);
  if (!rows.length) return "";
  const row = (r: AskRow) => `<li${r.off ? ' class="wl-off"' : ""}><span class="wl-date">${md(r.date)}</span><span class="wl-text">${esc(r.text)}<span class="meta wl-sub">${r.time ? `${r.time} · ` : ""}${esc(r.why)}${r.inbox ? ` · ${srcLink(r.inbox)}` : ""}</span>${r.inbox?.why || r.inbox?.how ? `<span class="meta wl-sub">${esc([r.inbox.why && `왜: ${r.inbox.why}`, r.inbox.how && `어떻게: ${r.inbox.how}`].filter(Boolean).join(" · "))}</span>` : ""}${r.join.map((e) => `<span class="meta wl-sub">같은 날 직접 쓴 일지: ${esc(e.text)} <button type="button" class="link-btn" data-ask="join" data-id="${esc(r.id)}" data-to="${esc(e.id)}">이 일지와 합치기</button></span>`).join("")}${r.draft ? draftProof(r.draft, lg) : ""}</span><span class="wl-acts">${r.off ? `<button type="button" class="link-btn" data-evback="${esc(r.id)}">다시 보기</button>` : `<button type="button" class="tool-btn" data-ask="ok" data-id="${esc(r.id)}">${r.inbox?.kind === "할 일" ? "할 일에 넣기" : "넣기"}</button><button type="button" class="link-btn" data-ask="edit" data-id="${esc(r.id)}">고쳐서 넣기</button><button type="button" class="link-btn" data-ask="off" data-id="${esc(r.id)}">빼기</button>`}</span></li>`;
  return `${on.length ? `<h3 class="wl-h3">확인할 줄 ${cnt(on.length)}건 <small>넣은 것만 일지${on.some((r) => r.inbox?.kind === "할 일") ? "·할 일이" : "가"} 됩니다</small></h3><ul class="wl-list wl-ask" data-long="ask">${on.map(row).join("")}</ul>` : ""}${off.length ? `<details class="wl-offs"><summary>뺀 줄 ${cnt(off.length)}건</summary><ul class="wl-list" data-long="askoff">${off.map(row).join("")}</ul></details>` : ""}`;
}

// ───────── 업무 기록이 없는 평일: 사유를 고르거나 일지를 적는다(dayoff.ts) ─────────
export function askDaysHtml(days: string[]): string {
  if (!days.length) return "";
  const row = (d: string) => { const name = `${md(d)} (${weekday(d)})`; return `<li><span class="wl-date wl-dt">${name}</span><span class="wl-chips" role="group" aria-label="${name} 사유">${DAYOFF_WHY.map((w) => `<button type="button" class="chip" data-dayoff="${d}" data-why="${w}">${w}</button>`).join("")}</span><span class="wl-acts"><button type="button" class="link-btn" data-wday="${d}">업무 있었음</button></span></li>`; };
  return `<h3 class="wl-h3">업무 기록이 없는 평일 ${cnt(days.length)}일 <small>사유를 고르거나 한 일을 적습니다</small></h3><ul class="wl-list wl-ask wl-blank" data-long="blank">${days.map(row).join("")}</ul>`;
}
/** 사유 적기·고치기 창(「한 주」와 「기타」). */
export function dayOffForm(wl: Worklog, day: string, why = wl.dayOff?.[day]?.why ?? ""): string {
  return `<h2>${md(day)} (${weekday(day)}) 사유</h2><label class="ed-field"><span>사유</span><select name="why" required><option value="">고르세요</option>${DAYOFF_WHY.map((w) => `<option${w === why ? " selected" : ""}>${w}</option>`).join("")}</select></label><label class="ed-field wl-doffnote"><span>어떤 사유인가요?</span><input name="note" autocomplete="off" maxlength="40" value="${esc(wl.dayOff?.[day]?.note ?? "")}" placeholder="예: 경조 휴가"></label><p class="meta">주간·월간 업무 보고의 「근무 사항」에 실립니다.</p><div class="ed-btns"><button value="ok" class="tool-btn primary">적기</button>${dayOffText(wl, day) ? `<button value="ok" name="del" formnovalidate class="tool-btn">지우기</button>` : ""}<button value="cancel" formnovalidate class="tool-btn">취소</button></div>`;
}

// ───────── 오늘 왼쪽: 할 일 ─────────
/** 할 일 한 줄 더하기(오늘·할 일 전체 공용). 기한은 글에서 읽는다. */
export const TODO_ADD = `<form class="wl-one" id="wl-todo-add" data-keep="todo"><input name="title" autocomplete="off" aria-label="할 일 더하기" placeholder="할 일 한 줄, 예: 금요일까지 카드 증빙 요청"><button type="submit" class="tool-btn">더하기</button></form>`;
export function todoHtml(wl: Worklog, today: string): string {
  const L = todoList(wl, today), done = L.done.filter((x) => x.doneOn === today);
  return `${TODO_ADD}
${L.shown.length ? `<ul class="wl-list wl-todos" data-long="todo">${L.shown.map((x) => todoRowHtml(wl, x, today, L)).join("")}</ul>` : `<p class="meta">남은 할 일이 없습니다.</p>`}
${done.length ? `<h3 class="wl-h3">오늘 끝낸 일 ${cnt(done.length)}건</h3><ul class="wl-list wl-todos" data-long="tododone">${done.map((x) => { const n = todoLead(wl, x); return `<li class="is-done"><span class="wl-text">${esc(x.title)}${n === null || x.fromRoutine ? "" : `<span class="meta wl-sub">등록 후 ${leadText(n)}</span>`}</span><span class="wl-acts"><button type="button" class="link-btn" data-undo="${esc(x.id)}">되돌리기</button></span></li>`; }).join("")}</ul>` : ""}`;
}

// ───────── 한 주: 월~금 한 장 ─────────
const DAY_MAX = 8, WD = ["월", "화", "수", "목", "금", "토", "일"];
export function weekHtml(c: RowCtx, start: string, asks: AskRow[]): string {
  const { wl, today } = c, live = wl.entries.filter((e) => !e.deleted), end = addDays(start, 6);
  const days = WD.map((w, i) => { const day = addDays(start, i); return { w, i, day, es: live.filter((e) => e.date === day).sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1)), ask: asks.filter((r) => !r.off && r.date === day).length }; })
    .filter((x) => x.i < 5 || x.es.length || x.ask);
  const off = (d: string) => { if (d > today || isOffDay(d)) return ""; const t = dayOffText(wl, d); return `<p class="wl-doff">${t ? `${esc(t)} ` : ""}<button type="button" class="link-btn" data-dayoffedit="${d}" aria-label="${md(d)} 사유 ${t ? "고치기" : "적기"}">${t ? "고치기" : "사유 적기"}</button></p>`; };
  const col = (x: (typeof days)[number]) => `<div class="wl-day${x.day === today ? " is-today" : ""}"><h3><button type="button" class="link-btn" data-goday="${x.day}">${x.w} ${md(x.day)}</button><span class="count">${x.es.length ? `${cnt(x.es.length)}건` : ""}</span></h3>
${off(x.day)}${x.ask ? `<p class="wl-dask">확인할 줄 ${cnt(x.ask)}</p>` : ""}${x.es.length ? `<ul>${x.es.slice(0, DAY_MAX).map((e) => `<li><button type="button" data-goday="${x.day}" data-to="${esc(e.id)}" title="${esc(e.text)}"><span class="meta">${seoulHm(e.createdAt)}</span> ${esc(e.text)}</button></li>`).join("")}</ul>${x.es.length > DAY_MAX ? `<button type="button" class="link-btn" data-goday="${x.day}">외 ${cnt(x.es.length - DAY_MAX)}건</button>` : ""}` : x.ask || dayOffText(wl, x.day) ? "" : `<p class="meta">${x.day > today ? "" : "기록 없음"}</p>`}</div>`;
  const sum = dutyCounts(wl, start, end);
  return `<p class="wl-dsum">${DUTIES.map((d) => `<span>${d} <b>${cnt(sum.get(d) ?? 0)}건</b></span>`).join("")}</p>
<div class="wl-week">${days.map(col).join("")}</div>`;
}
