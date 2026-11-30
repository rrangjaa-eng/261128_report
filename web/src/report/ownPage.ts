// 「본인 확인표」 칸(#own, #own/<항목>): 모은 자료로 계산한 ReportModel 을 PR 9 의 renderOwn 으로 그린다.
// 숫자 옆 [전표 n줄]을 누르면 근거 분개장 줄이 펼쳐지고, #own/<항목> 으로 오면 그 줄로 내려가 강조한다.
import type { Backend, Captures } from "../localstore";
import type { ViewState } from "./docs";
import { renderOwn } from "./views";
import { buildOwn, type OwnData } from "./fromCalc";
import { esc, won } from "./format";

const MIN_CASH = "minCash";

// app.ts(시안용, 가짜 자료를 불러옴)와 같은 동작. 실제 사이트가 가짜 자료 모듈을 싣지 않게 따로 둔다.
function toggleEvidence(root: ParentNode, r: string, open?: boolean) {
  const row = root.querySelector<HTMLElement>(`#ev-${CSS.escape(r)}`);
  if (!row) return;
  const show = open ?? row.hidden;
  row.hidden = !show;
  root.querySelector<HTMLElement>(`.ev-btn[data-ev="${CSS.escape(r)}"]`)?.setAttribute("aria-expanded", String(show));
}
function focusRef(root: ParentNode, r: string) {
  root.querySelectorAll(".is-target").forEach((e) => e.classList.remove("is-target"));
  const el = root.querySelector<HTMLElement>(`#r-${CSS.escape(r)}`);
  if (!el) return;
  el.classList.add("is-target");
  toggleEvidence(root, r, true);
  el.scrollIntoView?.({ block: "center" });
}

export function mountOwn(el: HTMLElement, backend: Backend, today: () => string) {
  let data: OwnData | null = null;
  let all: Captures = {};
  let minCash: number | null = null;
  let loaded = false;
  const st: ViewState = { added: new Set() };

  const refOf = () => { const [t, ...r] = location.hash.slice(1).split("/"); return t === "own" ? decodeURIComponent(r.join("/")) : null; };

  function draw(keepScroll = false) {
    if (!data) {
      el.innerHTML = `<section class="block"><h2>본인 확인표</h2><p class="meta">분개장을 모으면 계산합니다.</p></section>`;
      return;
    }
    const y = scrollY;
    el.innerHTML = renderOwn(data.model, st);
    // 빠진 것은 기준일 바로 아래, 최소 보유현금은 그 숫자를 쓰는 「가장 적은 날」 줄 바로 아래.
    if (data.missing.length) el.querySelector(".paper-meta")?.insertAdjacentHTML("afterend",
      `<div class="own-missing" role="note"><b>계산에 빠진 것</b><ul>${data.missing.map((t) => `<li>${esc(t)}</li>`).join("")}</ul></div>`);
    el.querySelector("#r-fw-low")?.insertAdjacentHTML("afterend",
      `<form class="own-set no-print" id="own-set"><label for="own-min">최소 보유현금</label><input id="own-min" name="minCash" inputmode="numeric" autocomplete="off" value="${minCash === null ? "" : won(minCash)}" placeholder="정하지 않음"><span>원</span><button type="submit" class="tool-btn">저장</button></form>`);
    const r = refOf();
    if (keepScroll) scrollTo(0, y);
    else if (r) focusRef(el, r);
  }

  function rebuild() {
    try { data = buildOwn(all, today(), { minCash }); }
    catch (e) { data = null; el.innerHTML = `<section class="block"><h2>본인 확인표</h2><p class="meta">계산하다 멈췄습니다: ${esc(String((e as Error).message ?? e))}</p></section>`; return; }
    draw();
  }

  el.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>(".ev-btn");
    if (b) toggleEvidence(el, b.dataset.ev!);
  });
  el.addEventListener("change", (e) => {
    const t = e.target as HTMLInputElement;
    const pay = t.dataset.pay, req = t.dataset.req;
    if (pay && data) { const p = data.model.payouts.find((x) => x.id === pay); if (p) p.checked = t.checked; }
    else if (req) { if (t.checked) st.added.add(req); else st.added.delete(req); }
    else return;
    draw(true);
  });
  el.addEventListener("submit", async (e) => {
    const f = (e.target as HTMLElement).closest("form");
    if (f?.id !== "own-set") return;
    e.preventDefault();
    const raw = String(new FormData(f).get("minCash") ?? "").replace(/[^\d]/g, "");
    minCash = raw ? Number(raw) : null;
    await backend.set(MIN_CASH, minCash).catch(() => {});
    rebuild();
  });
  addEventListener("hashchange", () => { const r = refOf(); if (r && data) focusRef(el, r); });

  return {
    /** 대표 보고가 같은 숫자·같은 체크(금요일 출금)를 쓰게 지금 상태를 넘긴다. */
    state: () => ({ data, st, captures: all, minCash }),
    async show(captures: Captures) {
      all = captures;
      if (!loaded) { const v = await backend.get(MIN_CASH).catch(() => null); minCash = typeof v === "number" ? v : null; loaded = true; }
      rebuild();
    },
  };
}
