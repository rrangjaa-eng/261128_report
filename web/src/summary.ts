// 첫 화면 「회사 현황 › 요약」(사용자 선택 2026-12-02 「3 요약 + 2 찾기 같이」).
// 이 시스템의 세 목적을 한 화면에: 프로젝트별 장부·인트라넷 차이와 까닭 / 대표 보고 상태 / 법인세 예상. 이번 주 자금과 할 일 건수는 한 줄씩.
// 숫자는 각 화면이 쓰는 모델 그대로(새 계산 없음). 큰 숫자 카드 대신 괘선 표.
// 링크는 메뉴만 적지 않고 그 숫자가 있는 탭까지 적는다. 메뉴만 적으면 지난번 본 탭이 열린다(shell.ts restoreHash, 2026-12-17).
import type { ProfitGapModel } from "./report/model";
import type { ReportRow } from "./report/reportPage";

export interface SummaryIn {
  gap: ProfitGapModel | null | undefined;
  reports: ReportRow[];
  tax: { nowPretax: number; yearPretax: number; nowPay: number | null; yearPay: number | null; lawNeeds: number } | null;
  week: { from: string; to: string; in: number; out: number; end: number; opening: number; expIn: number; expOut: number } | null;
  /** 승인 전 지급 요청(4주 예상 출금에 든 것) */
  req: { n: number; amount: number };
  todo: number;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const won = (n: number) => (Math.round(n) || 0).toLocaleString("ko-KR").replace(/^-/, "−");
const sg = (n: number) => (n > 0 ? "+" : "") + won(n);
const md = (d: string) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
const head = (title: string, sub: string, href: string, link: string) => `<div class="sum-h"><h2>${esc(title)}${sub ? ` <small>${esc(sub)}</small>` : ""}</h2><a href="${esc(href)}">${esc(link)}</a></div>`;

/** 차이 큰 순. 가장 큰 까닭 = 그 프로젝트의 까닭 가운데 금액이 가장 큰 것. */
export function gapRows(gap: ProfitGapModel | null | undefined) {
  return [...(gap?.rows ?? [])].filter((r) => r.diff !== 0).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff) || (a.code < b.code ? -1 : 1))
    .map((r) => ({ id: r.id, code: r.code, name: r.name, iProfit: r.iProfit, bProfit: r.bProfit, diff: r.diff, why: [...r.parts].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))[0]?.name ?? "" }));
}

export function renderSummary(x: SummaryIn): string {
  const all = x.gap?.rows ?? [], rows = gapRows(x.gap);
  const ip = all.reduce((s, r) => s + r.iProfit, 0), bp = all.reduce((s, r) => s + r.bProfit, 0);
  const causes = [...(x.gap?.summary ?? [])].filter((c) => c.n > 0 && !c.key.startsWith("out_")).sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount)).slice(0, 2);
  const gapHtml = !x.gap ? `<p class="meta">분개장과 인트라넷 프로젝트 목록을 수집하면 나옵니다.</p>`
    : `<div class="tw"><table class="today-tbl sum-gap"><thead><tr><th>번호</th><th>프로젝트</th><th class="n c-wide">인트라넷 이익</th><th class="n c-wide">장부 이익</th><th class="n">차이</th><th class="c-wide">가장 큰 사유</th></tr></thead><tbody>${
      rows.map((r) => `<tr><td>${esc(r.code)}</td><td class="sum-name"><a href="#own/gap-${esc(encodeURIComponent(r.id))}">${esc(r.name)}</a></td><td class="n c-wide">${won(r.iProfit)}</td><td class="n c-wide">${won(r.bProfit)}</td><td class="n"><b>${sg(r.diff)}</b></td><td class="sum-mut c-wide">${esc(r.why)}</td></tr>`).join("")
      || `<tr><td colspan="6" class="meta">장부와 인트라넷 이익이 다른 프로젝트가 없습니다.</td></tr>`}</tbody></table></div>
<div class="sum-foot"><div class="sum-line"><span>인트라넷 이익 <b>${won(ip)}</b></span><span>장부 이익 <b>${won(bp)}</b></span><span>차이 <b>${sg(bp - ip)}</b></span><span class="sum-unit">단위: 원 · 차이 큰 순</span></div>
${causes.length ? `<div class="sum-line sum-why"><span>사유</span>${causes.map((c) => `<span>${esc(c.name)} <b>${sg(c.amount)}</b> · ${c.n}개</span>`).join("")}</div>` : ""}</div>`;
  const reps = x.reports.filter((r) => r.open.startsWith("#report/"));
  const repHtml = reps.length ? `<table class="sum-kv"><tbody>${reps.map((r) => `<tr><td><b>${esc(r.kind.replace(/^대표 | 보고$/g, ""))}</b> <span class="sum-mut">${esc(r.period)}</span></td><td><span class="rl-st is-${r.tone}">${esc(r.status)}</span> <a class="btn sm" href="${esc(r.open)}">열기</a></td></tr>`).join("")}</tbody></table>`
    : `<p class="meta">분개장을 수집하면 만듭니다.</p>`;
  const t = x.tax;
  const pay = (n: number | null) => (n == null ? "모름" : won(n));
  const taxHtml = t ? `<table class="sum-kv"><tbody><tr><td>세금 계산용 세전이익 <span class="sum-mut">결산 조정 포함 · 지금까지 / 연말 추정</span></td><td>${won(t.nowPretax)} / ${won(t.yearPretax)}</td></tr>
<tr><td>추가 납부 <span class="sum-mut">지금까지</span></td><td><b>${pay(t.nowPay)}</b></td></tr><tr><td>추가 납부 <span class="sum-mut">연말 추정</span></td><td><b>${pay(t.yearPay)}</b></td></tr>
${t.lawNeeds ? `<tr><td>세법 기준 확인 필요</td><td><a class="sum-bad" href="#closing/law">${t.lawNeeds}개</a></td></tr>` : ""}</tbody></table>` : `<p class="meta">분개장·시산표를 수집하면 나옵니다.</p>`;
  const w = x.week;
  const cashHtml = `<table class="sum-kv"><tbody>${w ? `<tr><td>입금 / 출금 <span class="sum-mut">확정${w.expIn || w.expOut ? ` · 예상 +${won(w.expIn)} / −${won(w.expOut)}` : ""}</span></td><td>${won(w.in)} / ${won(w.out)}</td></tr><tr><td>주말 잔액 <span class="sum-mut">확정 · 지금 ${won(w.opening)}</span></td><td><b>${won(w.end)}</b></td></tr>` : `<tr><td colspan="2" class="meta">자금계획을 수집하면 나옵니다.</td></tr>`}
<tr><td>승인 전 지급 요청 <span class="sum-mut">4주 안</span></td><td>${x.req.n ? `${x.req.n}건 · ${won(x.req.amount)}` : "없음"}</td></tr>
<tr><td>할 일 <span class="sum-mut">미처리</span></td><td><a href="#today/todo">${x.todo}건</a></td></tr></tbody></table>`;
  return `<div class="sum-grid" data-fit-root><section class="sum-main">${head("프로젝트별 장부·인트라넷 차이", x.gap ? `${all.length}개 중 ${rows.length}개 다름` : "", rows.length ? "#own/gap-rows" : "#results/proj", "전부 보기")}${gapHtml}</section>
<div class="sum-side"><section>${head("대표 보고", "", "#reports/list", "보고서 목록")}${repHtml}</section>
<section>${head("법인세 예상", "", "#closing/tax", "계산 근거")}${taxHtml}</section>
<section>${head("이번 주 자금", w ? `${md(w.from)} ~ ${md(w.to)}` : "", "#money/cash", "자금 현황")}${cashHtml}</section></div></div>`;
}

/** 요약을 그리고, 차이 표는 화면 높이에 들어가는 줄 수만큼 쪽으로 나눈다(페이지 스크롤 없음). */
export function mountSummary(el: HTMLElement) {
  let page = 0;
  function fit() {
    const tb = el.querySelector<HTMLTableSectionElement>(".sum-gap tbody");
    if (!tb) return;
    el.querySelector(".ft-pager")?.remove();
    const rows = Array.from(tb.rows);
    rows.forEach((r) => { r.style.display = ""; });
    const first = rows[0];
    if (!first || rows.length < 2 || !el.offsetParent) return;
    const narrow = typeof matchMedia === "function" && matchMedia("(max-width: 860px)").matches;
    const rowH = first.getBoundingClientRect().height || 36;
    const foot = el.querySelector<HTMLElement>(".sum-foot")?.getBoundingClientRect().height ?? 0;   // 표 아래 합계·까닭 줄
    const room = innerHeight - first.getBoundingClientRect().top - 64 - foot;   // 아래 쪽 넘기기 줄과 여백
    const per = narrow ? 6 : Math.max(3, Math.floor(room / rowH));
    if (rows.length <= per) return;
    const pages = Math.ceil(rows.length / per);
    page = Math.min(page, pages - 1);
    const nav = document.createElement("nav");
    nav.className = "ft-pager no-print"; nav.setAttribute("aria-label", "페이지");
    nav.innerHTML = `<button type="button" class="tool-btn" data-sp="-1">‹ 이전</button><span class="ft-pn"></span><button type="button" class="tool-btn" data-sp="1">다음 ›</button>`;
    const draw = () => {
      rows.forEach((r, i) => { r.style.display = Math.floor(i / per) === page ? "" : "none"; });
      nav.querySelector(".ft-pn")!.textContent = `${page + 1} / ${pages}페이지 · ${rows.length.toLocaleString("ko-KR")}개`;
      nav.querySelectorAll<HTMLButtonElement>("[data-sp]").forEach((b) => { b.disabled = b.dataset.sp === "-1" ? page === 0 : page >= pages - 1; });
    };
    nav.addEventListener("click", (e) => { const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-sp]"); if (!b) return; page = Math.min(pages - 1, Math.max(0, page + Number(b.dataset.sp))); draw(); });
    tb.closest(".tw")!.after(nav);   // 쪽 넘기기는 표 바로 아래, 합계·까닭 줄은 그 아래
    draw();
  }
  let last = "";
  addEventListener("resize", fit);
  return {
    show(x: SummaryIn) { const html = renderSummary(x); if (html !== last) { last = html; el.innerHTML = html; } fit(); },
    /** 화면이 보이게 된 뒤 줄 수를 다시 맞춘다 */
    fit,
  };
}
