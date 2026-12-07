// 「신용평가 미리보기」: 한 줄 결론(추정 등급 범위) → 까닭(쉬운 설명) → 숫자 넷 → 근거 표(재무 12·차입금 만기·비재무 11·작년 평가 비교) → 할 일과 효과 → 넣는 값 → 점수 계산 방법 → 세무사 확인.
import type { ClosingModel } from "./build";
import { AREA_W, CAP, CUTS, FIN_W, NONFIN_W, UNK, type Area, type Level } from "./creditrating";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const won = (n: number) => `${(Math.round(n) || 0).toLocaleString("ko-KR")}원`;
const day = (d: string) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
const LV_SHOW: Partial<Record<Level, string>> = { 좋음: "양호", 나쁨: "미흡" };
const lvShow = (lv: Level) => LV_SHOW[lv] ?? lv;
const tag = (lv: Level | null) => (!lv || lv === "모름" ? `<span class="meta">미확인</span>` : `<span class="tag ${lv === "좋음" || lv === "보통" ? "is-in" : "is-check"}">${lvShow(lv)}</span>`);
type Field = [key: string, label: string, options?: readonly string[], kind?: "number" | "date" | "text", hint?: string];
const field = ([key, label, options, kind = "text", hint]: Field) => `<label class="q"><span class="q-label">${esc(label)}</span>${options
  ? `<select data-q="${key}"><option value="">미확인</option>${options.map((o) => `<option>${esc(o)}</option>`).join("")}</select>`
  : `<input data-q="${key}" type="${kind}"${kind === "number" ? ' inputmode="decimal"' : ""}>`}${hint ? `<span class="meta">${esc(hint)}</span>` : ""}</label>`;
const form = (title: string, note: string, fields: Field[]) =>
  `<form class="closing-form"><h4>${esc(title)}</h4>${note ? `<p class="meta">${esc(note)}</p>` : ""}${fields.map(field).join("")}<button type="submit" class="tool-btn">저장하고 재계산</button></form>`;

const NONFIN_FIELDS: Field[] = [
  ["cr_ceo", "대표 개인 신용점수", ["900 이상", "800~899", "800 미만"]],
  ["cr_delinq", "최근 1년 금융 연체(회사·대표)", ["없음", "있음"]],
  ["cr_tax", "국세·지방세·4대보험 체납", ["없음", "있음"]],
  ["cr_suit", "소송·압류·가압류", ["없음", "있음"]],
  ["cr_exp", "대표 동종업계 경력(년)", undefined, "number"],
  ["cr_cert", "인증(벤처·이노비즈 등, 없으면 「없음」)"],
  ["cr_audit", "결산 방식", ["세무사 결산", "외부감사"]],
  ["cr_site", "사업장", ["임차", "자가"], "text", "비우면 장부의 임차보증금으로 판단합니다."],
  ["prevRevenue", "작년 같은 기간(1월~기준 달) 매출(원)", undefined, "number", "작년 장부에 같은 기간이 모두 있으면 장부 값을 사용합니다."],
];
const LAST_FIELDS: Field[] = [
  ["cr_lastAgency", "평가사(예: 이크레더블)"], ["cr_lastDate", "평가일", undefined, "date"], ["cr_lastYear", "결산 연도(예: 2025)", undefined, "number"],
  ["cr_lastGrade", "등급(예: BB+)"], ["cr_lastCR", "현금흐름등급(예: CR-3)"],
  ["cr_lastDebt", "부채비율(%)", undefined, "number"], ["cr_lastEquity", "자기자본비율(%)", undefined, "number"],
  ["cr_lastBorrow", "차입금의존도(%)", undefined, "number"], ["cr_lastCurrent", "유동비율(%)", undefined, "number"],
  ["cr_lastOpm", "매출액영업이익률(%)", undefined, "number"], ["cr_lastIcr", "이자보상배율(배)", undefined, "number"],
  ["cr_lastRevenue", "매출액(원)", undefined, "number"], ["cr_lastNote", "평가서에 기재된 약점 한 행"],
];

/** 점수 한 줄: 범위가 한 점이면(미확인 항목 없음) 괄호 범위를 뺀다. */
export function scoreText(s: { mid: number; lo: number; hi: number }): string {
  const lo = Math.round(Math.min(s.lo, s.hi)), hi = Math.round(Math.max(s.lo, s.hi));
  return `점수 ${Math.round(s.mid)}점${lo === hi ? "" : `(미확인 항목에 따라 ${lo}~${hi}점)`}`;
}
export function renderCredit(m: ClosingModel): string {
  const c = m.credit, st = m.st;
  const foot = [scoreText(c.score),
    ...(c.age !== null && c.age < 3 ? ["업력 3년 미만이라 범위 아래쪽을 한 칸 더 봄"] : []),
    ...(c.last?.adj ? [`작년 실제 등급에 맞춰 ${Math.abs(c.last.adj)}칸 ${c.last.adj > 0 ? "올려" : "내려"} 보정`] : []),
    ...(c.capped ? [`연체·체납이 「있음」이라 ${CAP} 위로 보지 않음`] : [])].join(" · ");
  const areas = Object.keys(AREA_W) as Area[];
  const finRows = areas.flatMap((a) => {
    const rs = c.ratios.filter((r) => r.area === a);
    return rs.map((r, i) => `<tr>${i === 0 ? `<td class="lbl" rowspan="${rs.length}"><b>${a}</b><div class="meta">${AREA_W[a]}점</div></td>` : ""}<td class="lbl">${esc(r.name)}<div class="meta">${esc(r.formula)} · ${esc(r.plain)}</div></td><td class="n">${r.value === null ? `<span class="meta">${esc(r.why || "모름")}</span>` : esc(r.text)}</td><td class="d">${tag(r.level)}</td><td class="lbl"><span class="meta">${esc(r.threshold)}</span></td></tr>`);
  }).join("");
  const loanRows = c.loans.map((l) => `<tr><td class="lbl">${esc(l.name)}</td><td class="n">${won(l.balance)}<div class="meta">${l.balanceFrom}</div></td><td class="d">${l.due ? day(l.due) : "모름"}</td><td>${esc(l.kind || "—")}</td><td class="n">${won(l.within)}</td><td class="d">${l.status === "1년 넘음" ? esc(l.status) : `<span class="tag is-check">${esc(l.status)}</span>`}</td></tr>`).join("");
  const nonRows = c.nonfin.map((x) => `<tr><td class="lbl">${esc(x.name)}<div class="meta">${esc(x.why)}</div></td><td class="lbl">${esc(x.value)}</td><td class="d">${x.src}</td><td class="d">${tag(x.level)}</td></tr>`).join("");
  const L = c.last;
  const lastHtml = !L ? `<p class="meta">작년에 받은 평가 결과(등급·현금흐름등급·평가서의 재무비율)를 아래 「작년 평가서 값」에 반영하면, 같은 규칙으로 작년을 계산해 실제 등급과의 차이만큼 올해 범위를 보정하고 항목별로 비교합니다.</p>`
    : `<p>${esc(L.agency || "평가사")}${L.date ? ` ${esc(L.date)}` : ""} 평가(${L.year}년 결산): 등급 <b>${esc(L.gradeText || "모름")}</b>${L.cr ? ` · 현금흐름등급 ${esc(L.cr)}` : ""}</p>
<p class="meta">같은 규칙으로 작년을 계산하면 ${esc(L.mine)}${L.adj === null ? "" : L.adj === 0 ? " → 실제와 같아 보정하지 않았습니다." : ` → 실제가 ${Math.abs(L.adj)}단계 ${L.adj > 0 ? "위" : "아래"}라 올해 범위도 ${Math.abs(L.adj)}단계 ${L.adj > 0 ? "올려" : "내려"} 보정했습니다(보정 전 ${esc(c.gradeRaw.hi)} ~ ${esc(c.gradeRaw.lo)}).`}${L.note ? ` 평가서 지적 사항: ${esc(L.note)}` : ""}</p>
<div class="tw"><table><thead><tr><th>항목</th><th class="n">작년</th><th>작년 출처</th><th class="n">올해</th><th>변화</th></tr></thead><tbody>${L.rows.map((r) =>
      `<tr><td class="lbl">${esc(r.name)}</td><td class="n">${esc(r.last)} ${r.lastLevel ? tag(r.lastLevel) : ""}</td><td class="d">${esc(r.src)}</td><td class="n">${esc(r.now)} ${r.nowLevel ? tag(r.nowLevel) : ""}</td><td class="d">${r.change === "악화" ? `<span class="tag is-check">악화</span>` : esc(r.change)}</td></tr>`).join("")}</tbody></table></div>`;
  const missing = c.questions.length;
  return `<h3 id="c-credit">신용평가 미리보기</h3>
<p><b>추정 등급 ${esc(c.range)}</b> <span class="meta">(${esc(foot)})</span></p>
<p class="meta">${st.year}년 결산 기준(${day(st.asOf)}까지 장부). 평가사(NICE·한국기업데이터·이크레더블 등)의 모형은 공개되지 않아 등급은 추정 범위로만 보입니다.</p>
<h4 data-pg-with>사유</h4>
<ul class="notes">${c.explain.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>
<dl class="figs">
<div class="fig"><dt>추정 등급 범위</dt><dd>${esc(c.range)}</dd></div>
<div class="fig"><dt>가장 좋은 점<small>${c.best ? `${esc(c.best.text)} · ${lvShow(c.best.level)}` : ""}</small></dt><dd>${c.best ? esc(c.best.name) : "미확인"}</dd></div>
<div class="fig"><dt>가장 걸리는 점<small>${c.worst ? `${esc(c.worst.text)} · ${lvShow(c.worst.level)}` : "주의·미흡 판정 없음"}</small></dt><dd>${c.worst ? esc(c.worst.name) : "없음"}</dd></div>
<div class="fig"><dt>결산 전에 할 일</dt><dd>${c.todos.length}가지</dd></div>
</dl>
<h4 data-sec="재무 12항목">근거: 재무 12항목(장부로 계산)</h4>
<div class="tw"><table><thead><tr><th>영역</th><th>항목 · 계산</th><th class="n">우리 회사</th><th>판정</th><th>기준</th></tr></thead><tbody>${finRows}</tbody></table></div>
<p class="meta">${day(st.asOf)} 장부 잔액: 총자산 ${won(st.totalAssets)}(유동 ${won(st.currentAssets)} · 비유동 ${won(st.nonCurrentAssets)}), 부채 ${won(st.totalLiab)}(유동 ${won(st.currentLiab)}${c.moved ? ` → 결산 때 ${won(c.currentLiabAdj)}` : ""} · 비유동 ${won(st.nonCurrentLiab)}), 자본 ${won(st.equity)}(= 자산 − 부채). 차입금 ${won(st.borrowings)}(대표 가수금 포함, 평가사 기준과 같게).${c.growthSrc ? ` 매출액증가율: ${esc(c.growthSrc)}.` : ""}</p>
${c.loans.length ? `<h4 data-sec="차입금 만기">근거: 차입금별 만기</h4><div class="tw"><table><thead><tr><th>차입처</th><th class="n">잔액</th><th>만기</th><th>상환 방식</th><th class="n">1년 안에 상환할 금액</th><th>상태</th></tr></thead><tbody>${loanRows}</tbody></table></div>
<p class="meta">잔액은 장부의 차입금 계정을 거래처 코드로 나눈 값, 만기일은 본인 확인표 「자금」에서 직접 입력한 날이 먼저, 없으면 수집한 차입금현황 값입니다. 「연장 예정(미확정)」으로 표시한 차입금은 확정 전이라 반영한 날을 사용하지 않습니다. 결산일(${st.year}-12-31)부터 1년 안에 상환할 장기차입금 ${won(c.moved)}은 유동부채로 옮겨 유동비율을 계산했습니다. 분할 상환은 최근 한 달 상환 원금 × 12로 보았습니다.</p>` : `<p class="meta">차입금현황 자료가 없어 차입금 만기는 반영하지 않았습니다.</p>`}
<h4 data-sec="비재무 11항목">근거: 비재무 11항목</h4>
<div class="tw"><table><thead><tr><th>항목 · 왜 보는지</th><th>값</th><th>출처</th><th>판정</th></tr></thead><tbody>${nonRows}</tbody></table></div>
<p class="meta">「있음·없음」처럼 정해진 규칙으로만 점수를 산출합니다. 금융 연체·체납이 「있음」이면 재무 점수와 상관없이 ${CAP} 위로 보지 않습니다.</p>
<h4 data-sec="작년 평가 비교">근거: 작년에 받은 평가와 비교</h4>
${lastHtml}
<h4 data-sec="신용평가 할 일">할 일과 효과: 결산 전에 하면 유리한 것</h4>
${c.todos.length ? `<ol class="notes">${c.todos.map((t) => `<li><b>${esc(t.title)}</b> · ${esc(t.text)}${t.effect ? `<div class="meta">효과: ${esc(t.effect)}</div>` : ""}</li>`).join("")}</ol>` : `<p class="meta">해당하는 규칙이 없습니다.</p>`}
<details class="lines" data-key="credit-nonfin"${missing ? " open" : ""}><summary>비재무 체크리스트${missing ? ` — ${missing}개 항목 비어 있음` : ""}</summary>${form("비재무 체크리스트", "업력은 설립일 답, 거래처 집중도와 직원 수는 장부에서 계산하므로 묻지 않습니다.", NONFIN_FIELDS)}</details>
<details class="lines" data-key="credit-last"><summary>작년 평가서 값(해마다 한 번)</summary>${form("작년 평가서 값", "평가서에 기재된 값을 그대로 반영합니다. 비운 비율은 작년 장부로 계산한 값을 사용합니다.", LAST_FIELDS)}</details>
<details class="lines" data-key="credit-method"><summary>점수 계산 방법</summary><div class="tw"><table><tbody>
<tr><td class="lbl"><b>재무 ${FIN_W}%</b></td><td class="lbl">항목마다 양호 100 · 보통 60 · 주의 30 · 미흡 0, 영역 평균에 영역 비중(${areas.map((a) => `${a} ${AREA_W[a]}`).join(" · ")})</td></tr>
<tr><td class="lbl"><b>비재무 ${NONFIN_W}%</b></td><td class="lbl">항목 판정 평균(같은 점수표)</td></tr>
<tr><td class="lbl"><b>미확인 항목</b></td><td class="lbl">범위 아래 ${UNK.lo}점 · 가운데 ${UNK.mid}점 · 위 ${UNK.hi}점으로 보고 등급 범위를 넓힘</td></tr>
<tr><td class="lbl"><b>점수 → 등급</b></td><td class="lbl">${CUTS.map(([s, g]) => `${s}점 ${g}`).join(" · ")}</td></tr>
</tbody></table></div></details>
<details class="lines" data-key="credit-ask"><summary>세무사에게 확인할 것</summary><ul class="notes"><li>1년 안에 만기가 오는 장기차입금을 결산 때 유동성장기부채로 옮기는 금액</li><li>가수금 출자전환·가지급금 정리의 세무 처리</li><li>평가사에 제출할 결산 재무제표와 이 화면 숫자의 차이</li></ul>
<ul class="notes">${c.notes.map((n) => `<li class="meta">${esc(n)}</li>`).join("")}</ul></details>`;
}
