// 현황(첫 화면): 돈이 모자라는가 → 오늘 할 일 → 주별 예상 잔액 → 지난달 실적.
// 숫자는 본인 확인표와 같은 모델(ReportModel)·같은 금요일 출금 체크에서 나온다. 새 계산 없음.
import type { ReportModel } from "./model";
import { projection, type ViewState } from "./docs";
import { eok, esc, md, month } from "./format";

const LEVEL_ORDER = { 주의: 0, 확인: 1, 참고: 2 } as const;
const man = (n: number) => (n < 0 ? "−" : "") + Math.round(Math.abs(n) / 1e4).toLocaleString("ko-KR");
const sign = (n: number) => (n > 0 ? "+" : "") + (n === 0 ? "0" : man(n));
const own = (r: string) => `#own/${encodeURIComponent(r)}`;

export function renderHome(m: ReportModel | null, st: ViewState | null): string {
  if (!m || !st) return `<p class="muted">자료를 모으면 오늘 할 일과 돈 흐름이 여기에 나옵니다.</p>`;
  const pj = projection(m, st);
  const inSum = pj.weeks.reduce((a, w) => a + w.in, 0), outSum = pj.weeks.reduce((a, w) => a + w.out, 0);
  const short = m.minCash > 0 && pj.low.balance < m.minCash;
  const fig = (label: string, value: string, note: string, cls = "", href = "") =>
    `<div class="fig${cls}">${href ? `<a href="${href}">` : ""}<dt>${esc(label)}<small>${esc(note)}</small></dt><dd>${value}</dd>${href ? "</a>" : ""}</div>`;
  const figs = `<dl class="figs">${[
    fig("통장 잔액", eok(m.fourWeeks.opening), "확정, 오늘 아침", "", own("acct")),
    fig("4주 들어올 돈", eok(inSum), "자금계획 기준"),
    fig("4주 나갈 돈", eok(outSum), "금요일 출금 포함"),
    fig("가장 낮은 예상 잔액", eok(pj.low.balance), short ? `${md(pj.low.date)}, 기준보다 ${eok(m.minCash - pj.low.balance)} 적음` : `${md(pj.low.date)}`, short ? " is-bad" : "", own("fw-low")),
  ].join("")}</dl>`;

  const adv = [...m.advice].sort((a, b) => LEVEL_ORDER[a.level ?? "확인"] - LEVEL_ORDER[b.level ?? "확인"]);
  const top = adv.slice(0, 7);
  const kind = (l: string) => (l === "주의" ? `<b class="bad">주의</b>` : l === "확인" ? `<b class="warn">확인</b>` : `<span class="muted">${l}</span>`);
  const todo = top.length
    ? `<h2 class="home-h">오늘 할 일 <small>급한 것부터${adv.length > top.length ? ` · ${adv.length}건 중 ${top.length}건` : ""}</small>${adv.length > top.length ? `<a class="r" href="#own">전체 보기 →</a>` : ""}</h2>
<div class="sx"><table class="home-t home-todo"><thead><tr><th class="nw">구분</th><th>내용</th><th class="n nw">금액(만 원)</th><th></th></tr></thead><tbody>${top.map((a) =>
        `<tr><td class="nw" data-l="구분">${kind(a.level ?? "확인")}</td><td class="t">${esc(a.text)}</td><td class="n" data-l="금액">${a.figure == null ? `<span class="muted">-</span>` : man(a.figure)}</td><td class="nw"><a href="${own(a.ref)}">근거 →</a></td></tr>`).join("")}</tbody></table></div>`
    : `<h2 class="home-h">오늘 할 일</h2><p class="muted">지금 할 일이 없습니다.</p>`;

  const max = Math.max(1, ...pj.weeks.map((w) => Math.abs(w.end)));
  let start = m.fourWeeks.opening;
  const weeks = `<section><h2 class="home-h">주별 예상 잔액 <small>만 원</small><a class="r" href="#own/o-cash">근거 →</a></h2>
<div class="sx"><table class="home-t"><thead><tr><th>주</th><th class="n">시작 잔액</th><th class="n">들어옴</th><th class="n">나감</th><th class="home-barh">끝 잔액</th></tr></thead><tbody>${pj.weeks.map((w) => {
    const low = m.minCash > 0 && w.end < m.minCash, s = start; start = w.end;
    return `<tr><td class="nw">${md(w.from)}~${md(w.to)}</td><td class="n">${man(s)}</td><td class="n">${man(w.in)}</td><td class="n">${man(w.out)}</td><td class="nw"><span class="home-bar${low ? " o" : ""}" style="width:${Math.max(0, Math.round((w.end / max) * 60))}%"></span> <span${low ? ` class="bad"` : ""}>${man(w.end)}</span></td></tr>`;
  }).join("")}</tbody></table></div>
<p class="muted home-note">${m.minCash > 0 ? `빈 막대 = 늘 남겨 둘 돈(${eok(m.minCash)})보다 적은 주.` : `늘 남겨 둘 돈을 정하면 모자라는 주를 빈 막대로 보여 줍니다(본인 확인표에서 정함).`} 예상 입금(자금계획에 없는 것)은 넣지 않았습니다.</p></section>`;

  const thisMonth = m.asOf.slice(0, 7);
  const past = m.plMonths.filter((p) => p.month < thisMonth);
  const cur = past.at(-1), prev = past.at(-2);
  let pl = `<section><h2 class="home-h">지난달 실적</h2><p class="muted">장부에 지난달 자료가 없습니다.</p></section>`;
  if (cur) {
    const row = (label: string, a: number, b: number | null, foot = false) =>
      `<tr${foot ? ` class="home-sum"` : ""}><td>${label}</td><td class="n">${man(a)}</td><td class="n">${b == null ? "-" : man(b)}</td><td class="n">${b == null ? "-" : sign(a - b)}</td></tr>`;
    const p = prev ?? null;
    pl = `<section><h2 class="home-h">${month(cur.month)} 실적 <small>장부 기준${cur.provisional ? ", 잠정" : ""}</small><a class="r" href="#own/o-profit">달별 →</a></h2>
<div class="sx"><table class="home-t"><thead><tr><th>항목</th><th class="n">${month(cur.month)}</th><th class="n">${p ? month(p.month) : "앞 달"}</th><th class="n">차이</th></tr></thead><tbody>
${row("매출", cur.revenue, p?.revenue ?? null)}${row("비용(원가+판관비)", cur.cost, p?.cost ?? null)}${row("이익", cur.revenue - cur.cost, p ? p.revenue - p.cost : null, true)}
</tbody></table></div>
<p class="muted home-note">단위 만 원. 영업외 손익은 뺐습니다.${cur.provisional ? " 아직 안 들어온 비용이 있을 수 있어 잠정입니다." : ""}</p></section>`;
  }
  return `${figs}${todo}<div class="home-two">${weeks}${pl}</div>`;
}
