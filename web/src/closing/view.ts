// 결산·세금 준비 칸(본인 화면, 위 메뉴 「결산·세금」). 맨 위 요약·목차, 모르는 조건은 접어 둔다. 모든 숫자는 세무사 확인 필요 어림값.
import type { ClosingModel } from "./build";
import type { Adjustment, LineRef, TaxEstimate } from "./corptax";
import type { CreditResult, Question, Verdict } from "./credits";
import { articleLabel, type ArticleRef } from "./lawcheck";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const won = (n: number | null) => (n === null ? "모름" : `${Math.round(n).toLocaleString("ko-KR")}원`);
const man = (n: number) => Math.round(n / 10_000).toLocaleString("ko-KR");
const day = (d: string) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;

function lawBtn(ref: ArticleRef) {
  return `<button type="button" class="law" data-law="${esc(ref.law)}" data-jo="${ref.jo}" data-sub="${ref.sub ?? 0}">${esc(articleLabel(ref))}</button><span class="law-state"></span>`;
}
export function lineTableHtml(all: LineRef[], max = 20) {
  if (!all.length) return "";
  const ls = [...all].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
  const rows = ls.slice(0, max).map((l) =>
    `<tr><td>${esc(day(l.date))}</td><td>${esc(l.voucher)}</td><td>${esc(l.accountName || l.account)}</td><td>${esc(l.remark)}</td><td class="n">${won(l.amount)}</td></tr>`).join("");
  return `<details class="lines"><summary>근거 자료 ${ls.length}줄${ls.length > max ? ` (큰 순 ${max}줄만)` : ""}</summary>
<table><thead><tr><th>날짜</th><th>전표</th><th>계정</th><th>적요</th><th class="n">금액</th></tr></thead><tbody>${rows}</tbody></table></details>`;
}

function estimateTable(a: TaxEstimate, b: TaxEstimate, months: number, basis?: { date: string; closedOnly: boolean }, asOf?: string) {
  const how = basis && asOf && basis.date !== asOf
    ? `연말 어림은 끝난 달(${+basis.date.slice(4, 6)}월)까지의 속도로 12달을 채운 값입니다. 진행 중인 ${+asOf.slice(4, 6)}월은 전표가 덜 들어왔을 수 있어 뺐습니다.`
    : "연말 어림은 지금까지 속도로 12달을 채운 값입니다.";
  const rows = a.steps.map((s, i) => {
    const t = b.steps[i]!;
    const strong = s.label.startsWith("=") ? ' class="sum"' : "";
    return `<tr${strong}><td>${esc(s.label)}</td><td class="n">${won(s.amount)}</td><td class="n">${won(t.amount)}</td></tr>`;
  }).join("");
  return `<table class="est"><thead><tr><th></th><th class="n">지금까지(1~${months}월)</th><th class="n">연말 어림</th></tr></thead><tbody>${rows}</tbody></table>
<p class="meta">${how} 결산 때 넣을 감가상각비·대손충당금도 반영했습니다. 감면·공제는 연말 어림에만 넣었습니다.</p>`;
}

function adjList(xs: Adjustment[]) {
  return `<ul class="items">${xs.map((x) => `<li class="item">
<div class="item-head"><span class="tag ${x.include ? "is-in" : "is-check"}">${x.include ? "넣음" : "확인 필요"}</span><b>${esc(x.name)}</b><span class="n">${won(x.amount)}</span></div>
<p class="item-plain">${esc(x.plain)}</p><p class="meta">${esc(x.why)} ${lawBtn(x.ref)}</p>${lineTableHtml(x.lines)}</li>`).join("")}</ul>`;
}

const MARK = { true: "✓", false: "✗", null: "?" } as const;
function creditItem(r: CreditResult) {
  const checks = r.checks.map((c) =>
    `<li class="ck ck-${c.ok === null ? "unk" : c.ok ? "ok" : "no"}"><span class="ck-mark">${MARK[String(c.ok) as "true"]}</span>${esc(c.label)} <span class="src">${esc(c.source)}</span> <span class="meta">${esc(c.detail)}</span></li>`).join("");
  const amt = r.amount !== null && r.verdict !== "해당 없음" ? `<span class="n">${won(r.amount)}</span>` : "";
  return `<li class="item"><div class="item-head"><b>${esc(r.name)}</b>${amt}</div>
<p class="item-plain">${esc(r.plain)}</p><ul class="cks">${checks}</ul>
${r.verdict === "조건 되면 가능" && r.howTo ? `<p class="howto">이렇게 하면 됩니다: ${esc(r.howTo)}</p>` : ""}
<p class="meta">${r.amount !== null ? esc(r.amountNote) + " " : ""}${lawBtn(r.ref)}</p>${lineTableHtml(r.lines)}</li>`;
}

function qField(q: Pick<Question, "key" | "label" | "options" | "input"> & { why?: string; affects?: string[] }) {
    const input = q.options
      ? `<select data-q="${esc(q.key)}"><option value="">모름</option>${q.options.map((o) => `<option>${esc(o)}</option>`).join("")}</select>`
      : `<input data-q="${esc(q.key)}" type="${q.input === "date" ? "date" : "number"}" inputmode="${q.input === "number" ? "numeric" : "text"}">`;
    return `<label class="q"><span class="q-label">${esc(q.label)}</span>${input}${q.why ? `<span class="meta">${esc(q.why)}${q.affects ? ` · 걸린 후보: ${esc(q.affects.join(", "))}` : ""}</span>` : ""}</label>`;
}

function questionForm(qs: Question[], extra: string, answered: Pick<Question, "key" | "label" | "options" | "input">[]) {
  if (!qs.length && !extra && !answered.length) return "";
  const done = answered.length ? `<details class="lines" data-key="answered"><summary>답한 조건 ${answered.length}개 — 고치기</summary>${answered.map(qField).join("")}</details>` : "";
  const fields = qs.map((q) => {
    const input = q.options
      ? `<select data-q="${esc(q.key)}"><option value="">모름</option>${q.options.map((o) => `<option>${esc(o)}</option>`).join("")}</select>`
      : `<input data-q="${esc(q.key)}" type="${q.input === "date" ? "date" : "number"}" inputmode="${q.input === "number" ? "numeric" : "text"}">`;
    return `<label class="q"><span class="q-label">${esc(q.label)}</span>${input}<span class="meta">${esc(q.why)} · 걸린 후보: ${esc(q.affects.join(", "))}</span></label>`;
  }).join("");
  return `<details class="ask" data-key="questions"><summary>모르는 조건 ${qs.length}개 답하기</summary><form class="closing-form questions">${fields}${extra}${done}
<button type="submit" class="tool-btn">답 저장하고 다시 판정</button></form></details>`;
}

const CHECK_STATE = { ok: "통과", fail: "어긋남", unknown: "확인 못 함" } as const;
/** 결산 숫자 점검: 어긋남이 먼저 보이게. 회사 숫자를 밖으로 보내지 않고 이 화면에서 맞는지 본다. */
function selfCheckHtml(m: ClosingModel) {
  const rank = { fail: 0, unknown: 1, ok: 2 } as const;
  const items = [...m.selfCheck].sort((a, b) => rank[a.status] - rank[b.status]).map((c) =>
    `<li class="check is-${c.status}"><span class="check-state">${CHECK_STATE[c.status]}</span><span class="check-title">${esc(c.title)}</span><span class="check-note">${esc(c.detail)}</span></li>`).join("");
  return `<div class="closing-check"><h4>결산 숫자 점검</h4><ul class="check-list">${items}</ul></div>`;
}

const ORDER: Verdict[] = ["해당", "확인 필요", "조건 되면 가능", "해당 없음"];

/** 결산 칸의 네 부분(한 번에 하나만 보임). */
export const PARTS = [["tax", "법인세"], ["credits", "감면·공제"], ["credit", "신용·배당"], ["budget", "예산·보고"]] as const;
export type Part = (typeof PARTS)[number][0];

export function renderClosing(m: ClosingModel, part: Part = "tax"): string {
  const { st, credits } = m;
  const groups = ORDER.map((v) => {
    const xs = credits.results.filter((r) => r.verdict === v);
    if (!xs.length) return "";
    const body = `<ul class="items">${xs.map(creditItem).join("")}</ul>`;
    return v === "해당 없음"
      ? `<details class="grp"><summary><h4>해당 없음 ${xs.length}개</h4></summary>${body}</details>`
      : `<div class="grp"><h4>${v} ${xs.length}개</h4>${body}</div>`;
  }).join("");
  const taxQs = [
    `<label class="q"><span class="q-label">앞 해에서 넘어온 결손금(원, 없으면 0)</span><input data-q="carryLoss" type="number" inputmode="numeric"><span class="meta">과세표준에서 뺍니다(법인세법 13조).</span></label>`,
    st.officerLoan > 0 ? `<label class="q"><span class="q-label">가지급금이 대표·임직원에게 빌려준 돈인가요?</span><select data-q="officerLoan"><option value="">모름</option><option>예</option><option>아니오</option></select><span class="meta">그렇다면 인정이자를 이익에 더합니다.</span></label>` : "",
  ].join("");
  const warn = [
    m.hasOpening ? "" : "초기이월 자료가 없어 재무상태(받을 돈·차입금·선납세금)가 덜 맞을 수 있습니다.",
  ].filter(Boolean).map((t) => `<p class="tool-warn">${t}</p>`).join("");
  const count = (v: Verdict) => credits.results.filter((r) => r.verdict === v).length;
  const payable = m.yearEnd.steps.at(-1)?.amount ?? null;
  const seg = PARTS.map(([k, t]) => `<button type="button" class="seg-btn" data-part="${k}" aria-pressed="${k === part}">${t}</button>`).join("");
  const cpart = (k: Part, body: string) => `<div class="cpart" data-part="${k}"${k === part ? "" : " hidden"}>${body}</div>`;
  const more = renderMore(m);
  return `<section class="closing"><div class="block-head"><h2>결산·세금 준비</h2><span class="meta">${esc(day(m.asOf))} 기준 · 세무사 확인 필요 어림값</span></div>
${selfCheckHtml(m)}
<dl class="figs">
<div class="fig"><dt>법인세 더 낼 돈<small>연말 어림</small></dt><dd>${won(payable)}</dd></div>
<div class="fig"><dt>감면·공제<small>해당 · 확인 필요 · 조건부</small></dt><dd>${count("해당")} · ${count("확인 필요")} · ${count("조건 되면 가능")}</dd></div>
<div class="fig"><dt>신용등급<small>추정 범위</small></dt><dd>${esc(m.credit.grade.hi)} ~ ${esc(m.credit.grade.lo)}</dd></div>
</dl>
<form class="closing-form year"><label class="q"><span class="q-label">결산할 해</span><select data-q="closingYear"><option value="">올해 지금까지</option>${m.years.map((y) => `<option>${y}</option>`).join("")}</select></label><button type="submit" class="tool-btn">다시 계산</button>
<span class="meta">${m.sme ? "중소기업으로 계산" : "일반 기업으로 계산(매출이 중소기업 기준을 넘거나 계열사라고 답함)"} · 장부로 셀 수 있는 것만 넣은 어림값, 신고 전 세무사 확인</span></form>${warn}
<div class="seg" role="group" aria-label="결산 칸">${seg}</div>
${cpart("tax", `<h3 id="c-tax">법인세 예상</h3>${estimateTable(m.now, m.yearEnd, st.months, m.yearBasis, m.asOf)}
<h3 id="c-adj">세무조정(장부 이익 → 세법 이익)</h3>${adjList(m.adjNow)}
<h3 id="c-baddebt">대손충당금</h3><p>${esc(m.badDebt.text)}</p>
<p class="meta">받을 돈(외상매출금·받을어음·미수금) ${won(m.badDebt.receivables)} × ${(m.badDebt.rate * 100).toFixed(0)}% − 이미 쌓은 ${won(m.badDebt.allowance)}. 법인세 연말 어림에서 이익에서 뺐습니다(결산 때 쌓는다고 보고). ${lawBtn(m.badDebt.ref)}</p>`)}
${cpart("credits", `<h3 id="c-credits">감면·공제 후보</h3>
<p class="meta">회사 자료와 답으로 판정합니다. ✓ 맞음 · ✗ 안 맞음 · ? 모름</p>
${questionForm(credits.questions, taxQs, m.answeredQuestions)}${groups}
<ul class="notes">${credits.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>`)}
${cpart("credit", more.creditHtml + more.surplusHtml + more.divHtml)}
${cpart("budget", more.budgetHtml + more.annualHtml)}
</section>`;
}

const field = (key: string, label: string, opts?: readonly string[], kind: "number" | "text" = "text", hint = "") =>
  `<label class="q"><span class="q-label">${esc(label)}</span>${opts
    ? `<select data-q="${key}"><option value="">모름</option>${opts.map((o) => `<option>${esc(o)}</option>`).join("")}</select>`
    : `<input data-q="${key}" type="${kind === "number" ? "number" : "text"}"${kind === "number" ? ' inputmode="decimal"' : ""}>`}${hint ? `<span class="meta">${esc(hint)}</span>` : ""}</label>`;
const form = (title: string, body: string) =>
  `<form class="closing-form"><h4>${esc(title)}</h4>${body}<button type="submit" class="tool-btn">저장하고 다시 계산</button></form>`;

function renderMore(m: ClosingModel) {
  const c = m.credit;
  const ratioRows = c.ratios.map((r) =>
    `<tr><td>${esc(r.name)}<div class="meta">${esc(r.plain)}</div></td><td class="n">${r.value === null ? "모름" : (Math.round(r.value * 10) / 10).toLocaleString("ko-KR")}</td><td>${esc(r.level)}</td></tr>`).join("");
  const creditHtml = `<h3 id="c-credit">신용평가 미리보기</h3>
<p><b>추정 등급 ${esc(c.grade.hi)} ~ ${esc(c.grade.lo)}</b> <span class="meta">(점수 ${Math.round(c.score.lo)}~${Math.round(c.score.hi)}${c.capped ? " · 연체·체납으로 B+ 위로 못 봄" : ""})</span></p>
${c.vsLastYear ? `<p class="meta">${esc(c.vsLastYear)}</p>` : ""}
<table><thead><tr><th>비율</th><th class="n">값</th><th>판정</th></tr></thead><tbody>${ratioRows}</tbody></table>
${c.todo.length ? `<h4>결산 전 할 일</h4><ul class="notes">${c.todo.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : ""}
<ul class="notes">${c.notes.map((n) => `<li class="meta">${esc(n)}</li>`).join("")}</ul>
${form("비재무 체크리스트", [
    field("cr_ceo", "대표 개인 신용점수", ["900 이상", "800~899", "800 미만"]),
    field("cr_delinq", "최근 1년 금융 연체(회사·대표)", ["없음", "있음"]),
    field("cr_tax", "국세·지방세·4대보험 체납", ["없음", "있음"]),
    field("cr_suit", "소송·압류·가압류", ["없음", "있음"]),
    field("cr_exp", "대표 동종업계 경력(년)", undefined, "number"),
    field("cr_cert", "인증(벤처·이노비즈 등, 없으면 '없음')"),
    field("cr_audit", "결산 방식", ["세무사 결산", "외부감사"]),
    field("cr_site", "사업장", ["임차", "자가"]),
    field("cr_lastGrade", "작년에 받은 실제 등급(예: BB+)", undefined, "text", "올해 추정과 비교합니다."),
    field("prevRevenue", "작년 같은 기간(1월~이번 달) 매출(원)", undefined, "number", "매출액증가율을 셉니다."),
  ].join(""))}`;

  const sp = m.surplus;
  const surplusHtml = `<h3 id="c-surplus">이익잉여금처분계산서(어림)</h3>
<p class="meta">올해 순이익 어림 ${won(m.netIncome)} = 연말 어림 세전이익 − 법인세 − 지방소득세.</p>
<table><tbody>${sp.rows.map((r) => `<tr><td>${esc(r.label)}<div class="meta">${esc(r.plain)}</div></td><td class="n">${won(r.amount)}</td></tr>`).join("")}</tbody></table>
${sp.warnings.map((w) => `<p class="tool-warn">${esc(w)}</p>`).join("")}
<details class="lines"><summary>결산·주총 일정</summary><ul class="notes">${sp.steps.map((t) => `<li>${esc(t)}</li>`).join("")}</ul></details>`;

  const d = m.dividend;
  const divHtml = `<h3 id="c-dividend">배당 권장</h3>
${d ? `<p><b>권장 배당 총액 ${won(d.recommended)}</b> <span class="meta">(배당 가능 한도 어림 ${won(m.distributable)})</span></p>
<table><thead><tr><th>주주</th><th class="n">배당</th><th class="n">늘어나는 세금</th><th class="n">세율</th></tr></thead><tbody>${d.perPerson.map((p) =>
    `<tr><td>${esc(p.name)}</td><td class="n">${won(p.amount)}</td><td class="n">${won(p.extraTax)}</td><td class="n">${(p.effRate * 100).toFixed(1)}%</td></tr>`).join("")}</tbody></table>
<ul class="notes">${[...d.why, ...d.assumptions].map((t) => `<li class="meta">${esc(t)}</li>`).join("")}</ul>`
    : `<p class="meta">주주를 넣으면 배당에 붙는 세금이 15.4%를 넘지 않는 가장 큰 금액을 계산합니다.</p>`}
${form("주주", `<label class="q"><span class="q-label">한 줄에 한 명: 이름 / 지분% / 미성년(예·아니오) / 연 근로소득 / 다른 금융소득</span><textarea data-q="shareholders" rows="3" placeholder="가 / 60 / 아니오 / 50,000,000 / 0"></textarea></label>${field("cashDividend", "실제로 할 현금배당(원, 비우면 권장액)", undefined, "number")}`)}`;

  const b = m.budget;
  const budgetHtml = `<h3 id="c-budget">내년 예산 초안</h3>
<table class="budget"><thead><tr><th>달(만원)</th><th class="n">매출</th><th class="n">원가</th><th class="n">판관비</th><th class="n">이익</th></tr></thead><tbody>${b.months.map((x) =>
    `<tr><td>${x.month}월</td><td class="n">${man(x.revenue)}</td><td class="n">${man(x.cogs)}</td><td class="n">${man(x.sga)}</td><td class="n">${man(x.profit)}</td></tr>`).join("")}</tbody></table>
<ul class="notes">${[...b.basis, ...b.missing].map((t) => `<li class="meta">${esc(t)}</li>`).join("")}</ul>
${m.budgetMissing.length ? `<p class="tool-warn">성장률·인상률·물가를 넣지 않아 0%로 셌습니다.</p>` : ""}
${form("예산 기준", [field("bg_growth", "내년 매출 성장률(%)", undefined, "number"), field("bg_raise", "급여 인상률(%)", undefined, "number"), field("bg_inflation", "물가 상승률(%)", undefined, "number")].join(""))}`;

  const annualHtml = `<h3 id="c-annual">대표 연간 보고에 들어갈 것</h3>
<p>신용등급 추정 ${esc(m.annual.gradeRange)}</p><ol class="notes">${m.annual.todo.map((t) => `<li>${esc(t)}</li>`).join("")}</ol>
<p class="meta">대표에게는 등급 범위와 할 일만 보입니다. 세금 금액·근거는 이 화면에만 둡니다.</p>`;
  return { creditHtml, surplusHtml, divHtml, budgetHtml, annualHtml };
}
