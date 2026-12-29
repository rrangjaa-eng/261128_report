// 배당·이월·보류 판단(옛 ceo_report/dividend.py advise·signals). AI 없이 규칙과 문장틀에 장부 숫자를 넣는다.
//   0. 꼭 넣을 값(★)이 비면 보류.  1. 미처분이익잉여금을 모르면 보류.
//   2. 배당에 쓸 현금 = 오늘 현금·예금(장부) − 다음 달 말까지 나갈 확실한 출금(자금 전망) − 최소 보유현금 − 배당 지급일까지 낼 법인세·지방소득세 − 만기에 갚기로 한 차입금(자금 화면 차입금 표의 「만기 상환 예정」, 나머지는 연장된다고 봄) − 큰 지출 − 퇴직금 유보.
//      그 출금에 든 차입금 만기·법인세는 제 줄에서만 센다. 끝난 달 말 잔액으로 판단하지 않는다: 급여·부가세를 내기 전 잔액은 크게 보인다(2026-12-24).
//   3. 현금흐름 유형이나 재무 건전성 점검이 「주의」면 이월.  4. 한도·현금·배당 세율 선(dividendLineRate) 가운데 가장 작은 값이 1,000,000원 이상이면 배당.
import type { JournalLine } from "../calc/journal";
import { plRows } from "../calc/profit";
import { toIso, addDays, addMonths } from "../calc/util";
import type { SoonCash } from "./cashread";
import { cnt, pctT, signedPct, wonT } from "../calc/money";
import { DIV_STEP, dividendLineRate, dividendPay } from "./dividend";
import { agmDay, rule } from "./rules";

export type Verdict = "배당" | "이월" | "보류";
export type SignalLevel = "warn" | "info" | "ok" | "hold";
export interface Signal { level: SignalLevel; name: string; text: string }
export interface Fact { label: string; amount: number | null; note?: string }
export interface DivAnswers {
  big?: string; bigAmt?: number | null; bigDate?: string;
  retire?: string; retireAmt?: number | null; wage?: string; gift?: string;
  meet?: string; pay?: string; netIncome?: number | null;
}
/** (열쇠, 묶음, 물음, 고를 값, 꼭 넣을 값). 사이트가 아는 값(자본금·이익준비금·순이익·차입금 만기와 연장 여부·최소 보유현금)은 묻지 않는다. */
export const DIV_QUESTIONS: { key: string; group: string; label: string; options?: readonly string[]; kind?: "number" | "date"; need?: boolean; hint?: string }[] = [
  { key: "dv_big", group: "회사", label: "1년 안에 장부·자금계획에 없는 큰 지출(장비·이전·투자·차량 등)이 있나요?", options: ["없음", "있음"], need: true },
  { key: "dv_bigAmt", group: "회사", label: "있으면 금액(원)", kind: "number" },
  { key: "dv_bigDate", group: "회사", label: "있으면 시기", kind: "date" },
  { key: "dv_meet", group: "회사", label: "정기 주주총회 예정일", kind: "date", hint: "비우면 3월 31일(쉬는 날이면 다음 영업일, 신고 일정과 같음)." },
  { key: "dv_pay", group: "회사", label: "배당 지급 예정일", kind: "date", hint: "비우면 4월 30일." },
  { key: "dv_netIncome", group: "회사", label: "세무사에게 받은 올해 예상 당기순이익(원)", kind: "number", hint: "반영하면 장부 예상 대신 사용합니다." },
  { key: "dv_wage", group: "계획", label: "대표 급여·상여를 바꿀 계획이 있나요?", options: ["없음", "올림", "내림"], need: true },
  { key: "dv_gift", group: "계획", label: "몇 년 안에 자녀에게 주식을 증여할 계획이 있나요?", options: ["없음", "있음"], need: true },
  { key: "dv_retire", group: "계획", label: "대표 퇴직금 재원으로 회사에 남겨 둘 금액이 있나요?", options: ["없음", "있음"], need: true },
  { key: "dv_retireAmt", group: "계획", label: "있으면 금액(원)", kind: "number" },
  { key: "dv_retireRule", group: "정관", label: "주주총회에서 승인한 임원퇴직금지급규정이 있나요?", options: ["있음", "없음"] },
  { key: "dv_payCap", group: "정관", label: "올해 임원 보수 한도를 주주총회에서 정했나요?", options: ["있음", "없음"] },
];

const LOOK_DAYS = 183; // 배당 지급일 뒤 6달 안에 만기인 차입금까지 본다
const MIN = DIV_STEP;
const iso = toIso;
const ymd = (s: string | undefined) => { const t = (s ?? "").replace(/\D/g, ""); return t.length === 8 ? t : null; };

/** 꼭 넣을 값 가운데 빈 것(답에 따라 함께 넣을 칸 포함). */
export function missingAnswers(a: DivAnswers): string[] {
  const out: string[] = [];
  if (!a.big) out.push("1년 안 큰 지출 유무");
  else if (a.big === "있음" && !(typeof a.bigAmt === "number" && a.bigAmt > 0)) out.push("큰 지출 금액");
  if (!a.wage) out.push("대표 급여 변경 계획");
  if (!a.gift) out.push("주식 증여 계획");
  if (!a.retire) out.push("대표 퇴직금 유보 유무");
  else if (a.retire === "있음" && !(typeof a.retireAmt === "number" && a.retireAmt > 0)) out.push("퇴직금 유보 금액");
  return out;
}

/** 매출·원가 흐름: 끝난 최근 3달과 그 앞 3달, 작년 같은 3달(장부). basis = 끝난 달 말일. */
export function flowSignals(lines: JournalLine[], prevLines: JournalLine[] | null, basis: string): Signal[] {
  const by = new Map<string, { rev: number; cost: number }>();
  for (const ls of [prevLines ?? [], lines]) for (const x of plRows(ls)) {
    if (x.date > basis || (x.sec !== "매출" && x.sec !== "원가")) continue;
    const r = by.get(x.ym) ?? { rev: 0, cost: 0 };
    if (x.sec === "매출") r.rev += x.v; else r.cost += x.v;
    by.set(x.ym, r);
  }
  const last = basis.slice(0, 6);
  const sum3 = (end: string) => {
    const ms = [0, -1, -2].map((k) => by.get(addMonths(end, k)));
    return ms.some((x) => !x) ? null : { rev: ms.reduce((n, x) => n + x!.rev, 0), cost: ms.reduce((n, x) => n + x!.cost, 0) };
  };
  const now = sum3(last), before = sum3(addMonths(last, -3)), ly = sum3(addMonths(last, -12));
  const span = `${addMonths(last, -2).slice(4)}~${last.slice(4)}월`;
  const out: Signal[] = [];
  if (now && before && before.rev > 0) {
    const ch = now.rev / before.rev - 1;
    out.push({ level: ch <= -0.3 ? "warn" : ch <= -0.1 ? "info" : "ok", name: "매출 흐름",
      text: `최근 3달(${span}) 매출 ${wonT(now.rev)}, 그 앞 3달보다 ${signedPct(ch, 0)}${ly && ly.rev > 0 ? `, 작년 같은 3달보다 ${signedPct(now.rev / ly.rev - 1, 0)}` : ""}` });
    const g = now.rev - now.cost, gb = before.rev - before.cost;
    out.push({ level: g < 0 ? "warn" : gb > 0 && g < gb * 0.7 ? "info" : "ok", name: "매출 − 매출원가", text: `최근 3달 ${wonT(g)}(그 앞 3달 ${wonT(gb)})` });
  } else out.push({ level: "hold", name: "매출 흐름", text: "보류: 마감 월이 6개월이 안 되어 최근 3달과 그 앞 3달을 비교할 수 없습니다." });
  return out;
}

export interface AdviceInput {
  year: number;
  unappropriated: number | null; limit: number | null; stateOfIncome: "확정" | "예상" | "모름";
  /** 오늘 장부 잔액과 곧 나갈 금액. 자금 전망이 아직 없거나 잔액을 모르면 null(보류). */
  now: SoonCash | null;
  minCash: number | null;
  /** 법인세·법인지방소득세 납부 일정(아직 안 낸 것). */
  taxes: { label: string; date: string; amount: number }[];
  loans: SoonCash["debts"];
  answers: DivAnswers;
  /** 현금흐름 유형과 재무 건전성 점검. */
  health: { name: string; level: "ok" | "warn" | "info"; healthLevel: "ok" | "warn" | "info"; /** 재무 건전성 점검에서 주의가 나온 항목 */ warns?: string[]; basis: string } | null;
  /** 주주별 세율이 배당 세율 선(dividendLineRate)을 넘지 않는 가장 큰 배당(주주를 안 넣었으면 null). */
  taxBest: number | null;
  signals: Signal[];
}
export interface Advice { verdict: Verdict; amount: number; head: string; timing: string; reasons: string[]; facts: Fact[]; signals: Signal[]; missing: string[]; cashForDividend: number | null; /** 큰 지출의 시기(YYYY-MM-DD)가 잔액 날짜까지 지났음: 이미 나간 것으로 보고 빼지 않으며 「정한 값」에서 다시 묻는다 */ bigPast?: string | null }

export function adviseDividend(i: AdviceInput): Advice {
  const a = i.answers, y = i.year;
  const meet = ymd(a.meet) ?? agmDay(y), pay = dividendPay(y, a.pay), payYear = Number(pay.slice(0, 4));
  const timing = `${y + 1}년 정기 주주총회(${iso(meet)}, ${y}년 이익 처분) · 배당 지급 ${iso(pay)}${i.stateOfIncome === "예상" ? " — 결산 전이라 미리 보기" : ""}`;
  const base = { timing, signals: i.signals, amount: 0 };
  const missing = missingAnswers(a);
  // 적은 지급일을 쓰지 않은 까닭은 보류로 끝나도 적는다.
  const reasons: string[] = ymd(a.pay) && ymd(a.pay) !== pay ? [`적은 배당 지급 예정일 ${iso(ymd(a.pay)!)}은 결산하는 ${y}년보다 앞이라 쓰지 않고 ${iso(pay)}로 보았습니다.`] : [];
  if (missing.length) return { ...base, verdict: "보류", head: "판단 보류", missing, facts: [], cashForDividend: null,
    reasons: [`판단에 꼭 필요한 값 ${cnt(missing.length)}개가 비어 있습니다: ${missing.join(", ")}. 「정한 값」에서 답하면 판단합니다.`, ...reasons] };
  if (i.unappropriated === null || i.limit === null) return { ...base, verdict: "보류", head: "판단 보류", missing, facts: [], cashForDividend: null,
    reasons: ["미처분이익잉여금(전기이월)을 알 수 없어 배당 한도를 확인할 수 없습니다. 초기이월이나 작년 분개장을 모으면 판단합니다.", ...reasons] };

  const n = i.now;
  if (!n) return { ...base, verdict: "보류", head: "판단 보류", missing, facts: [], cashForDividend: null,
    reasons: ["오늘 예금 잔액과 곧 나갈 금액을 아직 알 수 없습니다. 자금 화면의 6개월 자금 전망이 계산되면 판단합니다.", ...reasons] };

  const facts: Fact[] = [];
  const keep = a.retire === "있음" ? a.retireAmt ?? 0 : 0;
  const limit = Math.max(i.limit - keep, 0);
  facts.push({ label: "미처분이익잉여금", amount: i.unappropriated, note: i.stateOfIncome === "예상" ? "당기순이익은 연말 추정" : "결산 전표 기준" });
  facts.push({ label: `배당 한도(이익준비금 적립분${keep ? "·퇴직금 유보" : ""} 차감)`, amount: limit });
  facts.push({ label: `현금·예금 잔액(${iso(n.date)}, 장부)`, amount: n.balance, note: n.deposit ? `정기예금·적금 ${wonT(n.deposit)}은 넣지 않음` : undefined });
  const minus: { label: string; amount: number }[] = [];
  // 상환 예정일이 지났는데 잔액이 남은 것도 아직 나갈 금액으로 본다.
  const dueLoans = i.loans.filter((l) => (l.repay || l.due > n.date) && l.due <= addDays(pay, LOOK_DAYS) && l.amount > 0), dueTaxes = i.taxes.filter((t) => t.date > n.date && t.date <= pay && t.amount > 0);
  // 그 출금 가운데 아래 제 줄에서 세는 몫은 뺀다. 법인세 = 지급일까지 낼 납부 일정, 차입금 = 만기에 갚는 차입처의 상환(만기 전액, 그 안에 든 분할 상환도).
  // 연장으로 보는 차입금의 분할 상환과 만기를 따지지 않는 차입금의 상환은 실제로 나가므로 출금에 남긴다.
  const loanLine = [...new Set(dueLoans.filter((l) => l.repay).map((l) => l.trade))].reduce((t, k) => t + Math.min(
    n.loans.filter((x) => x.trade === k).reduce((s, x) => s + x.amount, 0), dueLoans.filter((l) => l.trade === k).reduce((s, l) => s + l.amount, 0)), 0);
  const soonOut = n.out - loanLine - Math.min(n.corpOut, dueTaxes.reduce((t, x) => t + (x.date <= n.nextEnd ? x.amount : 0), 0));
  if (soonOut > 0) minus.push({ label: `${iso(n.nextEnd)}까지 나갈 확실한 출금(급여·카드·지급 예정·부가세 등)`, amount: soonOut });
  // 예정 출금에 든 선급금 지급은 위에서 이미 뺐으므로 선수금에서 그만큼 덜어 낸다.
  const advance = n.advance ? n.advance.held - Math.min(n.advance.pending, Math.max(soonOut, 0)) : 0;
  if (advance > 0) minus.push({ label: "선수금 중 행사 원가로 나갈 금액(선수금 × 원가 비율 − 그 행사에 지급한 선급금)", amount: advance });
  if (i.minCash) minus.push({ label: "최소 보유현금(자금 화면 설정값)", amount: i.minCash });
  else reasons.push("최소 보유현금을 정하지 않아 0원으로 보았습니다(본인 확인표 자금 부분에서 정할 수 있습니다).");
  for (const t of dueTaxes) minus.push({ label: `${t.label}(${iso(t.date)})`, amount: t.amount });
  for (const l of dueLoans) {
    if (!l.repay) reasons.push(`${l.name} 차입금 만기 ${iso(l.due)}(${wonT(l.amount)})는 연장된다고 보고 차감하지 않았습니다.`);
    else minus.push({ label: `${l.name} 차입금 상환 예정 ${iso(l.due)}${l.due > n.date ? "" : "(예정일이 지났는데 잔액이 남음)"}`, amount: l.amount });
  }
  let bigPast: string | null = null;
  if (a.big === "있음" && a.bigAmt) {
    const when = ymd(a.bigDate);
    if (when && when <= n.date) {
      bigPast = iso(when);
      reasons.push(`큰 지출의 시기 ${bigPast}이 지나 차감하지 않았습니다. 나갔으면 「정한 값」의 큰 지출을 「없음」으로, 아직이면 시기를 다시 적어 주세요.`);
    } else if (!when || when <= addDays(n.date, 365)) minus.push({ label: `장부에 없는 큰 지출${when ? `(${iso(when)})` : ""}`, amount: a.bigAmt });
  }
  if (keep) minus.push({ label: "대표 퇴직금 유보액", amount: keep });
  for (const m of minus) facts.push({ label: `− ${m.label}`, amount: m.amount });
  const cash = n.balance - minus.reduce((t, m) => t + m.amount, 0);
  facts.push({ label: "= 배당에 쓸 수 있는 현금", amount: cash });
  if (i.health) facts.push({ label: `현금흐름 유형(${i.health.basis})`, amount: null, note: i.health.name });
  const line = pctT(dividendLineRate(payYear));
  if (i.taxBest === null) reasons.push(`주주·지분율을 반영하지 않아 세율 ${line} 기준 권장액은 계산하지 않았습니다(한도와 현금만 봄).`);
  else facts.push({ label: `주주별 세율 ${line} 이하인 최대 배당`, amount: i.taxBest });

  const cands = [limit, cash, ...(i.taxBest === null ? [] : [i.taxBest])];
  const amount = Math.floor(Math.max(Math.min(...cands), 0) / MIN) * MIN;
  const bad = !!i.health && (i.health.level === "warn" || i.health.healthLevel === "warn");
  const warnSig = i.signals.filter((s) => s.level === "warn").map((s) => s.name);
  let verdict: Verdict;
  if (bad) { verdict = "이월"; reasons.unshift(i.health!.level !== "warn" ? `재무 건전성 점검의 ${(i.health!.warns ?? []).join("·") || "항목"}에서 주의 신호가 있어, 이익을 사외로 유출하기보다 회사에 유보하는 편이 안전합니다.` : `현금흐름 유형이 「${i.health!.name}」입니다. 영업활동에서 들어오는 현금이 부족해 차입금·보유 현금으로 운영 중이므로, 이익을 사외로 유출하기보다 회사에 유보하는 편이 안전합니다.`); }
  else if (warnSig.length) { verdict = "이월"; reasons.unshift(`${warnSig.join("·")}에서 주의 신호가 있어 이번에는 회사에 유보하는 편이 안전합니다.`); }
  else if (cash < MIN) { verdict = "이월"; reasons.unshift("곧 나갈 금액과 배당 지급일까지 낼 법인세·큰 지출 등을 차감하면 배당에 쓸 현금이 남지 않습니다."); }
  else if (amount >= MIN) {
    verdict = "배당";
    const by = i.taxBest !== null && amount === i.taxBest ? `주주별 세율이 ${line}로 끝나는 선` : amount === Math.floor(cash / MIN) * MIN ? "배당에 쓸 수 있는 현금" : "배당 한도";
    reasons.unshift(`한도·현금·현금흐름 유형 모두 양호합니다. 금액은 ${by}에 맞췄습니다.`);
  } else { verdict = "이월"; reasons.unshift("배당할 수 있는 금액이 1,000,000원보다 작습니다."); }
  if (verdict === "이월" && !bad && i.taxBest && cash >= i.taxBest) reasons.push(`참고: 주주별 금융소득 ${wonT(rule<number>("금융소득기준", payYear).value)} 기준은 해마다 새로 적용되어, 배당하지 않은 해의 ${line} 한도는 다음 해로 이월되지 않습니다.`);
  if (a.gift === "있음") reasons.push("자녀에게 주식을 증여할 계획이 있으면, 잉여금이 쌓일수록 주식 가치가 올라 증여세가 커질 수 있습니다. 해마다 한도 안에서 배당하는 쪽이 유리할 수 있습니다.");
  if (a.wage === "올림" || a.wage === "내림") reasons.push(`대표 급여를 ${a.wage === "올림" ? "올릴" : "내릴"} 계획이면 근로소득이 바뀌어 배당 세금도 달라집니다. 바뀐 급여가 장부에 반영된 뒤 다시 확인하세요.`);
  const infoSig = i.signals.filter((s) => s.level === "info").map((s) => s.name);
  if (verdict === "배당" && infoSig.length) reasons.push(`살펴볼 점: ${infoSig.join(" · ")}`);
  const head = verdict === "배당" ? `현금배당 ${wonT(amount)} 권장` : "이번에는 이월(차기로 넘김) 권장";
  return { verdict, amount: verdict === "배당" ? amount : 0, head, timing, reasons, facts, signals: i.signals, missing, cashForDividend: cash, bigPast };
}
