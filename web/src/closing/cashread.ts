// 현금흐름표 풀이 — 재무 건전성 점검 세 가지, 현금흐름 유형 판정, 주요 시사점, 개선 과제(옛 ceo_report/cashflow.py health·diagnose·insights·improve).
// 숫자에서 나오는 사실과 그래서 확인할 것만 쓴다. 판정은 올해 1월부터 기준일까지 누적으로 한다(한 달 조합은 자주 바뀜).
// 용어는 업무 용어로 쓴다(사용자 2026-12-01: 「돈」 같은 말 대신 업무 용어). 쉬운 뜻은 설명 문장으로만 붙인다.
// 옛 프로그램과 다른 곳: 매출채권 회수기간(최근 3달 ↔ 그 전) 문장은 뺐다 — 회수기간은 자금 화면이 따로 계산한다.
import { howRows, type How } from "../calc/how";
import { lowestMonth } from "../calc/lowestMonth";
import { ITEMS, type CashKey, type CashStatement } from "./cashstmt";
import { cnt, pctT, signedWonT, wonT } from "../calc/money";
import { toIso } from "../calc/util";
import type { AdvanceHeld } from "../calc/usable";

export type Level = "ok" | "warn" | "info";
const BIG = 10_000_000;
const label = (k: CashKey) => ITEMS.find(([x]) => x === k)![2];

/** 초기이월을 못 받아 잔액을 모를 때 쓰는 말 한 벌. */
export const NO_BALANCE = "초기이월 자료가 없어 현금 잔액을 알 수 없습니다.";
export interface HealthRow { q: string; a: string; level: Level; /** 자금 화면이 줄마다 나눠 보이는 같은 셈 */ how?: How }
export interface Health { verdict: string; level: Level; rows: HealthRow[]; runway: number | null }
/** 오늘 장부 잔액과 곧 나갈 확실한 출금(자금 전망의 달마다 출금 그대로, 어림·들어올 금액은 넣지 않음). 본인 확인표가 한 번 셈하고(report/fromCalc.ts) 현금 보유 개월 수와 배당 판단이 함께 쓴다. */
export interface SoonCash {
  /** 장부 기준일(YYYYMMDD)과 그날 예금 잔액. 정기예금·적금은 모르면 null. */
  date: string; balance: number; deposit: number | null;
  /** 기준일 다음 날부터 그달 말까지. */
  monthOut: number;
  /** 기준일 다음 날부터 다음 달 말(nextEnd)까지. loans 는 그 안에 든 차입금 원금 상환(차입처마다, 만기 상환과 분할 상환), corpOut 은 그 안에 든 법인세(지방소득세 포함). */
  nextEnd: string; out: number; loans: { trade: string; amount: number }[]; corpOut: number;
  /** 기준일의 차입금 잔액과 만기(만기를 아는 것만). repay = 만기에 갚는 것(자금 화면 차입금 표의 「만기 상환 예정」이거나 자금계획에 상환이 있음), 아니면 연장된다고 봄. 배당 판단은 어느 해 결산을 보든 이 잔액을 오늘 현금과 짝지어 쓴다. */
  debts: { trade: string; name: string; due: string; amount: number; repay: boolean }[];
  /** 선수금 가운데 앞으로 행사 원가로 나갈 몫(calc/usable.ts). 배당에 쓸 수 있는 현금에서 뺀다. */
  advance?: AdvanceHeld;
}
/** 재무 건전성 점검: 수익성(세전이익) · 현금 창출(영업활동 현금흐름) · 유동성(현금 보유 개월 수).
 *  유동성은 오늘 잔액에서 이달 말까지 나갈 금액을 뺀 값으로 센다(급여일 전 잔액은 크게 보임). soon 을 주지 않으면(지난 해를 볼 때) 표의 기말 잔액, null 이면(올해인데 오늘 잔액을 아직 모름) 옛 잔액으로 세지 않고 보류. */
export function health(cf: CashStatement, soon?: SoonCash | null): Health {
  const P = cf.Y, r = P.rec, rows: HealthRow[] = [];
  rows.push(r.profit > 0 ? { q: "수익성 (세전이익)", a: `흑자 — 세전이익 ${wonT(r.profit)}`, level: "ok" } : { q: "수익성 (세전이익)", a: `적자 — 세전손실 ${wonT(r.profit)}`, level: "warn" });
  if (P.op > 0 && P.op >= r.profit * 0.8) rows.push({ q: "현금 창출 (영업활동 현금흐름)", a: `양호 — 영업활동 현금흐름 ${wonT(P.op)}`, level: "ok" });
  else rows.push({ q: "현금 창출 (영업활동 현금흐름)", a: `미흡 — 영업활동 현금흐름 ${wonT(P.op)} (매출채권 ${r.ar < 0 ? wonT(-r.ar) : "0원"} 증가)`, level: r.profit <= 0 ? "warn" : "info" });
  const cash = soon ? soon.balance - soon.monthOut : cf.end, deposit = soon?.deposit ?? cf.deposit ?? 0;
  const cashText = soon
    ? `현금 잔액 ${wonT(soon.balance)}(${toIso(soon.date)})${soon.monthOut ? ` − 이달 말까지 나갈 확실한 출금 ${wonT(soon.monthOut)} = ${wonT(cash)}` : ""}`
    : cash === null ? `보류: ${NO_BALANCE}` : `현금 잔액 ${wonT(cash)}(${toIso(cf.to)})`;
  const runway = soon !== null && cash !== null && cf.spendMonthly > 0 ? cash / cf.spendMonthly : null;
  if (runway !== null && cash !== null) {
    // 정기예금·적금은 현금 잔액에 없지만 회사 자산이라, 더하면 넉넉할 때는 「주의」 대신 「참고」로 낮춘다.
    const withDep = (cash + Math.max(deposit, 0)) / cf.spendMonthly;
    const level: Level = runway >= 3 ? "ok" : runway >= 1.5 || withDep >= 3 ? "info" : "warn";
    rows.push({ q: "유동성 (현금 보유 개월 수)", a: `${cnt(runway, 1)}개월분${deposit > 0 ? ` (정기예금·적금을 포함하면 ${cnt(withDep, 1)}개월분)` : ""}`, level,
      how: howRows(["현금 잔액", soon ? soon.balance : cash, toIso(soon ? soon.date : cf.to)], !!soon?.monthOut && ["− 이달 말까지 나갈 확실한 출금", soon.monthOut], !!soon?.monthOut && ["= 쓸 수 있는 금액", cash],
        ["÷ 월평균 영업활동 지출", cf.spendMonthly, `최근 ${cnt(cf.spendMonths)}개월, ${+cf.to.slice(0, 4)}년 ${+cf.to.slice(4, 6)}월까지`], ["= 버틸 수 있는 기간", `${cnt(runway, 1)}개월`], deposit > 0 && ["정기예금·적금까지 넣으면", `${cnt(withDep, 1)}개월`, `${wonT(deposit)} 포함`]) });
  } else rows.push({ q: "유동성 (현금 보유 개월 수)", a: soon === null ? "보류: 오늘 예금 잔액과 곧 나갈 금액을 아직 알 수 없습니다. 자금 화면의 6개월 자금 전망이 계산되면 판단합니다." : cashText, level: "info" });
  const warn = rows.filter((x) => x.level === "warn");
  if (!warn.length && rows.every((x) => x.level === "ok")) return { verdict: "양호합니다 — 흑자이고, 영업활동 현금흐름이 이익을 뒷받침하며, 현금 보유도 충분합니다.", level: "ok", rows, runway };
  // 잔액을 몰라 유동성을 판단하지 못해도, 현금 창출이 미흡하면 그것부터 말한다.
  const unknown = soon === null ? "유동성은 오늘 예금 잔액을 확인한 뒤 판단합니다." : cash === null ? `유동성은 판단하지 못했습니다. ${NO_BALANCE}` : "";
  const slow = rows[1]!.level !== "ok";
  if (!warn.length) return { verdict: slow ? `흑자이지만 현금 회수가 이익을 따라오지 못하고 있습니다 — 회수가 지연되지 않는 한 매출이 늘 때 나타나는 모습입니다.${unknown && ` ${unknown}`}`
    : `수익성과 현금 창출에는 경고 신호가 없습니다 — ${unknown || `유동성은 ${rows[2]!.a}입니다. 함께 살펴보세요.`}`, level: "info", rows, runway };
  return { verdict: `주의가 필요합니다 — ${warn.map((x) => x.q.split(" (")[0]).join(" · ")}에서 경고 신호가 있습니다.`, level: "warn", rows, runway };
}

// 세 활동의 부호 조합 → 현금흐름 유형(영업·투자·재무).
const STATES: Record<string, [string, Level, string, string]> = {
  "+--": ["안정형", "ok", "영업활동에서 창출한 현금으로 투자하고 차입금도 상환하고 있습니다.", "가장 건전한 유형입니다. 자체 영업 현금으로 운영되고 있습니다."],
  "+-+": ["확장형", "info", "영업활동에서 현금을 창출하면서, 차입금까지 더해 투자·예치하고 있습니다.", "영업활동이 뒷받침하는 동안은 문제없습니다. 차입금의 용도와 상환 일정을 함께 확인하세요."],
  "++-": ["부채 축소형", "ok", "영업활동 현금에 투자 회수액까지 더해 차입금을 상환하고 있습니다.", "부채가 줄고 있습니다. 예치 자산이 얼마나 남았는지 확인하세요."],
  "+++": ["현금 축적형", "info", "영업·투자·재무활동 모두에서 현금이 유입되어 잔액이 쌓이고 있습니다.", "대규모 지출을 앞둔 것이면 문제없지만, 용도 없는 차입금이라면 이자 비용만 발생합니다."],
  "--+": ["차입 의존형", "warn", "영업활동에서 현금이 유출되고, 부족분을 차입금으로 충당하고 있습니다.", "매출이 늘며 채권 회수가 지연될 때 흔한 유형입니다. 매출채권이 기한 내 회수되는지, 차입금 상환 일정이 어떻게 되는지 반드시 확인하세요."],
  "-++": ["자산 처분·차입형", "warn", "영업활동에서 현금이 유출되어 예치 자산을 회수하고 차입까지 하여 충당하고 있습니다.", "이 상태가 길어지면 가용 현금이 빠르게 줄어듭니다. 채권 회수와 지출 시기를 먼저 점검하세요."],
  "-+-": ["주의형", "warn", "영업활동에서 현금이 유출되는데 예치 자산을 회수하여 차입금까지 상환하고 있습니다.", "현금 잔액이 빠르게 줄 수 있는 유형입니다. 현금 보유 개월 수를 자금 전망과 함께 확인하세요."],
  "---": ["현금 소진형", "warn", "영업·투자·재무활동 모두 현금이 유출되어 보유 현금으로 충당하고 있습니다.", "보유 현금이 줄어드는 만큼만 운영할 수 있습니다. 채권 회수 일정과 대규모 지출을 먼저 확인하세요."],
};
export const SIGN_WORD = { "+": "순유입", "-": "순유출", "0": "미미" } as const;
export type Sign = keyof typeof SIGN_WORD;
export interface Diagnosis { name: string; level: Level; what: string; look: string; signs: [Sign, Sign, Sign]; why: string[]; basis: string; threshold: number }
export function diagnose(cf: CashStatement): Diagnosis {
  const P = cf.Y, r = P.rec;
  const gross = Object.values(P.cash).reduce((n, v) => n + Math.abs(v), 0);
  const th = Math.max(1_000_000, gross * 0.005); // 입출금 총액의 0.5% 또는 100만 원보다 작으면 「미미」
  const sign = (v: number): Sign => (v > th ? "+" : v < -th ? "-" : "0");
  const signs: [Sign, Sign, Sign] = [sign(P.op), sign(P.inv), sign(P.fin)];
  const key = signs[0].replace("0", "+") + signs[1].replace("0", "-") + signs[2].replace("0", "-");
  const [name, level, what, look] = STATES[key]!;
  const why: string[] = [];
  if (P.op < 0 && r.ar < 0) why.push(`영업활동 현금흐름이 마이너스인 주된 원인은 매출채권이 ${wonT(-r.ar)} 증가했기 때문입니다. 세전이익은 ${wonT(r.profit)}입니다.`);
  else if (P.op < 0 && r.profit < 0) why.push(`영업활동 현금흐름이 마이너스인 원인은 세전손실(${wonT(r.profit)})입니다.`);
  else if (P.op > 0) why.push(`영업활동에서 ${wonT(P.op)}이 순유입되었습니다(세전이익 ${wonT(r.profit)}).`);
  const finIn = P.cash["대출받음"] + Math.max(P.cash["자본"], 0);
  if (finIn > 0) why.push(`차입·증자로 ${wonT(finIn)}이 유입되었고, 상환액은 ${wonT(-(P.fin - finIn))}입니다.`);
  else if (P.fin < 0) why.push(`차입금·가수금 ${wonT(-P.fin)}을 상환했습니다.`);
  if (signs[1] === "0") why.push(`투자활동 현금흐름은 규모가 작아(${wonT(P.inv)}) 판정에 영향이 거의 없습니다.`);
  return { name, level, what, look, signs, why, basis: `${cf.year}년 1월~${cf.months.length}월 누적`, threshold: Math.round(th) };
}

export interface Insight { title: string; body: string; look: string; level: Level }
/** 주요 시사점. */
export function insights(cf: CashStatement): Insight[] {
  const P = cf.Y, r = P.rec, c = P.cash, out: Insight[] = [];
  const span = `${cf.year}년 1월~${cf.months.length}월`;
  if (r.profit > 0) {
    const ratio = P.op / r.profit;
    if (ratio >= 0.8) out.push({ title: "이익이 현금으로 회수되고 있습니다", body: `${span} 세전이익 ${wonT(r.profit)} 대비 영업활동 현금흐름은 ${wonT(P.op)}입니다(이익 대비 현금 전환율 ${pctT(ratio, 0)}).`, look: "행사 종료 후 대금이 기한 내 회수되는지 계속 확인하세요.", level: "ok" });
    else out.push({ title: "이익 대비 현금 회수가 부족합니다", body: `${span} 세전이익은 ${wonT(r.profit)}인데 영업활동 현금흐름은 ${wonT(P.op)}입니다. ${P.op > 0 ? `이익 대비 현금 전환율 ${pctT(ratio, 0)}입니다. ` : "흑자이지만 영업활동에서는 현금이 순유출되었습니다. "}자금이 매출채권 등에 묶여 있다는 뜻입니다.`, look: "「매출채권 증감」 행과 미수금 목록을 함께 확인하세요.", level: "warn" });
  } else if (r.profit < 0) out.push({ title: "세전손실입니다", body: `${span} 세전손실 ${wonT(r.profit)}, 영업활동 현금흐름 ${wonT(P.op)}입니다.`, look: "손실이 이어지면 현금 잔액이 줄어듭니다. 비용 항목을 점검하세요.", level: "warn" });
  if (r.ar < 0 && -r.ar >= Math.max(Math.abs(r.profit) * 0.3, BIG)) out.push({ title: "매출채권이 증가했습니다", body: `${span} 미회수 매출채권이 ${wonT(-r.ar)} 증가했습니다. 그만큼 매출은 인식했지만 현금은 아직 회수되지 않았습니다.`, look: "회수 기한이 지난 거래처가 있는지 미수금 목록에서 확인하세요.", level: "warn" });
  else if (r.ar >= BIG) out.push({ title: "매출채권을 많이 회수했습니다", body: `${span} 이전에 인식한 매출채권 중 ${wonT(r.ar)}이 회수되어 채권 잔액이 감소했습니다.`, look: "이번 기간 현금흐름이 이익보다 큰 이유입니다. 다음 기간에도 같은 수준을 기대하기는 어렵습니다.", level: "info" });
  if (r.ap >= BIG) out.push({ title: "미지급금이 증가했습니다", body: `${span} 협력업체·카드·급여 미지급액이 ${wonT(r.ap)} 증가했습니다. 현재 현금 잔액에는 이 금액이 포함되어 있습니다.`, look: "자금 전망의 지급 일정에 이 금액이 반영되어 있는지 확인하세요.", level: "info" });
  let run = 0;
  for (let i = cf.months.length - 1; i >= 0 && cf.months[i]!.op < 0; i--) run++;
  if (run >= 2) out.push({ title: `영업활동 현금흐름이 ${cnt(run)}개월 연속 마이너스입니다`, body: `최근 ${cnt(run)}개월 동안 영업활동 수입보다 지출이 많았습니다(합계 ${wonT(cf.months.slice(-run).reduce((n, m) => n + m.op, 0))}).`, look: "행사가 몰려 비용이 선집행된 것인지, 채권 회수가 지연된 것인지 매출채권 증감과 함께 확인하세요.", level: "warn" });
  if (P.op < 0 && P.fin > 0) out.push({ title: "영업활동 부족분을 차입금으로 충당했습니다", body: `${span} 영업활동 현금흐름은 ${wonT(P.op)}인데 재무활동으로 ${wonT(P.fin)}이 순유입되었습니다.`, look: "차입금은 상환 의무가 있습니다. 만기·상환 일정과 향후 채권 회수 계획을 함께 확인하세요.", level: "warn" });
  else if (P.op < 0 && P.total < 0) out.push({ title: "영업활동 유출만큼 현금 잔액이 감소했습니다", body: `${span} 영업활동 현금흐름 ${wonT(P.op)}, 현금 잔액은 ${wonT(-P.total)} 감소했습니다.`, look: "현금 보유 개월 수를 자금 전망과 함께 확인하세요.", level: "warn" });
  else if (P.op > 0 && P.fin < 0) out.push({ title: "영업 현금으로 차입금을 상환했습니다", body: `${span} 영업활동 현금흐름 ${wonT(P.op)} 중 ${wonT(-P.fin)}을 차입금·가수금 상환에 사용했습니다.`, look: "부채가 줄어 이자 부담이 감소합니다.", level: "ok" });
  const outs = ITEMS.filter(([k, s]) => s === "op" && c[k] < 0).map(([k]) => [k, -c[k]] as [CashKey, number]);
  const totOut = outs.reduce((n, [, v]) => n + v, 0);
  if (totOut > 0) {
    const [k, v] = outs.reduce((a, b) => (b[1] > a[1] ? b : a));
    out.push({ title: `영업활동 지출 중 비중이 가장 큰 항목은 「${label(k)}」입니다`, body: `${span} 영업활동 지출 ${wonT(totOut)} 중 ${wonT(v)}(${pctT(v / totOut, 0)})입니다.`, look: k === "카드" ? "법인카드 대금이 크면 결제일에 현금이 일시에 유출됩니다." : "이 항목이 매출과 같은 비율로 움직이는지 월별로 확인하세요.", level: "info" });
  }
  const dep = c["정기넣음"] + c["정기찾음"];
  if (c["정기넣음"] && Math.abs(dep) >= 1_000_000) out.push({ title: "정기예금·적금 가입·해지가 있었습니다", body: `${span} 정기예금·적금에 ${wonT(-c["정기넣음"])}을 가입하고 ${wonT(c["정기찾음"])}을 회수했습니다(순증감 ${signedWonT(dep)}).`, look: "정기예금은 현금 잔액에서 제외되지만 회사 자산입니다. 중도 해지 가능 여부(만기)를 확인해 두세요.", level: "info" });
  if (cf.months.length > 1) {
    const ends = cf.months.flatMap((m) => (m.end === null ? [] : [{ month: m.month, end: m.end }])), low = lowestMonth(ends, "end"), last = ends.at(-1);
    if (low && last) out.push({ title: `월말 현금 잔액이 가장 낮았던 달은 ${low.month}월입니다`, body: `${low.month}월 말 잔액 ${wonT(low.end)}, 현재(${last.month}월 말) 잔액 ${wonT(last.end)}입니다.`, look: "행사 대금 회수 전 달에 잔액이 낮아지는지 매년 같은 시기를 비교하세요.", level: "info" });
  }
  return out;
}

export interface Improve { todo: string; why: string; effect: string }
/** 현금흐름 개선 과제: 이 표의 숫자에서 나온 과제와 근거·기대 효과. 효과는 이 표의 숫자로 셀 수 있는 것만. */
export function improve(cf: CashStatement): Improve[] {
  const P = cf.Y, r = P.rec, c = P.cash, out: Improve[] = [];
  const span = `${cf.year}년 1월~${cf.months.length}월`;
  const y = Number(cf.to.slice(0, 4)), days = Math.max(1, Math.round((Date.UTC(y, Number(cf.to.slice(4, 6)) - 1, Number(cf.to.slice(6, 8))) - Date.UTC(y, 0, 1)) / 86_400_000) + 1), weeks = days / 7;
  if (r.ar < 0 && -r.ar >= BIG) out.push({ todo: "매출채권 회수기간 단축", why: `${span} 매출채권이 ${wonT(-r.ar)} 증가했습니다. 영업활동 현금흐름이 이익보다 적은 주된 원인입니다.`, effect: `행사 종료 즉시 세금계산서를 발행하고, 회수 기한이 지난 건은 매주 거래처에 확인합니다. 회수액만큼 영업활동 현금흐름이 개선됩니다(예: 증가분의 절반 회수 시 ${wonT(Math.floor(-r.ar / 2))}).` });
  if (P.op < 0 || r.pre < 0) out.push({ todo: "대형 행사는 고객사 선수금(계약금) 수령", why: `${r.pre < 0 ? `협력업체 선급금이 ${wonT(-r.pre)} 증가했습니다. ` : ""}${span} 영업활동 현금흐름은 ${wonT(P.op)}입니다. 협력업체 대금은 행사 전에 지급되고 고객사 대금은 행사 후에 회수됩니다.`, effect: "계약 시 고객사 선수금을 받으면 협력업체 선급금을 자체 자금 대신 선수금으로 충당할 수 있습니다. 계약서·견적서 조건에 반영하는 것이 시작입니다." });
  const biz = -c["업체"];
  if (P.op < 0 && biz > 0) { const wk = Math.round(biz / weeks); out.push({ todo: "협력업체 지급일을 고객사 입금일에 맞추기", why: `${span} 외주·매입 대금 지급액이 ${wonT(biz)}, 주 평균 ${wonT(wk)}입니다.`, effect: `협력업체와 「행사 후 ○일 지급」처럼 지급 기한을 정해 고객사 대금 회수 후에 지급합니다. 지급을 1주만 늦춰도 현금 잔액이 약 ${wonT(wk)} 늘어납니다(거래처와의 계약 범위 안에서).` }); }
  const card = -c["카드"], outs = ITEMS.reduce((n, [k, s]) => n + (s === "op" && c[k] < 0 ? -c[k] : 0), 0);
  if (card > 0 && outs && card / outs >= 0.15) out.push({ todo: "법인카드 결제일 조정", why: `${span} 법인카드 결제액이 ${wonT(card)}으로 영업활동 지출의 ${pctT(card / outs, 0)}입니다.`, effect: "카드사별 결제일을 고객사 대금이 많이 회수되는 날 이후로 맞추면 결제일의 현금 부족을 막을 수 있습니다." });
  const paid = -c["이자낸"], got = c["이자받"];
  if (c["대출받음"] > 0 || (paid > 0 && P.fin > 0)) out.push({ todo: "차입금 상환 계획을 채권 회수에 연동", why: `${span} 차입금 ${wonT(c["대출받음"])}이 유입되었고, 이자 ${wonT(paid)}을 지급했습니다.${c["정기넣음"] && got ? `\n같은 기간 이자 수령액은 ${wonT(got)}입니다.` : ""}`, effect: "매출채권이 회수되면 차입금 원금을 우선 상환하는 순서를 정해 두면 이자 비용이 줄고 「차입 의존형」에서 벗어납니다. 차입금이 있는 상태에서 여유 자금을 정기예금에 넣으면 보통 이자 수익보다 이자 비용이 큽니다." });
  if (P.op > 0 && P.fin >= 0 && P.inv >= 0 && P.total > 0) out.push({ todo: "여유 자금 운용 계획 수립", why: `${span} 영업활동에서 ${wonT(P.op)}이 순유입되어 현금 잔액이 ${wonT(P.total)} 증가했습니다.`, effect: "향후 3개월 지급 예정액은 보통예금에 두고, 초과분은 차입금 상환이나 단기 정기예금으로 운용하면 유휴 자금이 줄어듭니다." });
  return out;
}

export const GLOSSARY: [string, string][] = [
  ["현금흐름표", "일정 기간 현금이 어디서 들어오고 어디로 나갔는지를 영업·투자·재무활동으로 나눠 정리한 표. 손익계산서가 「얼마를 벌었나」라면 현금흐름표는 「현금이 실제로 얼마나 들어오고 나갔나」입니다."],
  ["영업활동 현금흐름", "행사 대금 회수액에서 협력업체·카드·급여·세금 지급액을 제외한 것. 본업에서 실제로 남긴 현금이며, 꾸준히 플러스여야 회사가 자체 자금으로 운영됩니다."],
  ["투자활동 현금흐름", "정기예금·보증금·고정자산처럼 현금은 나가지만 회사 자산으로 남는 지출과 그 회수액."],
  ["재무활동 현금흐름", "금융기관·대표이사·주주와의 자금 거래(차입·상환·증자·배당)."],
  ["세전이익", "행사가 완료된 시점에 매출과 비용을 인식해 계산한 장부상 이익. 현금이 회수되기 전에도 이익은 발생합니다."],
  ["매출채권 (미수금)", "세금계산서를 발행했거나 행사를 끝냈지만 아직 회수하지 못한 대금."],
  ["미지급금·미지급비용", "비용은 발생했지만 아직 지급하지 않은 금액. 협력업체 대금, 카드 대금, 익월 지급할 급여 등."],
  ["선급금", "행사 전에 협력업체에 먼저 지급한 계약금. 행사가 끝나면 비용으로 대체됩니다."],
  ["현금 보유 개월 수", "현금 잔액에서 이달 말까지 나갈 금액을 뺀 값 ÷ 월평균 영업활동 지출. 수입이 전혀 없을 때 그 잔액으로 운영할 수 있는 기간입니다."],
  ["가수금", "입금되었으나 계정이 확정되지 않은 금액. 이 회사에서는 대표이사가 회사에 일시 입금한 자금입니다."],
];
