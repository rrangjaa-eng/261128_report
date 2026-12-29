// 연말 어림의 근거(남은 달 예상)와 「예상과 실제 대조」 화면 조각.
// 순서: 한 줄 결론 → 까닭 → 근거 표 → 할 일과 효과 → 쉬운 뜻 → 세무사에게 물을 것.
import { asIs } from "./yearwords";
import { howRows, howTable, say, sayHtml } from "../calc/how";
import { escapeHtmlValue as esc } from "../escape";
import type { ClosingModel } from "./build";
import { pairSteps } from "./corptax";
import { cogsHow, sgaHow, type EstimateLog } from "./remaining";
import { INVOICE_ANSWERS, INVOICE_DAYS } from "../calc/unbilled";
import { toIso } from "../calc/util";
import { opProfitCogs } from "../calc/profit";
import { amt, cnt, signedWonT, unknownNote, wonT } from "../calc/money";
const gap = (a: number | null, b: number | null) => (a === null || b === null ? null : a - b);   // 두 값 차이(어느 쪽이든 없으면 모름)

const day = toIso;

/** 연말 어림 표 아래 한 줄 설명(어떤 방법으로 셌는지). */
export function remainHow(m: ClosingModel): string {
  const r = m.remain, bm = +r.basis.slice(4, 6);
  if (r.method === "없음") return "한 해가 완료된 장부라 연말 추정은 장부 누계 그대로입니다.";
  const none = r.noIntranet ? "\n인트라넷 프로젝트 자료가 없어 남은 매출·원가는 넣지 않았습니다(판관비만)." : "";
  const upto = r.to > m.asOf ? `${day(r.to)} 날짜 전표까지` : `${day(r.to)}까지`;
  if (r.open) return `연말 추정 = 지금까지 장부(${upto}) + 아직 장부에 없는 남은 몫 예상입니다. 끝난 달이 없어 판관비는 ${r.sgaFrom ? `${r.sgaFrom.slice(0, 4)}년 ${+r.sgaFrom.slice(4, 6)}월 실제로` : `${bm}월 지금까지 속도로`} 셉니다.${none}`;
  return `연말 추정 = 지금까지 장부(${upto}) + 아직 장부에 없는 남은 몫 예상입니다. 남은 판관비는 장부가 다 들어온 마지막 달(${r.sgaFrom && +r.sgaFrom.slice(0, 4) < m.st.year ? `${r.sgaFrom.slice(0, 4)}년 ` : ""}${r.sgaMonth}월) 실제에서 그 뒤 달마다 이미 넣은 것을 뺀 값입니다.${none}`;
}

const WORDS: [string, string][] = [
  ["연말 추정", "올해가 끝났을 때의 이익과 세금을 미리 산출한 값입니다. 장부에 넣은 것은 그대로 쓰고, 아직 장부에 없는 몫만 예상해 더합니다."],
  ["견적", "인트라넷에 기재된 그 행사의 매출 금액(견적금액, 없으면 사전견적). 부가세를 제외한 금액입니다."],
  ["남은 매출", "견적에서 이미 장부에 매출로 잡힌 금액을 제외한 것. 계산서를 아직 내지 않은 매출입니다. 팀장 승인으로 정산이 끝났거나, 「이 금액으로 끝났음」이라고 답했거나, 모자란 금액이 다른 곳에 이미 잡혔거나 견적이 부가세 포함으로 적힌 프로젝트는 뺍니다."],
  ["지급 요청", "인트라넷 지급요청서 가운데 아직 장부에 없는 것. 부가세를 제외하고 원가로 계산합니다."],
  ["선급금", "먼저 냈지만 증빙이 오지 않아 장부 원가로 바뀌지 않은 금액. 행사일이 올해 말까지인 것을 올해 원가로 봅니다. 작년 행사에서 남은 선급금도 들어갑니다."],
  ["남은 실행가", "그 행사에 배정된 예산(실행가)에서 장부 원가, 판관비로 넣은 비용, 선급금, 지급 요청을 제외한 것. 앞으로 추가 출금될 원가의 추정입니다."],
];
const ASK = [
  "행사는 12월인데 세금계산서를 내년 1월에 내는 매출이 있는지(있으면 올해 매출에서 빠집니다)",
  "12월에만 나가는 비용(상여금, 연차수당, 퇴직급여 충당 등)이 있는지",
  "결산 때 한 번에 넣는 전표(감가상각비 말고도 재고·선급비용 정리 등)가 있는지",
];

/** 남은 달 예상의 근거: 결론 → 까닭 → 프로젝트 표 → 할 일 → 쉬운 뜻 → 세무사. */
export function remainHtml(m: ClosingModel): string {
  const r = m.remain;
  if (r.method !== "예상") return "";
  const net = opProfitCogs(r);
  const rows = r.projects.map((p) => `<tr><td class="c-code">${esc(p.code)}</td><td>${esc(asIs(p.name))}</td><td class="d">${esc(day(p.eventDate))}</td><td class="n">${amt(p.quote, "모름")}<div class="meta">${say(p.quoteFrom)}</div></td><td class="n">${amt(p.booked, "모름")}</td><td class="n">${amt(p.revenue, "모름")}</td><td class="n">${amt(p.requested, "모름")}${unknownNote(p.requestUnknown)}</td><td class="n">${amt(p.prepaid, "모름")}</td><td class="n">${p.budgetLeft === null ? "미확인" : amt(p.budgetLeft, "모름")}</td></tr>`).join("");
  const sum = (f: (p: (typeof r.projects)[number]) => number) => r.projects.reduce((n, p) => n + f(p), 0);
  return `<h3 id="c-remain">잔여 월 예상</h3>
<p><b>연말까지 이익이 ${wonT(Math.abs(net), "모름")} ${net >= 0 ? "더 생길" : "줄어들"} 것으로 봅니다.</b></p>
${howTable(howRows(
  ["남은 매출", r.revenue, `프로젝트 ${cnt(r.projects.filter((p) => p.revenue).length)}개의 계산서 안 낸 매출`],
  ["− 남은 원가", r.cogs, cogsHow(r.costBasis)],
  r.unknownRequests.length > 0 && ["금액을 못 읽은 지급 요청", `${cnt(r.unknownRequests.reduce((n, p) => n + p.n, 0))}건`, `남은 원가에 넣지 못함: ${r.unknownRequests.slice(0, 5).map((p) => p.code).join(", ")}${r.unknownRequests.length > 5 ? " 등" : ""}. 인트라넷에서 금액을 확인하세요.`],
  ["− 남은 판관비", r.sga, "감가상각비는 따로 반영해 제외"],
  ["판관비를 셈한 방법", sgaHow(r)],
  ["= 남은 이익", net, "영업외 손익은 예상하지 않습니다."]))}
<details class="lines" data-key="remain-rows"><summary>프로젝트 ${cnt(r.projects.length)}개 근거 보기</summary>
<div class="tw"><table><thead><tr><th>번호</th><th>행사</th><th>행사일</th><th class="n">견적</th><th class="n">장부 매출</th><th class="n">남은 매출</th><th class="n">지급 요청</th><th class="n">선급금</th><th class="n">남은 실행가</th></tr></thead><tbody>${rows}</tbody>
<tfoot><tr><td colspan="5">합계</td><td class="n">${amt(sum((p) => p.revenue), "모름")}</td><td class="n">${amt(sum((p) => p.requested), "모름")}</td><td class="n">${amt(sum((p) => p.prepaid), "모름")}</td><td class="n">${amt(sum((p) => p.budgetLeft ?? 0), "모름")}</td></tr></tfoot></table></div>
${howTable(howRows(
  ["기준", `${day(r.to)}까지의 장부`],
  ["반영한 프로젝트", "행사일이 올해 말까지인 프로젝트"],
  ["지급 요청·선급금", "모두 넣음", "작년 행사에서 남은 것도 넣음"],
  ["남은 매출·남은 실행가", `행사일이 ${day(r.basis)}의 180일 전 이후인 것만`, "관리팀·대표 승인이 끝난 프로젝트는 넣지 않음"],
  ["작은 금액", "남은 매출 100,000원 이하는 넣지 않음", "남은 실행가는 그것만 남았고 100,000원 이하일 때 넣지 않음"],
  ["장부와 연결", "프로젝트 번호(코드)로만"],
  ...([["팀장 승인", "인트라넷 팀장 승인까지 끝난 프로젝트"], ["답", `첫 화면에서 「${INVOICE_ANSWERS.done}」이라고 답한 프로젝트`], ["다른 곳", "모자란 금액이 다른 프로젝트나 코드 없는 매출에 이미 잡혔거나 견적이 부가세 포함인 프로젝트"]] as const).map(([why, note]) => {
    const xs = r.settled.filter((p) => p.why === why);
    return xs.length > 0 && (["남은 매출에서 뺀 금액", xs.reduce((n, p) => n + p.amount, 0), `${note} ${cnt(xs.length)}개(${xs.slice(0, 5).map((p) => p.code).join(", ")}${xs.length > 5 ? " 등" : ""})`] as [string, number, string]);
  }),
  r.noDate > 0 && ["넣지 못한 프로젝트", `${cnt(r.noDate)}개`, "행사일이 없음"]))}</details>
<h4>할 일과 효과</h4>
<ul class="notes"><li>${sayHtml(`인트라넷 견적금액과 행사일이 맞는지 확인하세요. 견적이 바뀌면 연말 추정 매출이 그만큼 바뀝니다.`)}</li>
<li>${sayHtml(`계산서를 더 내지 않을 프로젝트는 <a href="#today/todo">현황의 「계산서 미발행」 줄</a>에서 「${INVOICE_ANSWERS.done}」을 누르세요. 남은 매출에서 빠집니다. 줄은 행사 뒤 ${INVOICE_DAYS}일이 지나면 나옵니다. 「${INVOICE_ANSWERS.more}」이라고 답한 것은 자료 점검의 「직접 정한 것」에서 바꿉니다. 「프로젝트 차이」로 나온 것은 전표 코드나 견적을 고치면 맞춰집니다.`)}</li>
<li>올해 안에 세금계산서를 내지 않을 행사가 있으면 그만큼 올해 이익과 법인세가 줄어듭니다.</li>
<li>${sayHtml(`남은 실행가를 다 사용하지 않을 것 같으면 <a href="#closing/vals/remainCost">남은 달 원가</a>를 「지급 요청·선급금만」으로 바꿔 보세요. 지금 차이는 원가 ${wonT(sum((p) => p.budgetLeft ?? 0), "모름")}입니다.`)}</li></ul>
<details class="lines" data-key="remain-words"><summary>용어 설명 ${cnt(WORDS.length)}개</summary><dl class="tax-words">${WORDS.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${say(v)}</dd>`).join("")}</dl></details>
<details class="lines" data-key="remain-ask"><summary>세무사에게 확인할 것 ${cnt(ASK.length)}개</summary><ul class="notes">${ASK.map((t) => `<li>${say(t)}</li>`).join("")}</ul></details>`;
}

/** 예상과 실제 대조: ① 작년 장부로 한 같은 계산과 작년 신고서 ② 달마다 남긴 연말 어림 ③ 결산 확정·신고서. */
export function compareHtml(m: ClosingModel, log: EstimateLog[]): string {
  const y = m.st.year;
  const back = m.back.filter((b) => b.calc !== null || b.filed !== null);
  const worst = back.filter((b) => b.calc !== null && b.filed !== null).map((b) => ({ b, d: Math.abs(b.calc! - b.filed!) })).sort((a, b) => b.d - a.d)[0];
  const head = !back.length ? `<p><b>견줄 자료가 없어 보류합니다.</b></p><p class="meta">작년 분개장과 「작년 신고서」 항목이 있어야 비교합니다.</p>`
    : !worst ? `<p><b>${y - 1}년 계산과 신고서를 아직 비교하지 못했습니다(보류).</b></p><p class="meta">${m.back.some((b) => b.calc !== null) ? "「작년 신고서」 항목을 반영하면 비교합니다." : "작년 분개장이 없어 계산하지 못했습니다."}</p>`
    : `<p><b>${y - 1}년 장부에 같은 계산을 돌리면 신고서와 가장 큰 차이는 ${esc(worst.b.label)} ${wonT(worst.d, "모름")}입니다.</b></p><p class="meta">${sayHtml(`사유: 이 프로그램은 장부로 셀 수 있는 세무조정만 반영합니다. 차이는 세무사가 따로 반영한 조정이거나 작년 초기이월이 없어 세지 못한 것(가지급금 인정이자 등)입니다.`)}</p>`;
  const backTable = back.length ? `<div class="tw"><table><thead><tr><th>${y - 1}년</th><th class="n">이 프로그램 계산</th><th class="n">신고서</th><th class="n">차이</th></tr></thead><tbody>${m.back.map((b) =>
    `<tr><td class="lbl">${esc(b.label)}<div class="meta">${say(b.note)}</div></td><td class="n">${b.calc === null ? "—" : wonT(b.calc, "모름")}</td><td class="n">${b.filed === null ? "—" : wonT(b.filed, "모름")}</td><td class="n">${signedWonT(gap(b.calc, b.filed))}</td></tr>`).join("")}</tbody></table></div>` : "";
  const mine = log.filter((e) => e.year === y);
  const actual = m.booked;   // 결산 전표가 들어온 장부 그대로(build.ts). 전표 전에는 확정 줄을 두지 않는다.
  const f = m.filed;
  const logRows = mine.map((e) => `<tr><td class="d">${+e.month.slice(4, 6)}월<div class="meta">${esc(day(e.day))} 계산 · ${esc(day(e.basis))}까지 장부${e.method === "늘림" ? " · 12개월 환산" : ""}</div></td><td class="n">${wonT(e.pretax, "모름")}</td><td class="n">${wonT(e.base, "모름")}</td><td class="n">${wonT(e.payable, "모름")}</td><td class="n">${actual ? signedWonT(gap(e.pretax, actual.pretax)) : "—"}</td></tr>`).join("");
  const tail = `${actual ? `<tr class="sum"><td>결산 확정(${y}-12-31 장부)</td><td class="n">${wonT(actual.pretax, "모름")}</td><td class="n">${wonT(actual.base, "모름")}</td><td class="n">${wonT(actual.payable, "모름")}</td><td class="n"></td></tr>` : ""}
${f ? `<tr class="sum"><td>신고서(${y}년분)</td><td class="n">${f.bookPretax === undefined ? "—" : wonT(f.bookPretax, "모름")}</td><td class="n">${f.base === undefined ? "—" : wonT(f.base, "모름")}</td><td class="n">${f.total === undefined ? "—" : wonT(f.total, "모름")}<div class="meta">총부담세액</div></td><td class="n">${actual && f.bookPretax !== undefined ? signedWonT(gap(actual.pretax, f.bookPretax)) : ""}</td></tr>` : ""}`;
  return `<h3 id="c-compare">예상과 실제 대조</h3>
${head}
${backTable}
<h4>${y}년 매월 남긴 연말 추정</h4>
${mine.length || actual || f ? `<div class="tw"><table><thead><tr><th>계산한 달</th><th class="n">세전이익 추정</th><th class="n">과세표준 추정</th><th class="n">추가 납부세액 추정</th><th class="n">확정과 차이(세전이익)</th></tr></thead><tbody>${logRows}${tail}</tbody></table></div>` : `<p class="meta">아직 남긴 기록이 없습니다.</p>`}
<p class="meta">${sayHtml(`이 화면을 열 때마다 그달의 연말 추정을 한 행 남깁니다(동월은 마지막 값). ${actual ? "" : `${y}년이 끝나 결산 전표가 들어오면 「결산할 해」에서 ${y}년을 선택해 확정 값과의 차이를 봅니다. `}다음 해 결산에서 「${asIs("작년 신고서")}」 항목에 ${y}년 신고서 값을 반영하면 맨 아래에 붙습니다.`)}</p>
<h4>할 일과 효과</h4>
<ul class="notes"><li>${sayHtml(`차이가 큰 항목은 세무사에게 어떤 조정이 들어갔는지 물어, 해마다 되풀이되는 것이면 알려 주세요. 계산에 반영하면 올해 추정이 그만큼 가까워집니다.`)}</li>
<li>${sayHtml(`매월 추정이 크게 바뀌면 그달 견적·지급 요청·팀장 승인·계산서 답이 바뀐 것입니다. 「잔여 월 예상」의 프로젝트 표에서 확인하세요.`)}</li></ul>`;
}

/** 영업외수익을 뺀 기준과 나란히: 「법인세 예상」 표와 같은 줄로, 장부 확정분(지금까지)을 먼저 보이고 연말 어림은 그 아래.
 *  두 기준은 같은 장부·같은 계산이고 「+ 영업외수익」 줄만 0 이다(build.ts ops). 신고는 전체(장부 그대로)가 기준. */
export function opsHtml(m: ClosingModel): string {
  type E = ClosingModel["yearEnd"];
  const tax = (e: E) => e.afterCredits + e.nong + e.local;
  const table = (a: E, b: E) => `<div class="tw"><table class="est"><thead><tr><th></th><th class="n">전체(신고 기준)</th><th class="n">영업외수익 제외 기준</th><th class="n">차이</th></tr></thead><tbody>${pairSteps(a, b).map((s) => {
    const x = s.a?.amount ?? 0, y = s.b?.amount ?? 0;   // 한쪽에만 있는 줄(익금불산입)은 다른 쪽 0
    return `<tr${s.label.startsWith("=") ? ' class="sum"' : ""}><td>${esc(s.label)}</td><td class="n">${wonT(x, "모름")}</td><td class="n">${wonT(y, "모름")}</td><td class="n">${signedWonT(gap(y, x))}</td></tr>`;
  }).join("")}</tbody></table></div>`;
  const nonOp = m.now.pretax - m.nowOps.pretax;
  return `<h3 id="c-ops">영업외수익 제외 기준</h3>
<p><b>지금까지(1~${m.st.months}월) 이익에서 영업외수익 ${wonT(nonOp, "모름")}을 빼면 세전이익은 ${wonT(m.nowOps.pretax, "모름")}, 세금은 ${wonT(tax(m.nowOps), "모름")}입니다.</b></p>
<p class="meta">${sayHtml(`사유: 영업외수익(이자수익 등)은 기획팀이 행사로 낸 이익이 아니라서, 팀 성과로 볼 때는 제외하고 봅니다. 실제 신고와 납부할 세금은 「전체(신고 기준)」입니다. 두 기준은 같은 장부 값과 같은 계산(세무조정·감면·공제)을 쓰고 「+ 영업외수익」 행만 제외했습니다. 영업외비용은 빼지 않았습니다.`)}</p>
<h4 data-pg-with>지금까지(1~${m.st.months}월): 장부에 결산 때 넣을 비용까지 반영</h4>${table(m.now, m.nowOps)}
<h4 data-pg-with>연말 추정</h4><p class="meta">${sayHtml(`영업외수익 ${wonT(m.yearEnd.pretax - m.yearEndOps.pretax, "모름")}을 제외하면 연말 추정 세전이익은 ${wonT(m.yearEndOps.pretax, "모름")}, 세금은 ${wonT(tax(m.yearEndOps), "모름")}입니다. 추정하는 방법은 「2. 법인세」 줄과 같습니다.`)}</p>${table(m.yearEnd, m.yearEndOps)}`;
}
