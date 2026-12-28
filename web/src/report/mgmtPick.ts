// 경영관리 보고 근거 고르기(사용자 2026-12-17, 시안 A): 왼쪽 목차와 「고른 근거 요약」.
// 근거 묶음(mgmtDocs Basis)만 읽는다. 숫자는 묶음이 그린 그 값(sum·rows)이라 다시 계산하지 않는다.
import type { Basis, Recon } from "./mgmtDocs";
import { esc } from "./format";
import { cnt, wonT } from "../calc/money";

/** 고른 것: 묶음 id → 전부("all") 또는 고른 줄 열쇠. */
export type Picked = Map<string, "all" | Set<string>>;

/** 묶음의 대표 보고 대조: 묶음 안 대조 숫자가 모두 맞으면 일치, 하나라도 다르면 어긋남, 대조할 숫자가 없으면 null. */
export function basisMatch(b: Basis, rec: Recon[]): "일치" | "어긋남" | null {
  const rs = rec.filter((r) => b.refs.includes(r.ref));
  if (!rs.length) return null;
  return rs.every((r) => r.ok) ? "일치" : "어긋남";
}

const okCell = (v: ReturnType<typeof basisMatch>) => (v == null ? `<span class="sub">대조 숫자 없음</span>` : v === "일치" ? "일치" : "<b>어긋남</b>");

/** 고른 묶음의 요약 칸: 전부면 묶음 요약, 줄만 골랐으면 그 줄들의 줄 수·합계·이름. */
function pickedText(b: Basis, p: "all" | Set<string>): string {
  if (p === "all") return esc(b.sum);
  const rs = b.rows.filter((r) => p.has(r.key));
  const total = rs.reduce((a, r) => a + r.amount, 0);
  return `고른 ${cnt(rs.length)}줄 합계 ${wonT(total)} — ${rs.map((r) => `<span>${esc(r.label)}</span>`).join(", ")}`;
}

/** 고른 것만 인쇄할 때 맨 앞에 붙는 한 장 요약(인쇄용, 설명 글은 넣지 않는다). */
export function pickSummary(bases: Basis[], rec: Recon[], picked: Picked): string {
  const rows = bases.filter((b) => picked.has(b.id)).map((b) =>
    `<tr><td class="c nowrap">${esc(b.no)}</td><td>${esc(b.title)}<span class="sub">${esc(b.item)}</span></td><td>${okCell(basisMatch(b, rec))}</td><td>${pickedText(b, picked.get(b.id)!)}</td></tr>`);
  return `<section class="mg-picksum"><h2>고른 근거 요약</h2><table class="grid"><thead><tr><th>번호</th><th>근거</th><th>대표 보고 대조</th><th>요약(원)</th></tr></thead><tbody>${rows.join("") || `<tr><td class="c" colspan="4">고른 근거 없음</td></tr>`}</tbody></table>` +
    `<p class="remark">※ 대조: 대표 보고에 찍힌 숫자와 아래 근거 합계를 원 단위로 견준 결과.</p></section>`;
}

/** 왼쪽 목차(화면 전용): 항목별로 묶음을 번호 순서대로, 고르기 칸·그 자리로 가는 단추·요약·대조. */
export function tocHtml(bases: Basis[], rec: Recon[], picked: Picked): string {
  const items = new Map<string, Basis[]>();
  for (const b of bases) (items.get(b.item) ?? items.set(b.item, []).get(b.item)!).push(b);
  const li = (b: Basis) => {
    const p = picked.get(b.id), part = p instanceof Set ? p.size : 0, ok = basisMatch(b, rec);
    return `<li class="mg-toc-row${p ? " on" : ""}"><input type="checkbox" class="mg-pick" data-basis="${esc(b.id)}" aria-label="${esc(b.no)} 고르기"${p === "all" ? " checked" : ""}${part ? ` data-part="${part}"` : ""}>` +
      `<button type="button" class="mg-go" data-go="mgb-${esc(b.id)}"><span class="no">${esc(b.no)}</span><span class="t">${esc(b.title)}</span><span class="s">${part ? `고른 ${cnt(part)}줄` : esc(b.sum)}</span></button>` +
      `<span class="mg-ok${ok === "어긋남" ? " bad" : ""}">${ok ?? ""}</span></li>`;
  };
  return `<nav class="mg-toc no-print" aria-label="근거 목차"><div class="mg-toc-h"><b>근거 목차</b><span>고른 것만 인쇄할 수 있습니다</span></div>` +
    `<div class="mg-toc-act"><button type="button" class="btn sm" data-pickall="1">전부 고르기</button><button type="button" class="btn sm" data-pickall="0">고르기 지움</button></div>` +
    [...items].map(([t, bs]) => `<p class="mg-toc-item">${esc(t)}</p><ol>${bs.map(li).join("")}</ol>`).join("") + `</nav>`;
}

// ───────── 화면(경영관리 보고 #mgmt) ─────────

/** 전표 줄 쪽 어림(A4 한 쪽에 전표 표 약 40줄). 「근거 전표 줄까지」 단추 옆에 미리 보인다. */
export const EV_ROWS_PER_PAGE = 40;
export const evPages = (rows: number) => Math.ceil(rows / EV_ROWS_PER_PAGE);

/** 지금 문서에 없는 묶음·줄은 고른 것에서 지운다(기간·종류를 바꾼 뒤). */
export function prunePicked(picked: Picked, bases: Basis[]): void {
  const by = new Map(bases.map((b) => [b.id, b]));
  for (const [id, p] of picked) {
    const b = by.get(id);
    if (!b) { picked.delete(id); continue; }
    if (p instanceof Set) {
      for (const k of p) if (!b.rows.some((r) => r.key === k)) p.delete(k);
      if (!p.size) picked.delete(id);
    }
  }
}

export interface PickDoc { bases: Basis[]; rec: Recon[] }

/** 목차·줄 고르기·인쇄 방식을 문서에 붙인다. 인쇄 방식: 전체(요약 대조표+모든 항목+붙임) / 고른 것만(맨 앞 「고른 근거 요약」+고른 묶음·줄).
 *  화면 전용 글(설명·목차·고르기 칸)은 .no-print 라 어느 쪽이든 종이에 나오지 않는다. ready: 인쇄해도 되는지(작성·수신 이름을 다 읽었는지). */
export function mountPicker(root: HTMLElement, doc: () => PickDoc | null, picked: Picked, ready: () => Promise<boolean>, onPrint: (mode: "all" | "pick") => void): { drawn: () => void } {
  let mode: "all" | "pick" = "all", ev = false;   // ev: 「근거 전표 줄까지」. 다시 그려도 남게 여기 둔다.
  const refresh = () => {
    const d = doc();
    if (!d) return;
    const nav = root.querySelector(".mg-toc");
    if (nav) nav.outerHTML = tocHtml(d.bases, d.rec, picked);
    root.querySelectorAll<HTMLInputElement>(".mg-toc input.mg-pick[data-part]").forEach((x) => (x.indeterminate = true));
    root.querySelectorAll<HTMLInputElement>("input.mg-rowpick").forEach((x) => {
      const p = picked.get(x.dataset.basis!);
      x.checked = p === "all" || (p instanceof Set && p.has(x.dataset.key!));
    });
    const btn = root.querySelector<HTMLButtonElement>("#mgmt-print-pick");
    if (btn) { btn.disabled = !picked.size; btn.querySelector("b")!.textContent = String(picked.size); }
  };
  root.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    const go = t.closest<HTMLElement>("[data-go]");
    if (go) { root.querySelector(`#${CSS.escape(go.dataset.go!)}`)?.scrollIntoView({ block: "start" }); return; }
    const all = t.closest<HTMLElement>("[data-pickall]");
    if (all) {
      const d = doc();
      picked.clear();
      if (d && all.dataset.pickall === "1") for (const b of d.bases) picked.set(b.id, "all");
      refresh();
      return;
    }
    if (t.id === "mgmt-print-pick" && picked.size) void run("pick");
    if (t.id === "mgmt-print") void run("all");
  });
  root.addEventListener("change", (e) => {
    const t = e.target as HTMLInputElement;
    if (t.id === "mgmt-ev") ev = t.checked;
    else if (t.classList.contains("mg-pick")) {
      const id = t.dataset.basis!;
      if (t.checked) picked.set(id, "all"); else picked.delete(id);
      refresh();
    } else if (t.classList.contains("mg-rowpick")) {
      const id = t.dataset.basis!, k = t.dataset.key!, b = doc()?.bases.find((x) => x.id === id);
      if (!b) return;
      const p = picked.get(id);
      const set = p === "all" ? new Set(b.rows.map((r) => r.key)) : p ?? new Set<string>();
      if (t.checked) set.add(k); else set.delete(k);
      if (!set.size) picked.delete(id); else picked.set(id, set.size === b.rows.length ? "all" : set);
      refresh();
    }
  });
  // 줄마다 고르기 칸(화면 전용). 문서를 그릴 때마다(drawn) 다시 붙인다.
  const drawn = () => {
    const evBox = root.querySelector<HTMLInputElement>("#mgmt-ev");
    if (evBox) evBox.checked = ev;
    root.querySelectorAll<HTMLTableRowElement>(".mg-basis tr[data-pick]").forEach((tr) => {
      if (tr.querySelector(".mg-rowpick")) return;
      const key = tr.dataset.pick!, id = tr.closest<HTMLElement>(".mg-basis")!.dataset.basis!;
      const box = document.createElement("input");
      Object.assign(box, { type: "checkbox", className: "mg-rowpick no-print" });
      box.dataset.basis = id; box.dataset.key = key;
      box.setAttribute("aria-label", "이 줄만 고르기");
      tr.cells[0]?.prepend(box);
    });
    refresh();
  };
  // 인쇄: 전체는 건별 일정을 펼치고, 고른 것만은 고른 묶음·줄과 그 안 건별 일정·근거 전표를 펼친다. 「근거 전표 줄까지」면 전표 목록도 펼친다.
  let undo: (() => void)[] = [];
  const restore = () => { undo.forEach((f) => f()); undo = []; };
  addEventListener("beforeprint", () => {
    restore(); // 미리보기에서 beforeprint 가 또 와도 한 번만 꾸민다
    const d = doc(), paperEl = root.querySelector<HTMLElement>(".report-doc");
    if (!d || !paperEl) return;
    const open = (sel: string, scope: ParentNode = paperEl) => scope.querySelectorAll<HTMLDetailsElement>(`${sel}:not([open])`).forEach((x) => { x.open = true; undo.push(() => (x.open = false)); });
    if (mode === "pick") {
      paperEl.dataset.print = "pick";
      undo.push(() => delete paperEl.dataset.print);
      const sum = document.createElement("div");
      sum.className = "mg-picksum-wrap";
      sum.innerHTML = pickSummary(d.bases, d.rec, picked);
      const info = paperEl.querySelector(".kdoc-info") ?? paperEl.querySelector(".kdoc-head");
      if (info) info.after(sum); else paperEl.prepend(sum);
      undo.push(() => sum.remove());
      for (const [id, p] of picked) {
        const sec = paperEl.querySelector<HTMLElement>(`section.mg-basis[data-basis="${CSS.escape(id)}"]`);
        if (!sec) continue;
        sec.classList.add("mg-on");
        undo.push(() => sec.classList.remove("mg-on", "mg-rows"));
        if (p instanceof Set) {
          sec.classList.add("mg-rows");
          sec.querySelectorAll<HTMLElement>("tr[data-pick]").forEach((tr) => { if (p.has(tr.dataset.pick!)) { tr.classList.add("mg-rowon"); undo.push(() => tr.classList.remove("mg-rowon")); } });
        }
        open("details.mg-fold", sec);
        open("details.mg-ev", sec);
      }
    } else {
      open("details.mg-fold");
      if (ev) open("details.mg-ev");
    }
  });
  const reset = () => { restore(); mode = "all"; };
  addEventListener("afterprint", reset);
  // afterprint 가 오지 않는 브라우저도 있다(closing/printsheet.ts 와 같음): 인쇄 창이 닫힌 뒤(print 는 닫힐 때까지 멈춤) 한 번 더 되돌린다.
  // 안 그러면 「고른 것 인쇄」 뒤 Ctrl+P 가 고른 것만 찍는다.
  async function run(md: "pick" | "all") { if (!(await ready())) return; mode = md; onPrint(md); print(); setTimeout(reset, 0); }
  return { drawn };
}
