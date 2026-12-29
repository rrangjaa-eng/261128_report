// 「현금흐름」 부분: 현금흐름표와 풀이.
// 순서: 한 줄 결론(건강 점검) → 까닭(세 가지 질문) → 회사 상태 판정 → 근거 표(현금흐름표·이익과 현금 맞추기·달별) → 이 표로 알 수 있는 것 → 할 일과 효과 → 쉬운 뜻 → 세무사에게 물을 것.
import { howTable, say, sayHtml } from "../calc/how";
import { escapeHtmlValue as esc } from "../escape";
import { ITEMS, REC, type CashStatement, type Section } from "./cashstmt";
import { GLOSSARY, NO_BALANCE, SIGN_WORD, diagnose, health, improve, insights, type Level, type SoonCash } from "./cashread";
import { toIso } from "../calc/util";
import { cnt, signedWonT, wonT } from "../calc/money";

const day = toIso;
const TAG: Record<Level, [string, string]> = { ok: ["양호", "is-in"], info: ["참고", "is-in"], warn: ["주의", "is-check"] };
const tag = (l: Level) => `<span class="tag ${TAG[l][1]}">${TAG[l][0]}</span>`;
const SEC: [Section, string, string][] = [["op", "① 영업활동 현금흐름", "행사 대금 회수액에서 협력업체·카드·급여·세금 지급액을 제외한 것"], ["inv", "② 투자활동 현금흐름", "정기예금·보증금·고정자산처럼 현금은 나가도 회사 자산으로 남는 지출과 그 회수액"], ["fin", "③ 재무활동 현금흐름", "금융기관·대표이사·주주와의 자금 거래(차입·상환·증자·배당)"]];
const ASK = [
  "세무조정계산서에 붙는 현금흐름표(간접법)와 이 표(예금 입출금 기준 직접법)의 영업·투자·재무활동 합계가 크게 다른 곳이 있는지",
  "정기예금·적금 가운데 만기 3개월 이내라 현금성자산으로 분류해야 하는 것이 있는지(이 표는 모두 투자활동으로 분류)",
  "「기타 자산·부채 증감」이 큰 경우 어떤 계정 때문인지",
];

const itemRows = (cf: CashStatement, s: Section) => ITEMS.filter(([k, sec]) => sec === s && cf.Y.cash[k] !== 0)
  .map(([k, , label, desc]) => `<tr><td class="lbl">${esc(label)}<div class="meta">${say(desc)}</div></td><td class="n">${signedWonT(cf.Y.cash[k])}</td></tr>`).join("");
/** 세 갈래(영업·투자·재무활동) 가운데 하나의 항목별 표. */
export const sectionHtml = (cf: CashStatement, s: Section) => `<p class="meta">${say(SEC.find(([k]) => k === s)![2])}</p><div class="tw"><table class="est"><thead><tr><th>항목</th><th class="n">${cf.year}년 1~${cf.months.length}월</th></tr></thead><tbody>${itemRows(cf, s)}</tbody></table></div>`;

export function renderCash(cf: CashStatement | null, soon?: SoonCash | null): string {
  if (!cf) return `<h3 id="c-cash">현금흐름</h3><p class="meta">보류: 분개장이 없어 현금흐름표를 만들 수 없습니다.</p>`;
  const P = cf.Y, h = health(cf, soon), d = diagnose(cf), ins = insights(cf), imp = improve(cf);
  const span = `${cf.year}년 1월 1일~${day(cf.to)}`;
  const body = SEC.map(([s, title, sub]) => {
    const rows = itemRows(cf, s);
    return `<tr class="sum"><td class="lbl">${esc(title)}<div class="meta">${say(sub)}</div></td><td class="n">${signedWonT(P[s])}</td></tr>${rows}`;
  }).join("");
  const table = `<div class="tw"><table class="est"><thead><tr><th>항목</th><th class="n">${cf.year}년 1~${cf.months.length}월</th></tr></thead><tbody>
<tr><td class="lbl">기초 현금 잔액(${cf.year}-01-01)</td><td class="n">${wonT(cf.start, "모름")}</td></tr>${body}
<tr class="sum"><td class="lbl">현금 증감(① + ② + ③)</td><td class="n">${signedWonT(P.total)}</td></tr>
<tr class="sum"><td class="lbl">기말 현금 잔액(${day(cf.to)})</td><td class="n">${wonT(cf.end, "모름")}</td></tr></tbody></table></div>`;
  const check = cf.end === null ? `<p><span class="tag is-check">확인 필요</span> ${NO_BALANCE}</p>` : cf.diff === 0
    ? `<p class="meta">${sayHtml(`확인: 기초 잔액 + 현금 증감 = 기말 잔액(장부의 현금·예금 잔액)과 원 단위로 같습니다. 정기예금·적금은 현금 잔액에 포함하지 않았습니다.`)}</p>`
    : `<p><span class="tag is-check">확인 필요</span> 기초 잔액 + 현금 증감이 장부의 현금·예금 잔액과 ${signedWonT(cf.diff)} 다릅니다.</p>`;
  const alone = cf.alone.length ? `<details class="lines" data-key="cash-alone"><summary>상대 계정이 없는 예금 전표 ${cnt(cf.alone.length)}건(「기타 영업활동」으로 분류)</summary><ul class="notes">${cf.alone.slice(0, 20).map((a) => `<li>${esc(day(a.date))} 전표 ${esc(a.voucher)} · ${signedWonT(a.amount)}</li>`).join("")}</ul><p class="meta">${sayHtml(`상대 계정이 없어 입출금 사유를 알 수 없습니다. 전표에 상대 계정을 입력하면 해당 항목으로 분류됩니다.`)}</p></details>` : "";
  const r = P.rec;
  const rec = `<details class="lines" data-key="cash-rec"><summary>세전이익과 영업활동 현금흐름의 차이 조정</summary><div class="tw"><table class="est"><tbody>
${REC.map(([k, label, desc]) => `<tr><td class="lbl">${esc(label)}<div class="meta">${say(desc)}</div></td><td class="n">${signedWonT(r[k])}</td></tr>`).join("")}
<tr><td class="lbl">기타 자산·부채 증감<div class="meta">위 다섯 항목으로 설명되지 않는 나머지</div></td><td class="n">${signedWonT(r.other)}</td></tr>
<tr class="sum"><td class="lbl">① 영업활동 현금흐름</td><td class="n">${signedWonT(P.op)}</td></tr></tbody></table></div>
<p class="meta">${sayHtml(`계산식: 세전이익 + 매출채권·미지급금·선급금·부가세·예수금의 증감(대변 − 차변) = 영업활동 현금흐름. 사용한 자료: 분개장 ${esc(span)} 전체 전표.`)}</p></details>`;
  const months = `<details class="lines" data-key="cash-months"><summary>월별 현금흐름과 월말 잔액 ${cnt(cf.months.length)}달</summary><div class="tw"><table><thead><tr><th>월</th><th class="n">① 영업활동</th><th class="n">② 투자활동</th><th class="n">③ 재무활동</th><th class="n">월말 잔액</th></tr></thead><tbody>
${cf.months.map((m) => `<tr><td class="d">${m.month}월</td><td class="n">${signedWonT(m.op)}</td><td class="n">${signedWonT(m.inv)}</td><td class="n">${signedWonT(m.fin)}</td><td class="n">${wonT(m.end, "모름")}</td></tr>`).join("")}</tbody></table></div></details>`;
  const vals = [P.op, P.inv, P.fin];
  return `<h3 id="c-cash">현금흐름</h3>
<p><b>${esc(h.verdict)}</b></p>
<p class="meta">${sayHtml(`${esc(span)} 현금·예금 계정의 실제 입출금 기준입니다. 진행 중인 달은 전표가 덜 입력되었을 수 있어 마감된 달까지만 집계합니다.`)}</p>
<h4 data-pg-with>사유: 재무 건전성 점검 3항목</h4>
<ul class="items">${h.rows.map((x) => `<li>${tag(x.level)} <b>${esc(x.q)}</b><div>${say(x.a)}</div>${x.how ? howTable(x.how) : ""}</li>`).join("")}</ul>
<p class="meta">${sayHtml(`현금흐름표만으로는 현금 창출력만 보입니다. 수익성(손익)과 유동성(현금 잔액)을 함께 봐야 해서 세 항목을 같이 점검합니다.`)}</p>
<h4 data-sec="현금흐름 유형">현금흐름 유형: ${esc(d.name)} ${tag(d.level)}</h4>
<p>${say(d.what)}</p>
<ul class="notes">${SEC.map(([, t], i) => `<li>${esc(t)}: <b>${SIGN_WORD[d.signs[i]!]}</b> (${signedWonT(vals[i]!)})</li>`).join("")}${d.why.map((w) => `<li>${say(w)}</li>`).join("")}</ul>
<p><b>대응</b> ${say(d.look)}</p>
<p class="meta">${sayHtml(`판정 방법: 영업·투자·재무활동이 각각 순유입인지 순유출인지의 조합으로 판정합니다(${esc(d.basis)}, ${wonT(d.threshold)} 미만은 「미미」). 영업활동 순유입, 투자활동 순유출, 재무활동 순유출이 가장 건전한 조합입니다. 행사 대금은 1~2개월 뒤에 회수되어 한 달만 보면 조합이 자주 바뀌므로 누적으로 판정합니다.`)}</p>
<h4 data-sec="현금흐름표">근거: 현금흐름표</h4>
${table}${check}${alone}${rec}${months}
<h4 data-sec="시사점·할 일">주요 시사점 ${cnt(ins.length)}건</h4>
<ul class="items">${ins.map((x) => `<li>${tag(x.level)} <b>${esc(x.title)}</b><div>${say(x.body)}</div><div class="meta">확인할 것: ${say(x.look)}</div></li>`).join("")}</ul>
<h4>할 일과 효과</h4>
${imp.length ? `<ol class="notes">${imp.map((x) => `<li><b>${esc(x.todo)}</b><div>${say(x.why)}</div><div class="meta">기대 효과: ${say(x.effect)}</div></li>`).join("")}</ol><p class="meta">${sayHtml(`이 표의 숫자에서 도출한 과제입니다. 실행 여부는 거래처·고객사와의 관계를 고려해 결정하세요.`)}</p>` : `<p class="meta">현재 수치에서 별도로 권장할 과제는 없습니다.</p>`}
<details class="lines" data-key="cash-how"><summary>작성 기준</summary><ul class="notes">
<li>${sayHtml(`현금·예금 계정이 있는 전표에서 상대 계정별 금액을 입출금액으로 집계합니다(직접법). 전표는 차변과 대변이 같아 합계가 현금·예금 증감과 원 단위로 일치합니다.`)}</li>
<li>${sayHtml(`분류 기준은 계정 코드와 거래처 코드입니다. 미지급금·미지급비용은 거래처로 나눕니다.`)}${howTable([["카드사", "거래처명이 「카드사_끝번호」 형식"], ["급여", "해당 거래처 전표의 상대 계정이 급여"], ["사업·기타소득", "예수금을 원천징수한 전표"], ["공단·세무서", "예수금 계정이 있는 거래처"], ["협력업체", "그 외"]])}</li>
<li>${sayHtml(`계좌 간 이체는 입금과 출금이 같아 0이 됩니다. 결산 손익 대체 전표는 제외합니다.`)}</li></ul></details>
<details class="lines" data-key="cash-words"><summary>용어 설명 ${cnt(GLOSSARY.length)}개</summary><dl class="tax-words">${GLOSSARY.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${say(v)}</dd>`).join("")}</dl></details>
<details class="lines" data-key="cash-ask"><summary>세무사에게 확인할 것 ${cnt(ASK.length)}개</summary><ul class="notes">${ASK.map((t) => `<li>${say(t)}</li>`).join("")}</ul></details>`;
}
