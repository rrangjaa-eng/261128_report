// 결산·세금 준비 칸(본인 화면, 위 메뉴 「결산·세금」). 맨 위 요약·목차, 모르는 조건은 접어 둔다. 모든 숫자는 세무사 확인 필요 추정값.
import { termShow } from "../termShow";
import { renderCash } from "./cashview";
import { renderCredit } from "./creditview";
import { renderSurplus } from "./surplusview";
import type { ClosingModel } from "./build";
import type { LineRef, TaxEstimate, CarryYear } from "./corptax";
import { GROUPS, type BookRow, type TaxBook } from "./taxview";
import type { CreditResult, Question, Verdict } from "./credits";
import { articleLabel, type ArticleRef } from "./lawcheck";
import { PRIOR_FIELDS } from "./oldinput";
import { NO_WAGE, OWN_WAGE } from "./shareholders";
import { sameEmp } from "./headcount";
import { remainHow, remainHtml, compareHtml, opsHtml } from "./remainview";
import type { EstimateLog } from "./remaining";
import { toIso } from "../calc/util";
import { amt, cnt, pct, pctPtT, pctT, signedAmt, signedPct, wonT } from "../calc/money";
import { dividendLineRate } from "./dividend";
import { corpLocalRate, interimMin, rule } from "./rules";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const day = toIso;

function lawBtn(ref: ArticleRef) {
  return `<button type="button" class="law" data-law="${esc(ref.law)}" data-jo="${ref.jo}" data-sub="${ref.sub ?? 0}">${esc(articleLabel(ref))}</button><span class="law-state"></span>`;
}
export function lineTableHtml(all: LineRef[], max = 20) {
  if (!all.length) return "";
  const ls = [...all].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
  const rows = ls.slice(0, max).map((l) =>
    `<tr><td>${esc(day(l.date))}</td><td>${esc(l.voucher)}</td><td>${esc(l.accountName || l.account)}</td><td>${esc(l.remark)}</td><td class="n">${wonT(l.amount, "모름")}</td></tr>`).join("");
  return `<details class="lines"><summary>근거 자료 ${cnt(ls.length)}행${ls.length > max ? ` (큰 순 ${cnt(max)}행만)` : ""}</summary>
<table><thead><tr><th>날짜</th><th>전표</th><th>계정</th><th>적요</th><th class="n">금액</th></tr></thead><tbody>${rows}</tbody></table></details>`;
}

function estimateTable(a: TaxEstimate, b: TaxEstimate, months: number, howRemain: string) {
  const row = (s: TaxEstimate["steps"][number], i: number) => {
    const t = b.steps[i]!;
    const strong = s.label.startsWith("=") ? ' class="sum"' : "";
    return `<tr${strong}><td>${esc(s.label)}${t.note && /남은 \d+달 예상/.test(t.note) ? `<div class="meta">연말 추정: ${esc(t.note)}</div>` : ""}</td><td class="n">${wonT(s.amount, "모름")}</td><td class="n">${wonT(t.amount, "모름")}</td></tr>`;
  };
  const head = `<thead><tr><th></th><th class="n">지금까지(1~${months}월)</th><th class="n">연말 추정</th></tr></thead>`;
  const meta = `<p class="meta">${howRemain} 결산 때 반영할 감가상각비·대손충당금도 반영했습니다. 감면·공제는 연말 추정에만 반영했습니다.</p>`;
  // 세전이익 → 과세표준 → 산출세액 → 공제·감면 → 추가 납부세액은 한 계산 흐름이라 한 표로 둔다(사용자 2026-12-02 「한 페이지에」). 길면 이 묶음 안에서 스크롤.
  return `<table class="est">${head}<tbody>${a.steps.map(row).join("")}</tbody></table>\n${meta}`;
}

// ───────────── 회계·세법 나란히(세무조정 탭, 사용자 2026-12-17 시안 승인) ─────────────

/** 맨 위 요약 세 줄 + 읽는 법 + 결과 표(장부대로라면 | 세법 기준 | 차이). */
function taxResultHtml(b: TaxBook) {
  const s = b.summary;
  const sum = `<table class="sum-kv"><tbody>
<tr><td>세법 기준이면 더 내는 법인세 등 <span class="sum-mut">${b.year}년 연말 추정</span></td><td><b>${wonT(s.more)}</b></td></tr>
<tr><td>그중 뒤 해에 비용으로 인정돼 그해 세금이 줄어드는 몫${s.laterFrom ? ` <span class="sum-mut">${s.laterFrom}년부터</span>` : ""}</td><td>${wonT(s.later)}</td></tr>
<tr><td>다시 비용으로 인정되지 않는 몫</td><td>${wonT(s.never)}</td></tr></tbody></table>
<p class="meta">읽는 법 ① 장부(결산)에는 비용을 전부 넣습니다. 장부는 고치지 않습니다.<br>② 법인세 신고서에서만 세법 한도를 넘은 비용을 이익에 더해 세금을 셉니다. 그래서 올해 세금이 늘 수 있습니다.<br>③ 「뒤 해에 비용으로 인정」 항목은 더한 금액이 뒤 해에 비용으로 인정돼 그해 세금을 줄여 줍니다. 없어지는 돈이 아니라 세금 내는 때가 늦춰지는 것입니다.</p>`;
  const rows = b.result.map((r) => `<tr${r.label === "당기순이익" ? ' class="tb-net"' : ""}><td>${r.strong ? `<b>${esc(r.label)}</b>` : esc(r.label)}</td><td class="n">${amt(r.book)}</td><td class="n">${r.strong ? `<b>${amt(r.tax)}</b>` : amt(r.tax)}</td><td class="n">${r.diff ? signedAmt(r.diff) : "—"}</td></tr>`).join("");
  return `${sum}
<table class="tb-result"><thead><tr><th>단계</th><th class="n">장부대로라면(원)</th><th class="n">세법 기준(실제 신고)(원)</th><th class="n">차이(원)</th></tr></thead><tbody>${rows}</tbody></table>
<p class="meta">세법 기준 칸은 「법인세 예상」 탭의 연말 추정과 같은 값입니다. 차이가 어느 항목에서 생겼는지는 「항목별」.</p>`;
}

// 칸 이름은 한 곳에: 머리줄(원 단위 붙임)과 휴대폰 세로 쌓기의 칸 이름(data-l)이 같은 글자를 쓴다. 글 칸(class)은 숫자 칸이 아님.
const ITEM_COLS = ["항목", "장부 비용", "세법 인정", "이익에 더함", "세금에 주는 영향", "언제 비용 인정", "연말 남은 금액"] as const;
const CAR_COLS = ["해", "장부 감가상각비", "세법 한도", "넘어 더한 금액", "비용으로 인정한 금액", "근거", "연말 남은 금액"] as const;
const ONE_COLS = ["해", "작년에서 넘어온 금액", "올해 새로 생긴 금액", "올해 쓴 금액", "근거", "연말 남은 금액"] as const;
const TEXT_COL: Record<string, string> = { "언제 비용 인정": "tb-when", 근거: "tb-why" };
function headHtml(cols: readonly string[]) {
  return `<thead><tr>${cols.map((c, i) => i === 0 ? `<th>${c}</th>` : TEXT_COL[c] ? `<th class="${TEXT_COL[c]}">${c}</th>` : `<th class="n">${c}(원)</th>`).join("")}</tr></thead>`;
}

function bookRowHtml(r: BookRow, i: string) {
  const tag = r.status === "확인 필요" ? ` <span class="tag is-check">확인 필요</span>` : "";
  const more = `<tr class="tb-more" data-tb="${i}" hidden><td colspan="7"><p>${esc(r.explain)}</p><p class="meta">${esc(r.why)} ${r.ref ? lawBtn(r.ref) : ""}</p>${lineTableHtml(r.lines)}</td></tr>`;
  return `<tr class="tb-row" data-ft-row><td class="clip c-name"><button type="button" class="tb-open" data-tb="${i}" aria-expanded="false" title="${esc(r.name)}">${esc(r.name)}</button>${tag}</td><td class="n" data-l="${ITEM_COLS[1]}">${amt(r.book)}</td><td class="n" data-l="${ITEM_COLS[2]}">${amt(r.tax)}</td><td class="n" data-l="${ITEM_COLS[3]}">${amt(r.diff)}</td><td class="n" data-l="${ITEM_COLS[4]}"><b>${signedAmt(r.effect)}</b></td><td class="clip" data-l="${ITEM_COLS[5]}" title="${esc(r.when)}">${esc(r.when)}</td><td class="n" data-l="${ITEM_COLS[6]}">${amt(r.close)}</td></tr>${more}`;
}

function bookTableHtml(b: TaxBook, scope: string) {
  const groups = GROUPS.map((g) => b.rows.filter((r) => r.group === g)).map((rs, gi) => rs.length
    ? `<tbody><tr class="grp"><th colspan="7" scope="rowgroup">${esc(GROUPS[gi])} ${cnt(rs.length)}개</th></tr>${rs.map((r, k) => bookRowHtml(r, `${scope}-${gi}-${k}`)).join("")}</tbody>` : "").join("");
  // 합계는 tfoot 이 아닌 마지막 묶음: 휴대폰 세로 쌓기(.ft-stack)는 tfoot 을 숨긴다.
  return `<div class="ft-stack"><table class="tb-items">${headHtml(ITEM_COLS)}${groups}
<tbody class="tb-total"><tr data-ft-row><td class="c-name"><b>합계</b></td><td></td><td></td><td class="n" data-l="${ITEM_COLS[3]}"><b>${amt(b.total.diff)}</b></td><td class="n" data-l="${ITEM_COLS[4]}"><b>${signedAmt(b.total.effect)}</b></td><td></td><td class="n" data-l="${ITEM_COLS[6]}"><b>${amt(b.total.close)}</b></td></tr></tbody></table></div>`;
}

function carryYearsHtml(name: string, ys: CarryYear[]) {
  const label = (y: CarryYear) => `${y.year}${y.months < 12 ? `(${cnt(y.months)}달)` : ""}${y.when === "올해" ? " 올해" : ""}`;
  const why = (y: CarryYear) => (y.when === "지난 해" ? "고정자산관리대장으로 계산(작년 신고서로 확인 안 됨)" : y.when === "올해" ? "연말 추정" : "지금 차가 그대로일 때 예상");
  const C = CAR_COLS;
  const rows = ys.map((y) => `<tr${y.when === "올해" ? ' class="tb-now"' : ""} data-ft-row><td class="c-name">${label(y)}</td><td class="n" data-l="${C[1]}">${amt(y.book)}</td><td class="n" data-l="${C[2]}">${amt(y.limit)}</td><td class="n" data-l="${C[3]}">${amt(y.add)}</td><td class="n" data-l="${C[4]}">${amt(y.use)}</td><td class="clip" data-l="${C[5]}" title="${why(y)}">${why(y)}</td><td class="n" data-l="${C[6]}">${amt(y.close)}</td></tr>`).join("");
  return `<div class="grp"><h4>${esc(name)}</h4><p class="meta">한도를 넘은 감가상각비는 장부 상각이 끝난 뒤 해마다 한도만큼 비용으로 인정됩니다. 차를 팔면 남은 금액은 세무사와 확인하세요.</p>
<div class="ft-stack"><table class="tb-carry">${headHtml(CAR_COLS)}<tbody>${rows}</tbody></table></div></div>`;
}

function carryOneHtml(r: BookRow) {
  const c = r.carry!;
  return `<div class="grp"><h4>${esc(r.name)}</h4><p class="meta">${esc(r.plain)}</p>
<div class="ft-stack"><table class="tb-carry">${headHtml(ONE_COLS)}
<tbody><tr class="tb-now" data-ft-row><td class="c-name">올해</td><td class="n" data-l="${ONE_COLS[1]}">${amt(c.open)}</td><td class="n" data-l="${ONE_COLS[2]}">${amt(c.add)}</td><td class="n" data-l="${ONE_COLS[3]}">${amt(c.use)}</td><td class="clip" data-l="${ONE_COLS[4]}" title="${esc(c.openFrom)}">${esc(c.openFrom)}</td><td class="n" data-l="${ONE_COLS[5]}">${amt(c.close)}</td></tr></tbody></table></div></div>`;
}

/** 세무조정 탭 셋: 결과 · 항목별(연말 추정 | 지금까지) · 해마다 남은 금액. */
function taxBookHtml(m: ClosingModel, carForm: string) {
  const y = m.taxBookYear, n = m.taxBookNow;
  const carYears = y.rows.find((r) => r.key === "car-dep")?.carry?.years;
  const carries = [
    ...(carYears?.length ? [carryYearsHtml("업무용 승용차 감가상각비", carYears)] : []),
    ...y.rows.filter((r) => r.carry && !r.carry.years && (r.key === "carry-loss" || r.key === "carry-credit" || (r.carry.close ?? 0) > 0)).map(carryOneHtml),
  ];
  return `<h4 data-sec="세무조정" id="c-adj">세무조정 결과 · ${y.year}년 연말 추정</h4>
${taxResultHtml(y)}
<h4 data-sec="항목별">항목별 · 장부와 세법 나란히</h4>
<p class="meta">줄을 누르면 풀이와 근거 전표가 열립니다. 「세금에 주는 영향」은 더한 금액을 이 회사가 올해 걸리는 세율 구간(법인세+지방소득세)에서 뺐을 때 달라지는 세금입니다.</p>
<div class="tb-scope"><div class="grp"><h4>연말 추정</h4>${bookTableHtml(y, "y")}</div><div class="grp"><h4>1~${m.st.months}월 지금까지</h4>${bookTableHtml(n, "n")}</div></div>
${carForm}
<h4 data-sec="해마다 남은 금액">해마다 남은 금액(뒤 해에 비용으로 인정될 것)</h4>
<div class="tb-scope">${carries.join("")}</div>`;
}

const MARK = { true: "✓", false: "✗", null: "?" } as const;
function creditItem(r: CreditResult) {
  const checks = r.checks.map((c) =>
    `<li class="ck ck-${c.ok === null ? "unk" : c.ok ? "ok" : "no"}"><span class="ck-mark">${MARK[String(c.ok) as "true"]}</span>${esc(c.label)} <span class="src">${esc(c.source)}</span> <span class="meta">${esc(c.detail)}</span></li>`).join("");
  const amt = r.amount !== null && r.verdict !== "해당 없음" ? `<span class="n">${wonT(r.amount, "모름")}</span>` : "";
  return `<li class="item"><div class="item-head"><b>${esc(r.name)}</b>${amt}</div>
<p class="item-plain">${esc(r.plain)}</p><details class="lines more" data-key="cr-${esc(r.id)}"><summary>판정 근거${r.verdict === "해당 없음" ? "" : " · 계산에 입력·금액 수정"}</summary><ul class="cks">${checks}</ul>
${r.verdict === "조건 되면 가능" && r.howTo ? `<p class="howto">이렇게 하면 됩니다: ${esc(r.howTo)}</p>` : ""}
<p class="meta">${r.amount !== null ? esc(r.amountNote) + " " : ""}${lawBtn(r.ref)}</p>${lineTableHtml(r.lines)}
${r.verdict === "해당 없음" ? "" : `<div class="use-row"><label class="q"><span class="q-label">계산에</span><select data-q="cu_${esc(r.id)}"><option value="">자동(${r.inCalc ? "반영" : "제외"})</option><option value="넣음">반영</option><option value="안 넣음">제외</option></select></label>
<label class="q"><span class="q-label">금액 수정(원, 비우면 계산값)</span><input data-q="ca_${esc(r.id)}" type="number" inputmode="numeric"></label></div>`}</details></li>`;
}

function qField(q: Pick<Question, "key" | "label" | "options" | "input"> & { why?: string; affects?: string[] }) {
    const input = q.options
      ? `<select data-q="${esc(q.key)}"><option value="">미확인</option>${q.options.map((o) => `<option>${esc(o)}</option>`).join("")}</select>`
      : `<input data-q="${esc(q.key)}" type="${q.input === "date" ? "date" : "number"}" inputmode="${q.input === "number" ? "numeric" : "text"}">`;
    return `<label class="q"><span class="q-label">${esc(q.label)}</span>${input}${q.why ? `<span class="meta">${esc(q.why)}${q.affects ? ` · 걸린 후보: ${esc(q.affects.join(", "))}` : ""}</span>` : ""}</label>`;
}

function questionForm(qs: Question[], extra: string, answered: Pick<Question, "key" | "label" | "options" | "input">[]) {
  if (!qs.length && !extra && !answered.length) return "";
  const done = answered.length ? `<details class="lines" data-key="answered"><summary>답한 조건 ${cnt(answered.length)}개 — 수정</summary>${answered.map(qField).join("")}</details>` : "";
  const fields = qs.map((q) => {
    const input = q.options
      ? `<select data-q="${esc(q.key)}"><option value="">미확인</option>${q.options.map((o) => `<option>${esc(o)}</option>`).join("")}</select>`
      : `<input data-q="${esc(q.key)}" type="${q.input === "date" ? "date" : "number"}" inputmode="${q.input === "number" ? "numeric" : "text"}">`;
    return `<label class="q"><span class="q-label">${esc(q.label)}</span>${input}<span class="meta">${esc(q.why)} · 걸린 후보: ${esc(q.affects.join(", "))}</span></label>`;
  }).join("");
  return `<details class="ask" data-key="questions"><summary>모르는 조건 ${cnt(qs.length)}개 답하기</summary><form class="closing-form questions">${fields}${extra}${done}
<button type="submit" class="tool-btn">답 저장하고 다시 판정</button></form></details>`;
}

const CHECK_STATE = { ok: "통과", fail: "불일치", unknown: "미확인" } as const;
/** 결산 숫자 점검: 어긋남이 먼저 보이게. 회사 숫자를 밖으로 보내지 않고 이 화면에서 맞는지 본다. */
function selfCheckHtml(m: ClosingModel) {
  const rank = { fail: 0, unknown: 1, ok: 2 } as const;
  const items = [...m.selfCheck].sort((a, b) => rank[a.status] - rank[b.status]).map((c) =>
    `<li class="check is-${c.status}"><span class="check-state">${CHECK_STATE[c.status]}</span><span class="check-title">${esc(c.title)}</span><span class="check-note">${esc(c.detail)}</span></li>`).join("");
  return `<div class="closing-check"><h4>결산 숫자 점검</h4><ul class="check-list">${items}</ul></div>`;
}

/** 부분 안을 제목(h3)마다 나눈다. 한 번에 한 묶음만 보이고, 위에 묶음 이름 줄, 아래에 「다음」 단추. */
export function splitSecs(body: string): { id: string; title: string; html: string }[] {
  // 묶음 머리: h3, 또는 묶음 이름을 적은 h4(data-sec="묶음 이름").
  const re = /<(?:h3|h4 data-sec="([^"]*)")(?: id="([^"]*)")?>([\s\S]*?)<\/h[34]>/g, marks: { at: number; id: string; title: string }[] = [];
  for (let m = re.exec(body); m; m = re.exec(body)) marks.push({ at: m.index, id: m[2] || `s${marks.length}`, title: m[1] || shortTitle(m[3]!.replace(/<[^>]+>/g, "")) });
  return marks.map((k, i) => ({ id: k.id, title: k.title, html: (i === 0 ? body.slice(0, k.at) : "") + body.slice(k.at, marks[i + 1]?.at ?? body.length) }));
}
/** 묶음 이름 줄에 쓸 짧은 이름: 괄호·쌍점 뒤는 뺀다(너무 짧아지면 그대로). */
export function shortTitle(t: string): string {
  const cut = t.replace(/\s*[:(（].*$/, "").trim();
  return cut.length >= 4 ? cut : t;
}

/** 감가상각비: 어디서 온 금액인지·자산·점검과 직접 넣기. */
function depHtml(m: ClosingModel) {
  const d = m.depChoice;
  const rows = d.assets.map((a) => `<tr><td>${esc(a.name)}</td><td>${esc(a.account ?? "미확인")}</td><td>${esc(day(a.acquired))}</td><td class="n">${wonT(a.cost, "모름")}</td><td class="n">${wonT(a.annual, "모름")}</td></tr>`).join("");
  return `<h3 id="c-dep">감가상각비</h3>
<p>한 해 <b>${wonT(d.annual, "모름")}</b>${d.car !== null ? ` (그중 차량 ${wonT(d.car, "모름")})` : ""} <span class="tag">${esc(d.source)}</span></p>
<p class="meta">${esc(d.why)}. 고르는 순서: 직접 입력 → 위하고 고정자산관리대장(확장 0.9.5로 모음) → 장부로 계산 → 작년 장부.</p>
${d.checks.map((c) => `<p class="meta">${esc(c)}</p>`).join("")}
${rows ? `<details class="lines"><summary>자산 ${cnt(d.assets.length)}개</summary><table><thead><tr><th>자산</th><th>계정</th><th>취득일</th><th class="n">취득가</th><th class="n">올해 상각비</th></tr></thead><tbody>${rows}</tbody></table></details>` : ""}
${form("감가상각비 직접 입력(비우면 위 순서대로 자동)", field("depAnnual", "한 해 감가상각비(원)", undefined, "number") + field("depCar", "그중 차량운반구(원)", undefined, "number", "승용차 한도 계산에 사용합니다."))}`;
}

/** 작년 법인세 신고서 칸: 감면율·넘어온 공제·승용차 넘은 감가상각비·중간예납에 씀. 예전 프로그램 파일로 채울 수 있다. */
function priorHtml(m: ClosingModel) {
  const fields = PRIOR_FIELDS.map(([k, , label]) => field(`pr_${k}`, label, undefined, "number")).join("") + field("pr_interim", `${m.st.year}년 중간예납세액(원)`, undefined, "number");
  return `<h3 id="c-prior">작년(${m.st.year - 1}) 법인세 신고서</h3>
<p class="meta">${m.prior ? "넣은 칸으로 감면율·넘어온 공제·승용차 넘은 감가상각비·중간예납을 셉니다." : "비어 있습니다. 신고서 숫자를 넣거나 예전 프로그램 파일을 선택하세요."} 파일은 이 브라우저에서만 읽습니다.</p>
<p class="import"><label class="tool-btn">예전 프로그램 입력 파일 한꺼번에 선택<input type="file" accept=".csv,text/csv" multiple data-import="old" hidden></label> <span class="meta">입력 폴더의 법인세신고·고정자산·주주·배당설정·신용평가 파일을 함께 선택하면 파일 이름으로 갈라 반영합니다.</span> <span class="meta" data-import-note></span></p>
<p class="import"><label class="tool-btn">법인세신고.csv 선택<input type="file" accept=".csv,text/csv" data-import="corptax" hidden></label>
<label class="tool-btn">고정자산.csv 선택<input type="file" accept=".csv,text/csv" data-import="fixedassets" hidden></label> <span class="meta" data-import-note></span></p>
<details class="lines" data-key="prior"><summary>신고서 칸 ${cnt(PRIOR_FIELDS.length + 1)}개 보기·수정</summary>${form("작년 신고서", fields)}</details>`;
}

/** 납부 일정(자금 예상 출금에 같이 들어감). */
function scheduleHtml(m: ClosingModel) {
  if (!m.schedule.length && !m.paidTax.length) return "";
  const paidRows = m.paidTax.map((x) => {
    const diff = x.expected === null ? null : x.amount - x.expected;
    const state = diff === null ? "견줄 값 없음" : Math.abs(diff) <= 10 ? "맞음" : "차이";
    return `<tr><td class="d">${esc(day(x.date))}</td><td>${esc(`${x.kind} ${x.forYear}`)}${x.expected !== null || x.byDate ? `<div class="meta">${esc(x.how)}</div>` : ""}</td><td class="n">${wonT(x.amount, "모름")}</td><td class="n">${x.expected === null ? "—" : wonT(x.expected, "모름")}</td><td><span class="tag${state === "맞음" ? "" : " is-check"}">${state}</span>${diff !== null && state === "차이" ? `<div class="meta">${wonT(diff, "모름")}</div>` : ""}</td></tr>`;
  }).join("");
  const paid = m.paidTax.length ? `<h4>올해 실제로 낸 법인세</h4>
<p class="meta">장부의 납부 전표(미지급세금 261, 선납세금 136)에서 읽은 금액과, 작년 신고서 값으로 계산한 금액을 비교합니다. 법인세와 지방소득세는 납부처 코드로 가릅니다.</p>
<table><thead><tr><th>납부일</th><th>세금</th><th class="n">실제 납부</th><th class="n">신고서로 계산</th><th>상태</th></tr></thead><tbody>${paidRows}</tbody></table>
${m.paidTax.some((x) => x.expected === null) ? `<p class="meta">아래 「작년 신고서」에 총부담세액·기납부세액·지방소득세를 입력하면 비교합니다.</p>` : ""}` : "";
  return `<h3 id="c-schedule">납부 일정</h3>${m.schedule.length ? `<table><thead><tr><th>날짜</th><th>세금</th><th class="n">금액</th><th>상태</th></tr></thead><tbody>${m.schedule.map((x) =>
    `<tr><td class="d">${esc(day(x.date))}</td><td>${esc(x.label)}<div class="meta">${esc(x.how ?? "")}</div></td><td class="n">${wonT(x.amount, "모름")}</td><td class="d">${x.direction === "in" ? "환급 예정" : x.paid ? "납부 완료" : "납부 예정"}</td></tr>`).join("")}</tbody></table>
<p class="meta">납부 예정 세금은 자금 예상의 예상 출금에 들어갑니다.${m.schedule.some((x) => x.direction === "in") ? " 환급은 받는 날을 몰라 자금 예상에 넣지 않습니다." : ""} 중간예납은 ${wonT(interimMin(m.st.year))} 미만이면 없습니다. 기한이 휴일이면 다음 영업일까지입니다.</p>` : ""}
${paid}`;
}

/** 감면·공제 계산 결과(쓴 것·다음 해로 넘어가는 것). */
function creditCalcHtml(m: ClosingModel) {
  const e = m.yearEnd;
  if (!e.creditLines.length) return `<p class="meta">계산에 반영한 감면·공제가 없습니다.</p>`;
  return `<table><thead><tr><th>계산에 반영한 것</th><th class="n">금액</th><th class="n">사용액</th><th>농특세</th></tr></thead><tbody>${e.creditLines.map((c) =>
    `<tr><td>${esc(c.name)}</td><td class="n">${wonT(c.amount, "모름")}</td><td class="n">${wonT(c.used, "모름")}</td><td>${c.nong ? pctT(rule<number>("농어촌특별세율", m.st.year).value) : "없음"}</td></tr>`).join("")}</tbody></table>
<p class="meta">산출세액 ${wonT(e.computed, "모름")} − 최저한세 ${wonT(Math.min(e.minTaxFloor, e.computed), "모름")}까지 씀. 농어촌특별세 ${wonT(e.nong, "모름")}. 다음 해로 넘어가는 공제 ${wonT(e.carryNext, "모름")}.</p>`;
}

/** 주주 칸: 한 줄에 한 명. 회사 급여는 장부 급여 줄의 사원 코드로 고른다. */
function shareholderHtml(m: ClosingModel) {
  const empOpts = (sel: string) => [`<option value="">미확인</option>`, `<option value="${NO_WAGE}"${sel === NO_WAGE ? " selected" : ""}>${termShow(NO_WAGE)}</option>`,
    ...m.employees.map((e) => `<option value="${esc(e.code)}"${sameEmp(sel, e.code) ? " selected" : ""}>[${esc(e.code)}] ${esc(e.name)} · 연 ${wonT(e.paid, "모름")}</option>`),
    `<option${sel === OWN_WAGE ? " selected" : ""}>${OWN_WAGE}</option>`].join("");
  const v = (n: number | null) => (n === null ? "" : String(n));
  const row = (i: number, r: ClosingModel["shareholderForm"][number] | null) => `<fieldset class="sh-row" data-sh-row="${i}"><details class="lines" data-key="sh-${i}"${r?.name ? "" : " open"}><summary>주주 ${i + 1}${r?.name ? ` · ${esc(r.name)} · 지분 ${r.share == null ? "모름" : pctPtT(r.share, 4)}` : ""}</summary>
<label class="q"><span class="q-label">이름</span><input data-q="sh_${i}_name" value="${esc(r?.name ?? "")}"></label>
<label class="q"><span class="q-label">지분율(%)</span><input data-q="sh_${i}_share" type="number" inputmode="decimal" value="${esc(v(r?.share ?? null))}"></label>
<label class="q"><span class="q-label">미성년</span><select data-q="sh_${i}_minor"><option value="">미확인</option><option${r?.minor === "아니오" ? " selected" : ""}>아니오</option><option${r?.minor === "예" ? " selected" : ""}>예</option></select></label>
<label class="q"><span class="q-label">회사 급여(장부 급여 행의 사원)</span><select data-q="sh_${i}_wage">${empOpts(r?.wage ?? "")}</select></label>
<label class="q"><span class="q-label">직접 입력한 연 급여(원)</span><input data-q="sh_${i}_wageAmt" type="number" inputmode="numeric" value="${esc(v(r?.wageAmt ?? null))}"></label>
<label class="q"><span class="q-label">다른 금융소득(원)</span><input data-q="sh_${i}_fin" type="number" inputmode="numeric" value="${esc(v(r?.fin ?? null))}"></label>
<label class="q"><span class="q-label">기타 종합소득(원)</span><input data-q="sh_${i}_other" type="number" inputmode="numeric" value="${esc(v(r?.other ?? null))}"></label>
<button type="button" class="tool-btn" data-sh-del>이 주주 빼기</button></details></fieldset>`;
  const rows = m.shareholderForm.map((r, i) => row(i, r)).join("");
  return `<form class="closing-form shareholders" data-clear="sh_,shareholders"><h4>주주</h4>
<p class="import"><label class="tool-btn">주주.csv 선택<input type="file" accept=".csv,text/csv" data-import="shareholders" hidden></label> <span class="meta" data-import-note></span></p>
<div class="sh-rows">${rows}</div><template data-sh-template>${row(999, null)}</template>
<button type="button" class="tool-btn" data-sh-add>주주 더하기</button>
${m.shareholderWarnings.map((w) => `<p class="tool-warn">${esc(w)}</p>`).join("")}
${field("cashDividend", "실제로 할 현금배당(원, 비우면 권장액)", undefined, "number")}
<button type="submit" class="tool-btn">저장하고 재계산</button></form>`;
}

const payoutWords = (y: number): [string, string][] => [
  ["배당", "회사가 세금(법인세)을 내고 남은 이익을 주주에게 지분율대로 지급하는 금액입니다. 회사 비용이 아닙니다."],
  ["급여(상여)", "회사에서 임직원에게 지급하는 보수입니다. 회사 비용이 되어 법인세가 줄지만, 수령인은 근로소득세와 건강보험료를 납부합니다."],
  ["법인세", `회사가 번 이익에 내는 세금입니다. 지방소득세(법인세의 ${pctT(corpLocalRate(y))})가 함께 붙습니다.`],
  ["금융소득 종합과세", `한 사람의 이자·배당이 한 해 ${wonT(rule<number>("금융소득기준", y).value)}을 넘으면 넘는분을 급여 같은 다른 소득과 합쳐 높은 세율로 세금을 매깁니다. 넘지 않으면 ${pctT(dividendLineRate(y))}만 떼고 끝납니다.`],
  ["배당가산(Gross-up)·배당세액공제", `회사가 이미 법인세를 낸 이익이라, 종합과세되는 배당에는 ${pctT(rule<number>("배당가산율", y).value)}를 더해 세금을 계산한 뒤 그만큼을 세금에서 빼 줍니다(두 번 내는 것을 줄이는 장치).`],
  ["근로소득공제·근로소득세액공제", "급여에서 일정 금액을 제외하고 세금을 계산하고(공제), 계산된 세금에서 다시 조금 빼 주는 것(세액공제)입니다."],
  ["미처분이익잉여금", "회사가 번 이익 가운데 아직 배당하지 않고 회사에 남겨 둔 이익입니다."],
];
const PAYOUT_ASK = [
  "임원 상여가 정관·주주총회에서 정한 임원 보수 한도와 지급 기준 안에 있는지(넘으면 회사 비용으로 인정되지 않습니다).",
  "주주마다 부양가족·카드·보험 같은 다른 공제를 반영했을 때 실제 세금.",
  "국민연금·고용보험과, 회사 급여를 받지 않는 주주의 건강보험(지역가입자·피부양자 자격).",
  "법인세 감면·공제와 최저한세를 반영했을 때 회사가 실제로 덜 내는 법인세.",
  "지분율과 다르게 주는 배당(차등배당)은 증여로 볼 수 있어 계산하지 않았습니다.",
];

/** 배당과 급여(상여) 견주기: 한 줄 결론 → 까닭 → 근거 표 → 할 일 → 쉬운 뜻 → 세무사 확인. */
function payoutHtml(m: ClosingModel) {
  const p = m.payout;
  if (!p) return "";
  const words = payoutWords(m.st.year);
  const head = `<p class="payout-head"><b>${esc(p.headline)}</b></p>`;
  const list = (xs: string[], cls = "") => (xs.length ? `<ul class="notes">${xs.map((t) => `<li${cls ? ` class="${cls}"` : ""}>${esc(t)}</li>`).join("")}</ul>` : "");
  if (!p.scenarios.length) return `<div class="payout">${head}${list(p.why)}${list(p.todo)}</div>`;
  const S = p.scenarios;
  const th = S.map((s) => `<th class="n">${esc(s.label)}${s.key === p.best ? ` <span class="tag">권장</span>` : ""}</th>`).join("");
  const tr = (label: string, f: (s: (typeof S)[number]) => number, strong = false) =>
    `<tr${strong ? ' class="sum"' : ""}><td>${esc(label)}</td>${S.map((s) => `<td class="n">${wonT(f(s), "모름")}</td>`).join("")}</tr>`;
  const who = S.map((s) => `<h5>${esc(s.label)}</h5><table class="payout-who"><thead><tr><th>주주</th><th class="n">수령액</th><th class="n">세금·보험료</th><th class="n">세후 수령액</th></tr></thead><tbody>${s.people.map((r) =>
    `<tr><td>${esc(r.name)}<div class="meta">배당 ${wonT(r.dividend, "모름")} · 급여 ${wonT(r.bonus, "모름")} · 소득세 ${wonT(r.tax, "모름")} · 건강보험 ${wonT(r.insurance, "모름")}</div></td><td class="n">${wonT(r.dividend + r.bonus, "모름")}</td><td class="n">${wonT(r.tax + r.insurance, "모름")}</td><td class="n">${wonT(r.net, "모름")}</td></tr>`).join("")}</tbody></table>`).join("");
  return `<div class="payout">${head}
${list(p.why)}
<table class="payout-table"><thead><tr><th>회사 지출액 ${wonT(p.budget, "모름")} 기준</th>${th}</tr></thead><tbody>
${tr("회사가 내는 법인세·지방소득세", (s) => s.corpTax)}
${tr("주주가 내는 소득세·지방소득세", (s) => s.personTax)}
${tr("건강보험료(회사·본인)", (s) => s.companyIns + s.personIns)}
${tr("세금·보험료 합", (s) => s.cost)}
${tr("주주 세후 수령액", (s) => s.net, true)}
</tbody></table>
<details class="lines" data-key="payout-who"><summary>주주별로 보기</summary>${who}</details>
<h4>할 일</h4>${list(p.todo)}
<details class="lines" data-key="payout-basis"><summary>계산에 사용한 가정 ${cnt(p.assumptions.length)}개</summary>${list(p.assumptions, "meta")}</details>
<details class="lines" data-key="payout-words"><summary>용어 설명 ${cnt(words.length)}개</summary><dl class="tax-words">${words.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl></details>
<details class="lines" data-key="payout-ask"><summary>세무사에게 확인할 것 ${cnt(PAYOUT_ASK.length)}개</summary>${list(PAYOUT_ASK)}</details></div>`;
}

const ORDER: Verdict[] = ["해당", "확인 필요", "조건 되면 가능", "해당 없음"];

/** 결산 단계(사이트 틀 2 시안: 왼쪽 단계 목록, 한 번에 하나만 보임). 순서 = 결산하는 순서. */
export const PARTS = [["law", "세법 기준"], ["tax", "법인세"], ["credits", "감면·공제"], ["cash", "현금흐름"], ["credit", "잉여금·배당·신용평가"], ["budget", "예산·보고"], ["pay", "세금 납부·신고 일정"]] as const;
export type Part = (typeof PARTS)[number][0];

/** payHtml: 「세금 납부」 부분(closing/taxes.ts renderTaxes). */
/** lawHtml: 「세법 기준」 부분(closing/lawview.ts renderLaw). */
/** payNote: 「세금 납부」 단계 목록의 상태 한 줄(다음 낼 세금). */
export function renderClosing(m: ClosingModel, part: Part = "tax", payHtml = "", lawHtml = "", log: EstimateLog[] = [], payNote = "", secs: Partial<Record<Part, string>> = {}): string {
  const { st, credits } = m;
  const groups = ORDER.map((v) => {
    const xs = credits.results.filter((r) => r.verdict === v);
    if (!xs.length) return "";
    const body = `<ul class="items">${xs.map(creditItem).join("")}</ul>`;
    return v === "해당 없음"
      ? `<details class="grp"><summary><h4>해당 없음 ${cnt(xs.length)}개</h4></summary>${body}</details>`
      : `<div class="grp"><h4>${v} ${cnt(xs.length)}개</h4>${body}</div>`;
  }).join("");
  const taxQs = [
    `<label class="q"><span class="q-label">앞 해에서 넘어온 결손금(원, 없으면 0)</span><input data-q="carryLoss" type="number" inputmode="numeric"><span class="meta">과세표준에서 제외합니다(법인세법 13조).</span></label>`,
    st.officerLoan > 0 ? `<label class="q"><span class="q-label">가지급금이 대표·임직원 대여금인가요?</span><select data-q="officerLoan"><option value="">모름</option><option>예</option><option>아니오</option></select><span class="meta">그렇다면 인정이자를 이익에 더합니다.</span></label>` : "",
  ].join("");
  const warn = [
    m.hasOpening ? "" : "초기이월 자료가 없어 재무상태(매출채권·차입금·선납세금)가 덜 맞을 수 있습니다.",
  ].filter(Boolean).map((t) => `<p class="tool-warn">${t}</p>`).join("");
  const count = (v: Verdict) => credits.results.filter((r) => r.verdict === v).length;
  const payable = m.yearEnd.payable;
  const note: Record<Part, [string, "ok" | "warn" | "info"]> = {
    law: m.lawNeeds ? [`확인 필요 ${cnt(m.lawNeeds)}개`, "warn"] : ["모두 확인함", "ok"],
    tax: [`추가 납부 ${wonT(payable, "모름")}`, "info"],
    credits: count("확인 필요") ? [`해당 ${count("해당")} · 확인 필요 ${count("확인 필요")}`, "warn"] : [`해당 ${count("해당")}`, "info"],
    cash: m.cash ? [`${m.cash.year}년 현금흐름표`, "info"] : ["보류: 분개장 없음", "warn"],
    credit: [`신용등급 ${m.credit.grade.hi} ~ ${m.credit.grade.lo}`, "info"],
    budget: m.planConfirmed ? [`${m.plan.year}년 예산 확정함`, "ok"] : [`${m.plan.year}년 예산 초안(확정 전)`, "info"],
    pay: payNote ? [payNote, "warn"] : ["30일 안에 낼 세금 없음", "ok"],
  };
  const seg = PARTS.map(([k, t], i) => `<button type="button" class="cstep" data-part="${k}" aria-pressed="${k === part}" title="${i + 1}. ${t} · ${esc(note[k][0])}"><span class="cstep-n">${i + 1}</span><span class="cstep-t"><b>${t}</b><small class="is-${note[k][1]}">${esc(note[k][0])}</small></span></button>`).join("");
  // 단계 안을 제목(h3)마다 묶음으로 나눠 한 번에 하나만 보인다. 묶음 이름 줄은 위에 고정, 묶음 안만 스크롤(style.css .csec).
  const cpart = (k: Part, raw: string) => {
    // 「세금 납부」는 바깥 묶음(.taxpay)을 풀어 묶음마다 다시 씌운다.
    const wrap = /^\s*<div class="taxpay">/.test(raw) ? "taxpay" : "";
    const body = wrap ? raw.replace(/^\s*<div class="taxpay">/, "").replace(/<\/div>\s*$/, "") : raw;
    const ss = splitSecs(body);
    if (ss.length < 2) return `<div class="cpart" data-part="${k}"${k === part ? "" : " hidden"}><div class="csec${wrap ? " " + wrap : ""}">${body}</div></div>`;
    const cur = ss.some((x) => x.id === secs[k]) ? secs[k]! : ss[0]!.id;
    const nav = `<div class="subnav" role="group" aria-label="${PARTS.find(([p]) => p === k)![1]} 안 묶음">${ss.map((x) => `<button type="button" class="sub-btn" data-sec="${x.id}" aria-pressed="${x.id === cur}">${esc(x.title)}</button>`).join("")}</div>`;
    const body2 = ss.map((x, i) => `<div class="csec${wrap ? " " + wrap : ""}" data-sec-body="${x.id}"${x.id === cur ? "" : " hidden"}>${x.html}${ss[i + 1] ? `<p class="sec-next"><button type="button" class="tool-btn" data-sec="${ss[i + 1]!.id}">다음: ${esc(ss[i + 1]!.title)}</button></p>` : ""}</div>`).join("");
    return `<div class="cpart" data-part="${k}"${k === part ? "" : " hidden"}>${nav}${body2}</div>`;
  };
  const bad = m.selfCheck.filter((c) => c.status !== "ok").length;
  const more = renderMore(m);
  return `<section class="closing"><div class="block-head"><h2>결산·세금</h2><span class="meta">${esc(day(m.asOf))} 기준 · 세무사 확인 필요 추정값</span></div>
<dl class="figs">
<div class="fig"><dt>법인세 추가 납부세액<small>연말 추정</small></dt><dd>${wonT(payable, "모름")}</dd></div>
<div class="fig"><dt>감면·공제<small>해당 · 확인 필요 · 조건부</small></dt><dd>${count("해당")} · ${count("확인 필요")} · ${count("조건 되면 가능")}</dd></div>
<div class="fig"><dt>신용등급<small>추정 범위</small></dt><dd>${esc(m.credit.grade.hi)} ~ ${esc(m.credit.grade.lo)}</dd></div>
</dl>
<details class="lines chead" data-key="closing-head"><summary>${st.year}년 결산 · ${m.sme ? "중소기업" : "일반 기업"}으로 계산 · 결산 숫자 점검 ${bad ? `<b class="is-warn">${cnt(bad)}개 확인 필요</b>` : `${cnt(m.selfCheck.length)}개 통과`}${warn ? ` · <b class="is-warn">알림 있음</b>` : ""}</summary>
${selfCheckHtml(m)}${warn}
<form class="closing-form year"><label class="q"><span class="q-label">결산할 해</span><select data-q="closingYear"><option value=""${m.yearPicked ? "" : " selected"}>${m.years.length > 1 ? "기본(1월은 작년)" : "올해 지금까지"}</option>${m.years.map((y) => `<option${m.yearPicked && y === m.closingYear ? " selected" : ""}>${y}</option>`).join("")}</select></label><button type="submit" class="tool-btn">재계산</button>
<span class="meta">${m.sme ? "중소기업으로 계산" : "일반 기업으로 계산(매출이 중소기업 기준을 넘거나 계열사라고 답함)"} · 장부로 셀 수 있는 것만 반영한 추정값, 신고 전 세무사 확인</span></form></details>
<div class="csteps-wrap"><nav class="csteps" role="group" aria-label="결산 단계">${seg}</nav><div class="cdetail">
${cpart("law", lawHtml)}
${cpart("pay", payHtml)}
${cpart("tax", `<h3 id="c-tax">법인세 예상</h3>${estimateTable(m.now, m.yearEnd, st.months, remainHow(m))}
${opsHtml(m)}
${remainHtml(m)}
${scheduleHtml(m)}
${depHtml(m)}
${taxBookHtml(m, m.adjNow.some((a) => a.id === "car") ? form("업무용 승용차", field("carKind", "장부의 차량", ["승용차", "승용차 아님"], "text", "화물차·9인승 이상 승합차 등은 한도가 없습니다.") + field("carLog", "운행기록부를 쓰나요?", ["예", "아니오"], "text", "없으면 차 비용이 1대 연 15,000,000원까지만 비용입니다.")) : "")}
<h3 id="c-baddebt">대손충당금</h3><p>${esc(m.badDebt.text)}</p>
<p class="meta">매출채권(외상매출금·받을어음·미수금) ${wonT(m.badDebt.receivables, "모름")} × ${pct(m.badDebt.rate, 0)} − 이미 쌓은 ${wonT(m.badDebt.allowance, "모름")}. 쌓기로 고를 때만 법인세 연말 추정에서 제외합니다(결산 때 쌓아야 비용이 됨). ${lawBtn(m.badDebt.ref)}</p>
${m.badDebt.amount ? form("대손충당금", field("badDebtBook", "결산 때 쌓나요?", ["안 쌓음", "쌓음"])) : ""}
${priorHtml(m)}
${compareHtml(m, log)}`)}
${cpart("credits", `<h3 id="c-credits">감면·공제 후보</h3>
<p class="meta">회사 자료와 답으로 판정합니다. ✓ 맞음 · ✗ 안 맞음 · ? 미확인</p>
${creditCalcHtml(m)}
<form class="closing-form credits-use">${groups}<button type="submit" class="tool-btn">반영할 것·금액 저장하고 재계산</button></form>
<ul class="notes">${credits.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>
<h3 id="c-cq">조건 질문</h3><p class="meta">답할수록 「확인 필요」가 「해당」이나 「해당 없음」으로 정해집니다.</p>
${questionForm(credits.questions, taxQs, m.answeredQuestions) || `<p class="meta">더 물을 조건이 없습니다.</p>`}`)}
${cpart("cash", renderCash(m.cash))}
${cpart("credit", more.creditHtml + more.surplusHtml + more.divHtml)}
${cpart("budget", more.budgetHtml + more.annualHtml)}
</div></div></section>`;
}

const field = (key: string, label: string, opts?: readonly string[], kind: "number" | "text" = "text", hint = "") =>
  `<label class="q"><span class="q-label">${esc(label)}</span>${opts
    ? `<select data-q="${key}"><option value="">미확인</option>${opts.map((o) => `<option value="${esc(o)}">${esc(termShow(o))}</option>`).join("")}</select>`
    : `<input data-q="${key}" type="${kind === "number" ? "number" : "text"}"${kind === "number" ? ' inputmode="decimal"' : ""}>`}${hint ? `<span class="meta">${esc(hint)}</span>` : ""}</label>`;
const form = (title: string, body: string) =>
  `<form class="closing-form"><h4>${esc(title)}</h4>${body}<button type="submit" class="tool-btn">저장하고 재계산</button></form>`;

/** 내년 예산(순서 6): 결론 → 팀 표 → 달별 표 → 기준 넣기 → 확정 → 확정 예산과 실적 비교 → 계산 방법. */
function renderBudget(m: ClosingModel) {
  const p = m.plan, c = m.planConfirmed, cmp = m.budgetCompare;
  const same = c ? JSON.stringify(c.months) === JSON.stringify(p.months) : false;
  const teamRows = p.teams.map((t) => `<tr><td class="d">${esc(t.name)}</td><td class="n">${amt(t.actualRevenue)}</td><td class="n">${amt(t.baseRevenue)}</td><td class="n">${t.growthSet ? pctPtT(t.growth, 4) : "0%(제외)"}</td><td class="n">${amt(t.revenue)}</td><td class="n">${pct(t.rate)}<div class="meta">${t.rateFrom}</div></td><td class="n">${amt(t.gp)}</td><td class="n">${t.hires ? `${cnt(t.hires)}명(${t.hireMonth}월부터)` : "—"}</td></tr>`).join("");
  const monthRows = p.months.map((x) => `<tr><td class="d">${x.month}월</td><td class="n">${amt(x.revenue)}</td><td class="n">${amt(x.gp)}</td><td class="n">${amt(x.salary)}</td><td class="n">${amt(x.other)}</td><td class="n">${amt(x.profit)}</td></tr>`).join("");
  const teamFields = p.teams.map((t) => `<fieldset class="sh-row"><legend>${esc(t.name)}</legend>${field(`bg_g_${t.code}`, "매출 성장률(%)", undefined, "number", "비우면 회사 성장률을 사용합니다.")}${field(`bg_h_${t.code}`, "늘릴 인원(명)", undefined, "number")}${field(`bg_hm_${t.code}`, "입사 달(1~12)", undefined, "number", "비우면 1월.")}</fieldset>`).join("");
  const cr = (r: { label: string; budget: number; actual: number; diff: number; ratio: number | null }, name = r.label) =>
    `<tr><td class="d">${esc(name)}</td><td class="n">${amt(r.budget)}</td><td class="n">${amt(r.actual)}</td><td class="n">${amt(r.diff)}</td><td class="n">${r.ratio === null ? "—" : pct(r.ratio)}</td></tr>`;
  const head = `<thead><tr><th>항목(원)</th><th class="n">예산</th><th class="n">실적(장부)</th><th class="n">차이</th><th class="n">달성률</th></tr></thead>`;
  const compare = cmp ? `<h4 data-sec="실적 비교">${cmp.year}년 확정 예산과 실적(1~${cmp.uptoMonth}월 누계)</h4>
<p class="meta">${esc(day(cmp.at))}에 확정한 예산을 끝난 달까지의 장부와 견줍니다. 매출 달성률 ${cmp.company[0]!.ratio === null ? "—" : pct(cmp.company[0]!.ratio)}, 영업이익 차이 ${wonT(cmp.company[4]!.diff, "모름")}.</p>
<div class="tw"><table class="budget">${head}<tbody>${cmp.company.map((r) => cr(r)).join("")}</tbody></table></div>
<details class="lines" data-key="bg-cmp-team"><summary>팀별 ${cnt(cmp.teams.length)}곳</summary><div class="tw"><table class="budget">${head}<tbody>${cmp.teams.map((t) => cr(t.revenue, `${t.name} 매출`) + cr(t.gp, `${t.name} 팀 총이익`)).join("")}</tbody></table></div></details>
<details class="lines" data-key="bg-cmp-month"><summary>달마다 ${cnt(cmp.monthly.length)}달</summary><div class="tw"><table class="budget">${head}<tbody>${cmp.monthly.map((x) => cr(x.revenue, `${x.month}월 매출`) + cr(x.profit, `${x.month}월 영업이익`)).join("")}</tbody></table></div></details>`
    : `<h4 data-sec="실적 비교">${m.st.year}년 확정 예산과 실적</h4><p class="meta">${m.st.year}년에 확정해 둔 예산이 없어 견줄 것이 없습니다. 아래에서 ${p.year}년 예산을 확정해 두면 ${p.year}년 장부가 모일 때 매월 비교합니다.</p>`;
  return `<h3 id="c-budget">${p.year}년 예산</h3>
<p><b>${p.year}년 예산(추정): 매출 ${wonT(p.total.revenue, "모름")}, 영업이익 ${wonT(p.total.profit, "모름")}${p.total.revenue ? `(영업이익률 ${pct(p.total.profit / p.total.revenue)})` : ""}.</b> ${p.baseYear}년을 1년으로 늘린 값과 비교하면 매출 ${signedPct(p.base.revenue ? p.total.revenue / p.base.revenue - 1 : null, 1, "—")}, 영업이익 ${wonT(p.total.profit - p.base.profit, "모름")} 차이입니다.</p>
<p class="meta">사유: ${p.baseYear}년 1~${p.closedMonths}월 장부를 부서 코드로 나눠 1년으로 늘리고, 팀별 성장률·늘릴 인원과 급여 인상률·물가를 넣었습니다. ${c ? (same ? `${esc(day(c.at))}에 확정한 예산과 같습니다.` : `${esc(day(c.at))}에 확정한 예산과 다릅니다(기준이나 장부가 변경). 맞으면 다시 확정하세요.`) : "아직 확정하지 않은 초안입니다."}</p>
${p.missing.map((t) => `<p class="tool-warn">${esc(t)}</p>`).join("")}
<h4>팀별 예산</h4>
<div class="tw"><table class="budget"><thead><tr><th>팀(원)</th><th class="n">${p.baseYear}년 1~${p.closedMonths}월 매출</th><th class="n">1년 환산</th><th class="n">성장률</th><th class="n">${p.year}년 매출</th><th class="n">총이익률</th><th class="n">팀 총이익</th><th class="n">늘릴 인원</th></tr></thead><tbody>${teamRows}</tbody></table></div>
<details class="lines" data-key="bg-months"><summary>월별 예산 12개월</summary><div class="tw"><table class="budget"><thead><tr><th>월(원)</th><th class="n">매출</th><th class="n">팀 총이익</th><th class="n">급여</th><th class="n">기타 판관비</th><th class="n">영업이익</th></tr></thead><tbody>${monthRows}
<tr class="sum"><td class="d">합계</td><td class="n">${amt(p.total.revenue)}</td><td class="n">${amt(p.total.gp)}</td><td class="n">${amt(p.total.salary)}</td><td class="n">${amt(p.total.other)}</td><td class="n">${amt(p.total.profit)}</td></tr></tbody></table></div></details>
<h4 data-sec="기준 입력·확정">할 일</h4>
<ul class="notes"><li>팀마다 성장률과 늘릴 인원을 넣고 저장하면 바로 재계산합니다.</li><li>숫자가 맞으면 「이 예산으로 확정」을 누르세요. 확정한 예산은 ${p.year}년 장부가 모일 때 매월 실적과 비교합니다.</li></ul>
${form("예산 기준", [field("bg_growth", "회사 매출 성장률(%)", undefined, "number", "팀 성장률이 빈 팀에 사용합니다."), field("bg_raise", "급여 인상률(%)", undefined, "number"), field("bg_inflation", "물가 상승률(%)", undefined, "number")].join("") + teamFields)}
<p><button type="button" class="tool-btn" data-budget-confirm>${c ? "이 예산으로 다시 확정" : "이 예산으로 확정"}</button> <span class="meta" data-budget-msg>${c ? `${esc(day(c.at))} 확정` : ""}</span></p>
${compare}
<details class="lines" data-key="bg-basis"><summary>계산 방법 ${cnt(p.basis.length)}가지</summary><ul class="notes">${p.basis.map((t) => `<li class="meta">${esc(t)}</li>`).join("")}</ul></details>`;
}

/** 배당 총액별 세금표: 총액마다 늘어나는 소득세·건강보험료와 주주 실수령액, 주주별(옛 dividend.render 의 둘째 표). */
export function divLevelsHtml(d: NonNullable<ClosingModel["dividend"]>, cls = "") {
  if (!d.table.length) return "";
  const names = d.table[0]!.rows.map((r) => r.name);
  return `<h4 data-sec="총액별 세금">배당 총액별 세금·건강보험료</h4>
<p class="meta">배당 총액을 바꾸면 주주가 더 내는 소득세(지방소득세 포함)와 건강보험료가 얼마인지 봅니다. 비율이 ${pctT(d.lineRate)}를 넘는 줄부터는 떼는 세금보다 더 납부합니다.</p>
<div class="tw"><table class="div-levels${cls ? ` ${cls}` : ""}"><thead><tr><th class="n">배당 총액</th><th class="n">소득세·지방소득세</th><th class="n">건강보험료</th><th class="n">세금·보험료 합</th><th class="n">비율</th><th class="n">주주 실수령액</th>${names.map((n) => `<th class="n">${esc(n)}</th>`).join("")}</tr></thead><tbody>${d.table.map((t) =>
    `<tr${t.best ? ' class="sum"' : ""}><td class="n">${wonT(t.total, "모름")}${t.best ? ` <span class="tag">권장</span>` : ""}</td><td class="n">${wonT(t.tax, "모름")}</td><td class="n">${wonT(t.health, "모름")}</td><td class="n">${wonT(t.cost, "모름")}</td><td class="n">${pct(t.rate, 1)}</td><td class="n">${wonT(t.net, "모름")}</td>${t.rows.map((r) => `<td class="n">${wonT(r.amount, "모름")}<div class="meta">세금 ${wonT(r.tax, "모름")}${r.health ? ` · 건보 ${wonT(r.health, "모름")}` : ""}</div></td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}

function renderMore(m: ClosingModel) {
  const creditHtml = renderCredit(m);

  const surplusHtml = renderSurplus(m);

  const d = m.dividend;
  const divHtml = `<h3 id="c-dividend">배당 권장</h3>
${d ? `${payoutHtml(m)}
<h4 data-sec="배당 금액">배당 금액</h4>
<p><b>세율 ${pctT(d.lineRate)} 선 배당 총액 ${wonT(d.recommended, "모름")}</b> <span class="meta">(배당 한도 ${wonT(m.distributable, "모름")}. 현금 사정까지 본 제안은 위 「이익잉여금·배당 판단」)</span> <button type="button" class="tool-btn" data-div-print>설명 한 장 인쇄</button></p>
<table><thead><tr><th>주주</th><th class="n">배당</th><th class="n">소득세·지방소득세</th><th class="n">건강보험료</th><th class="n">비율</th></tr></thead><tbody>${d.perPerson.map((p) =>
    `<tr><td>${esc(p.name)}</td><td class="n">${wonT(p.amount, "모름")}</td><td class="n">${wonT(p.tax, "모름")}</td><td class="n">${wonT(p.health, "모름")}</td><td class="n">${pct(p.effRate, 1)}</td></tr>`).join("")}</tbody></table>
<ul class="notes">${d.why.map((t) => `<li class="meta">${esc(t)}</li>`).join("")}</ul>
${divLevelsHtml(d)}
<details class="lines" data-key="div-basis"><summary>계산에 사용한 가정 ${cnt(d.assumptions.length)}개</summary><ul class="notes">${d.assumptions.map((t) => `<li class="meta">${esc(t)}</li>`).join("")}</ul></details>`
    : `<p class="meta">주주를 반영하면 배당과 급여(상여) 가운데 세금을 다 내고 주주 손에 더 많이 남는 쪽과, 배당에 붙는 세금이 ${pctT(dividendLineRate(m.st.year))}를 넘지 않는 가장 큰 금액을 계산합니다.</p>`}
<h3 id="c-sh">주주 정보</h3>
${shareholderHtml(m)}`;

  const budgetHtml = renderBudget(m);

  const annualHtml = `<h3 id="c-annual">대표 연간 보고에 들어갈 것</h3>
<p>신용등급 추정 ${esc(m.annual.gradeRange)}</p><ol class="notes">${m.annual.todo.map((t) => `<li>${esc(t)}</li>`).join("")}</ol>
<p class="meta">대표에게는 등급 범위와 할 일만 보입니다. 세금 금액·근거는 이 화면에만 둡니다.</p>`;
  return { creditHtml, surplusHtml, divHtml, budgetHtml, annualHtml };
}
