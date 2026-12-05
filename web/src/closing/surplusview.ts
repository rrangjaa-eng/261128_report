// 「이익잉여금·배당 판단」: 한 줄 결론(배당·이월·보류) → 까닭 → 근거 표(판단 근거·함께 본 것·처분계산서·장부 대조·지난 해 처리) → 할 일 → 판단에 쓰는 값 → 처리 방법·순서·정관 → 쉬운 뜻 → 세무사에게 확인할 것.
import type { ClosingModel } from "./build";
import { ARTICLES_DATE, ARTICLE_RULES, SURPLUS_ASK, SURPLUS_CHOICES, SURPLUS_WORDS, articleTodos, closingSteps } from "./articles";
import { DIV_QUESTIONS, type SignalLevel } from "./divadvice";
import type { CloseCompare, CloseLine } from "./wehagoclose";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const won = (n: number | null) => (n === null ? "모름" : `${(Math.round(n) || 0).toLocaleString("ko-KR")}원`);
const when = (iso: string) => { const d = new Date(iso); return Number.isNaN(+d) ? "" : new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).format(d); };
const day = (d: string) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
const TAG: Record<SignalLevel, [string, string]> = { warn: ["주의", "is-check"], info: ["살펴봄", "is-in"], ok: ["양호", "is-in"], hold: ["보류", "is-check"] };
const tag = (t: string, cls = "is-in") => `<span class="tag ${cls}">${esc(t)}</span>`;

function questionsHtml() {
  const groups = [...new Set(DIV_QUESTIONS.map((q) => q.group))];
  const one = (q: (typeof DIV_QUESTIONS)[number]) => `<label class="q"><span class="q-label">${q.need ? "★ " : ""}${esc(q.label)}</span>${q.options
    ? `<select data-q="${q.key}"><option value="">${q.need ? "선택하세요" : "미확인"}</option>${q.options.map((o) => `<option>${esc(o)}</option>`).join("")}</select>`
    : `<input data-q="${q.key}" type="${q.kind === "date" ? "date" : "number"}"${q.kind === "number" ? ' inputmode="numeric"' : ""}>`}${q.hint ? `<span class="meta">${esc(q.hint)}</span>` : ""}</label>`;
  return `<form class="closing-form"><h4>판단에 사용하는 값</h4>
<p class="meta">★는 꼭 반영할 값입니다. 비어 있으면 판단하지 않고 「보류」로 둡니다. 자본금·이익준비금·당기순이익·차입금 만기·최소 보유현금은 장부와 자금 화면 값을 그대로 쓰므로 묻지 않습니다.</p>
${groups.map((g) => `<fieldset><legend>${esc(g)}</legend>${DIV_QUESTIONS.filter((q) => q.group === g).map(one).join("")}</fieldset>`).join("")}
<button type="submit" class="tool-btn">저장하고 재계산</button></form>`;
}

const signed = (n: number | null) => (n === null ? "" : n === 0 ? "0원" : `${n > 0 ? "+" : "−"}${Math.abs(Math.round(n)).toLocaleString("ko-KR")}원`);
/** 위하고 결산 화면(재무상태표·이익잉여금처분계산서) ↔ 장부 대조. 다른 줄을 먼저 보이고, 같은 줄은 접어 둔다. 받은 것이 없으면 보류 한 줄. */
export function closeChecksHtml(list: CloseCompare[]): string {
  const head = `<h4 data-sec="위하고 대조">근거: 위하고 결산 화면과 장부 대조</h4>`;
  if (!list.length) return `${head}<p>${tag("보류", "is-check")} 위하고 재무상태표·이익잉여금처분계산서를 아직 받지 않았습니다. 확장 0.10.1 이상으로 업데이트한 뒤 「지금 모으기」를 누르면 올해·작년 것을 받아 장부와 행마다 맞춰 봅니다.</p>`;
  const row = (l: CloseLine) => `<tr><td class="lbl">${esc(l.label)}${l.note ? `<br><span class="meta">${esc(l.note)}</span>` : ""}</td><td class="n">${won(l.wehago)}</td><td class="n">${won(l.ledger)}</td><td class="n">${l.diff ? signed(l.diff) : ""}</td><td>${l.same === null ? tag("비교 불가", "is-check") : l.same ? tag("일치") : tag("차이", "is-check")}</td></tr>`;
  const thead = `<thead><tr><th>항목</th><th class="n">위하고</th><th class="n">장부</th><th class="n">차이(위하고 − 장부)</th><th>판정</th></tr></thead>`;
  const one = (c: CloseCompare) => {
    const bad = c.lines.filter((l) => l.same !== true), ok = c.lines.filter((l) => l.same === true);
    const sum = c.diff ? `${tag("확인 필요", "is-check")} 다른 행 ${c.diff}개` : bad.length ? `${tag("보류", "is-check")} 비교하지 못한 행 ${bad.length}개` : tag("모두 일치");
    return `<p><b>${c.year}년 ${esc(c.kind)}</b> ${sum} · 같은 행 ${ok.length}개 <span class="meta">(${esc(when(c.at))} 받음 · 장부: ${esc(c.basis)})</span></p>
${bad.length ? `<div class="tw"><table class="est">${thead}<tbody>${bad.map(row).join("")}</tbody></table></div>` : ""}
${ok.length ? `<details class="lines" data-key="wehago-close-${c.kind === "재무상태표" ? "bs" : "surplus"}-${c.year}"><summary>같은 행 ${ok.length}개</summary><div class="tw"><table class="est">${thead}<tbody>${ok.map(row).join("")}</tbody></table></div></details>` : ""}
${c.unread.length ? `<p class="meta">읽기만 하고 비교하지 않은 줄: ${esc(c.unread.slice(0, 8).join(", "))}${c.unread.length > 8 ? ` 외 ${c.unread.length - 8}개` : ""}</p>` : ""}`;
  };
  return `${head}<p class="meta">장부(분개장·초기이월)가 기준입니다. 다르면 위하고에 전표가 더 들어갔는지, 결산 전표·처분 전표가 아직 없는지부터 봅니다.</p>${list.map(one).join("\n")}`;
}

export function renderSurplus(m: ClosingModel): string {
  const b = m.surplusBook, cur = b.cur, a = m.advice, y = cur.year;
  const stateTag = cur.state === "확정" ? tag("확정") : tag(cur.state, "is-check");
  const why: Record<string, string> = {
    "Ⅰ.": "1 − 2 + 3",
    "1. 전기이월": cur.carriedWhy,
    "2. 중간배당": "장부의 중간배당 계정(372)",
    "3. 당기순이익": cur.netWhy,
    "Ⅱ.": "장부에 이입 전표 없음",
    "Ⅲ.": "1 + 2 + 3",
    "1. 이익준비금": "현금배당 × 10%, 자본금의 절반까지(상법 458조)",
    "가. 현금배당": m.cashDividendFrom === "제안" ? "판단 제안 금액(「실제로 할 현금배당」을 입력하면 그 금액)" : "반영한 「실제로 할 현금배당」",
    "Ⅳ.": "Ⅰ + Ⅱ − Ⅲ",
  };
  const whyOf = (label: string) => { const t = label.trim(); const k = Object.keys(why).find((x) => t.startsWith(x)); return k ? why[k]! : ""; };
  const formRows = m.surplus.rows.map((r) => `<tr${/^[ⅠⅡⅢⅣ]/.test(r.label) ? ' class="sum"' : ""}><td class="lbl">${esc(r.label.trim())}${r.label.includes("당기순이익") ? ` ${stateTag}` : ""}<div class="meta">${esc(r.plain)}</div></td><td class="n">${won(r.amount)}</td><td class="lbl"><span class="meta">${esc(whyOf(r.label))}</span></td></tr>`).join("");
  const facts = a.facts.map((f) => `<tr${f.label.startsWith("=") ? ' class="sum"' : ""}><td class="lbl">${esc(f.label)}${f.note ? `<div class="meta">${esc(f.note)}</div>` : ""}</td><td class="n">${f.amount === null ? "" : won(f.amount)}</td></tr>`).join("");
  const signals = a.signals.map((s) => `<tr><td class="lbl">${esc(s.name)}</td><td class="lbl">${esc(s.text)}</td><td>${tag(...TAG[s.level])}</td></tr>`).join("");
  const past = b.years.filter((x) => x.year < y);
  const pastHtml = past.length ? `<h4>지난 해 처리</h4><div class="tw"><table><thead><tr><th>연도</th><th class="n">당기순이익</th><th class="n">처분액(배당·적립)</th><th class="n">차기이월</th><th>처분 근거</th></tr></thead><tbody>${past.map((x) =>
    `<tr><td class="d">${x.year}년</td><td class="n">${won(x.netIncome)}${x.state === "확정" ? "" : ` ${tag(x.state, "is-check")}`}</td><td class="n">${won(x.appropriated)}</td><td class="n">${won(x.next)}</td><td><span class="meta">${esc(x.dispWhy)}</span></td></tr>`).join("")}</tbody></table></div>` : "";
  const checks = b.checks.map((c) => c.same === null
    ? `<p>${tag("보류", "is-check")} ${esc(c.label)}: 한쪽 값을 알 수 없어 대조하지 못했습니다(${esc(c.note)}).</p>`
    : c.same ? `<p class="meta">장부 대조: ${esc(c.label)} ${won(c.ours)} — ${esc(c.note)}이 원 단위로 같습니다.</p>`
      : `<p>${tag("확인 필요", "is-check")} ${esc(c.label)}: 계산 ${won(c.ours)} ↔ 장부 ${won(c.ledger)} (${esc(c.note)}).</p>`).join("");
  const vouchers = cur.vouchers.length ? `<details class="lines" data-key="surplus-vouchers"><summary>근거 전표 ${cur.vouchers.length}행</summary><ul class="notes">${cur.vouchers.map((v) => `<li>${esc(day(v.date))} 전표 ${esc(v.voucher)} · ${esc(v.what)} ${won(v.amount)}</li>`).join("")}</ul></details>` : "";
  const todos = articleTodos(m.articleAnswers.rule, m.articleAnswers.cap);
  const wehagoHtml = closeChecksHtml(m.closeChecks);
  const steps = closingSteps(y, m.cashDividend > 0);
  return `<h3 id="c-surplus">이익잉여금·배당 판단</h3>
<p><b>${esc(a.head)}</b></p>
<p class="meta">${esc(a.timing)}</p>
<h4 data-pg-with>사유</h4>
<ul class="notes">${a.reasons.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>
<dl class="figs">
<div class="fig"><dt>전기이월 미처분이익잉여금</dt><dd>${won(cur.carried)}</dd></div>
<div class="fig"><dt>${y}년 당기순이익<small>${esc(cur.state)}</small></dt><dd>${won(cur.netIncome)}</dd></div>
<div class="fig"><dt>이번 주주총회 처분 대상<small>미처분이익잉여금</small></dt><dd>${won(cur.unappropriated)}</dd></div>
<div class="fig"><dt>배당 한도</dt><dd>${won(m.divLimit)}</dd></div>
</dl>
${facts ? `<h4 data-pg-with>근거: 판단 근거 표</h4><div class="tw"><table class="est"><thead><tr><th>항목</th><th class="n">금액</th></tr></thead><tbody>${facts}</tbody></table></div>
<p class="meta">계산식: 배당에 쓸 수 있는 현금 = 마감 월 말 현금·예금(장부) − 최소 보유현금 − 배당 지급일까지 낼 법인세·법인지방소득세 − 큰 지출 − 퇴직금 유보(− 연장 안 되는 차입금 만기). 권장 금액 = 배당 한도·배당에 쓸 현금·세율 15.4% 선 가운데 가장 작은 값(1,000,000원 단위).</p>` : ""}
<h4 data-pg-with>참고 자료</h4>
<div class="tw"><table><thead><tr><th>항목</th><th>숫자</th><th>판단</th></tr></thead><tbody>${signals}</tbody></table></div>
<h4 data-sec="처분계산서">근거: ${y}년 이익잉여금처분계산서(안)</h4>
<p class="meta">처분 확정일은 ${y + 1}년 3월 정기 주주총회일입니다. 당기순이익은 12월 31일 결산 전표가 장부에 들어오면 「확정」으로 바뀝니다.</p>
<div class="tw"><table class="est"><thead><tr><th>항목</th><th class="n">금액</th><th>근거</th></tr></thead><tbody>${formRows}</tbody></table></div>
${m.surplus.warnings.map((w) => `<p class="tool-warn">${esc(w)}</p>`).join("")}
${checks}${vouchers}
${pastHtml}
${wehagoHtml}
<h4 data-sec="잉여금 할 일">할 일과 효과</h4>
<ol class="notes">${todos.map((t) => `<li>${esc(t)}</li>`).join("")}</ol>
<details class="lines" data-key="surplus-q"${a.missing.length ? " open" : ""}><summary>판단에 사용하는 값${a.missing.length ? ` — 꼭 입력할 값 ${a.missing.length}개 비어 있음` : ""}</summary>${questionsHtml()}</details>
<details class="lines" data-key="surplus-choices"><summary>처리 방법 ${SURPLUS_CHOICES.length}가지(섞어서 쓸 수 있음)</summary><div class="tw"><table><thead><tr><th>방법</th><th>현금 잔액</th><th>장점</th><th>유의점</th></tr></thead><tbody>${SURPLUS_CHOICES.map(([k, c, g, w]) => `<tr><td class="lbl"><b>${esc(k)}</b></td><td>${esc(c)}</td><td class="lbl">${esc(g)}</td><td class="lbl">${esc(w)}</td></tr>`).join("")}</tbody></table></div></details>
<details class="lines" data-key="surplus-steps"><summary>결산 때 처리 순서 ${steps.length}단계</summary><ol class="notes">${steps.map(([w, t]) => `<li><b>${esc(w)}</b> · ${esc(t)}</li>`).join("")}</ol></details>
<details class="lines" data-key="surplus-articles"><summary>정관으로 본 처리 규칙 ${ARTICLE_RULES.length}개(${ARTICLES_DATE} 시행 정관)</summary><div class="tw"><table><thead><tr><th>규칙</th><th>정관</th><th>용어 설명</th></tr></thead><tbody>${ARTICLE_RULES.map(([k, c, p]) => `<tr><td class="lbl"><b>${esc(k)}</b></td><td class="lbl"><span class="meta">${esc(c)}</span></td><td class="lbl">${esc(p)}</td></tr>`).join("")}</tbody></table></div></details>
<details class="lines" data-key="surplus-words"><summary>용어 설명 ${SURPLUS_WORDS.length}개</summary><dl class="tax-words">${SURPLUS_WORDS.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl></details>
<details class="lines" data-key="surplus-ask"><summary>세무사에게 확인할 것 ${SURPLUS_ASK.length}개</summary><ul class="notes">${SURPLUS_ASK.map((t) => `<li>${esc(t)}</li>`).join("")}</ul><p class="meta">배당은 법에서 정한 한도 안에서만 할 수 있습니다. 세율·한도·이익준비금·주주총회 절차는 세무사 확인이 필요합니다.</p></details>`;
}
