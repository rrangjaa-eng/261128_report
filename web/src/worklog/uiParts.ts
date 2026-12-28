// 업무일지 화면(ui.ts)의 HTML 그리기 도움 함수. ui.ts 에서 그대로 옮겨 왔고, 바깥 값(wl·today)은 인자로 받는다(그리는 내용 바뀜 없음).
import { esc } from "../report/format";
import { DUTIES } from "./duty";
import { buildPage } from "./paper";
import { WHO_DEFAULT } from "./sheet";
import { mdPad, seoulHm } from "../calc/util";
import { AREAS, EVIDENCE_KEYS, entryOrder, nextsOf, srcUrl, type Entry, type Evidence, type MailNote, type Metric, type Qty, type Report, type Source, type Todo, type Worklog, type Next } from "./model";
import { aggregate, confirmedText, md, periodOf, units } from "./aggregate";
import { yearWorks, type Work } from "./draft";
import { doneBy, type Thread } from "./thread";
import { tidyList } from "./tidy";
import { liveParts, todoList } from "./todos";
import { checkVoucher, getLedger, type Ledger } from "./ledger";
import type { Draft } from "./drafts";
import { voucherList } from "./voucherPart";
import { grid } from "../report/docs";
import { routineLabel, sourceRoutineOf, waitsForSource, wrapUp } from "./measures";
import { nextBizDay, prevBizDay } from "../calc/bizday";
import { suggestAreas, type AreaGuess } from "./area";
import type { PickProject } from "./projpick";
import { amt, cnt } from "../calc/money";

/** 일지 근거 링크(쉼표로 이음): 사이트 안(#)은 같은 창, 밖 주소는 새 창, 주소 없으면 이름만. 일지 목록·사안 근거 일지가 함께 쓴다. */
export const evidenceLinks = (xs: readonly Evidence[]) => xs.map((x) => x.url ? `<a href="${esc(x.url)}" target="${x.url.startsWith("#") ? "_self" : "_blank"}" rel="noopener">${esc(x.label)}</a>` : esc(x.label)).join(", ");
export const opt = (v: string, label = v, sel = false) => `<option value="${esc(v)}"${sel ? " selected" : ""}>${esc(label)}</option>`;
/** 기한 칩: 내일(쉬는 날이면 다음 영업일) · 이번 주(금요일, 공휴일이면 그 전 영업일, 지났으면 오늘) · 다음 주(금요일, 공휴일이면 그 전 영업일) · 기한 없음(빈 날짜, 2026-12-24). 제안서 2차 6-2 4번. */
export type DueKey = "1" | "week" | "next" | "none";
const DUE_NAME: Record<DueKey, string> = { "1": "내일", week: "이번 주", next: "다음 주", none: "기한 없음" };
export function dueOf(k: DueKey, t: string): string {
  if (k === "none") return "";
  const d = new Date(t + "T00:00:00Z"), dow = d.getUTCDay() || 7;   // 1=월 … 7=일
  const add = (n: number) => new Date(d.getTime() + n * 86400000).toISOString().slice(0, 10);
  if (k === "1") return nextBizDay(add(1));
  if (k === "week") { if (dow > 5) return t; const f = prevBizDay(add(5 - dow)); return f < t ? nextBizDay(t) : f; }
  return prevBizDay(add(12 - dow));
}
/** 기한 칩 단추들. 일지 적기의 다음 할 일 줄과 「할 일 고치기」가 함께 쓴다. 칩과 날짜 칸은 data-duebox 하나에 담는다(누르기 pickDue, 날짜 바꾸기 markDue). */
export const dueChips = (keys: DueKey[], on: DueKey | "") => keys.map((k) => `<button type="button" class="chip" data-duechip="${k}" aria-pressed="${k === on}">${DUE_NAME[k]}</button>`).join("");
const pressDue = (box: Element, on: string) => box.querySelectorAll<HTMLElement>("[data-duechip]").forEach((c) => c.setAttribute("aria-pressed", String(c.dataset.duechip === on)));
/** 칩을 누르면 그 날짜를 날짜 칸에 넣고 그 칩만 눌린 채로. */
export function pickDue(chip: HTMLElement, today: string) {
  const box = chip.closest("[data-duebox]")!, k = chip.dataset.duechip as DueKey;
  box.querySelector<HTMLInputElement>("input[type=date]")!.value = dueOf(k, today);
  pressDue(box, k);
}
/** 날짜 칸을 직접 바꾸면 칩을 푼다. 비우면 「기한 없음」. */
export const markDue = (date: HTMLInputElement) => pressDue(date.closest("[data-duebox]")!, date.value ? "" : "none");
/** 관련 프로젝트 고르기 칸(사용자 2026-12-04 「찾는 방식이 불편」): 한 칸에 치면 바로 아래에 맞는 프로젝트, 눌러 고름.
 *  저장되는 값은 숨은 칸(name=project)뿐이다. 최근 일지에 쓴 프로젝트는 칸 아래 한 줄로 바로 고른다. */
export function projPickHtml(cur: PickProject | null, recent: PickProject[]): string {
  return `<div class="wl-pp"><input type="hidden" name="project" value="${esc(cur?.id ?? "")}">
 <div class="wl-pp-box"><input type="search" id="wl-proj-q" role="combobox" aria-expanded="false" aria-controls="wl-pp-list" aria-autocomplete="list" aria-describedby="wl-pp-note" autocomplete="off" placeholder="번호·이름·거래처·팀으로 검색" aria-label="관련 프로젝트" value="${esc(cur ? projLabel(cur) : "")}">
 <ul id="wl-pp-list" class="wl-pp-list" role="listbox" aria-label="찾은 프로젝트" hidden></ul></div>
 ${recent.length ? `<div class="wl-chips wl-pp-recent" role="group" aria-label="최근 사용한 프로젝트"><span class="meta">최근</span>${recent.map((p) => `<button type="button" class="chip" data-pp="${esc(p.id)}" aria-pressed="${p.id === cur?.id}" title="${esc(projLabel(p))}">${esc(projLabel(p))}</button>`).join("")}</div>` : ""}
 <span class="meta wl-pp-note" id="wl-pp-note" aria-live="polite"></span></div>`;
}
export const projLabel = (p: PickProject) => (p.name ? `${p.id} ${p.name}` : p.id);
/** 찾은 프로젝트 목록 줄들. 번호 · 이름(긴 것은 말줄임) · 거래처·팀. */
export function projListHtml(ps: PickProject[]): string {
  if (!ps.length) return `<li class="wl-pp-none" role="presentation">맞는 프로젝트가 없습니다.</li>`;
  return ps.map((p, i) => `<li role="option" id="wl-pp-o${i}" data-pp="${esc(p.id)}" aria-selected="false"><b>${esc(p.id)}</b><span class="wl-pp-n">${esc(p.name)}</span><span class="wl-pp-s">${esc([p.client, p.team].filter(Boolean).join(" · "))}</span></li>`).join("");
}

/** 다음 할 일 한 줄(사용자 2026-12-07 「여러 개」): 할 일 · 기한(내일/이번 주/다음 주/기한 없음/날짜) · 기다리는 것 · 지우기. 이름이 같은 칸을 줄마다 둔다(저장은 줄 차례대로). */
export const nextRow = (today: string, idx: number, n?: Next, defWeek = true, ph = "예: 증빙 수령 확인") => {
  const due = n?.due ?? (defWeek ? dueOf("week", today) : "");
  // 새 줄은 기본 「이번 주」만 눌린 채로. 날짜로 견주면 목요일엔 「내일」과 같은 날이라 「내일」이 눌렸다(2026-12-17).
  const chips = dueChips(["1", "week", "next", "none"], !due ? "none" : !n?.due ? "week" : "");
  const whos = [...new Set(["담당자 회신", "거래처 회신", "대표 결재", "세무사", "나", ...(n?.who ? [n.who] : [])])];
  return `<div class="wl-nrow"><input type="hidden" name="nextIdx" value="${idx}"><input name="nextWhat" value="${esc(n?.what ?? "")}" placeholder="${esc(ph)}" aria-label="다음에 할 일" title="입력하면 할 일에 올라가고, 끝낼 때 이 일과 이어집니다">
 <div class="wl-chips wl-due" role="group" aria-label="기한" data-duebox>${chips}<input type="date" name="nextDue" value="${esc(due)}" aria-label="기한 날짜"></div>
 <select name="nextWho" aria-label="기다리는 것">${opt("", "없음")}${whos.map((v) => opt(v, v, v === n?.who)).join("")}</select>
 <button type="button" class="wl-nx" data-nxdel aria-label="이 줄 지우기" title="이 줄 지우기">×</button></div>`;
};
export const nCountText = (n: number) => `저장하면 ${cnt(n)}건이 할 일에 따로 올라가고, 각각 끝낼 때 이 일지와 이어집니다.`;
/** 줄 수에 맞춰 안내 한 줄을 고친다(두 줄 이상일 때만 보임). */
export function nCount(rows: Element) {
  const p = rows.parentElement?.querySelector<HTMLElement>("#wl-ncount"), n = rows.querySelectorAll(".wl-nrow").length;
  if (p) { p.hidden = n < 2; p.textContent = n < 2 ? "" : nCountText(n); }
}
export const qtyRow = (q?: Qty) => `<div class="wl-line"><input name="qi" list="wl-qitems" placeholder="항목(예: 전표)" value="${esc(q?.item ?? "")}" aria-label="처리 항목"><input name="qa" type="number" min="0" step="any" inputmode="decimal" placeholder="수량" value="${q ? q.amount : ""}" aria-label="수량"><input name="qu" list="wl-qunits" placeholder="단위(건)" value="${esc(q?.unit ?? "")}" aria-label="단위"></div>`;
// 근거 한 칸(사용자 2026-12-01 「메일 링크 첨부가 안 됨」): 종류를 고르지 않으면 넣은 값으로 정한다(주소 → 링크, 날짜-번호 → 전표, 그 밖 → 글).
// 메일은 대표가 열 수 없으니 날짜·상대·제목·요지를 적는다(보고서 붙임 「근거 메일」). 메일 주소는 본인 확인용(선택).
export const evRow = (x?: Evidence) => { const k = x?.mail ? "메일" : x?.key?.kind ?? "", m: Partial<MailNote> = x?.mail ?? {};
  return `<div class="wl-evrow"><div class="wl-line wl-ev"><select name="ek" aria-label="근거 종류">${opt("", "자동(링크·번호·글)", !k)}${opt("메일", "메일 요지", k === "메일")}${EVIDENCE_KEYS.map((v) => opt(v, `${v} 번호`, k === v)).join("")}</select><input name="eu" placeholder="${k === "메일" ? "메일 주소(선택, 본인 확인용·인쇄 안 함)" : "링크, 전표 번호(2026-11-03-12), 또는 글(예: 유선 지시)"}" value="${esc(x?.key?.id ?? x?.url ?? (x && !x.url && !x.key && !x.mail ? x.label : ""))}" aria-label="링크·번호·글"><input name="el" placeholder="이름(선택)" value="${esc(x?.url || x?.key ? (x.mail ? "" : x.label) : "")}" aria-label="근거 이름"${k === "메일" ? " hidden" : ""}></div>
<div class="wl-mail"${k === "메일" ? "" : " hidden"}><div class="wl-grid3"><label class="ed-field"><span>메일 날짜</span><input type="date" name="mdate" value="${esc(m.date ?? "")}"></label><label class="ed-field"><span>구분</span><select name="mdir">${opt("받음", "받은 메일", m.dir !== "보냄")}${opt("보냄", "보낸 메일", m.dir === "보냄")}</select></label><label class="ed-field"><span>상대</span><input name="mwho" value="${esc(m.who ?? "")}" placeholder="예: 기획2팀 담당자"></label></div>
<label class="ed-field"><span>메일 제목</span><input name="msub" value="${esc(m.subject ?? "")}"></label><label class="ed-field"><span>요지(대표가 이 글만 봅니다)</span><textarea name="mgist" rows="2" placeholder="예: 12/4까지 퇴직연금 서류 회신하겠다고 함">${esc(m.gist ?? "")}</textarea></label></div></div>`; };
export const mRow = (x?: Metric) => `<div class="wl-line"><input name="mn" placeholder="지표(예: 마감 소요)" value="${esc(x?.name ?? "")}" aria-label="지표 이름"><input name="mb" type="number" step="any" placeholder="전" value="${x?.before ?? ""}" aria-label="전"><input name="ma" type="number" step="any" placeholder="후(또는 값)" value="${x?.after ?? x?.value ?? ""}" aria-label="후"><input name="mu" placeholder="단위(일)" value="${esc(x?.unit ?? "")}" aria-label="지표 단위"></div>`;

/** 업무일지 탭 옆 작은 숫자(2026-12-02 사용자 「상단 큰 카드를 없애」): 위 숫자 3칸 대신.
 *  기록 = 이번 주 기록 수, 할 일 = 기한 지난 할 일(빨강), 업무 보고 = 이번 달 처리한 업무 기록 수. */
export function tabCounts(wl: Worklog, today: () => string): Partial<Record<string, { n: number; label?: string; bad?: boolean; title: string }>> {
  const t = today(), w = periodOf("week", t), m = periodOf("month", t);
  const weekE = aggregate(wl, "week", w.start, w.end).entries, weekN = weekE.length;
  const monthA = aggregate(wl, "month", m.start, m.end).entries.length;
  const over = todoList(wl, t).overdue.length;
  const dayN = weekE.filter((e) => e.date === t).length;   // 이번 주와 같은 목록에서 세어 오늘이 이번 주보다 커지지 않게
  return { write: { n: dayN, title: `오늘 ${cnt(dayN)}건 · 이번 주 기록 ${cnt(weekN)}건(${md(w.start)}~${md(w.end)})` }, board: { n: over, bad: true, title: `기한 지난 할 일 ${cnt(over)}건` }, report: { n: monthA, title: `이번 달 처리한 업무 ${cnt(monthA)}건` } };
}
/** 이어서·할 일 완료로 쓸 때 위에 보이는 그 일의 지난 경과(최근 4건)와 남은 할 일. */
export function stepsHtmlOf(wl: Worklog, th: Thread | null, max = 4) {
  if (!th?.entries.length) return "";
  const es = th.entries.slice(-max), more = th.entries.length - es.length;
  return `<ol class="wl-steps">${more ? `<li class="meta">앞의 ${cnt(more)}건 생략</li>` : ""}${es.map((e) => { const d = e.detail ?? {}, fin = doneBy(wl, e.id); return `<li><span class="wl-date">${md(e.date)}</span> ${esc(e.text)}${fin.length ? ` <span class="wl-tag">할 일 완료</span>` : ""}${d.result?.trim() ? `<span class="meta wl-sub">결과: ${esc(d.result.trim())} (${esc(confirmedText(d))})</span>` : ""}${nextsOf(d).map((n) => `<span class="meta wl-sub">다음 할 일: ${esc(n.what.trim())}${n.due ? ` · ${md(n.due)}까지` : ""}</span>`).join("")}</li>`; }).join("")}</ol>`;
}
/** 이어서 기록할 때 그 사안의 남은 할 일: 체크하면 이 일지로 완료(할 일 완료가 일지를 또 만들지 않게, 사용자 2026-12-01). 사안을 바꾸면 그 사안 것만 보인다. */
export function caseTodosHtml(wl: Worklog, caseId: string | null) {
  const ts = wl.todos.filter((x) => !x.deleted && !x.doneOn && x.caseId);
  if (!ts.length) return "";
  return `<fieldset class="ed-field wl-bind" id="wl-ctodo"${ts.some((x) => x.caseId === caseId) ? "" : " hidden"}><legend>이 기록으로 끝낸 할 일(체크하면 할 일이 완료되고 일지는 이것 하나만 남습니다)</legend>${ts.map((x) => `<label class="ed-check" data-tcase="${x.caseId}"${x.caseId === caseId ? "" : " hidden"}><input type="checkbox" name="doneTodo" value="${x.id}"> ${esc(x.title)}${x.due ? ` (${md(x.due)}까지)` : ""}</label>`).join("")}</fieldset>`;
}
/** 메일·드라이브 초안의 원본 링크. 주소를 모르면 이름만. */
export const srcLink = (x: Source) => { const u = srcUrl(x.url); return u ? `<a class="link-btn" href="${esc(u)}" target="_blank" rel="noopener">${esc(x.from)} 열기</a>` : esc(x.from); };
/** 안 끝난 할 일 한 줄. 「오늘」과 「할 일 전체」가 함께 쓴다. 「끝남」 한 번이면 끝나고, 그 밖의 일은 「고치기」 창에서. */
export function todoRowHtml(wl: Worklog, x: Todo, t: string, L: { overdue: Todo[]; soon: Todo[] }, all = false): string {
  const wait = waitsForSource(wl, x, t), over = L.overdue.some((y) => y.id === x.id), c = x.caseId ? wl.cases.find((y) => y.id === x.caseId) : undefined;
  const why = [x.due ? `${md(x.due)}까지${wait ? " · 자료 대기" : over ? " · 기한 지남" : all && L.soon.some((y) => y.id === x.id) ? " · 곧" : ""}` : "기한 없음", x.fromRoutine ? "반복 업무" : "", c ? `사안: ${esc(c.title)}` : "", x.project ? `프로젝트 ${esc(x.project)}` : "", x.fromEntry ? "일지의 다음 할 일" : "", x.src ? srcLink(x.src) : ""].filter(Boolean).join(" · ");
  return `<li class="${over && !wait ? "is-over" : ""}"><span class="wl-text">${esc(x.title)}<span class="meta wl-sub">${why}</span>${todoTailHtml(wl, x)}</span><span class="wl-acts"><button type="button" class="tool-btn" data-done="${esc(x.id)}" aria-label="끝남: ${esc(x.title)}">끝남</button><button type="button" class="link-btn" data-tedit="${esc(x.id)}" aria-label="고치기: ${esc(x.title)}">고치기</button></span></li>`;
}
/** 할 일 줄에 딸린 것: 미리 일부 처리한 날, 자료 받은 날(자료 받을 곳이 있는 반복 업무는 「받은 날 + 처리 날수」로 기한 준수를 판정). */
export function todoTailHtml(wl: Worklog, x: Todo): string {
  const ps = liveParts(wl, x), r = sourceRoutineOf(wl, x);
  return (ps.length ? `<span class="meta wl-sub">미리 일부 처리 ${cnt(ps.length)}회: ${ps.map(md).join("·")}</span>` : "")
    + (r ? `<label class="wl-got meta">${esc(r.source!.trim())} 자료 받은 날 <input type="date" data-got="${x.id}" value="${x.gotOn ?? ""}" aria-label="${esc(x.title)}: 자료 받은 날"></label>` : "");
}
/** 한 번 정리: 새 흐름 전에 생긴 겹침·잃은 결과·잘못 넣은 근거. 고를 것은 본인이 고른다. */
export function tidyHtmlOf(wl: Worklog) {
  const cases = () => wl.cases.filter((c) => !c.deleted);
  const xs = tidyList(wl);
  if (!xs.length) return "";
  const open = cases().filter((c) => !c.endedOn);
  const act = (x: (typeof xs)[number]) => {
    if (x.kind === "겹침") return `<button type="button" class="link-btn" data-merge="${x.todoId}">하나로 합치기</button>`;
    if (x.kind === "잃은 결과") return `<select data-lostto="${x.id.slice(5)}" aria-label="결과를 옮길 일지">${opt("", "결과를 옮길 일지 선택")}${x.entries.map((e) => opt(e.id, `${md(e.date)} ${e.text}`)).join("")}</select>`;
    if (x.kind === "같은 날 같은 일") return x.entries.map((e) => `<button type="button" class="link-btn" data-del="${e.id}">${md(e.date)} ${seoulHm(e.createdAt)}에 적은 것 삭제</button>`).join(" ");
    if (x.kind === "근거 칸") return `<button type="button" class="link-btn" data-evfix="${x.entries[0]!.id}">항목 바로잡기</button>`;
    return `<select data-joincase="${x.todoId}" aria-label="이을 사안">${opt("", "이을 사안 선택")}${open.map((c) => opt(c.id, c.title)).join("")}</select>`;
  };
  return `<section class="block wl-tidy"><div class="block-head"><h2>정리할 것</h2><span class="count">${cnt(xs.length)}건</span></div>
<p class="meta">새 흐름 전에 적은 기록에서 겹치거나 끊긴 곳입니다. 저절로 수정하지 않습니다. 수정하거나 「그대로 둠」을 누르세요.</p>
<ul class="wl-list">${xs.map((x) => `<li><span class="wl-text"><span class="wl-tag is-warn">${x.kind}</span> ${esc(x.text)}</span><span class="wl-acts">${act(x)}<button type="button" class="link-btn" data-tidyx="${esc(x.id)}">그대로 둠</button></span></li>`).join("")}</ul></section>`;
}
/** 분야 칸: 읽는 목록이라 꼬리표로만 보인다(제안서 11번, 2026-12-04 승인). 바꾸기는 「고치기」 창의 분야 단추에서. 못 정한 것은 추천 단추. */
export function areaCellHtml(wl: Worklog, e: Entry) {
  if (!e.areaCheck) return `<span class="wl-tag">${esc(e.area)}</span>${e.areaWhy ? ` <span class="wl-why">자동: ${esc(e.areaWhy)}</span>` : ""}`;
  const sg: AreaGuess[] = suggestAreas(e, wl);
  return `<span class="wl-tag is-warn">분야 확인 필요</span> ${sg.length ? `추천: ${sg.map((x) => `<button type="button" class="link-btn" data-aset="${e.id}|${esc(x.area!)}" title="${esc(x.why)}">${esc(x.area!)}</button> <span class="wl-why">(${esc(x.why)})</span>`).join(" ")} · 다른 분야는 「고치기」에서` : "추천할 근거 없음 · 「수정」에서 선택하세요"}`;
}
export function routinePartHtml(wl: Worklog) {
  const rs = (wl.routines ?? []).filter((r) => !r.deleted);
  return `<section class="block"><div class="block-head"><h2>반복 업무</h2><span class="count">${cnt(rs.length)}가지</span></div>
<p class="meta">매주·매월·분기·매년 하는 일. 그날 할 일로 저절로 올라오고, 그날이 기한입니다(보고서 「정기 업무 기한 준수」). 다른 부서 자료가 있어야 하는 일은 자료 받을 곳을 입력하세요. 자료가 기한보다 늦게 오면 받은 날 + 처리 날수까지를 기한으로 봅니다.</p>
${rs.length ? `<ul class="wl-list">${rs.map((r) => `<li><span class="wl-text">${esc(r.title)}<span class="meta wl-sub">${routineLabel(r)} · ${esc(r.area)}${r.source?.trim() ? ` · ${esc(r.source.trim())} 자료 받은 뒤 ${r.turnDays ?? 0}일` : ""}${r.ledger === "card" ? " · 장부 카드 전표와 연결" : ""}</span></span><span class="wl-acts"><button type="button" class="link-btn" data-rtedit="${r.id}">수정</button><button type="button" class="link-btn" data-rtnext="${r.id}">다음 회차 미리 처리</button><button type="button" class="link-btn" data-rtdel="${r.id}">삭제</button></span></li>`).join("")}</ul>` : ""}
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
/** 보고서에 실린 사안·기간 일지의 근거 전표 → 지금 장부 값(확정할 때 남기고, 확정 뒤 바뀌면 알림). */
export function ledgerSnapOf(wl: Worklog, r: Report): Record<string, string> {
  const ks = new Set(r.items.map((x) => x.key.replace(/^[a-z0-9]+:/, "")));
  const es = units(wl).filter((u) => ks.has(u.key) || u.entries.some((e) => e.date >= r.start && e.date <= r.end)).flatMap((u) => u.entries).filter((e) => e.date <= r.end);
  const out: Record<string, string> = {};
  for (const e of es) for (const x of e.detail?.evidence ?? []) if (x.key?.kind === "전표") { const c = checkVoucher(getLedger(), x.key.id); if (c.key && c.text) out[c.key] = c.text; }
  return out;
}
/** 금요일 마무리(나-2): 주간 초안 전에 한 화면. */
export function wrapHtmlOf(wl: Worklog, start: string, today: () => string) {
  const t = today(), w = wrapUp(wl, start, t);
  if (!w.empty.length && !w.noResult.length && !w.overdue.length) return `<p class="rv-check no-print"><b>확정 전에</b><span>빠진 날·아직 안 끝난 일·기한 지난 할 일 없음</span></p>`;
  return `<p class="rv-check no-print"><b>확정 전에</b>
${w.empty.length ? `<span>기록 없는 날 ${w.empty.map((d) => `<button type="button" class="link-btn" data-wday="${d}">${md(d)}</button>`).join(" ")}</span>` : ""}
${w.noResult.length ? `<span>아직 안 끝난 일 ${w.noResult.map((u) => u.case ? `<button type="button" class="link-btn" data-cont="${u.case.id}">${esc(u.title)}</button>` : `<button type="button" class="link-btn" data-edit="${u.entries[0]!.id}">${esc(u.title)}</button>`).join(" ")}</span>` : ""}
${w.overdue.length ? `<span>기한 지난 할 일 ${cnt(w.overdue.length)}건 <a href="#log/todo">할 일 보기</a></span>` : ""}</p>`;
}
/** 첫 장 「주요 업무 처리 내역」에 따로 실을 일지 고르기(초안만): 업무 구분마다 둘까지. 비워 두면 시스템이 고른다. 일일은 모든 업무가 나오므로 없다. */
export function dutyPicksHtml(wl: Worklog, r: Report, today: string): string {
  if (r.kind === "day" || r.kind === "year") return "";   // 연간은 아래 연간 고르기 하나로
  const month = r.kind === "month", done = buildPage(r, wl, today).page.done;
  const rows = DUTIES.map((duty) => ({ duty, es: done.filter((x) => x.duty === duty).flatMap((x) => x.entries).sort(entryOrder) })).filter((x) => x.es.length);
  if (!rows.length) return "";
  const sel = (x: (typeof rows)[number], i: number) => { const id = r.dutyPicks?.[x.duty]?.[i] ?? ""; return `<select data-dpick="${esc(x.duty)}" aria-label="${esc(x.duty)} 따로 실을 업무 ${i + 1}">${opt("", i && !month ? "없음" : "자동")}${x.es.map((e) => opt(e.id, `${md(e.date)} ${e.text}`, e.id === id)).join("")}</select>`; };
  return `<details class="block wl-dpick no-print"><summary>${month ? "주요 업무 고르기" : "처리 내역에 따로 실을 업무 고르기"}</summary><p class="meta">${month ? `고른 업무부터 싣고, 1쪽이 찰 때까지 까닭·조치·결과를 적은 업무를 시스템이 채웁니다.` : "업무 구분마다 두 가지까지 따로 한 줄로 싣습니다. 고르지 않으면 조치나 결과를 적은 업무를 시스템이 고릅니다."}</p>${rows.map((x) => `<div class="wl-dprow"><span>${esc(x.duty)} <span class="meta">${cnt(x.es.length)}건</span></span>${sel(x, 0)}${sel(x, 1)}</div>`).join("")}</details>`;
}
/** 작성·수신에 적을 부서·이름·직함(사용자 2026-12-25). 한 번 적으면 다음 보고에도 쓴다. */
export function whoHtml(wl: Worklog): string {
  const row = (k: "from" | "to", name: string) => { const w = wl.paper?.[k]; const f = (n: "dept" | "name" | "title", label: string, d = "") => `<label class="ed-field">${label}<input name="${k}-${n}" value="${esc(w ? w[n] : d)}" maxlength="40" autocomplete="off"></label>`;
    return `<fieldset class="wl-who"><legend>${name}</legend>${f("dept", "부서")}${f("name", "이름")}${f("title", "직함", WHO_DEFAULT[k])}</fieldset>`; };
  return `<h2>작성·수신 정보</h2><p class="meta">업무 보고의 「작성 / 수신」 칸에 적힙니다. 다음 보고에도 그대로 쓰고, 확정한 보고서는 바뀌지 않습니다.</p>${row("from", "작성")}${row("to", "수신")}
<div class="ed-btns"><button value="ok" class="tool-btn primary">저장</button><button value="cancel" class="tool-btn" formnovalidate>취소</button></div>`;
}
/** 안 바뀐 쪽은 앞에 적은 시각을 그대로 둔다: 두 기기에서 한쪽씩 고쳐도 합칠 때 둘 다 남게. */
export function whoOf(fd: FormData, at: string, was: Worklog["paper"]): NonNullable<Worklog["paper"]> {
  const one = (k: "from" | "to") => { const v = (n: string) => String(fd.get(`${k}-${n}`) ?? "").trim(), x = { dept: v("dept"), name: v("name"), title: v("title"), at }, y = was?.[k];
    return y && y.dept === x.dept && y.name === x.name && y.title === x.title ? y : x; };
  return { from: one("from"), to: one("to") };
}
export function yearPicksHtml(wl: Worklog, r: Report) {
  const { on, fill, all } = yearWorks(wl, r.start, r.end, r.picks, r.pickAll, r.pickOff), auto = new Set(fill), full = !!r.pickAll;
  if (!all.length) return "";
  const row = (u: Work, on: boolean, i: number) => `<li><label class="ed-check"><input type="checkbox" data-pick="${esc(u.key)}"${on ? " checked" : ""}> ${esc(u.title)}</label>${on ? `<span class="wl-acts"><button type="button" class="link-btn" data-up="${i}" aria-label="위로">↑</button><button type="button" class="link-btn" data-down="${i}" aria-label="아래로">↓</button></span>` : auto.has(u) ? `<span class="wl-acts"><button type="button" class="link-btn" data-pickout="${esc(u.key)}">싣지 않기</button></span>` : r.pickOff?.includes(u.key) ? `<span class="wl-acts meta">싣지 않음</span>` : ""}</li>`;
  return `<details class="rv-picks no-print"><summary>연간 보고에 실을 업무 선택·순서 (${cnt(all.length)}건 중 ${cnt(on.length)}건)</summary><p class="meta">고른 업무부터 1쪽이 찰 때까지 싣고, 모자라면 나머지 업무로 시스템이 채웁니다. 채우지 않을 업무는 「싣지 않기」를 누릅니다. 다 싣지 못한 업무는 「날짜별 내역」에서 봅니다.</p><p class="wl-pickall"><label class="ed-check"><input type="checkbox" data-pickall="${full ? "all" : on.length ? "some" : "none"}"${full ? " checked" : ""}> 전체 선택</label>${r.picks ? `<button type="button" class="link-btn" data-pickauto>자동으로 고르기</button>` : ""}</p><ol class="wl-list">${all.map((u, i) => row(u, i < on.length, i)).join("")}</ol></details>`;
}

/** 저장이 막힌 오류 글 → 그 칸의 이름(적기 창 3탭에서 그 칸이 든 탭을 열고 초점). 위에서부터 먼저 맞는 것. 못 가리면 ""(지금 탭 그대로).
 *  오류 글은 model.entryProblems·ui.readForm 이 낸다. missField.test 가 둘의 오류를 모두 가리는지 막는다. */
const MISS_FIELD: [string, string][] = [
  ["남은 일을", "nextWhat"], ["다음 할 일 기한만", "nextWhat"], ["다음 조치 기한", "nextDue"],
  ["확인된 결과도", "result"], ["결과 확인일", "resultDate"],
  ["받은 결정", "decWhat"], ["경영진 결정", "decBy"],
  ["「기타」 효과", "impOther"], ["효과 유형", "impType"], ["금액은 0 이상", "impAmt"], ["금액은 어느 원자료", "impBasis"], ["금액이 결정인지", "impSt"], ["확정 금액은 근거 번호", "eu"],
  ["메일 근거", "mdate"], ["처리량", "qi"], ["대표께 알린 날", "toldOn"], ["대표가 묻거나", "askedOn"], ["다시 작업 원인", "redoCause"],
  ["날짜를", "date"], ["업무 분야", "area"], ["오늘 한 일", "text"], ["계기", "trigger"],
];
export const missField = (msg: string): string => MISS_FIELD.find(([k]) => msg.includes(k))?.[1] ?? "";

// ───────── 확인할 초안(사용자 2026-12-25) ─────────
/** 초안의 근거: 전표는 일일 업무 보고 아래와 같은 전표별 표, 승인은 요청별 목록. 모두 원문 값 그대로. */
export function draftProof(d: Draft, lg: Ledger | null): string {
  if (d.vouchers) return voucherList(d.vouchers, lg);
  if (d.projs) return `<details class="wl-vlist no-print"><summary>프로젝트 ${cnt(d.projs.length)}건 보기</summary>${grid(["번호", "행사명", "팀", "견적금액|n", "실행가|n", "수익률|n"], d.projs.map((p) => `<tr><td class="d">${esc(p.no)}</td><td>${esc(p.name || "—")}</td><td>${esc(p.team || "—")}</td><td class="n">${esc(p.quote || "—")}</td><td class="n">${esc(p.cost || "—")}</td><td class="n">${esc(p.rate || "—")}</td></tr>`))}<p class="note">인트라넷에 승인 시각이 없어, 자료를 받아 승인을 처음 확인한 날로 적습니다.</p></details>`;
  if (d.plans) return `<details class="wl-vlist no-print"><summary>자금계획 ${cnt(d.plans.length)}건 보기</summary>${grid(["거래처", "구분", "예정일", "금액|n", "등록"], d.plans.map((p) => `<tr><td>${esc(p.partner || "—")}</td><td class="d">${esc(p.io || "—")}</td><td class="d">${mdPad(p.due)}</td><td class="n">${amt(p.amount)}</td><td>${p.was ? `예정일 변경(${mdPad(p.was)}에서)` : "새 등록"}</td></tr>`))}<p class="note">위하고에 등록 시각이 없어, 자료를 받아 처음 확인한 날로 적습니다.</p></details>`;
  const xs = d.pays ?? [];
  return `<details class="wl-vlist no-print"><summary>지급요청 ${cnt(xs.length)}건 보기</summary>${grid(["번호", "거래처", "행사명", "금액|n"], xs.map((p) => `<tr><td class="d">${esc(p.no)}</td><td>${esc(p.partner || "—")}</td><td>${esc(p.event || "—")}</td><td class="n">${esc(p.amount || "—")}</td></tr>`))}<p class="note">인트라넷에 승인 시각이 없어, 자료를 받아 승인을 처음 확인한 날로 적습니다.</p></details>`;
}
