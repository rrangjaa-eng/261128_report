// 결산·세금 준비 칸(본인 화면). 금액이 있으므로 기본은 접혀 있다. 모든 숫자는 세무사 확인 필요 어림값.
import type { ClosingModel } from "./build";
import type { Adjustment, LineRef, TaxEstimate } from "./corptax";
import type { CreditResult, Question, Verdict } from "./credits";
import { articleLabel, type ArticleRef } from "./lawcheck";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const won = (n: number | null) => (n === null ? "모름" : `${Math.round(n).toLocaleString("ko-KR")}원`);
const day = (d: string) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;

function lawBtn(ref: ArticleRef) {
  return `<button type="button" class="law" data-law="${esc(ref.law)}" data-jo="${ref.jo}" data-sub="${ref.sub ?? 0}">${esc(articleLabel(ref))}</button><span class="law-state"></span>`;
}
function lineTable(ls: LineRef[], max = 20) {
  if (!ls.length) return "";
  const rows = ls.slice(0, max).map((l) =>
    `<tr><td>${esc(day(l.date))}</td><td>${esc(l.voucher)}</td><td>${esc(l.accountName || l.account)}</td><td>${esc(l.remark)}</td><td class="n">${won(l.amount)}</td></tr>`).join("");
  return `<details class="lines"><summary>근거 자료 ${ls.length}줄${ls.length > max ? ` (큰 순 ${max}줄만)` : ""}</summary>
<table><thead><tr><th>날짜</th><th>전표</th><th>계정</th><th>적요</th><th class="n">금액</th></tr></thead><tbody>${rows}</tbody></table></details>`;
}

function estimateTable(a: TaxEstimate, b: TaxEstimate, months: number) {
  const rows = a.steps.map((s, i) => {
    const t = b.steps[i]!;
    const strong = s.label.startsWith("=") ? ' class="sum"' : "";
    return `<tr${strong}><td>${esc(s.label)}</td><td class="n">${won(s.amount)}</td><td class="n">${won(t.amount)}</td></tr>`;
  }).join("");
  return `<table class="est"><thead><tr><th></th><th class="n">지금까지(1~${months}월)</th><th class="n">연말 어림</th></tr></thead><tbody>${rows}</tbody></table>
<p class="meta">연말 어림은 지금까지 속도로 12달을 채운 값입니다. 감면·공제는 연말 어림에만 넣었습니다.</p>`;
}

function adjList(xs: Adjustment[]) {
  return `<ul class="items">${xs.map((x) => `<li class="item">
<div class="item-head"><span class="tag ${x.include ? "is-in" : "is-check"}">${x.include ? "넣음" : "확인 필요"}</span><b>${esc(x.name)}</b><span class="n">${won(x.amount)}</span></div>
<p class="item-plain">${esc(x.plain)}</p><p class="meta">${esc(x.why)} ${lawBtn(x.ref)}</p>${lineTable(x.lines)}</li>`).join("")}</ul>`;
}

const MARK = { true: "✓", false: "✗", null: "?" } as const;
function creditItem(r: CreditResult) {
  const checks = r.checks.map((c) =>
    `<li class="ck ck-${c.ok === null ? "unk" : c.ok ? "ok" : "no"}"><span class="ck-mark">${MARK[String(c.ok) as "true"]}</span>${esc(c.label)} <span class="src">${esc(c.source)}</span> <span class="meta">${esc(c.detail)}</span></li>`).join("");
  const amt = r.amount !== null && r.verdict !== "해당 없음" ? `<span class="n">${won(r.amount)}</span>` : "";
  return `<li class="item"><div class="item-head"><b>${esc(r.name)}</b>${amt}</div>
<p class="item-plain">${esc(r.plain)}</p><ul class="cks">${checks}</ul>
${r.verdict === "조건 되면 가능" && r.howTo ? `<p class="howto">이렇게 하면 됩니다: ${esc(r.howTo)}</p>` : ""}
<p class="meta">${r.amount !== null ? esc(r.amountNote) + " " : ""}${lawBtn(r.ref)}</p>${lineTable(r.lines)}</li>`;
}

function questionForm(qs: Question[], extra: string) {
  if (!qs.length && !extra) return "";
  const fields = qs.map((q) => {
    const input = q.options
      ? `<select data-q="${esc(q.key)}"><option value="">모름</option>${q.options.map((o) => `<option>${esc(o)}</option>`).join("")}</select>`
      : `<input data-q="${esc(q.key)}" type="${q.input === "date" ? "date" : "number"}" inputmode="${q.input === "number" ? "numeric" : "text"}">`;
    return `<label class="q"><span class="q-label">${esc(q.label)}</span>${input}<span class="meta">${esc(q.why)} · 걸린 후보: ${esc(q.affects.join(", "))}</span></label>`;
  }).join("");
  return `<form class="questions" id="closing-questions"><h4>모르는 조건 ${qs.length}개</h4>${fields}${extra}
<button type="submit" class="tool-btn">답 저장하고 다시 판정</button></form>`;
}

const ORDER: Verdict[] = ["해당", "확인 필요", "조건 되면 가능", "해당 없음"];

export function renderClosing(m: ClosingModel): string {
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
    st.unknownAccounts.length ? `종류를 모르는 계정 ${st.unknownAccounts.length}개는 빼고 셌습니다(${esc(st.unknownAccounts.slice(0, 5).join(", "))}).` : "",
    m.hasOpening ? "" : "초기이월 자료가 없어 재무상태(받을 돈·차입금·선납세금)가 덜 맞을 수 있습니다.",
  ].filter(Boolean).map((t) => `<p class="tool-warn">${t}</p>`).join("");
  return `<section class="closing"><details><summary><h2>결산·세금 준비</h2><span class="meta">${esc(day(m.asOf))} 기준 · 세무사 확인 필요 어림값 · 펼치면 금액이 보입니다</span></summary>
<p class="closing-note">아래 숫자는 장부로 셀 수 있는 것만 넣은 어림값입니다. 신고 전에 반드시 세무사 확인을 받으세요.</p>${warn}
<h3>법인세 예상</h3>${estimateTable(m.now, m.yearEnd, st.months)}
<h3>세무조정(장부 이익 → 세법 이익)</h3>${adjList(m.adjNow)}
<h3>감면·공제 후보</h3>
<p class="meta">고정 목록이 아니라 회사 자료와 답으로 판정합니다. ✓ 맞음 · ✗ 안 맞음 · ? 모름 / 자료·답·모름은 그 조건을 어디서 알았는지.</p>
${questionForm(credits.questions, taxQs)}${groups}
<ul class="notes">${credits.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>
<h3>대손충당금</h3><p>${esc(m.badDebt.text)}</p>
<p class="meta">받을 돈(외상매출금·받을어음·미수금) ${won(m.badDebt.receivables)} × ${(m.badDebt.rate * 100).toFixed(0)}% − 이미 쌓은 ${won(m.badDebt.allowance)}. 이익에서는 빼지 않았습니다. ${lawBtn(m.badDebt.ref)}</p>
<div id="closing-more"></div>
</details></section>`;
}
