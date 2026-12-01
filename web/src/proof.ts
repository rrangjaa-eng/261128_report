// 숫자 근거 서랍(사이트 틀 2, 사용자 승인 시안 2026-12-01): 자금 현황·손익·프로젝트에서 [전표 n줄]·[세목 n]을 누르면
// 표 안에서 펼치는 대신 오른쪽 서랍에 그 줄의 값·계산 방법·근거 분개장 줄을 보인다. 지금 보던 표를 떠나지 않는다.
// 값은 화면에 그린 것을 그대로 옮긴다(여기서 다시 계산하지 않음).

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

export function mountProof(drawer: HTMLElement, scopes: HTMLElement[]) {
  const title = drawer.querySelector<HTMLElement>(".drawer-h h2")!, body = drawer.querySelector<HTMLElement>(".drawer-b")!;
  const show = (on: boolean) => { drawer.classList.toggle("open", on); drawer.setAttribute("aria-hidden", String(!on)); if (!on) body.innerHTML = ""; };
  function open(ref: string, root: HTMLElement) {
    const row = root.querySelector<HTMLTableRowElement>(`#r-${CSS.escape(ref)}`), ev = root.querySelector<HTMLElement>(`#ev-${CSS.escape(ref)}`);
    if (!row || !ev) return false;
    const pairs = row.tagName === "TR" ? rowPairs(row) : [];
    const name = pairs.slice(0, 2).map((p) => p.html.replace(/<span class="sub">.*?<\/span>/g, "").replace(/<[^>]+>/g, "").trim()).filter(Boolean).join(" ");
    const sec = row.closest("section, .opart, .own-sec");
    const how = sec?.querySelector<HTMLElement>("details.how p, .how p")?.textContent?.trim();
    const h = sec?.querySelector("h2, h3")?.textContent?.trim();
    title.textContent = name || h || "근거";
    const evTable = ev.querySelector("table.ev")?.outerHTML ?? ev.innerHTML;
    const rows = ev.querySelectorAll("table.ev > tbody > tr").length;
    body.innerHTML = `${how ? `<p class="proof-how">${esc(how)}</p>` : ""}
<dl class="proof-dl">${pairs.map((p) => `<dt>${esc(p.head)}</dt><dd>${p.html}</dd>`).join("")}</dl>
<h3 class="proof-h">근거 ${rows}줄 <small>${h ? `${esc(h)} · ` : ""}위하고 분개장 그대로</small></h3>
<div class="proof-ev">${evTable}</div>`;
    root.querySelectorAll(".is-target").forEach((e) => e.classList.remove("is-target"));
    row.classList.add("is-target");
    show(true);
    drawer.querySelector<HTMLElement>(".drawer-h button")?.focus();
    return true;
  }
  for (const sc of scopes) sc.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>(".ev-btn[data-ev]");
    if (!b || !sc.contains(b)) return;
    if (open(b.dataset.ev!, sc)) { e.preventDefault(); e.stopPropagation(); }
  }, true);
  drawer.querySelector(".drawer-h button")!.addEventListener("click", () => show(false));
  addEventListener("keydown", (e) => { if (e.key === "Escape" && drawer.classList.contains("open")) show(false); });
  addEventListener("hashchange", () => show(false));
  return { open, close: () => show(false) };
}
