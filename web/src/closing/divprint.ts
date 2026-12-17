// 배당 설명 한 장(인쇄용, PR 102 에서 남긴 것): 결산·세금 「잉여금·배당·신용평가」 단계의 판단을 결재 보고서 양식 A4 한 장으로.
// 화면에 이미 계산된 값만 옮긴다(다시 계산하지 않음). 길어지면 한 장을 넘으므로 목록은 앞의 몇 줄만 싣고, 실은 줄 수를 적는다.
import type { ClosingModel } from "./build";
import { articleTodos } from "./articles";
import { cnt, ratePct, wonT } from "../calc/money";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const dot = (d: string) => `${d.slice(0, 4)}. ${Number(d.slice(4, 6))}. ${Number(d.slice(6, 8))}.`;
const pct = (r: number) => `${(r * 100).toFixed(1)}%`;

/** 목록 앞 max 줄 + 뺀 줄 수 안내. */
function list(xs: string[], max: number, tag = "ul") {
  if (!xs.length) return "";
  const more = xs.length > max ? `<p class="remark">※ 기타 ${cnt(xs.length - max)}개는 화면에서 봅니다.</p>` : "";
  return `<${tag} class="ds-list">${xs.slice(0, max).map((t) => `<li>${esc(t)}</li>`).join("")}</${tag}>${more}`;
}

export function dividendSheet(m: ClosingModel): string {
  const a = m.advice, b = m.surplusBook.cur, d = m.dividend, p = m.payout, y = b.year;
  const approve = `<table class="approve" aria-label="결재"><tr><th rowspan="2" class="approve-side">결<br>재</th><th>담당</th><th>대표이사</th></tr><tr><td></td><td></td></tr></table>`;
  const facts = a.facts.filter((f) => f.amount !== null);
  const figs: [string, string][] = [
    ["이번 주주총회 처분 대상(미처분이익잉여금)", `${wonT(b.unappropriated, "모름")}${b.state === "확정" ? "" : ` (${b.state})`}`],
    ["배당 한도", wonT(m.divLimit, "모름")],
    [m.cashDividendFrom === "답" ? "실제로 할 현금배당(넣은 값)" : "판단이 제안한 현금배당", wonT(m.cashDividend, "모름")],
    ...(d ? [[`세율 ${ratePct(d.lineRate)} 선 배당 총액`, wonT(d.recommended, "모름")] as [string, string]] : []),
  ];
  const levels = d?.table.length ? `<table class="grid"><thead><tr><th class="n">배당 총액</th><th class="n">소득세·지방소득세</th><th class="n">건강보험료</th><th class="n">합(비율)</th><th class="n">주주 실수령액</th></tr></thead><tbody>${d.table.map((t) =>
    `<tr${t.best ? ' class="sum"' : ""}><td class="n">${wonT(t.total, "모름")}${t.best ? " (권장)" : ""}</td><td class="n">${wonT(t.tax, "모름")}</td><td class="n">${wonT(t.health, "모름")}</td><td class="n">${wonT(t.cost, "모름")} (${pct(t.rate)})</td><td class="n">${wonT(t.net, "모름")}</td></tr>`).join("")}</tbody></table>
<p class="remark">※ 주주가 1년에 추가 부담 세금입니다. 건강보험료는 회사 급여를 받는 주주의 배당·이자·기타 소득이 건강보험 기준을 넘는분에 붙습니다.</p>` : "";
  const S = p?.scenarios ?? [];
  const payout = p && S.length ? `<p>${esc(p.headline)}</p>
<table class="grid"><thead><tr><th>회사 지출액 ${wonT(p.budget, "모름")} 기준</th>${S.map((s) => `<th class="n">${esc(s.label)}${s.key === p.best ? " (권장)" : ""}</th>`).join("")}</tr></thead><tbody>
<tr><td>회사 법인세·지방소득세</td>${S.map((s) => `<td class="n">${wonT(s.corpTax, "모름")}</td>`).join("")}</tr>
<tr><td>주주 소득세·지방소득세</td>${S.map((s) => `<td class="n">${wonT(s.personTax, "모름")}</td>`).join("")}</tr>
<tr><td>건강보험료(회사·본인)</td>${S.map((s) => `<td class="n">${wonT(s.companyIns + s.personIns, "모름")}</td>`).join("")}</tr>
<tr class="sum"><td>주주 세후 수령액</td>${S.map((s) => `<td class="n">${wonT(s.net, "모름")}</td>`).join("")}</tr></tbody></table>`
    : p ? `<p>${esc(p.headline)}</p>` : "";
  const todos = [...(p?.todo ?? []).slice(0, 1), ...articleTodos(m.articleAnswers.rule, m.articleAnswers.cap)];
  const factHtml = facts.length ? `<table class="grid"><tbody>${facts.slice(0, 8).map((f) => `<tr${f.label.startsWith("=") ? ' class="sum"' : ""}><td>${esc(f.label)}</td><td class="n">${wonT(f.amount, "모름")}</td></tr>`).join("")}</tbody></table>${facts.length > 8 ? `<p class="remark">※ 기타 ${cnt(facts.length - 8)}행은 화면에서 봅니다.</p>` : ""}` : "";
  const items = ([["사유", list(a.reasons, 4)], ["판단 근거", factHtml], ["배당 총액별 세금·건강보험료", levels], ["배당과 급여(상여) 견주기", payout], ["할 일", list(todos, 2, "ol")]] as [string, string][])
    .filter(([, h]) => h);
  return `<article class="doc kdoc div-sheet">
<header class="kdoc-head"><h1 class="kdoc-title">${y}년 이익잉여금 처분·배당 판단</h1><div class="kdoc-top">${approve}</div></header>
<table class="kdoc-info">
<tr><th>작성일</th><td>${dot(m.asOf)}</td><th>기준일</th><td>${dot(m.yearBasis.date)} 장부</td></tr>
<tr><th>수신</th><td>대표이사</td><th>금액 단위</th><td>원</td></tr>
</table>
<section class="gist-sec gist-box"><h2>보고 요약</h2><p class="ds-head"><b>${esc(a.head)}</b></p>
<table class="grid ds-figs"><tbody>${figs.map(([k, v]) => `<tr><th>${esc(k)}</th><td class="n">${esc(v)}</td></tr>`).join("")}</tbody></table>
<p class="remark">※ ${esc(a.timing)}</p></section>
${items.map(([t, h], i) => `<section class="item"><h2>${i + 1}. ${t}</h2>${h}</section>`).join("\n")}
<p class="note">모든 숫자는 장부로 산출한 추정값이며 세율·한도·주주총회 절차는 세무사 확인이 필요합니다. 당기순이익은 12월 31일 결산 전표가 들어오면 「확정」으로 바뀝니다.</p>
</article>`;
}
