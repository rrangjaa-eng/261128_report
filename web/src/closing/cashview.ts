// 「현금흐름」 부분: 현금흐름표와 풀이.
// 순서: 한 줄 결론(건강 점검) → 까닭(세 가지 질문) → 회사 상태 판정 → 근거 표(현금흐름표·이익과 현금 맞추기·달별) → 이 표로 알 수 있는 것 → 할 일과 효과 → 쉬운 뜻 → 세무사에게 물을 것.
import { ITEMS, REC, type CashStatement, type Section } from "./cashstmt";
import { GLOSSARY, SIGN_WORD, diagnose, health, improve, insights, type Level } from "./cashread";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
const signed = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(Math.round(n)).toLocaleString("ko-KR")}원`;
const day = (d: string) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
const TAG: Record<Level, [string, string]> = { ok: ["좋음", "is-in"], info: ["참고", "is-in"], warn: ["주의", "is-check"] };
const tag = (l: Level) => `<span class="tag ${TAG[l][1]}">${TAG[l][0]}</span>`;
const SEC: [Section, string, string][] = [["op", "① 본업으로 번 돈", "행사를 하고 받은 돈에서 업체·카드·급여·세금으로 나간 돈을 뺀 것"], ["inv", "② 묶어 두거나 찾은 돈", "정기예금·보증금·장비처럼 통장에서 빠져도 회사 재산으로 남는 돈"], ["fin", "③ 빌리고 갚은 돈", "은행·대표이사·주주와 주고받은 돈"]];
const ASK = [
  "세무조정계산서에 붙는 현금흐름표(간접법)와 이 표(통장 기준 직접법)의 본업·투자·재무 합계가 크게 다른 곳이 있는지",
  "정기예금·적금 가운데 만기 3개월 이내라 현금으로 봐야 하는 것이 있는지(이 표는 모두 「묶어 둔 돈」으로 봄)",
  "「그 밖의 차이」가 큰 경우 어떤 계정 때문인지",
];

export function renderCash(cf: CashStatement | null): string {
  if (!cf) return `<h3 id="c-cash">현금흐름</h3><p class="meta">보류: 분개장이 없어 현금흐름표를 만들 수 없습니다.</p>`;
  const P = cf.Y, h = health(cf), d = diagnose(cf), ins = insights(cf), imp = improve(cf);
  const span = `${cf.year}년 1월 1일~${day(cf.to)}`;
  const body = SEC.map(([s, title, sub]) => {
    const rows = ITEMS.filter(([k, sec]) => sec === s && P.cash[k] !== 0)
      .map(([k, , label, desc]) => `<tr><td class="lbl">${esc(label)}<div class="meta">${esc(desc)}</div></td><td class="n">${signed(P.cash[k])}</td></tr>`).join("");
    return `<tr class="sum"><td class="lbl">${esc(title)}<div class="meta">${esc(sub)}</div></td><td class="n">${signed(P[s])}</td></tr>${rows}`;
  }).join("");
  const table = `<div class="tw"><table class="est"><thead><tr><th>항목</th><th class="n">${cf.year}년 1~${cf.months.length}월</th></tr></thead><tbody>
<tr><td class="lbl">처음 통장 잔액(${cf.year}-01-01)</td><td class="n">${won(cf.start)}</td></tr>${body}
<tr class="sum"><td class="lbl">통장 돈이 늘거나 준 금액(① + ② + ③)</td><td class="n">${signed(P.total)}</td></tr>
<tr class="sum"><td class="lbl">끝 통장 잔액(${day(cf.to)})</td><td class="n">${won(cf.end)}</td></tr></tbody></table></div>`;
  const check = cf.diff === 0
    ? `<p class="meta">확인: 처음 잔액 + 오간 돈 = 끝 잔액(장부의 현금·예금 잔액)과 원 단위로 같습니다. 정기예금·적금은 잔액에 넣지 않았습니다.</p>`
    : `<p><span class="tag is-check">확인 필요</span> 처음 잔액 + 오간 돈이 장부의 현금·예금 잔액과 ${signed(cf.diff)} 다릅니다.</p>`;
  const alone = cf.alone.length ? `<details class="lines" data-key="cash-alone"><summary>통장 줄만 있는 전표 ${cf.alone.length}건(「그 밖의 작은 금액」에 넣음)</summary><ul class="notes">${cf.alone.slice(0, 20).map((a) => `<li>${esc(day(a.date))} 전표 ${esc(a.voucher)} · ${signed(a.amount)}</li>`).join("")}</ul><p class="meta">상대 계정 줄이 없어 돈이 왜 오갔는지 알 수 없습니다. 전표에 상대 계정을 넣으면 제자리에 나뉩니다.</p></details>` : "";
  const r = P.rec;
  const rec = `<details class="lines" data-key="cash-rec"><summary>이익과 본업 현금이 다른 까닭(이익 → 현금 맞추기)</summary><div class="tw"><table class="est"><tbody>
${REC.map(([k, label, desc]) => `<tr><td class="lbl">${esc(label)}<div class="meta">${esc(desc)}</div></td><td class="n">${signed(r[k])}</td></tr>`).join("")}
<tr><td class="lbl">그 밖의 차이<div class="meta">위 다섯 가지로 설명되지 않는 나머지(그 밖의 자산·부채 변화)</div></td><td class="n">${signed(r.other)}</td></tr>
<tr class="sum"><td class="lbl">① 본업으로 번 돈</td><td class="n">${signed(P.op)}</td></tr></tbody></table></div>
<p class="meta">계산식: 장부상 이익 + 받을 돈·줄 돈·미리 준 돈·맡아 둔 세금의 변화(대변 − 차변) = 본업 현금. 쓴 자료: 분개장 ${esc(span)} 전체 전표.</p></details>`;
  const months = `<details class="lines" data-key="cash-months"><summary>달별 흐름과 월말 잔액 ${cf.months.length}달</summary><div class="tw"><table><thead><tr><th>달</th><th class="n">① 본업</th><th class="n">② 묶어 둔 돈</th><th class="n">③ 빌리고 갚은 돈</th><th class="n">월말 잔액</th></tr></thead><tbody>
${cf.months.map((m) => `<tr><td class="d">${m.month}월</td><td class="n">${signed(m.op)}</td><td class="n">${signed(m.inv)}</td><td class="n">${signed(m.fin)}</td><td class="n">${won(m.end)}</td></tr>`).join("")}</tbody></table></div></details>`;
  const vals = [P.op, P.inv, P.fin];
  return `<h3 id="c-cash">현금흐름</h3>
<p><b>${esc(h.verdict)}</b></p>
<p class="meta">${esc(span)} 통장(현금·예금)에 실제로 들어오고 나간 돈 기준입니다. 진행 중인 달은 전표가 덜 들어왔을 수 있어 끝난 달까지만 셉니다.</p>
<h4>까닭: 건강 점검 세 가지</h4>
<ul class="items">${h.rows.map((x) => `<li>${tag(x.level)} <b>${esc(x.q)}</b><div>${esc(x.a)}</div></li>`).join("")}</ul>
<p class="meta">현금흐름표만으로는 「번 돈이 들어오는가」만 보입니다. 손익(돈을 버는가)과 잔액(버틸 돈)을 함께 봐야 해서 세 가지를 같이 봅니다.</p>
<h4>지금 회사 상태: ${esc(d.name)} ${tag(d.level)}</h4>
<p>${esc(d.what)}</p>
<ul class="notes">${SEC.map(([, t], i) => `<li>${esc(t)}: <b>${SIGN_WORD[d.signs[i]!]}</b> (${signed(vals[i]!)})</li>`).join("")}${d.why.map((w) => `<li>${esc(w)}</li>`).join("")}</ul>
<p><b>그래서</b> ${esc(d.look)}</p>
<p class="meta">판정 방법: 세 칸이 각각 들어왔는지 나갔는지의 조합으로 봅니다(${esc(d.basis)}, ${won(d.threshold)}보다 작으면 「거의 없음」). 본업 들어옴, 묶어 둔 돈 나감, 빌리고 갚은 돈 나감이 가장 건강한 조합입니다. 행사 대금은 1~2달 늦게 들어와 한 달만 보면 조합이 자주 바뀌므로 누적으로 판정합니다.</p>
<h4>근거: 현금흐름표</h4>
${table}${check}${alone}${rec}${months}
<h4>이 표로 알 수 있는 것 ${ins.length}가지</h4>
<ul class="items">${ins.map((x) => `<li>${tag(x.level)} <b>${esc(x.title)}</b><div>${esc(x.body)}</div><div class="meta">볼 것: ${esc(x.look)}</div></li>`).join("")}</ul>
<h4>할 일과 효과</h4>
${imp.length ? `<ol class="notes">${imp.map((x) => `<li><b>${esc(x.todo)}</b><div>${esc(x.why)}</div><div class="meta">이렇게 하면: ${esc(x.effect)}</div></li>`).join("")}</ol><p class="meta">이 표의 숫자에서 나온 할 일입니다. 실제로 할지는 거래처·고객과의 관계를 보고 정하세요.</p>` : `<p class="meta">지금 숫자에서 따로 권할 일은 없습니다.</p>`}
<details class="lines" data-key="cash-how"><summary>만든 기준</summary><ul class="notes">
<li>통장(현금·예금 계정) 줄이 있는 전표에서 상대 계정 줄마다 그 금액을 오간 돈으로 봅니다. 전표는 차변과 대변이 같아 다 더하면 통장 증감과 원 단위로 같습니다.</li>
<li>나누는 기준은 계정 코드와 거래처 코드입니다. 미지급금·미지급비용은 거래처로 나눕니다: 카드사(거래처 이름이 「카드사_끝번호」 모양), 급여(그 거래처 전표의 상대 줄이 급여 계정), 보수(예수금을 뗀 전표), 공단·세무서(예수금 줄이 있는 거래처), 나머지는 업체.</li>
<li>계좌 사이 이체는 들어오고 나간 것이 같아 0이 됩니다. 결산 때 손익을 옮기는 전표는 뺍니다.</li></ul></details>
<details class="lines" data-key="cash-words"><summary>쉬운 뜻 ${GLOSSARY.length}개</summary><dl class="tax-words">${GLOSSARY.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl></details>
<details class="lines" data-key="cash-ask"><summary>세무사에게 확인할 것 ${ASK.length}개</summary><ul class="notes">${ASK.map((t) => `<li>${esc(t)}</li>`).join("")}</ul></details>`;
}
