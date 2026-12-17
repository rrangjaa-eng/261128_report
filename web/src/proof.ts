// 숫자 근거 서랍(사이트 틀 2, 사용자 승인 시안 2026-12-01): 자금 현황·손익·프로젝트에서 [전표 n줄]·[세목 n]을 누르면
// 표 안에서 펼치는 대신 오른쪽 서랍에 그 줄의 값·계산 방법·근거 분개장 줄을 보인다. 지금 보던 표를 떠나지 않는다.
// 값은 화면에 그린 것을 그대로 옮긴다(여기서 다시 계산하지 않음).
import { pageTable, secTabs, type SecDef } from "./secTabs";
import { cnt } from "./calc/money";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** 그 줄의 머리칸 이름 ↔ 값(빈 칸·단추 칸은 뺌). */
export function rowPairs(row: HTMLTableRowElement): { head: string; html: string }[] {
  const table = row.closest("table");
  const heads = Array.from(table?.querySelectorAll<HTMLElement>(":scope > thead th") ?? []).map((th) => th.textContent?.replace(/[▲▼↕]/g, "").trim() ?? "");
  const out: { head: string; html: string }[] = [];
  Array.from(row.cells).forEach((td, i) => {
    if (td.querySelector(".ev-btn, button") && !td.textContent?.replace(/전표 \d+줄|세목 \d+/g, "").trim()) return;
    const head = td.dataset.l ?? heads[i] ?? "";
    const html = td.innerHTML.trim();
    if (!html || !td.textContent?.trim()) return;
    out.push({ head, html });
  });
  return out;
}

/** 표 한 줄 서랍의 본문(근거 전표 앞까지). 프로젝트 줄(foldHow)은 숫자 → 차이 까닭 → 계산 방법(접기) 순서(2026-12-04 제안서 4번: 계산식 문단이 맨 위를 차지하고 까닭은 없었음). */
export function rowBody(o: { pairs: { head: string; html: string }[]; how?: string; why?: string; whyHref?: string; foldHow?: boolean }): string {
  const dl = `<dl class="proof-dl">${o.pairs.map((p) => `<dt>${esc(p.head)}</dt><dd>${p.html}</dd>`).join("")}</dl>`;
  if (!o.foldHow) return `${o.how ? `<p class="proof-how">${esc(o.how)}</p>` : ""}\n${dl}`;
  const why = o.why ? `<h3 class="proof-why">차이 사유 <small>추정 원인 · 금액 큰 순</small></h3>${o.why}${o.whyHref ? `<p class="proof-go"><a class="btn sm" href="${esc(o.whyHref)}">차이 사유 화면에서 이 프로젝트 보기</a></p>` : ""}` : "";
  return `${dl}${why}${o.how ? `<details class="proof-howd"><summary>계산 방법</summary><p class="proof-how">${esc(o.how)}</p></details>` : ""}`;
}

/** 프로젝트 줄(proj-·gap-)이면 그 프로젝트의 차이 까닭 줄(#r-gap-…)을 찾는다. 번호(첫 칸)로도 찾는다. */
function gapRowOf(ref: string | null, row: HTMLTableRowElement): HTMLTableRowElement | null {
  if (!ref) return null;
  if (ref.startsWith("gap-")) return row;
  if (!ref.startsWith("proj-")) return null;
  const code = ref.slice(5);
  const byId = document.getElementById(`r-gap-${code}`);
  if (byId instanceof HTMLTableRowElement) return byId;
  return Array.from(document.querySelectorAll<HTMLTableRowElement>('tr[id^="r-gap-"]')).find((r) => r.querySelector(".c-code")?.textContent?.trim() === code) ?? null;
}

/** 서랍으로 열지 않고 그 화면으로 가는 항목. */
// 값을 넣는 곳(최소 보유현금·팀 목표)과 목록 전체는 그 화면으로 간다. 점검 한 줄(chk-)은 서랍에 연다(사용자 2026-12-02 「오른쪽으로 창이 뜨는 거 맞아?」).
const NAV_ONLY = /^(o-check$|mincash$|team-goal$|o-advice$)/;

let openHtml: ((title: string, html: string, tabs?: SecDef[]) => HTMLElement) | null = null;
let closeHtml: (() => void) | null = null;
/** 점검 건 [보기](2026-12-08 「근거를 누르면 화면에서」): 같은 오른쪽 서랍에 만든 HTML 을 탭으로 연다. 서랍 본문을 돌려준다(단추 달기). */
export function openProofHtml(title: string, html: string, tabs?: SecDef[]): HTMLElement | null { return openHtml ? openHtml(title, html, tabs) : null; }
export function closeProof(): void { closeHtml?.(); }

export function mountProof(drawer: HTMLElement, scopes: HTMLElement[]) {
  const title = drawer.querySelector<HTMLElement>(".drawer-h h2")!, body = drawer.querySelector<HTMLElement>(".drawer-b")!;
  const show = (on: boolean) => { drawer.classList.toggle("open", on); drawer.setAttribute("aria-hidden", String(!on)); if (!on) { body.innerHTML = ""; document.querySelectorAll(".is-proof").forEach((e) => e.classList.remove("is-proof")); } };
  const goLink = (hash?: string | null) => hash ? `<p class="proof-go"><a class="btn sm" href="${esc(hash)}">화면에서 보기</a></p>` : "";
  function reveal(t: string, html: string, mark?: Element | null, tabs?: SecDef[]) {
    title.textContent = t;
    // 화면 표에서 옮겨 온 HTML의 style 속성(쪽 나누기 숨김)·쪽 넘기기 줄은 뺀다: style 속성을 HTML로 넣으면 CSP 오류(2026-12-02 점검 8).
    body.innerHTML = html.replace(/ style="[^"]*"/g, "").replace(/<nav class="ft-pager[\s\S]*?<\/nav>/g, "");
    // 값과 근거 전표를 작은 탭으로, 긴 전표는 쪽으로(사용자 2026-12-02 「스크롤 계속 내리게 하지 마」).
    secTabs(body, "proof", tabs ?? [{ title: "요약", start: "*" }, { title: "근거 전표", start: "h3.proof-h" }], false);
    body.querySelectorAll<HTMLTableElement>(".proof-ev > table").forEach((t) => pageTable(t));
    document.querySelectorAll(".is-proof").forEach((e) => e.classList.remove("is-proof"));
    mark?.classList.add("is-proof");
    show(true);
    cur = mark instanceof HTMLTableRowElement && mark.matches("tr.row-click") ? mark : null;
    const ps = cur ? peers(cur) : [], i = cur ? ps.indexOf(cur) : -1;
    nav.hidden = i < 0 || ps.length < 2;
    if (!nav.hidden) {
      nav.querySelector(".proof-pos")!.textContent = `${i + 1} / ${ps.length}`;
      nav.querySelectorAll<HTMLButtonElement>("button").forEach((b) => { b.disabled = !ps[i + Number(b.dataset.step)]; });
    }
    if (!stepping) closeBtn.focus();
    return true;
  }
  // 서랍을 닫지 않고 앞·뒤 줄로(사용자 선택 2026-12-02 「서랍 한 장 + ◀▶」): 표에 지금 보이는 줄 순서 그대로. 쪽 끝에서 멈춘다.
  const closeBtn = drawer.querySelector<HTMLButtonElement>(".drawer-h button")!;
  const nav = document.createElement("span");
  nav.className = "proof-nav"; nav.hidden = true;
  nav.innerHTML = `<button type="button" class="btn sm" data-step="-1" aria-label="이전 행">‹ 앞</button><span class="proof-pos meta"></span><button type="button" class="btn sm" data-step="1" aria-label="다음 행">다음 ›</button>`;
  closeBtn.before(nav);
  let cur: HTMLTableRowElement | null = null, stepping = false;
  const peers = (row: HTMLTableRowElement) => Array.from(row.parentElement?.querySelectorAll<HTMLTableRowElement>(":scope > tr.row-click") ?? []).filter((r) => !r.classList.contains("ft-off") && !r.hidden && r.offsetParent !== null);
  const step = (d: number) => {
    if (!cur || nav.hidden) return;
    const ps = peers(cur), n = ps[ps.indexOf(cur) + d];
    if (!n) return;
    stepping = true;
    try { const ref = n.id.startsWith("r-") ? n.id.slice(2) : null; if (!(ref && openRef(ref, n))) openRow(n, ref); } finally { stepping = false; }
    const b = nav.querySelector<HTMLButtonElement>(`button[data-step="${d}"]`);
    (b && !b.disabled ? b : closeBtn).focus();
  };
  nav.addEventListener("click", (e) => { const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-step]"); if (b) step(Number(b.dataset.step)); });
  addEventListener("keydown", (e) => {
    if (!drawer.classList.contains("open") || (e.key !== "ArrowLeft" && e.key !== "ArrowRight") || e.ctrlKey || e.metaKey || e.altKey) return;
    if ((e.target as HTMLElement).closest?.("input, select, textarea, [contenteditable]")) return;
    e.preventDefault(); step(e.key === "ArrowLeft" ? -1 : 1);
  });
  /** 숫자 줄·주별 줄 등: 그려 둔 <template class="proof-t">. */
  function openKey(key: string, mark?: Element | null) {
    const t = document.querySelector<HTMLTemplateElement>(`template.proof-t[data-key="${CSS.escape(key)}"]`);
    if (!t) return false;
    return reveal(t.dataset.title ?? "근거", t.innerHTML + goLink(t.dataset.go), mark);
  }
  /** 표 한 줄: 그 줄의 값(머리칸 ↔ 값) · 계산 방법 · 근거 분개장 줄. */
  function openRow(row: HTMLTableRowElement, ref: string | null) {
    const pairs = rowPairs(row);
    const name = pairs.slice(0, 2).map((p) => p.html.replace(/<span class="sub">.*?<\/span>/g, "").replace(/<[^>]+>/g, "").trim()).filter(Boolean).join(" ");
    const sec = row.closest("section, .opart, .own-sec");
    // 계산 방법: 줄이 든 부분(연도 칸 등)이 data-how 를 가지면 그것, 아니면 그 칸에 그려진 「계산 방법」 접기.
    const pane = row.closest<HTMLElement>("[data-how]");
    const how = (pane && sec?.contains(pane) ? pane.dataset.how : sec?.querySelector<HTMLElement>("details.how p, .how p")?.textContent)?.trim();
    const h = sec?.querySelector("h2:not(.vh), h3:not(.vh)")?.textContent?.trim() ?? sec?.querySelector("h2, h3")?.textContent?.trim();
    const ev = ref ? document.getElementById(`ev-${ref}`) : null;
    const evTable = ev?.querySelector("table.ev")?.outerHTML ?? "";
    const n = ev?.querySelectorAll("table.ev > tbody > tr").length ?? 0;
    const proj = !!ref && /^(proj|gap)-/.test(ref);
    const gr = proj ? gapRowOf(ref, row) : null;
    // 건별 추정 원인(사용자 2026-12-08)을 먼저, 그 아래 인트라넷 이익 → 장부 이익 다리표.
    const sub = gr?.nextElementSibling;
    const why = [sub?.querySelector(":scope > td > ol.gap-clues")?.outerHTML, sub?.querySelector(":scope > td > details.clue-more")?.outerHTML, sub?.querySelector("table.gap-bridge")?.outerHTML].filter(Boolean).join("") || undefined;
    const body = rowBody({ pairs, how, foldHow: proj, why, whyHref: gr && gr !== row ? `#own/${gr.id.slice(2)}` : undefined });
    return reveal(name || h || "근거", `${body}
${evTable ? `<h3 class="proof-h">근거 ${cnt(n)}행 <small>${h ? `${esc(h)} · ` : ""}위하고 분개장 그대로</small></h3><div class="proof-ev">${evTable}</div>` : ""}${ref ? goLink(`#own/${ref}`) : ""}`, row);
  }
  /** 점검 한 줄: 상태·내용과 「건별로 보기」(펼침, 처음 100줄). 고치기는 「화면에서 보기」에서. */
  function openCheck(row: HTMLTableRowElement, ref: string) {
    // 내용 칸은 두 줄(<br>)일 수 있어 줄마다 띄어 잇는다.
    const cell = (c: string) => Array.from(row.querySelector(`.${c}`)?.childNodes ?? []).map((n) => n.textContent?.trim() ?? "").filter(Boolean).join(" ");
    const box = document.createElement("div");
    const sub = row.nextElementSibling?.matches(".check-sub-row") ? row.nextElementSibling.querySelector("details") : null;
    if (sub) box.append(sub.cloneNode(true));
    box.querySelectorAll("[id]").forEach((x) => x.removeAttribute("id"));
    box.querySelectorAll("details").forEach((d) => { d.open = true; });
    box.querySelectorAll("button[data-look]").forEach((x) => x.replaceWith(x.textContent ?? ""));   // 첫 칸 글 링크(날짜·전표)는 글만 남긴다
    box.querySelectorAll(".fix-btn, .link-btn, input, select, textarea, form, button, td.c-act").forEach((x) => x.remove());
    box.querySelectorAll("thead tr").forEach((r) => { const l = r.lastElementChild; if (l?.textContent === "처리") l.remove(); });
    // 고치기 단추를 뺀 뒤 머리와 값이 모두 빈 칸(첫 칸 「잇기」 자리)은 없앤다.
    box.querySelectorAll("table").forEach((t) => {
      const rows = Array.from(t.querySelectorAll("tr"));
      if (rows.length && rows.every((r) => !r.cells[0] || (r.cells[0].colSpan === 1 && !r.cells[0].textContent?.trim()))) rows.forEach((r) => r.cells[0]?.remove());
    });
    let cut = 0;
    box.querySelectorAll("tbody").forEach((tb) => { Array.from((tb as HTMLTableSectionElement).rows).slice(100).forEach((tr) => { tr.remove(); cut++; }); });
    const fixable = row.querySelector(".c-cnt .sub")?.textContent?.trim();
    return reveal(cell("check-title") || "점검", `<dl class="proof-dl"><dt>상태</dt><dd>${esc(cell("check-state"))}</dd><dt>내용</dt><dd>${esc(cell("check-note"))}</dd><dt>건수</dt><dd>${esc(cell("c-cnt").replace(fixable ?? "", "").trim() || "–")}${fixable ? ` · ${esc(fixable)}` : ""}</dd></dl>
${box.innerHTML ? `<div class="proof-clone">${box.innerHTML}</div>` : ""}${cut ? `<p class="meta">나머지 ${cnt(cut)}행은 화면에서 봅니다.</p>` : ""}${fixable ? `<p class="meta">직접 수정는 「화면에서 보기」에서 합니다.</p>` : ""}${goLink(`#own/${ref}`)}`, row);
  }
  /** #own/<항목>: 서랍에 열 수 있으면 연다(못 열면 false — 그 화면으로 간다). */
  function openRef(ref: string, mark?: Element | null) {
    if (NAV_ONLY.test(ref)) return false;
    if (openKey(ref, mark)) return true;
    const el = document.getElementById(`r-${ref}`);
    if (!el) return false;
    if (el.matches("tr.check")) return openCheck(el as HTMLTableRowElement, ref);
    if (el.tagName === "TR") return openRow(el as HTMLTableRowElement, ref);
    // 제목(h3)이면 다음 제목까지, 그 밖은 그 덩어리를 복사해 보인다. 값을 넣는 칸이 있으면 그 화면으로 간다.
    const parts: Element[] = [];
    if (/^H[23]$/.test(el.tagName)) for (let x = el.nextElementSibling; x && !/^H[23]$/.test(x.tagName) && parts.length < 6; x = x.nextElementSibling) parts.push(x);
    else parts.push(el);
    const box = document.createElement("div");
    for (const x of parts) box.append(x.cloneNode(true));
    if (box.querySelector("input, select, textarea, form, .fix-btn")) return false;
    box.querySelectorAll("[id]").forEach((x) => x.removeAttribute("id"));
    box.querySelectorAll("details").forEach((d) => { d.open = true; });
    box.querySelectorAll<HTMLElement>("tr.ev-row").forEach((x) => { x.hidden = true; });
    box.querySelectorAll(".ev-btn, .c-ev").forEach((x) => x.remove());
    const t = el.tagName === "DETAILS" ? el.querySelector("summary")?.textContent : el.matches("h2, h3") ? el.textContent : el.closest("section")?.querySelector("h3, h2")?.textContent;
    return reveal((t ?? "근거").replace(/\s+/g, " ").trim(), `<div class="proof-clone">${box.innerHTML}</div>${goLink(`#own/${ref}`)}`, el);
  }
  function open(ref: string, root: HTMLElement) {
    const row = root.querySelector<HTMLTableRowElement>(`#r-${CSS.escape(ref)}`), ev = root.querySelector<HTMLElement>(`#ev-${CSS.escape(ref)}`);
    if (!row || !ev) return false;
    root.querySelectorAll(".is-target").forEach((e) => e.classList.remove("is-target"));
    return row.tagName === "TR" ? openRow(row, ref) : openRef(ref);
  }
  for (const sc of scopes) sc.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>(".ev-btn[data-ev]");
    if (!b || !sc.contains(b) || drawer.contains(b)) return;
    if (open(b.dataset.ev!, sc)) { e.preventDefault(); e.stopPropagation(); }
  }, true);
  // 숫자 카드·주별 줄([data-proof]), 줄 누르기(.row-click), 「근거 보기」 같은 #own/<항목> 링크 → 서랍(시안: 지금 화면을 떠나지 않음)
  document.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (e.defaultPrevented || e.button > 0 || e.ctrlKey || e.metaKey || e.shiftKey || drawer.contains(t)) return;
    const pf = t.closest<HTMLElement>("[data-proof]");
    if (pf && !t.closest("input, select, textarea, label, .ev-btn") && openKey(pf.dataset.proof!, pf)) { e.preventDefault(); return; }
    const a = t.closest<HTMLAnchorElement>('a[href^="#own/"]');
    if (a && !a.closest(".find, .backbar, nav.rail, .tabbar, #more-menu")) {
      const ref = decodeURIComponent(a.getAttribute("href")!.slice(5));
      if (openRef(ref, a.closest("tr") ?? a)) { e.preventDefault(); e.stopPropagation(); }
      return;
    }
    const tr = t.closest<HTMLTableRowElement>("tr.row-click");
    if (tr && !t.closest("a, button, input, select, textarea, label, summary")) {
      const ref = tr.id.startsWith("r-") ? tr.id.slice(2) : null;
      if (ref && openRef(ref, tr)) return;
      openRow(tr, ref);
    }
  }, true);
  closeBtn.addEventListener("click", () => show(false));
  openHtml = (t, html, tabs) => { reveal(t, html, null, tabs); return body; };
  closeHtml = () => show(false);
  drawer.addEventListener("click", (e) => { if ((e.target as HTMLElement).closest(".proof-go a")) show(false); });
  addEventListener("keydown", (e) => { if (e.key === "Escape" && drawer.classList.contains("open")) show(false); });
  addEventListener("hashchange", () => show(false));
  return { open, openRef, openKey, close: () => show(false) };
}
