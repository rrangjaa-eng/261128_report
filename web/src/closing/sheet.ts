// 결산·세금 = 표 한 장(목업 승인 2026-12-26). 일곱 단계가 차례대로 줄이고, 단계를 누르면 그 단계의 줄이, 줄을 누르면 근거와 고치는 칸이 바로 아래 펴진다.
// 여기서는 배치와 움직임만 한다. 금액은 결산 모델(build.ts)과 납부 일정(taxes.ts), 줄마다의 내역은 view.ts 와 주제별 화면 조각을 그대로 쓴다.
import { escapeHtmlValue as esc } from "../escape";
import { mdSlash, toIso } from "../calc/util";
import { amt, cnt, pct, wonT } from "../calc/money";
import { caret, lowerTable, nTd, pair, revealInSheet, sheetBox, sub, th, tTd } from "../report/sheet";
import { stabReveal } from "../secTabs";
import { termShow } from "../termShow";
import type { ClosingModel } from "./build";
import type { CreditResult } from "./credits";
import { pairSteps } from "./corptax";
import { renderCash, sectionHtml } from "./cashview";
import { renderCredit } from "./creditview";
import { qField, qForm } from "./field";
import { renderLaw, type LawModel } from "./lawview";
import { compareHtml, opsHtml, remainHow, remainHtml } from "./remainview";
import type { EstimateLog } from "./remaining";
import { taxStatus } from "./schedule";
import { renderSurplus } from "./surplusview";
import { SOON_DAYS, taxParts, type TaxesModel } from "./taxes";
import {
  annualHtml, creditCalcHtml, creditUse, creditWhy, depHtml, dividendHtml, lawBtn, PARTS, priorHtml, questionForm, renderBudget, scheduleHtml,
  selfCheckHtml, shareholderHtml, shortTitle, splitSecs, taxBookHtml, type Part,
} from "./view";

export const SHEET_ID = "closing-sheet";
export interface ClosingView { part?: Part | null; taxes?: TaxesModel | null; /** 납부 일정 계산이 멈춘 까닭 */ payError?: string; law?: LawModel; /** 조문 받는 중 글 */ busy?: string; log?: EstimateLog[] }

/** 단계 안의 줄 하나. now·end·prior·prior2(재작년) 는 이미 글자(없으면 —). need = 확인할 것(있으면 노란 줄). */
interface Row { key: string; name: string; small?: string; now?: string; end?: string; prior?: string; prior2?: string; need?: string; why: string; body: string }
/** 단계 하나. why = 펴졌을 때의 까닭 글(접혔을 때는 안쪽 줄의 확인할 것이 있으면 그것을 말한다). */
interface Step { now?: string; end?: string; prior?: string; prior2?: string; why: string; rows: Row[] }

const DASH = "—";
const money = (label: string, t = DASH, cls = "") => nTd(label, esc(t), `${cls}${t.startsWith("−") ? " neg" : ""}`);
/** two = 재작년 칸도 두나(재작년 신고서가 있을 때만). */
const cells = (r: Pick<Row, "now" | "end" | "prior" | "prior2">, two: boolean) => money("지금까지", r.now) + money("연말 예상", r.end, " tot") + money("작년", r.prior, " pv") + (two ? money("재작년", r.prior2, " pv") : "");
/** 한 줄 안에서 갈라 보는 작은 탭. 빈 것은 뺀다. */
const tabs = (xs: [name: string, html: string][]) => `<div class="tb-scope">${xs.filter(([, h]) => h).map(([t, h]) => `<div class="grp" data-tab="${esc(t)}">${h}</div>`).join("")}</div>`;
const first = (t: string) => t.split(/(?<=\.)\s/)[0]!;

// ───────── 단계마다의 줄 ─────────

function lawStep(m: ClosingModel, law: LawModel | undefined, busy = ""): Step {
  if (!law) return { why: "세법 기준을 읽는 중입니다.", rows: [] };
  const by = new Map(splitSecs(renderLaw(law, busy)).map((s) => [s.id, s.html])), need = law.credits.filter((c) => !c.ok && c.missing).length, n = law.needs + need;
  return { why: `세율과 한도 ${cnt(law.rows.length)}개, 감면 조문 ${cnt(law.credits.length)}개를 봅니다.`, rows: [
    { key: "vals", name: "세율과 한도", small: `${cnt(law.rows.length)}개`, need: n ? `${cnt(n)}개를 세무사나 조문으로 확인해야 합니다.` : "", why: "모두 확인했습니다. 바뀐 값은 여기서 고칩니다.", body: by.get("c-lawvals") ?? "" },
    ...(law.credits.length ? [{ key: "credits", name: "감면·공제 조문 대조", small: `${cnt(law.credits.length)}개`, why: "계산에 쓰는 비율·금액이 조문 어디에 있는지 견준 결과입니다.", body: by.get("c-lawcredits") ?? "" }] : []),
    { key: "watch", name: "조문 다시 받아 확인", why: busy || law.last, body: by.get("c-law") ?? "" },
  ] };
}

const TAX_NAMES: Record<string, [name: string, small?: string]> = {
  adj: ["세무조정", "세법과 다른 것"], prepaid: ["이미 낸 세금", "중간예납·이자 원천징수"], paidOff: ["직접 확인한 중간예납", "장부에 아직 없음"],
  payable: ["더 낼 세금"], taxTotal: ["한 해 세금 모두", "법인세·지방세·농특세"], net: ["당기순이익"],
};
const TAX_ROWS = ["pretax", "adj", "exclusion", "carryLoss", "base", "computed", "credits", "nong", "local", "prepaid", "paidOff", "payable", "taxTotal", "net"];
function taxStep(m: ClosingModel, log: EstimateLog[]): Step {
  const steps = pairSteps(m.now, m.yearEnd), bare = (l: string) => l.replace(/^[=+−±]\s*/, "");
  const filed = (p: ClosingModel["prior"]): Record<string, number | null | undefined> => p ? { pretax: p.bookPretax, base: p.base, computed: p.computed, credits: p.reduction === undefined && p.empCredit === undefined ? null : -((p.reduction ?? 0) + (p.empCredit ?? 0)), nong: p.nong, local: p.local, prepaid: p.paid === undefined ? null : -p.paid } : {};
  const prior = filed(m.prior), prior2 = filed(m.prior2);
  const nameOf = (s: (typeof steps)[number]): [string, string?] => TAX_NAMES[s.key] ?? (/^(.*?)\((.*)\)$/.exec(bare(s.label))?.slice(1) as [string, string] | undefined) ?? [bare(s.label)];
  /** 풀이와 그 숫자의 근거: 지금까지와 연말 예상이 다르게 셈한 줄은 둘 다 적는다. */
  const help = (s: (typeof steps)[number]) => {
    const n = s.a?.note ?? "", t = s.b?.note ?? "";
    return `<p>${esc(s.plain)}</p>${[n && `지금까지: ${n}`, t && t !== n && `연말 예상: ${t}`].filter(Boolean).map((x) => `<p class="meta">${esc(String(x))}</p>`).join("")}`;
  };
  const upto = steps.slice(0, steps.findIndex((s) => s.key === "pretax") + 1);
  const calc = `<table class="est"><thead><tr><th>세전이익까지</th><th class="n">지금까지(1~${m.st.months}월)</th><th class="n">연말 예상</th><th>계산에 쓴 것</th></tr></thead><tbody>${upto.map((s) =>
    `<tr${s.label.startsWith("=") ? ' class="sum"' : ""}><td>${esc(bare(s.label))}</td><td class="n">${s.a ? wonT(s.a.amount, "모름") : DASH}</td><td class="n">${s.b ? wonT(s.b.amount, "모름") : DASH}</td><td class="how">${help(s)}</td></tr>`).join("")}</tbody></table><p class="meta">${esc(remainHow(m))} 결산 때 반영할 감가상각비·대손충당금도 반영했습니다. 감면·공제는 연말 예상에만 반영했습니다.</p>`;
  const bad = `<h3 id="c-baddebt">대손충당금</h3><p>${esc(m.badDebt.text)}</p>
<p class="meta">매출채권(외상매출금·받을어음·미수금) ${wonT(m.badDebt.receivables, "모름")} × ${pct(m.badDebt.rate, 0)} − 이미 쌓은 ${wonT(m.badDebt.allowance, "모름")}. 쌓기로 고를 때만 법인세 연말 추정에서 제외합니다(결산 때 쌓아야 비용이 됨). ${lawBtn(m.badDebt.ref)}</p>
${m.badDebt.amount ? qForm("대손충당금", qField({ key: "badDebtBook", label: "결산 때 쌓나요?", options: ["안 쌓음", "쌓음"] })) : ""}`;
  const car = m.adjNow.some((a) => a.id === "car") ? qForm("업무용 승용차", qField({ key: "carKind", label: "장부의 차량", options: ["승용차", "승용차 아님"], hint: "화물차·9인승 이상 승합차 등은 한도가 없습니다." }) + qField({ key: "carLog", label: "운행기록부를 쓰나요?", options: ["예", "아니오"], hint: "없으면 차 비용이 1대 연 15,000,000원까지만 비용입니다." })) : "";
  const late = m.schedule.filter((x) => taxStatus(x).label === "납부 확인 필요").length, adjNeed = m.taxBookYear.rows.filter((r) => r.status === "확인 필요").length;
  const more: Record<string, Partial<Row>> = {
    pretax: { body: tabs([["계산", calc], ["남은 달 예상", remainHtml(m)], ["감가상각비", depHtml(m)], ["대손충당금", bad], ["영업외수익을 뺀 기준", opsHtml(m)]]) },
    adj: { need: adjNeed ? `세법 한도를 확인할 항목이 ${cnt(adjNeed)}개 있습니다.` : "", body: tabs(splitSecs(taxBookHtml(m, car)).map((s) => [s.title, s.html])) },
    prepaid: { need: late ? `기한이 지났는데 납부를 확인하지 못한 세금이 ${cnt(late)}건 있습니다.` : "", body: scheduleHtml(m) },
  };
  const rows = steps.filter((s) => TAX_ROWS.includes(s.key)).map((s): Row => {
    const [name, small] = nameOf(s), x = more[s.key];
    return { key: s.key, name, ...(small ? { small } : {}), now: s.a ? amt(s.a.amount, "모름") : DASH, end: s.b ? amt(s.b.amount, "모름") : DASH, prior: amt(prior[s.key]), prior2: amt(prior2[s.key]), why: first(s.plain), ...x, body: `${help(s)}${x?.body ?? ""}` };
  });
  const pay = steps.find((s) => s.key === "payable")!, paid = ["prepaid", "paidOff"].reduce((n, k) => n + (steps.find((s) => s.key === k)?.b?.amount ?? 0), 0);
  return { now: amt(pay.a?.amount, "모름"), end: amt(pay.b?.amount, "모름"), why: paid ? `이미 낸 ${wonT(Math.abs(paid))}을 뺀 금액입니다.` : "이미 낸 세금이 없습니다.", rows: [...rows,
    { key: "prior", name: "작년 신고서와 대조", small: "예상과 실제", why: m.prior ? "작년에 신고한 금액과 이 계산을 견줍니다." : "작년 신고서를 넣으면 감면율·넘어온 공제까지 계산합니다.", body: tabs([["작년 신고서", priorHtml(m)], ["예상과 실제", compareHtml(m, log)]]) }] };
}

function creditsStep(m: ClosingModel): Step {
  const { results, questions, notes } = m.credits, of = (v: CreditResult["verdict"]) => results.filter((r) => r.verdict === v);
  const yes = of("해당"), ask = of("확인 필요"), may = of("조건 되면 가능"), none = of("해당 없음"), sum = m.yearEnd.creditLines.reduce((n, l) => n + l.used, 0);
  const line = (r: CreditResult): Row => {
    const used = m.yearEnd.creditLines.find((l) => l.id === r.id)?.used, open = r.checks.filter((c) => c.ok === null).map((c) => c.label);
    return { key: r.id, name: r.name, small: r.verdict, end: used ? amt(-used) : DASH, need: r.verdict === "확인 필요" ? `확인할 조건: ${open.join(", ") || r.plain}` : "", why: r.verdict === "조건 되면 가능" ? r.howTo || r.plain : r.plain, body: `${creditWhy(r)}${creditUse(r)}` };
  };
  const taxQs = qField({ key: "carryLoss", label: "앞 해에서 넘어온 결손금(원, 없으면 0)", kind: "int", hint: "과세표준에서 제외합니다(법인세법 13조)." })
    + (m.st.officerLoan > 0 ? qField({ key: "officerLoan", label: "가지급금이 대표·임직원 대여금인가요?", options: ["예", "아니오"], hint: "그렇다면 인정이자를 이익에 더합니다." }) : "");
  return { end: sum ? amt(-sum) : "0", why: `받을 수 있는 것 ${cnt(yes.length)}개, 조건을 답해야 하는 것 ${cnt(ask.length)}개, 해당 없음 ${cnt(none.length)}개입니다.`, rows: [
    ...ask.map(line),
    { key: "questions", name: "조건 질문", small: `${cnt(questions.length)}개`, why: questions.length ? "답할수록 「확인 필요」가 「해당」이나 「해당 없음」으로 정해집니다." : "더 물을 조건이 없습니다. 답한 것은 여기서 고칩니다.", body: `<h3 id="c-cq">조건 질문</h3>${questionForm(questions, taxQs, m.answeredQuestions)}` },
    ...yes.map(line), ...may.map(line),
    { key: "used", name: "계산에 넣은 것", small: `${cnt(m.yearEnd.creditLines.length)}개`, end: sum ? amt(-sum) : "0", why: "한도와 순서를 맞춰 실제로 뺀 금액입니다.", body: `${creditCalcHtml(m)}<ul class="notes">${notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>` },
    ...(none.length ? [{ key: "none", name: "해당 없는 것", small: `${cnt(none.length)}개`, why: none.map((r) => r.name).join(", "), body: `<ul class="items">${none.map((r) => `<li class="item"><b>${esc(r.name)}</b>${creditWhy(r)}</li>`).join("")}</ul>` }] : []),
  ] };
}

function cashStep(m: ClosingModel): Step {
  const cf = m.cash, secs = splitSecs(renderCash(cf, m.soon)), html = (t: string) => secs.find((s) => s.title === t || s.id === t)?.html ?? "";
  if (!cf) return { why: "분개장이 없어 현금흐름표를 만들 수 없습니다.", rows: [{ key: "none", name: "현금흐름표", why: "분개장을 모으면 만듭니다.", body: secs[0]!.html }] };
  const Y = cf.Y, flow = (n: number, up: string, down: string) => (n >= 0 ? up : down);
  return { now: amt(Y.total), why: `${cf.year}년에 현금과 예금이 ${wonT(Math.abs(Y.total))} ${flow(Y.total, "늘었습니다", "줄었습니다")}.`, rows: [
    { key: "op", name: "본업에서", small: "영업활동", now: amt(Y.op), why: flow(Y.op, "받은 대금이 치른 비용보다 많습니다.", "치른 비용이 받은 대금보다 많습니다."), body: sectionHtml(cf, "op") },
    { key: "inv", name: "설비·보증금", small: "투자활동", now: amt(Y.inv), why: flow(Y.inv, "예금 만기나 돌려받은 보증금이 더 많습니다.", "정기예금·보증금·장비에 쓴 금액이 더 많습니다."), body: sectionHtml(cf, "inv") },
    { key: "fin", name: "대출", small: "재무활동", now: amt(Y.fin), why: flow(Y.fin, "새로 빌린 금액이 갚은 금액보다 많습니다.", "갚은 금액이 새로 빌린 금액보다 많습니다."), body: sectionHtml(cf, "fin") },
    { key: "table", name: "현금흐름표", ...(cf.diff ? { need: `기말 잔액이 장부와 ${wonT(Math.abs(cf.diff))} 다릅니다.` } : {}), why: "장부의 현금·예금 잔액과 원 단위로 같습니다.", body: html("현금흐름표") },
    { key: "health", name: "재무 상태 살핌", why: "이익, 현금 만드는 힘, 갚을 능력을 함께 봅니다.", body: html("c-cash") },
    { key: "type", name: "현금흐름 유형", why: "세 갈래가 들어왔는지 나갔는지로 회사 모습을 가립니다.", body: html("현금흐름 유형") },
    { key: "todo", name: "시사점과 할 일", why: "이 표에서 읽히는 것과 해 볼 만한 일입니다.", body: html("시사점·할 일") },
  ] };
}

function creditStep(m: ClosingModel): Step {
  const s = splitSecs(renderSurplus(m)), c = splitSecs(renderCredit(m)), d = splitSecs(dividendHtml(m)), book = m.surplusBook, last = book.years.filter((x) => x.year < m.st.year).at(-1);
  const miss = m.advice.missing.length, grade = `${m.credit.grade.hi} ~ ${m.credit.grade.lo}`, left = amt(book.cur.unappropriated, "모름"), prior = amt(last?.next);
  const pick = (t: string) => s.filter((x) => x.title === t).map((x) => x.html).join("");
  return { end: left, prior, why: `배당은 ${m.dividend ? `${wonT(m.dividend.recommended, "모름")}까지 권합니다` : "주주 정보를 넣으면 계산합니다"}. 신용등급은 ${grade}로 예상합니다.`, rows: [
    { key: "surplus", name: "이익잉여금", small: "처분할 수 있는 금액", end: left, prior, need: miss ? `판단에 꼭 필요한 값 ${cnt(miss)}개가 비어 있습니다.` : "", why: m.advice.head, body: tabs([["판단", s[0]!.html], ["처분계산서", pick("처분계산서")], ["할 일과 정할 값", pick("잉여금 할 일")]]) },
    { key: "dividend", name: "배당 권장", end: m.dividend ? amt(m.dividend.recommended, "모름") : DASH, why: m.dividend ? `배당할 수 있는 한도는 ${wonT(m.distributable, "모름")}입니다.` : "주주 정보를 넣으면 계산합니다.", body: d.length > 1 ? tabs(d.map((x, i) => [i ? x.title : "배당과 급여", x.html])) : d[0]!.html },
    { key: "holders", name: "주주 정보", why: "배당과 세금을 주주마다 계산할 때 씁니다.", body: `<h3 id="c-sh">주주 정보</h3>${shareholderHtml(m)}` },
    { key: "grade", name: "신용평가", small: "추정 범위", end: grade, why: m.credit.questions.length ? `비재무 항목 ${cnt(m.credit.questions.length)}개를 채우면 범위가 좁아집니다.` : "장부와 답으로 계산한 범위입니다.", body: tabs(c.map((x, i) => [i ? x.title : "예상 등급", x.html])) },
    { key: "wehago", name: "위하고 결산 화면과 대조", why: "위하고 결산자료와 이 계산을 견줍니다.", body: pick("위하고 대조") },
  ] };
}

function budgetStep(m: ClosingModel): Step {
  const p = m.plan, b = splitSecs(renderBudget(m)), done = m.planConfirmed ? `${esc(toIso(m.planConfirmed.at))}에 확정했습니다.` : "확정 전입니다.";
  return { why: `${p.year}년 예산 초안은 매출 ${wonT(p.total.revenue, "모름")}, 영업이익 ${wonT(p.total.profit, "모름")}입니다. ${done}`, rows: [
    { key: "plan", name: `${p.year}년 예산`, why: `매출 ${wonT(p.total.revenue, "모름")}, 영업이익 ${wonT(p.total.profit, "모름")}입니다.`, body: b[0]!.html },
    { key: "base", name: "기준 넣고 확정", why: done, body: b[1]!.html },
    { key: "actual", name: "예산과 실적 견주기", why: m.budgetCompare ? `${m.budgetCompare.year}년 1~${m.budgetCompare.uptoMonth}월 장부와 견줍니다.` : `${m.st.year}년에 확정해 둔 예산이 없습니다.`, body: b[2]!.html },
    { key: "annual", name: "대표 연간 보고에 들어갈 것", why: "신용등급 범위와 할 일만 들어갑니다.", body: annualHtml(m) },
  ] };
}

function payStep(t: TaxesModel | null | undefined, error = ""): Step {
  if (!t) return { why: error || "분개장을 모으면 낼 세금을 계산합니다.", rows: [] };
  const x = taxParts(t), n = t.soon.first, next = t.calendar[0], vatNeed = t.vat.filter((v) => v.state === "차이" || v.state === "납부 전표 없음").length, vatSame = t.vat.filter((v) => v.state === "맞음").length;
  return { end: t.soon.count ? amt(t.soon.amount) : DASH, why: `${n ? `${SOON_DAYS}일 안에 ${cnt(t.soon.count)}건, 다음은 ${mdSlash(n.date)} ${n.label}입니다.` : `${SOON_DAYS}일 안에 낼 세금이 없습니다.`}${x.near.length ? ` 두 달 안은 모두 ${cnt(x.near.length)}건 ${wonT(x.near.reduce((s, d) => s + (d.amount ?? 0), 0))}입니다.` : ""}`, rows: [
    ...x.near.map((d): Row => ({ key: d.id, name: d.label, small: mdSlash(d.date), end: amt(d.amount, "모름"), need: d.state === "확인 필요" ? "자금계획에 같은 세금일 수 있는 줄이 있습니다." : "", why: `${d.kind} · ${termShow(d.state)}`, body: `<p>${esc(d.how)}</p>` })),
    ...(x.far.length ? [{ key: "far", name: "그 뒤에 낼 것", small: `${cnt(x.far.length)}건`, end: amt(x.far.reduce((s, d) => s + (d.amount ?? 0), 0)), why: `${mdSlash(x.far[0]!.date)}부터 ${mdSlash(x.far.at(-1)!.date)}까지입니다.`, body: x.farHtml }] : []),
    { key: "advice", name: "챙길 것과 까닭", small: `${cnt(t.advice.length)}가지`, why: t.advice[0]?.text ?? "지금 따로 챙길 것은 없습니다.", body: x.advice },
    { key: "calendar", name: "신고 일정", small: "앞으로 1년", why: next ? `다음은 ${mdSlash(next.date)}까지 ${next.what}입니다.` : "", body: x.calendar },
    { key: "vat", name: "지난 부가세 대조", need: vatNeed ? `계산과 납부가 다른 분기가 ${cnt(vatNeed)}개 있습니다.` : "", why: vatSame ? `장부로 계산한 부가세와 실제로 낸 금액이 ${cnt(vatSame)}개 분기 모두 같습니다.` : "아직 견줄 수 있는 납부가 없습니다.", body: x.vat },
    { key: "payees", name: "원천세·4대보험 내는 곳", small: `${cnt(t.payees.length)}곳`, why: "내는 곳마다 남은 예수금과 마지막 납부를 봅니다.", body: x.payees },
    { key: "wht", name: "원천세 신고서에 적을 숫자", why: "신고서 칸 순서대로 적어 둔 금액입니다.", body: `${x.wht}${x.words}` },
  ] };
}

// ───────── 한 장 ─────────

const partId = (p: Part) => `cl-part-${p}`;
function stepHtml(m: ClosingModel, p: Part, title: string, i: number, s: Step, on: boolean): string {
  const two = !!m.prior2;
  const needs = s.rows.filter((r) => r.need), shut = needs.length ? `${needs[0]!.need}${needs.length > 1 ? ` 그 밖에 ${cnt(needs.length - 1)}가지가 더 있습니다.` : ""}` : s.why;
  const row = (r: Row) => pair(`cl-${p}-${esc(r.key)}`, `<td>${caret(esc(r.name), `cl-${p}-${esc(r.key)}`)}${sub(r.small)}</td>${cells(r, two)}${tTd("확인할 것", r.need || r.why).replace('class="t"', 'class="t wy"')}`, two ? 6 : 5, `<div class="cs-calc cl-x">${r.body}</div>`, "", `kid${r.need ? " nd" : ""}`);
  return `<tbody><tr class="csh-x sum${needs.length && !on ? " nd" : ""}" data-step="${p}"${needs.length ? " data-need" : ""}><td><button type="button" class="cs-b" data-part="${p}" aria-expanded="${on}" aria-controls="${partId(p)}">${i + 1}. ${title}</button></td>${cells(s, two)}<td class="t wy" data-l="확인할 것"><span data-shut${on ? " hidden" : ""}>${esc(shut)}</span><span data-open${on ? "" : " hidden"}>${esc(s.why)}</span></td></tr></tbody>
<tbody data-part-body="${p}" id="${partId(p)}"${on ? "" : " hidden"}>${s.rows.map(row).join("")}<!--/${p}--></tbody>`;
}

export function renderClosing(m: ClosingModel, v: ClosingView = {}): string {
  const part = v.part === undefined ? "tax" : v.part, pay = m.yearEnd.payable;
  const steps: Record<Part, Step> = { law: lawStep(m, v.law, v.busy), tax: taxStep(m, v.log ?? []), credits: creditsStep(m), cash: cashStep(m), credit: creditStep(m), budget: budgetStep(m), pay: payStep(v.taxes, v.payError) };
  const bad = m.selfCheck.filter((c) => c.status !== "ok").length, warn = m.hasOpening ? "" : "초기이월 자료가 없어 재무상태(매출채권·차입금·선납세금)가 덜 맞을 수 있습니다.";
  // 제목과 메뉴 옆 표시가 함께 읽는 하나의 수 = 노란 줄 수(단계 안의 줄 + 표 아래 점검 줄)
  const checkNeed = bad > 0 || !!warn, needs = Object.values(steps).reduce((n, s) => n + s.rows.filter((r) => r.need).length, checkNeed ? 1 : 0);
  const years = qField({ key: "closingYear", label: "결산할 해", options: m.years.filter((y) => m.yearPicked || y !== m.st.year).map((y) => [String(y), `${y}년 결산`] as const), empty: m.yearPicked ? "자동으로 고르기" : `${m.st.year}년 결산`, value: m.yearPicked ? String(m.st.year) : null });
  const go = `<form class="closing-form cs-pick year">${years}</form>${m.answeredQuestions.length ? `<a class="btn" href="#closing/credits/c-cq">답한 것 모두 보기</a>` : ""}`;
  const table = `<table class="csh csh-cl"><thead><tr>${th("항목")}${th(`지금까지<small>1~${m.st.months}월</small>`, "n")}${th("연말 예상", "n tot")}${th("작년", "n pv")}${m.prior2 ? th("재작년", "n pv") : ""}${th("확인할 것과 까닭", "wy")}</tr></thead>${PARTS.map(([p, t], i) => stepHtml(m, p, t, i, steps[p], p === part)).join("")}</table>`;
  const size = m.sme ? "중소기업으로 계산했습니다." : "일반 기업으로 계산했습니다(매출이 중소기업 기준을 넘거나 계열사라고 답함).";
  const foot = lowerTable([{ x: "cl-check", label: "결산 숫자 점검", nd: checkNeed, text: `${bad ? `${cnt(m.selfCheck.length)}가지 가운데 ${cnt(bad)}가지를 확인해야 합니다.` : `${cnt(m.selfCheck.length)}가지가 모두 맞습니다.`} ${size}`,
    body: `${selfCheckHtml(m)}${warn ? `<p class="tool-warn">${warn}</p>` : ""}<p class="meta">${size} 장부로 셀 수 있는 것만 반영한 추정값이라 신고 전에 세무사 확인이 필요합니다.</p>` }]);
  return `<div class="closing" data-needs="${needs}" data-year="${m.st.year}">${sheetBox(SHEET_ID, [{ k: "all", name: "", title: pay < 0 ? `돌려받을 법인세는 ${wonT(-pay)}으로 예상합니다` : `더 낼 법인세는 ${wonT(pay, "모름")}으로 예상합니다`,
    lead: `${needs ? `확인할 것 ${cnt(needs)}가지가 남았습니다.` : "확인할 것을 모두 확인했습니다."} 세무사 확인 전 예상 금액입니다.`, html: table }], go, foot)}</div>`;
}

// ───────── 움직임 ─────────

/** 단계 하나만 편다(null = 모두 접음). 접힌 단계는 확인할 것을, 펴진 단계는 까닭을 말한다. */
export function showPart(root: ParentNode, part: Part | null): void {
  root.querySelectorAll<HTMLElement>("tr[data-step]").forEach((tr) => {
    const on = tr.dataset.step === part;
    tr.querySelector("[data-part]")!.setAttribute("aria-expanded", String(on));
    tr.classList.toggle("nd", !on && "need" in tr.dataset);
    tr.querySelector<HTMLElement>("[data-shut]")!.hidden = on;
    tr.querySelector<HTMLElement>("[data-open]")!.hidden = !on;
  });
  root.querySelectorAll<HTMLElement>("tbody[data-part-body]").forEach((b) => { b.hidden = b.dataset.partBody !== part; });
}
const headName = (h: Element) => (h as HTMLElement).dataset.sec || shortTitle(h.textContent!.trim());
/** 단계 안에서 이름으로 찾아갈 수 있는 곳: 줄 이름과 그 안의 제목(같은 이름은 앞의 것). 찾기 상자와 주소가 함께 쓴다. */
export function placesIn(root: ParentNode, part: Part): { name: string; el: HTMLElement }[] {
  const body = root.querySelector(`tbody[data-part-body="${part}"]`), seen = new Set<string>();
  const all = body ? ["tr[data-x] .cs-b", "[data-tab]", "h3, h4[data-sec]"].flatMap((q) => Array.from(body.querySelectorAll<HTMLElement>(q))) : [];
  return all.map((el) => ({ name: el.matches(".cs-b") ? el.textContent!.trim() : el.dataset.tab ?? headName(el), el })).filter((x) => x.name && !seen.has(x.name) && seen.add(x.name));
}
/** #closing/<단계>/<id 또는 이름> → 그 줄과 작은 탭을 편다. 찾았으면 그 칸. */
export function openPlace(root: ParentNode, part: Part, name: string): HTMLElement | null {
  const body = root.querySelector<HTMLElement>(`tbody[data-part-body="${part}"]`);
  const to = body?.querySelector<HTMLElement>(`#${CSS.escape(name)}`) ?? placesIn(root, part).find((x) => x.name === name)?.el ?? null;
  if (!to) return null;
  const row = to.closest<HTMLElement>("tr[data-x]");
  revealInSheet(row ? (row.nextElementSibling!.firstElementChild as HTMLElement) : to);
  stabReveal(to);
  return row ?? (to.offsetParent === null ? (to.closest<HTMLElement>("tr.xr")?.previousElementSibling as HTMLElement | null) : to) ?? to;   // 줄 이름과 같아 감춘 제목이면 그 줄로
}
