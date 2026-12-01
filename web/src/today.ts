// 오늘 할 일(사이트 틀 2, 사용자 승인 시안 2026-12-01): 본인 확인표·업무일지·결산·세금에 흩어진 할 일을 한 표로.
// 묶음: 오늘(기한 지남·오늘·주의) → 이번 주(이번 주 기한·확인) → 나중. 줄마다 그 일을 하는 단추.
// 숫자는 각 화면의 값을 그대로 옮긴다(여기서 다시 계산하지 않음).

export type TodayKind = "자금" | "미수" | "점검" | "세금" | "보고" | "일지" | "손익·프로젝트" | "기타";
export interface TodayAct { label: string; hash?: string; todo?: string; fix?: string; pri?: boolean }
export interface TodayItem { id: string; kind: TodayKind; title: string; sub?: string; due?: string; level?: "주의" | "확인" | "참고"; acts: TodayAct[] }

/** 거르기 단추: 종류 → 묶음. */
const FILTER: Record<TodayKind, string> = { 자금: "자금", 미수: "자금", 점검: "점검", 세금: "보고·세금", 보고: "보고·세금", 일지: "일지", "손익·프로젝트": "손익·프로젝트", 기타: "손익·프로젝트" };
const FILTERS = ["자금", "점검", "보고·세금", "일지", "손익·프로젝트"];
const LV: Record<string, number> = { 주의: 0, 확인: 1, 참고: 2 };

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const addDays = (s: string, n: number) => { const d = new Date(s + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const WD = ["일", "월", "화", "수", "목", "금", "토"];
const mdw = (s: string) => `${+s.slice(5, 7)}/${+s.slice(8, 10)}(${WD[new Date(s + "T00:00:00Z").getUTCDay()]})`;

export type TodayGroup = "오늘" | "이번 주" | "나중";
/** 묶음: 기한이 있으면 기한으로, 없으면 급한 정도로. */
export function groupOf(x: Pick<TodayItem, "due" | "level">, today: string): TodayGroup {
  const dow = new Date(today + "T00:00:00Z").getUTCDay() || 7, weekEnd = addDays(today, 7 - dow);   // 이번 주 일요일까지
  if (x.due) return x.due <= today ? "오늘" : x.due <= weekEnd ? "이번 주" : "나중";
  return x.level === "주의" ? "오늘" : x.level === "확인" ? "이번 주" : "나중";
}

export function sortToday(items: TodayItem[], today: string) {
  const order: TodayGroup[] = ["오늘", "이번 주", "나중"];
  return order.map((g) => ({ g, rows: items.filter((x) => groupOf(x, today) === g)
    .sort((a, b) => (a.due ?? "9999") .localeCompare(b.due ?? "9999") || LV[a.level ?? "확인"]! - LV[b.level ?? "확인"]!) })).filter((x) => x.rows.length);
}

export function renderToday(items: TodayItem[], today: string, doneToday: number, filter: string): string {
  const has = FILTERS.filter((f) => items.some((x) => FILTER[x.kind] === f));
  const shown = filter === "all" ? items : items.filter((x) => FILTER[x.kind] === filter);
  const chips = `<div class="wl-chips today-f" role="group" aria-label="할 일 거르기">${[["all", "전부", items.length] as const, ...has.map((f) => [f, f, items.filter((x) => FILTER[x.kind] === f).length] as const)]
    .map(([k, l, n]) => `<button type="button" class="chip" data-tf="${esc(k)}" aria-pressed="${k === filter}" title="${n}건">${esc(l)}</button>`).join("")}</div>`;
  const dueCell = (x: TodayItem) => {
    if (!x.due) return x.level === "주의" ? `<span class="today-late" title="주의">오늘</span>` : x.level === "참고" ? `<span title="참고">-</span>` : `<span title="확인">이번 주</span>`;
    if (x.due < today) return `<span class="today-late">${mdw(x.due)} 지남</span>`;
    if (x.due === today) return `<span class="today-late">오늘</span>`;
    return `${mdw(x.due)}까지`;
  };
  const act = (a: TodayAct) => a.fix ? `<button type="button" class="btn sm pri" data-todo-fix="${esc(a.fix)}">${esc(a.label)}</button>`
    : a.todo ? `<button type="button" class="btn sm${a.pri === false ? "" : " pri"}" data-todo-done="${esc(a.todo)}">${esc(a.label)}</button>`
    : `<a class="btn sm${a.pri ? " pri" : ""}" href="${esc(a.hash ?? "#today")}">${esc(a.label)}</a>`;
  const row = (x: TodayItem) => `<tr><td class="today-t"><b>${esc(x.title)}</b>${x.sub ? `<small>${esc(x.sub)}</small>` : ""}</td><td class="today-k">${esc(x.kind)}</td><td class="today-d">${dueCell(x)}</td><td class="today-a">${x.acts.map(act).join("")}</td></tr>`;
  const groups = sortToday(shown, today);
  const body = groups.length ? groups.map(({ g, rows }) => `<tr class="today-g"><th colspan="4">${g}</th></tr>${rows.map(row).join("")}`).join("")
    : `<tr><td colspan="4" class="meta">${items.length ? "이 묶음에는 할 일이 없습니다." : "지금 할 일이 없습니다."}</td></tr>`;
  return `<section class="today" id="today-box"><div class="today-head"><h2>미처리 ${items.length}건${doneToday ? ` · 오늘 끝낸 일 ${doneToday}건` : ""}</h2>${items.length ? chips : ""}</div>
<div class="today-scroll"><table class="today-tbl"><thead><tr><th>할 일</th><th>종류</th><th>기한</th><th class="today-a">처리</th></tr></thead><tbody>${body}</tbody></table></div></section>`;
}

/** 본인 확인표 「확인할 것」의 ref → 종류·단추 이름. */
export function adviceKind(ref: string): { kind: TodayKind; act: string } {
  if (ref === "mincash") return { kind: "자금", act: "넣기" };
  if (/^ar/.test(ref)) return { kind: "미수", act: "근거 보기" };
  if (/^(fw-|req|ap|pay|acct)/.test(ref)) return { kind: "자금", act: "근거 보기" };
  if (ref === "o-check" || ref.startsWith("chk-")) return { kind: "점검", act: "그 줄 보기" };
  if (ref.startsWith("proj-")) return { kind: "손익·프로젝트", act: "프로젝트 보기" };
  if (ref === "o-advice") return { kind: "기타", act: "보기" };
  return { kind: "손익·프로젝트", act: "근거 보기" };
}

/** 화면 붙이기: 거르기 단추·「끝내기」(일지 서랍)는 여기서 받는다. */
export function mountToday(el: HTMLElement, onFinishTodo: (id: string) => void, onFix?: (kindKey: string) => void) {
  let filter = "all", last: { items: TodayItem[]; today: string; done: number } = { items: [], today: "", done: 0 };
  const draw = () => { el.innerHTML = last.today ? renderToday(last.items, last.today, last.done, filter) : ""; };
  el.addEventListener("click", (e) => {
    const t = e.target as HTMLElement, f = t.closest<HTMLElement>("[data-tf]"), d = t.closest<HTMLElement>("[data-todo-done]"), x = t.closest<HTMLElement>("[data-todo-fix]");
    if (f) { filter = f.dataset.tf!; draw(); }
    else if (x) onFix?.(x.dataset.todoFix!);
    else if (d) onFinishTodo(d.dataset.todoDone!);
  });
  return { show(items: TodayItem[], today: string, done: number) { last = { items, today, done }; if (filter !== "all" && !items.some((x) => FILTER[x.kind] === filter)) filter = "all"; draw(); } };
}
