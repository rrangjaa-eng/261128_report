// 첫 화면 「현황」 한 화면(사용자 카드 2026-12-17 「한 화면으로 합치기」, 예전 요약·할 일 두 탭):
// 위 3단계(자료 수집 → 확인할 것 → 주간 보고, renderSteps) · 왼쪽 「확인할 것」 한 목록(today.ts, 프로젝트별 장부·인트라넷 차이가 첫 묶음)
// · 오른쪽 대표 보고 상태 / 법인세 예상 / 이번 주 자금(renderSummary).
// 숫자는 각 화면이 쓰는 모델 그대로(새 계산 없음). 큰 숫자 카드 대신 괘선 표.
// 링크는 메뉴만 적지 않고 그 숫자가 있는 탭까지 적는다. 메뉴만 적으면 지난번 본 탭이 열린다(shell.ts restoreHash, 2026-12-17).
import type { ProfitGapModel } from "./report/model";
import type { ReportRow } from "./report/reportPage";
import { eok } from "./calc/money";

export interface SummaryIn {
  gap: ProfitGapModel | null | undefined;
  reports: ReportRow[];
  tax: { nowPretax: number; yearPretax: number; nowPay: number | null; yearPay: number | null; lawNeeds: number } | null;
  week: { from: string; to: string; in: number; out: number; end: number; opening: number; expIn: number; expOut: number } | null;
  /** 승인 전 지급 요청(4주 예상 출금에 든 것) */
  req: { n: number; amount: number };
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
// 요약 금액은 억·만 꼴 하나(calc/money eok, 3-나 2026-12-17). 한 칸에 값 하나.
const won = (n: number) => eok(n);
const sg = (n: number) => (n > 0 ? "+" : "") + won(n);
const md = (d: string) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
const head = (title: string, sub: string, href: string, link: string) => `<div class="sum-h"><h2>${esc(title)}${sub ? ` <small>${esc(sub)}</small>` : ""}</h2><a href="${esc(href)}">${esc(link)}</a></div>`;

/** 차이 큰 순. 가장 큰 까닭 = 그 프로젝트의 까닭 가운데 금액이 가장 큰 것. */
export function gapRows(gap: ProfitGapModel | null | undefined) {
  return [...(gap?.rows ?? [])].filter((r) => r.diff !== 0).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff) || (a.code < b.code ? -1 : 1))
    .map((r) => ({ id: r.id, code: r.code, name: r.name, iProfit: r.iProfit, bProfit: r.bProfit, diff: r.diff, why: [...r.parts].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))[0]?.name ?? "" }));
}

/** 프로젝트 차이 묶음 머리 설명: 견준 프로젝트 전체 합계와 금액 큰 사유 두 개(예전 요약 표 아래 줄). invoicedOnly = 계산서 미발행 묶음에만 둔 프로젝트 수. */
export function gapNote(gap: ProfitGapModel | null | undefined, invoicedOnly = 0): string {
  if (!gap) return "분개장과 인트라넷 프로젝트 목록을 수집하면 나옵니다.";
  const all = gap.rows ?? [], n = gapRows(gap).length;
  const ip = all.reduce((s, r) => s + r.iProfit, 0), bp = all.reduce((s, r) => s + r.bProfit, 0);
  const causes = [...(gap.summary ?? [])].filter((c) => c.n > 0 && !c.key.startsWith("out_")).sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount)).slice(0, 2);
  const text = esc(`${all.length}개 중 ${n}개 다름 · 인트라넷 이익 ${won(ip)} · 장부 이익 ${won(bp)} · 차이 ${sg(bp - ip)}${causes.length ? ` · 사유 ${causes.map((c) => `${c.name} ${sg(c.amount)}`).join(", ")}` : ""}${invoicedOnly ? ` · 계산서 미발행 ${invoicedOnly}개는 그 묶음에` : ""}`);
  // 프로젝트별 차이 표 전체(원인 칸까지)는 손익·프로젝트의 본인 확인표 그 줄로. 다른 프로젝트가 없으면 프로젝트 표로.
  return `${text} <a class="today-link" href="${n ? "#own/gap-rows" : "#results/proj"}">차이 표 전부</a>`;
}

export interface StepsIn {
  /** 받은 자료 수 / 모든 자료 수, 기준 시각(가장 오래된 핵심 자료) */
  have: number; total: number; at: string | null; stale: boolean;
  /** 「확인할 것」 묶음별 건수(목록 순서) */
  groups: [string, number][];
  /** 대표 주간 보고 */
  week: { period: string; status: string; tone: string; open: string } | null;
}
/** 위 3단계: 이번 주 일의 순서. 칸마다 그 일을 하는 곳으로 간다(확인할 것은 이 화면 목록). */
export function renderSteps(x: StepsIn): string {
  const n = x.groups.reduce((s, [, k]) => s + k, 0);
  const at = x.at ? new Date(x.at) : null;
  const kst = at ? new Date(at.getTime() + 9 * 3600e3).toISOString() : "";   // 서울 시각(UTC+9, 서머타임 없음)
  const when = at ? `${md(kst.slice(0, 10))} ${kst.slice(11, 16)} 기준` : "아직 안 받음";
  return `<ol class="home-steps">
<li><a href="#data/sources"><span class="hs-n">1</span><b>자료 수집 <span class="${x.stale || x.have < x.total ? "sum-bad" : ""}">${x.have}/${x.total}</span></b><small>${esc(when)}</small></a></li>
<li><a href="#today" data-home-step="list"><span class="hs-n">2</span><b>확인할 것 <span class="${n ? "sum-bad" : ""}">${n}건</span></b><small>${x.groups.length ? x.groups.map(([g, k]) => `<span data-home-group="${esc(g)}">${esc(g)} ${k}</span>`).join(" · ") : "없음"}</small></a></li>
<li><a href="${esc(x.week?.open ?? "#reports/list")}"><span class="hs-n">3</span><b>주간 보고 ${x.week ? `<span class="rl-st is-${esc(x.week.tone)}">${esc(x.week.status)}</span>` : ""}</b><small>${esc(x.week?.period ?? "분개장을 수집하면 만듭니다")}</small></a></li>
</ol>`;
}

export function renderSummary(x: SummaryIn): string {
  const reps = x.reports.filter((r) => r.open.startsWith("#report/"));
  const repHtml = reps.length ? `<table class="sum-kv"><tbody>${reps.map((r) => `<tr><td><b>${esc(r.kind.replace(/^대표 | 보고$/g, ""))}</b> <span class="sum-mut">${esc(r.period)}</span></td><td><span class="rl-st is-${r.tone}">${esc(r.status)}</span> <a class="btn sm" href="${esc(r.open)}">열기</a></td></tr>`).join("")}</tbody></table>`
    : `<p class="meta">분개장을 수집하면 만듭니다.</p>`;
  const t = x.tax;
  const pay = (n: number | null) => (n == null ? "모름" : won(n));
  const taxHtml = t ? `<table class="sum-kv"><tbody><tr><td>세금 계산용 세전이익 <span class="sum-mut">결산 조정 포함 · 지금까지</span></td><td>${won(t.nowPretax)}</td></tr><tr><td>세금 계산용 세전이익 <span class="sum-mut">연말 추정</span></td><td>${won(t.yearPretax)}</td></tr>
<tr><td>추가 납부 <span class="sum-mut">지금까지</span></td><td><b>${pay(t.nowPay)}</b></td></tr><tr><td>추가 납부 <span class="sum-mut">연말 추정</span></td><td><b>${pay(t.yearPay)}</b></td></tr>
${t.lawNeeds ? `<tr><td>세법 기준 확인 필요</td><td><a class="sum-bad" href="#closing/law">${t.lawNeeds}개</a></td></tr>` : ""}</tbody></table>` : `<p class="meta">분개장·시산표를 수집하면 나옵니다.</p>`;
  const w = x.week;
  const cashHtml = `<table class="sum-kv"><tbody>${w ? `<tr><td>입금 <span class="sum-mut">확정${w.expIn ? ` · 예상 +${won(w.expIn)}` : ""}</span></td><td>${won(w.in)}</td></tr><tr><td>출금 <span class="sum-mut">확정${w.expOut ? ` · 예상 −${won(w.expOut)}` : ""}</span></td><td>${won(w.out)}</td></tr><tr><td>주말 잔액 <span class="sum-mut">확정 · 지금 ${won(w.opening)}</span></td><td><b>${won(w.end)}</b></td></tr>` : `<tr><td colspan="2" class="meta">자금계획을 수집하면 나옵니다.</td></tr>`}
<tr><td>승인 전 지급 요청 <span class="sum-mut">4주 안</span></td><td>${x.req.n ? `${x.req.n}건 · ${won(x.req.amount)}` : "없음"}</td></tr>
</tbody></table>`;
  return `<div class="sum-side"><section>${head("대표 보고", "", "#reports/list", "보고서 목록")}${repHtml}</section>
<section>${head("법인세 예상", "", "#closing/tax", "계산 근거")}${taxHtml}</section>
<section>${head("이번 주 자금", w ? `${md(w.from)} ~ ${md(w.to)}` : "", "#money/cash", "자금 현황")}${cashHtml}</section></div>`;
}

/** 오른쪽 칸과 위 3단계를 그린다(같은 글이면 다시 그리지 않음). */
export function mountSummary(el: HTMLElement, steps: HTMLElement) {
  let last = "", lastSteps = "";
  return {
    show(x: SummaryIn) { const html = renderSummary(x); if (html !== last) { last = html; el.innerHTML = html; } },
    steps(x: StepsIn) { const html = renderSteps(x); if (html !== lastSteps) { lastSteps = html; steps.innerHTML = html; } },
  };
}
