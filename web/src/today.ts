// 오늘 할 일(사이트 틀 2, 사용자 승인 시안 2026-12-01): 본인 확인표·업무일지·결산·세금에 흩어진 할 일을 한 표로.
// 묶음: 오늘(기한 지남·오늘·주의) → 이번 주(이번 주 기한·확인) → 나중. 줄마다 그 일을 하는 단추.
// 숫자는 각 화면의 값을 그대로 옮긴다(여기서 다시 계산하지 않음).

export type TodayKind = "자금" | "미수" | "점검" | "세금" | "보고" | "일지" | "손익·프로젝트" | "기타";
/** own: 점검 줄 바로 처리(확인함·보기·할 일로·지금 모으기, 사용자 2026-12-02). */
export interface TodayOwnAct { act: "seen" | "look" | "todo" | "collect"; key: string; sig?: string; todo?: string }
export interface TodayAct { label: string; hash?: string; todo?: string; todoHow?: "part" | "cont"; fix?: string; own?: TodayOwnAct; pri?: boolean; off?: boolean; link?: boolean }
export interface TodayItem { id: string; kind: TodayKind; title: string; sub?: string; due?: string; level?: "주의" | "확인" | "참고"; acts: TodayAct[];
  /** 분류 안 원인 묶음(손익·프로젝트, 사용자 2026-12-02 「계산서 안 낸 것으로 보임 이런 식으로 원인을 카테고리화」). amt = 묶음 금액 합에 더할 값. */
  grp?: string; amt?: number }

/** 손익·프로젝트 묶음(이름은 짧게 — 사용자 2026-12-02 「묶음명을 간소화」). 순서 = 화면 순서. */
export const GAP_GROUPS = ["계산서 미발행", "장부에 원가 없음", "장부 원가가 실행가보다 많음", "매출 차이", "실행가 미입력", "입력 대기", "기타"] as const;
type GapRowIn = { id: string; code: string; name: string; quote: number; budget: number; revenue: number; cost: number; event?: string; parts: { key: string; amount: number }[]; note?: string };
const wn = (v: number) => `${(Math.round(v) || 0).toLocaleString("ko-KR")}원`;
const md = (s: string) => `${+s.slice(5, 7)}/${+s.slice(8, 10)}`;
/** 프로젝트 이익 차이(손익·프로젝트 화면과 같은 판정)에서 손볼 것만 원인 묶음으로. 시간이 지나면 맞는 것(행사 전·승인 전 요청·작년 자료 없음)은 뺀다.
 *  프로젝트는 코드로만 잇는다(차이 표 그대로). 근거 한 줄 = 판정에 쓴 숫자. */
export function gapTodos(rows: GapRowIn[], today: string, invoiced: ReadonlySet<string> = new Set()): TodayItem[] {
  const out: TodayItem[] = [];
  for (const r of rows) {
    const past = !!r.event && r.event < today;
    for (const p of r.parts) {
      // 계산서 낼 것(invoiceTodo)에 이미 있는 프로젝트는 계산서 쪽 원인(장부 전표 없음·매출 0·매출이 견적보다 적음)을 한 줄로만(사용자 2026-12-04).
      if (invoiced.has(r.code) && (p.key === "missing_book" || p.key === "revenue_not_yet" || (p.key === "revenue_diff" && p.amount < 0 && past))) continue;
      const one = (grp: string, sub: string, level: "주의" | "확인" = "확인") => out.push({ id: `gap-${r.code}-${p.key}`, kind: "손익·프로젝트", grp, amt: Math.abs(p.amount), level, title: `[${r.code}] ${r.name}`, sub,
        acts: [{ label: "프로젝트 보기", hash: `#own/proj-${r.id}`, pri: true }] });
      if (p.key === "missing_book") one("계산서 미발행", `행사 ${r.event ? md(r.event) : ""} 지남 · 장부에 매출·원가 전표 없음 · 견적 ${wn(r.quote)}`, "주의");
      else if (p.key === "revenue_not_yet" && past) one("계산서 미발행", `행사 ${md(r.event!)} 지남 · 장부 매출 0 · 견적 ${wn(r.quote)}`, "주의");
      else if (p.key === "paid_not_booked") one("장부에 원가 없음", `대표 승인 완료된 지급요청 ${wn(p.amount)}(부가세 제외한 값)이 장부 원가에 없음`, "주의");
      else if (p.key === "cost_more") one("장부 원가가 실행가보다 많음", `장부 원가 ${wn(r.cost)} · 실행가 ${wn(r.budget)} · 차이 ${wn(-p.amount)}`);
      else if (p.key === "revenue_diff") one("매출 차이", `장부 매출 ${wn(r.revenue)} · 견적 ${wn(r.quote)} · 차이 ${p.amount > 0 ? "+" : "−"}${wn(Math.abs(p.amount))}`);
      else if (p.key === "intranet_blank") one("실행가 미입력", `인트라넷 실행가 ${wn(r.budget)} · 견적 ${wn(r.quote)}`);
    }
  }
  return out;
}

/** 계산서 미발행 한 줄(사용자 2026-12-04 「계산서 안 낸 것으로 보이는 것도 전부 계산서 미발행」): 행사가 지났는데 장부 매출이 견적보다 적은 프로젝트.
 *  전부 안 낸 것(장부 매출 0)과 일부만 낸 것을 같이 둔다. amount = 견적 − 장부 매출(모르면 null). */
export function invoiceTodo(x: { client: string; date: string; amount: number | null }, ref: string, today: string): TodayItem {
  const days = Math.round((Date.parse(today) - Date.parse(x.date)) / 864e5);
  return { id: `inv-${ref}`, kind: "손익·프로젝트", grp: "계산서 미발행", amt: x.amount ?? 0, level: "주의", title: x.client,
    sub: `행사 ${md(x.date)}(${days}일 경과) · ${x.amount === null ? "견적 없음 · 장부 매출 0" : `안 낸 금액 ${wn(x.amount)}(견적 − 장부 매출)`}`,
    acts: [{ label: "근거 보기", hash: `#own/${ref}`, pri: true }] };
}

/** 분류 탭(사용자 2026-12-02 「카테고리별로 분류」, 결정 카드 안 A): 종류 → 분류. 한 번에 한 분류만 보여 스크롤을 줄인다. */
const FILTER: Record<TodayKind, string> = { 자금: "자금·미수", 미수: "자금·미수", 점검: "점검", 세금: "보고·세금", 보고: "보고·세금", 일지: "내 할 일", "손익·프로젝트": "손익·프로젝트", 기타: "손익·프로젝트" };
const FILTERS = ["자금·미수", "점검", "보고·세금", "내 할 일", "손익·프로젝트"];
/** 처음 열 분류: 오늘(기한 지남·오늘·주의)이 있는 첫 분류, 없으면 건이 있는 첫 분류. */
export function firstTab(items: TodayItem[], today: string): string {
  return FILTERS.find((f) => items.some((x) => FILTER[x.kind] === f && groupOf(x, today) === "오늘")) ?? FILTERS.find((f) => items.some((x) => FILTER[x.kind] === f)) ?? FILTERS[0]!;
}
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

/** page·per: 쪽 나누기(사용자 2026-12-02 「스크롤 계속 내리게 하지 마」). per=0 이면 나누지 않음. */
export function renderToday(items: TodayItem[], today: string, doneToday: number, filter: string, sub = "", page = 0, per = 0): string {
  const tab = FILTERS.includes(filter) ? filter : firstTab(items, today);
  const shown = items.filter((x) => FILTER[x.kind] === tab);
  const tabs = `<div class="today-tabs" role="tablist" aria-label="할 일 분류">${FILTERS.map((f) => {
    const xs = items.filter((x) => FILTER[x.kind] === f), late = xs.some((x) => groupOf(x, today) === "오늘");
    return `<button type="button" role="tab" data-tf="${esc(f)}" aria-pressed="${f === tab}" aria-selected="${f === tab}">${esc(f)} <span class="n${late ? " late" : ""}"${late ? ' title="오늘 할 것 있음"' : ""}>${xs.length}건</span></button>`;
  }).join("")}${doneToday ? `<span class="today-done">오늘 끝낸 일 ${doneToday}건</span>` : ""}</div>`;
  const dueCell = (x: TodayItem) => {
    if (!x.due) return x.level === "주의" ? `<span class="today-late" title="주의">오늘</span>` : x.level === "참고" ? `<span title="참고">-</span>` : `<span title="확인">이번 주</span>`;
    if (x.due < today) return `<span class="today-late">${mdw(x.due)} 지남</span>`;
    if (x.due === today) return `<span class="today-late">오늘</span>`;
    return `${mdw(x.due)}까지`;
  };
  const act = (a: TodayAct) => a.fix ? `<button type="button" class="btn sm pri" data-todo-fix="${esc(a.fix)}">${esc(a.label)}</button>`
    : a.own ? `<button type="button" class="btn sm${a.pri ? " pri" : ""}" data-own-act="${a.own.act}" data-key="${esc(a.own.key)}" data-sig="${esc(a.own.sig ?? "")}" data-todo="${esc(a.own.todo ?? "")}"${a.off ? " disabled" : ""}>${esc(a.label)}</button>`
    : a.todo ? `<button type="button" class="btn sm${a.pri === false ? "" : " pri"}" data-todo-done="${esc(a.todo)}"${a.todoHow ? ` data-how="${a.todoHow}"` : ""}>${esc(a.label)}</button>`
    : a.link ? `<a class="today-link" href="${esc(a.hash ?? "#today")}">${esc(a.label)}</a>`
    : `<a class="btn sm${a.pri ? " pri" : ""}" href="${esc(a.hash ?? "#today")}">${esc(a.label)}</a>`;
  const row = (x: TodayItem) => `<tr><td class="today-t"><b>${esc(x.title)}</b>${x.sub ? `<small>${esc(x.sub)}</small>` : ""}</td><td class="today-d">${dueCell(x)}</td><td class="today-a">${x.acts.map(act).join("")}</td></tr>`;
  // 분류 안에서는 급한 순(오늘 → 이번 주 → 나중), 묶음 제목 줄은 두지 않는다(기한 칸이 같은 뜻).
  const rows = sortToday(shown, today).flatMap((g) => g.rows);
  // 원인 묶음이 있는 분류(손익·프로젝트): 원인별 작은 탭으로 한 묶음만(사용자 2026-12-02 「스크롤로 다 내리지 말고 카테고리마다 나눠서」). 안에서는 금액 큰 순.
  let subTabs = "", body: string, list: TodayItem[];
  if (rows.some((x) => x.grp)) {
    const gs = GAP_GROUPS.map((g) => { const xs = rows.filter((x) => (x.grp ?? "기타") === g).sort((a, b) => (b.amt ?? 0) - (a.amt ?? 0)); return { g, xs, amt: xs.reduce((s, x) => s + (x.amt ?? 0), 0) }; }).filter((x) => x.xs.length);
    const cur = gs.find((x) => x.g === sub) ?? gs[0]!;
    subTabs = `<div class="today-sub" role="tablist" aria-label="원인">${gs.map((x) => `<button type="button" role="tab" data-tsub="${esc(x.g)}" aria-pressed="${x === cur}" aria-selected="${x === cur}">${esc(x.g)} <b>${x.xs.length}건</b>${x.amt ? `<small>${wn(x.amt)}</small>` : ""}</button>`).join("")}</div>`;
    list = cur.xs;
  } else list = rows;
  const pages = per > 0 ? Math.max(1, Math.ceil(list.length / per)) : 1, pg = Math.min(Math.max(0, page), pages - 1);
  const pager = pages > 1 ? `<nav class="ft-pager today-pager" aria-label="쪽"><button type="button" class="tool-btn" data-tpg="${pg - 1}"${pg ? "" : " disabled"}>‹ 이전</button><span class="ft-pn">${pg + 1} / ${pages}쪽 · ${list.length.toLocaleString("ko-KR")}건</span><button type="button" class="tool-btn" data-tpg="${pg + 1}"${pg < pages - 1 ? "" : " disabled"}>다음 ›</button></nav>` : "";
  body = list.length ? (per > 0 ? list.slice(pg * per, pg * per + per) : list).map(row).join("")
    : `<tr><td colspan="3" class="meta">${items.length ? "이 분류에는 할 일이 없습니다." : "지금 할 일이 없습니다."}</td></tr>`;
  // 「미처리 n건」 줄은 없앴다(위 「할 일」 탭 숫자와 같음, 사용자 2026-12-02 「상단이 차지하는 공간이 너무 커」).
  return `<section class="today" id="today-box">${tabs}${subTabs}
<div class="today-scroll"><table class="today-tbl"><thead><tr><th>할 일</th><th>기한</th><th class="today-a">처리</th></tr></thead><tbody>${body}</tbody></table>${pager}</div></section>`;
}

/** 본인 확인표 「확인할 것」의 ref → 종류·단추 이름. */
export function adviceKind(ref: string): { kind: TodayKind; act: string } {
  if (ref === "mincash") return { kind: "자금", act: "입력" };
  if (/^ar/.test(ref)) return { kind: "미수", act: "근거 보기" };
  if (/^(fw-|req|ap|pay|acct)/.test(ref)) return { kind: "자금", act: "근거 보기" };
  if (ref === "o-check" || ref.startsWith("chk-")) return { kind: "점검", act: "해당 행 보기" };
  if (ref.startsWith("proj-")) return { kind: "손익·프로젝트", act: "프로젝트 보기" };
  if (ref === "o-advice") return { kind: "기타", act: "보기" };
  return { kind: "손익·프로젝트", act: "근거 보기" };
}

/** 화면 붙이기: 거르기 단추·「끝내기」(일지 서랍)는 여기서 받는다. */
export function mountToday(el: HTMLElement, onFinishTodo: (id: string, how?: "part" | "cont") => void, onFix?: (kindKey: string) => void, onOwn?: (a: TodayOwnAct) => void) {
  let filter = "", sub = "", page = 0, per = 0, last: { items: TodayItem[]; today: string; done: number } = { items: [], today: "", done: 0 };
  // 한 쪽 줄 수 = 지금 화면에 다 들어가는 줄 수(그려 보고 잰다). 화면에 안 보일 때(다른 메뉴)는 나누지 않고, 보이면 다시 그린다.
  // 넓은 화면은 분류 탭을 「현황」 제목 줄(#today-slot)로 올려 한 줄을 아낀다(사용자 2026-12-02). 휴대폰은 그대로.
  const slot = document.getElementById("today-slot");
  const place = () => {
    if (!slot) return;
    slot.innerHTML = "";
    const tabs = el.querySelector(".today-tabs");
    if (tabs && !matchMedia("(max-width: 860px)").matches) slot.append(tabs);
  };
  const draw = () => {
    if (!last.today) { el.innerHTML = ""; if (slot) slot.innerHTML = ""; return; }
    el.innerHTML = renderToday(last.items, last.today, last.done, filter, sub, 0, 0);
    place();
    const sc = el.closest<HTMLElement>(".fit-scroll"), trs = Array.from(el.querySelectorAll<HTMLElement>(".today-tbl tbody tr")), first = trs[0];
    per = 0;
    if (sc && first && sc.clientHeight > 0 && sc.scrollHeight > sc.clientHeight + 4) {
      const top = first.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop;
      const rowH = trs.reduce((a, r) => a + r.getBoundingClientRect().height, 0) / trs.length;
      const narrow = matchMedia("(max-width: 860px)").matches;
      per = Math.max(narrow ? 3 : 4, Math.floor((sc.clientHeight - top - 60) / rowH));
      el.innerHTML = renderToday(last.items, last.today, last.done, filter, sub, page, per);
      place();
    }
  };
  let seen = 0;
  if (typeof ResizeObserver === "function") new ResizeObserver(() => { const h = el.closest<HTMLElement>(".fit-scroll")?.clientHeight ?? 0; if (h && h !== seen) { seen = h; draw(); } }).observe(el.closest(".fit-scroll") ?? el);
  const onClick = (e: Event) => {
    const t = e.target as HTMLElement, f = t.closest<HTMLElement>("[data-tf]"), g = t.closest<HTMLElement>("[data-tsub]"), d = t.closest<HTMLElement>("[data-todo-done]"), x = t.closest<HTMLElement>("[data-todo-fix]"), o = t.closest<HTMLButtonElement>("[data-own-act]");
    const p = t.closest<HTMLElement>("[data-tpg]");
    if (o) { if (o.dataset.ownAct === "seen" || o.dataset.ownAct === "todo") o.disabled = true; onOwn?.({ act: o.dataset.ownAct as TodayOwnAct["act"], key: o.dataset.key ?? "", sig: o.dataset.sig ?? "", todo: o.dataset.todo ?? "" }); }
    else if (f) { filter = f.dataset.tf!; page = 0; draw(); }
    else if (g) { sub = g.dataset.tsub!; page = 0; draw(); }
    else if (p) { page = Number(p.dataset.tpg); draw(); }
    else if (x) onFix?.(x.dataset.todoFix!);
    else if (d) onFinishTodo(d.dataset.todoDone!, (d.dataset.how as "part" | "cont" | undefined) || undefined);
  };
  el.addEventListener("click", onClick);
  slot?.addEventListener("click", onClick);
  // 휴대폰 ↔ 넓은 화면으로 바뀌면 탭 자리를 다시 정한다.
  matchMedia("(max-width: 860px)").addEventListener?.("change", () => draw());
  return { show(items: TodayItem[], today: string, done: number) { last = { items, today, done }; if (filter && !items.some((x) => FILTER[x.kind] === filter)) filter = ""; draw(); } };
}
