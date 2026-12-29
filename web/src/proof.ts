// 숫자 근거 서랍(사이트 틀 2, 사용자 승인 시안 2026-12-01): 자금 현황·손익·프로젝트에서 [전표 n줄]·[세목 n]을 누르면
// 표 안에서 펼치는 대신 오른쪽 서랍에 그 줄의 값·계산 방법·근거 분개장 줄을 보인다. 지금 보던 표를 떠나지 않는다.
// 값은 화면에 그린 것을 그대로 옮긴다(여기서 다시 계산하지 않음).
import { escapeText as esc } from "./escape";
import { moreTable, secTabs, type SecDef } from "./secTabs";
import { cnt } from "./calc/money";
import { isRowOff, unpagedHtml } from "./pager";


/** 그 줄의 머리칸 이름 ↔ 값(빈 칸·단추 칸은 뺌). */
export function rowPairs(row: HTMLTableRowElement): { head: string; html: string }[] {
  const table = row.closest("table");
  const heads = Array.from(table?.querySelectorAll<HTMLElement>(":scope > thead th") ?? []).map((th) => th.textContent?.replace(/[▲▼↕]/g, "").trim() ?? "");
  const out: { head: string; html: string }[] = [];
  Array.from(row.cells).forEach((td, i) => {
    if (td.querySelector(".ev-btn, button") && !td.textContent?.replace(/전표 \d+줄|세목 \d+/g, "").trim()) return;
    const head = td.dataset.l ?? heads[i] ?? "";
    // 펼치는 표의 이름 칸(sheet.ts caret·sub)은 단추를 벗기고 작은 글자를 서랍의 둘째 줄(.sub)로 옮긴다: 서랍 안에서 눌러도 아무 일이 없는 단추가 되고, 제목에 번호가 붙어 나오므로.
    const cell = td.cloneNode(true) as HTMLElement;
    cell.querySelectorAll("button.cs-b").forEach((b) => b.replaceWith(...Array.from(b.childNodes)));
    cell.querySelectorAll("small").forEach((x) => { const s = document.createElement("span"); s.className = "sub"; s.append(...Array.from(x.childNodes)); x.replaceWith(s); });
    cell.querySelectorAll<HTMLDetailsElement>("details.how").forEach((d) => { d.open = true; });
    const html = cell.innerHTML.trim();
    if (!html || !td.textContent?.trim()) return;
    out.push({ head, html });
  });
  return out;
}

/** 표 한 줄 서랍의 본문(근거 전표 앞까지). how = 계산 방법 표(calc/how.ts howTable 로 그린 HTML). 프로젝트 줄(foldHow)은 숫자 → 차이 까닭 → 계산 방법(접기) 순서(2026-12-04 제안서 4번: 계산식 문단이 맨 위를 차지하고 까닭은 없었음). */
export function rowBody(o: { pairs: { head: string; html: string }[]; how?: string | undefined; why?: string; whyHref?: string; foldHow?: boolean }): string {
  const dl = `<dl class="proof-dl">${o.pairs.map((p) => `<dt>${esc(p.head)}</dt><dd>${p.html}</dd>`).join("")}</dl>`;
  if (!o.foldHow) return `${o.how ? `<div class="proof-how">${o.how}</div>` : ""}\n${dl}`;
  const why = o.why ? `<h3 class="proof-why">차이 사유 <small>추정 원인 · 금액 큰 순</small></h3>${o.why}${o.whyHref ? `<p class="proof-go"><a class="btn sm" href="${esc(o.whyHref)}">차이 사유 화면에서 이 프로젝트 보기</a></p>` : ""}` : "";
  return `${dl}${why}${o.how ? `<details class="proof-howd"><summary>계산 방법</summary><div class="proof-how">${o.how}</div></details>` : ""}`;
}

/** 서랍에 넣을 계산 방법 표. 줄 안에 제 것이 있으면 그 칸의 값으로 이미 보이므로 넣지 않고, 다음은 표를 감싼 부분([data-how])의 것, 다음은 그 칸 전체의 것(다른 줄에 딸린 것은 이 줄 것이 아니다). */
export function howOf(row: HTMLTableRowElement, sec: Element | null): string | undefined {
  if (row.querySelector("details.how")) return undefined;
  const src = row.closest("[data-how]")?.querySelector<HTMLTemplateElement>(":scope > template.how-src");
  if (src) return src.innerHTML;
  return Array.from(sec?.querySelectorAll("details.how > table.how-t") ?? []).find((t) => !t.closest("details.how")!.closest("tr"))?.outerHTML;
}

/** 프로젝트 줄(proj-·gap-)이면 그 프로젝트의 차이 까닭 줄(#r-gap-…)을 찾는다. 링크가 번호로 오기도 해 번호(data-code)로도 찾는다. */
function gapRowOf(ref: string, row: HTMLTableRowElement): HTMLTableRowElement | null {
  if (ref.startsWith("gap-")) return row;
  const code = ref.slice(5);
  return document.querySelector<HTMLTableRowElement>(`tr#r-gap-${CSS.escape(code)}, tr[id^="r-gap-"][data-code="${CSS.escape(code)}"]`);
}

/** 서랍으로 열지 않고 그 화면으로 가는 항목. */
// 값을 넣는 곳(최소 보유현금·예정 출금 직접 입력·차입금 만기일·가정해 보기·팀 목표)은 서랍에 옮기면 넣는 칸이 빠진다. 목록 전체와 함께 그 화면으로 간다. 점검 한 줄(chk-)은 서랍에 연다(사용자 2026-12-02 「오른쪽으로 창이 뜨는 거 맞아?」).
export const NAV_ONLY = /^(o-check|mincash|manual|loans|o-whatif|team-goal|o-advice)$/;

/** 서랍의 앞·다음으로 넘기는 줄: 눌러 서랍을 여는 줄과, 링크로 서랍에 여는 프로젝트 줄. */
const STEP_ROW = ":is(tr.row-click, tr[data-ft-row][data-x])";

let openHtml: ((title: string, html: string, tabs?: SecDef[]) => HTMLElement) | null = null;
let closeHtml: (() => void) | null = null;
/** 점검 건 [보기](2026-12-08 「근거를 누르면 화면에서」): 같은 오른쪽 서랍에 만든 HTML 을 탭으로 연다. 서랍 본문을 돌려준다(단추 달기). */
export function openProofHtml(title: string, html: string, tabs?: SecDef[]): HTMLElement | null { return openHtml ? openHtml(title, html, tabs) : null; }
export function closeProof(): void { closeHtml?.(); }

/** checkOf = 점검 줄(chk-…)의 서랍 내용(report/checkSheet.ts checkProof). 건별 표는 펼 때 만들어져 화면에서 옮겨 올 수 없다. */
export function mountProof(drawer: HTMLElement, scopes: HTMLElement[], checkOf: (ref: string) => { title: string; html: string } | null = () => null, readyRef: (ref: string) => void = () => {}) {
  const title = drawer.querySelector<HTMLElement>(".drawer-h h2")!, body = drawer.querySelector<HTMLElement>(".drawer-b")!;
  const show = (on: boolean) => { drawer.classList.toggle("open", on); drawer.setAttribute("aria-hidden", String(!on)); if (!on) { body.innerHTML = ""; document.querySelectorAll(".is-proof").forEach((e) => e.classList.remove("is-proof")); } };
  const goLink = (hash?: string | null) => hash ? `<p class="proof-go"><a class="btn sm" href="${esc(hash)}">화면에서 보기</a></p>` : "";
  // 연 곳: 닫으면 초점을 그리로 돌린다(그사이 다시 그렸으면 같은 줄의 단추로). 안 그러면 문서 맨 처음부터 다시 눌러 와야 한다.
  let opener: HTMLElement | null = null, openerAt = "";
  function close() {
    const inside = drawer.contains(document.activeElement);
    show(false);
    if (inside) (opener?.isConnected ? opener : openerAt ? document.getElementById(openerAt)?.querySelector<HTMLElement>("button, a[href]") : null)?.focus({ preventScroll: true });
  }
  function reveal(t: string, html: string, mark?: Element | null, tabs?: SecDef[]) {
    // 서랍을 연 채 화면의 다른 줄을 눌렀으면 그 줄이 연 곳이다. 서랍 안에서 넘기거나 누른 것은 처음 연 곳 그대로.
    const on = document.activeElement;
    if (!drawer.classList.contains("open") || (!stepping && !drawer.contains(on))) {
      opener = on instanceof HTMLElement && on !== document.body ? on : mark?.querySelector<HTMLElement>("button, a[href]") ?? null;
      openerAt = opener?.closest("[id]")?.id ?? "";
    }
    title.textContent = t;
    // 화면 표에서 옮겨 온 HTML의 화면 전용 표시(접은 묶음·더 보기)는 뺀다(pager.ts unpagedHtml 한 곳).
    body.innerHTML = unpagedHtml(html);
    // 값과 근거 전표를 작은 탭으로(사용자 2026-12-02 「스크롤 계속 내리게 하지 마」).
    secTabs(body, "proof", tabs ?? [{ title: "요약", start: "*" }, { title: "근거 전표", start: "h3.proof-h" }], false);
    body.querySelectorAll<HTMLTableElement>(".proof-ev > table").forEach((t) => moreTable(t));
    document.querySelectorAll(".is-proof").forEach((e) => e.classList.remove("is-proof"));
    mark?.classList.add("is-proof");
    show(true);
    cur = mark instanceof HTMLTableRowElement && mark.matches(STEP_ROW) ? mark : null;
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
  const peers = (row: HTMLTableRowElement) => Array.from(row.parentElement?.querySelectorAll<HTMLTableRowElement>(`:scope > ${STEP_ROW}`) ?? []).filter((r) => !isRowOff(r) && !r.hidden && r.offsetParent !== null);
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
    const name = pairs.slice(0, 2).map((p) => p.html.replace(/<span class="sub">.*?<\/span>|<details[\s\S]*?<\/details>/g, "").replace(/<[^>]+>/g, "").trim()).filter(Boolean).join(" ");
    const sec = row.closest("section, .opart, .own-sec");
    const how = howOf(row, sec);
    const h = sec?.querySelector("h2:not(.vh), h3:not(.vh)")?.textContent?.trim() ?? sec?.querySelector("h2, h3")?.textContent?.trim();
    const ev = ref ? document.getElementById(`ev-${ref}`) : null;
    const evTable = ev?.querySelector("table.ev")?.outerHTML ?? "";
    const n = ev?.querySelectorAll("table.ev > tbody > tr").length ?? 0;
    const proj = !!ref && /^(proj|gap)-/.test(ref);
    const gr = proj ? gapRowOf(ref, row) : null;
    // 건별 추정 원인(사용자 2026-12-08)을 먼저, 그 아래 인트라넷 이익 → 장부 이익 다리표.
    const why = gr?.nextElementSibling?.querySelector(".gap-why")?.innerHTML;
    const body = rowBody({ pairs, how, foldHow: proj, why, whyHref: gr && gr !== row ? `#own/${gr.id.slice(2)}` : undefined });
    return reveal(name || h || "근거", `${body}
${evTable ? `<h3 class="proof-h">근거 ${cnt(n)}행 <small>${h ? `${esc(h)} · ` : ""}위하고 분개장 그대로</small></h3><div class="proof-ev">${evTable}</div>` : ""}${ref ? goLink(`#own/${ref}`) : ""}`, row);
  }
  function prepareClone(box: HTMLElement) {
    box.querySelectorAll("[id]").forEach((x) => x.removeAttribute("id"));
    box.querySelectorAll("details").forEach((d) => { d.open = true; });
  }
  /** #own/<항목>: 서랍에 열 수 있으면 연다(못 열면 false — 그 화면으로 간다). */
  function openRef(ref: string, mark?: Element | null) {
    if (NAV_ONLY.test(ref)) return false;
    if (openKey(ref, mark)) return true;
    const chk = checkOf(ref);
    if (!chk) { readyRef(ref); if (openKey(ref, mark)) return true; }   // 안 보는 화면의 줄과 목록은 아직 안 그렸을 수 있다(ownPage.ts)
    const el = document.getElementById(`r-${ref}`);
    if (chk) return reveal(chk.title, `${chk.html}${goLink(`#own/${ref}`)}`, el);
    if (!el) return false;
    if (el.tagName === "TR") return openRow(el as HTMLTableRowElement, ref);
    // 제목(h3)이면 다음 제목까지, 그 밖은 그 덩어리를 복사해 보인다. 값을 넣는 칸이 있으면 그 화면으로 간다.
    const parts: Element[] = [];
    if (/^H[23]$/.test(el.tagName)) for (let x = el.nextElementSibling; x && !/^H[23]$/.test(x.tagName) && parts.length < 6; x = x.nextElementSibling) parts.push(x);
    else parts.push(el);
    const box = document.createElement("div");
    for (const x of parts) box.append(x.cloneNode(true));
    if (box.querySelector("input, select, textarea, form")) return false;
    prepareClone(box);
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
    if (t.closest(".report-doc.editing [data-edit]")) return;   // 보고서를 고치는 중에는 금액·이름을 눌러도 근거가 아니라 고치는 창(reportPage.ts)
    const pf = t.closest<HTMLElement>("[data-proof]");
    if (pf && !t.closest("input, select, textarea, label, .ev-btn") && openKey(pf.dataset.proof!, pf)) { e.preventDefault(); return; }
    const a = t.closest<HTMLAnchorElement>('a[href^="#own/"]');
    if (a && !a.closest(".find, .backbar, .topbar")) {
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
  closeBtn.addEventListener("click", close);
  openHtml = (t, html, tabs) => { reveal(t, html, null, tabs); return body; };
  closeHtml = close;
  drawer.addEventListener("click", (e) => { if ((e.target as HTMLElement).closest(".proof-go a")) show(false); });
  addEventListener("keydown", (e) => { if (e.key === "Escape" && drawer.classList.contains("open")) close(); });
  addEventListener("hashchange", () => show(false));
  return { open, openRef, openKey, close: () => show(false) };
}
