// 현금흐름표 풀이 — 건강 점검 세 가지, 회사 상태 판정, 이 표로 알 수 있는 것, 좋게 하려면(옛 ceo_report/cashflow.py health·diagnose·insights·improve).
// 숫자에서 나오는 사실과 그래서 볼 것만 쓴다. 판정은 올해 1월부터 기준일까지 누적으로 한다(한 달 조합은 자주 바뀜).
// 옛 프로그램과 다른 곳: 대금 회수 날수(최근 3달 ↔ 그 전) 문장은 뺐다 — 회수 날수는 자금 화면이 따로 계산한다.
import { ITEMS, type CashKey, type CashStatement } from "./cashstmt";

export type Level = "ok" | "warn" | "info";
const W = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
const BIG = 10_000_000;
const label = (k: CashKey) => ITEMS.find(([x]) => x === k)![2];

export interface HealthRow { q: string; a: string; level: Level }
export interface Health { verdict: string; level: Level; rows: HealthRow[]; runway: number | null }
/** 건강 점검: 돈을 버나(손익) · 번 돈이 들어오나(현금) · 버틸 돈이 있나(잔액). */
export function health(cf: CashStatement): Health {
  const P = cf.Y, r = P.rec, rows: HealthRow[] = [];
  rows.push(r.profit > 0 ? { q: "돈을 버는가 (손익)", a: `예 — 장부상 이익 ${W(r.profit)}`, level: "ok" } : { q: "돈을 버는가 (손익)", a: `아니오 — 장부상 손실 ${W(r.profit)}`, level: "warn" });
  if (P.op > 0 && P.op >= r.profit * 0.8) rows.push({ q: "번 돈이 들어오는가 (현금)", a: `예 — 본업 현금 ${W(P.op)}`, level: "ok" });
  else rows.push({ q: "번 돈이 들어오는가 (현금)", a: `아직 — 본업 현금 ${W(P.op)} (받을 돈 ${r.ar < 0 ? W(-r.ar) : "0원"} 늘어남)`, level: r.profit <= 0 ? "warn" : "info" });
  const runway = cf.spendMonthly > 0 ? cf.end / cf.spendMonthly : null;
  if (runway !== null) {
    // 정기예금·적금은 통장 잔액에 없지만 회사 돈이라, 더하면 넉넉할 때는 「주의」 대신 「참고」로 낮춘다.
    const withDep = (cf.end + Math.max(cf.deposit, 0)) / cf.spendMonthly;
    const level: Level = runway >= 3 ? "ok" : runway >= 1.5 || withDep >= 3 ? "info" : "warn";
    rows.push({ q: "버틸 돈이 있는가 (잔액)", a: `통장 ${W(cf.end)} = 최근 ${cf.spendMonths}달 평균으로 본업에 나가는 돈(한 달 ${W(cf.spendMonthly)})의 ${runway.toFixed(1)}달 치${cf.deposit > 0 ? `. 정기예금·적금 ${W(cf.deposit)}까지 더하면 ${withDep.toFixed(1)}달 치` : ""}`, level });
  }
  else rows.push({ q: "버틸 돈이 있는가 (잔액)", a: `통장 ${W(cf.end)}`, level: "info" });
  const warn = rows.filter((x) => x.level === "warn");
  if (!warn.length && rows.every((x) => x.level === "ok")) return { verdict: "건강합니다 — 돈을 벌고, 번 돈이 들어오고, 버틸 돈도 있습니다.", level: "ok", rows, runway };
  if (!warn.length) return { verdict: "이익은 나지만 현금이 늦게 도는 상태입니다 — 회수가 늦어지지 않는 한 일이 늘 때 생기는 모습입니다.", level: "info", rows, runway };
  return { verdict: `주의가 필요합니다 — ${warn.map((x) => x.q.split(" (")[0]).join(" · ")} 쪽에서 신호가 있습니다.`, level: "warn", rows, runway };
}

// 세 칸 부호 조합 → 회사 상태(본업·묶어 둔 돈·빌리고 갚은 돈).
const STATES: Record<string, [string, Level, string, string]> = {
  "+--": ["안정형", "ok", "본업으로 번 돈으로 묶어 둘 돈도 마련하고 빚도 갚고 있습니다.", "가장 건강한 모습입니다. 회사가 스스로 번 돈으로 움직입니다."],
  "+-+": ["확장형", "info", "본업으로 돈을 벌면서, 빌린 돈까지 보태 맡기거나 투자하고 있습니다.", "본업이 받쳐 주는 동안은 괜찮습니다. 빌린 돈의 쓰임과 갚을 일정을 같이 보세요."],
  "++-": ["정리형", "ok", "본업으로 번 돈에 맡겨 둔 돈까지 찾아 빚을 갚고 있습니다.", "빚이 줄어드는 중입니다. 맡겨 둔 돈이 얼마나 남았는지 보세요."],
  "+++": ["현금 쌓기형", "info", "본업으로 번 돈, 찾은 돈, 빌린 돈이 모두 통장에 쌓이고 있습니다.", "큰 지출을 앞두고 모으는 것이면 괜찮지만, 이유 없이 빌린 돈이 놀고 있다면 이자만 나갑니다."],
  "--+": ["빌린 돈 의존형", "warn", "본업에서 돈이 빠져나가고, 그 빈자리를 빌린 돈으로 메우고 있습니다.", "일이 늘며 대금 회수가 늦어질 때 흔한 모습입니다. 못 받은 돈이 제때 들어오는지, 빌린 돈을 언제 갚는지 꼭 확인하세요."],
  "-++": ["버티기형", "warn", "본업에서 돈이 빠져나가 맡겨 둔 돈을 찾고 돈도 빌려 메우고 있습니다.", "이 상태가 길어지면 쓸 수 있는 돈이 빠르게 줄어듭니다. 대금 회수와 지출 시기를 먼저 점검하세요."],
  "-+-": ["주의형", "warn", "본업에서 돈이 빠지는데 맡겨 둔 돈을 찾아 빚까지 갚고 있습니다.", "통장 잔액이 빠르게 줄 수 있는 모습입니다. 남은 잔액으로 몇 달을 버틸지 자금 전망과 함께 보세요."],
  "---": ["잔액 소진형", "warn", "본업·묶어 둔 돈·빌리고 갚은 돈이 모두 마이너스라 통장 잔액으로 버티고 있습니다.", "잔액이 줄어드는 만큼만 버틸 수 있습니다. 대금 회수 일정과 큰 지출을 먼저 확인하세요."],
};
export const SIGN_WORD = { "+": "들어옴", "-": "나감", "0": "거의 없음" } as const;
export type Sign = keyof typeof SIGN_WORD;
export interface Diagnosis { name: string; level: Level; what: string; look: string; signs: [Sign, Sign, Sign]; why: string[]; basis: string; threshold: number }
export function diagnose(cf: CashStatement): Diagnosis {
  const P = cf.Y, r = P.rec;
  const gross = Object.values(P.cash).reduce((n, v) => n + Math.abs(v), 0);
  const th = Math.max(1_000_000, gross * 0.005); // 오간 돈 전체의 0.5% 또는 100만 원보다 작으면 「거의 없음」
  const sign = (v: number): Sign => (v > th ? "+" : v < -th ? "-" : "0");
  const signs: [Sign, Sign, Sign] = [sign(P.op), sign(P.inv), sign(P.fin)];
  const key = signs[0].replace("0", "+") + signs[1].replace("0", "-") + signs[2].replace("0", "-");
  const [name, level, what, look] = STATES[key]!;
  const why: string[] = [];
  if (P.op < 0 && r.ar < 0) why.push(`본업이 마이너스인 가장 큰 이유는 아직 못 받은 매출 대금이 ${W(-r.ar)} 늘었기 때문입니다. 장부상 이익은 ${W(r.profit)}입니다.`);
  else if (P.op < 0 && r.profit < 0) why.push(`본업이 마이너스인 이유는 장부상 손실(${W(r.profit)})입니다.`);
  else if (P.op > 0) why.push(`본업에서 ${W(P.op)}이 들어왔습니다(장부상 이익 ${W(r.profit)}).`);
  const finIn = P.cash["대출받음"] + Math.max(P.cash["자본"], 0);
  if (finIn > 0) why.push(`빌리거나 받은 돈 ${W(finIn)}이 들어왔고, 갚은 돈은 ${W(-(P.fin - finIn))}입니다.`);
  else if (P.fin < 0) why.push(`빚·대표이사 돈으로 ${W(-P.fin)}을 갚았습니다.`);
  if (signs[1] === "0") why.push(`묶어 두거나 찾은 돈은 크지 않아(${W(P.inv)}) 판단에 영향이 거의 없습니다.`);
  return { name, level, what, look, signs, why, basis: `${cf.year}년 1월~${cf.months.length}월 누적`, threshold: Math.round(th) };
}

export interface Insight { title: string; body: string; look: string; level: Level }
/** 이 표로 알 수 있는 것. */
export function insights(cf: CashStatement): Insight[] {
  const P = cf.Y, r = P.rec, c = P.cash, out: Insight[] = [];
  const span = `${cf.year}년 1월~${cf.months.length}월`;
  if (r.profit > 0) {
    const ratio = P.op / r.profit;
    if (ratio >= 0.8) out.push({ title: "이익이 현금으로 잘 들어오고 있습니다", body: `${span} 장부상 이익 ${W(r.profit)} 중 본업 현금으로 ${W(P.op)}이 들어왔습니다. 이익 100원당 현금 ${Math.round(ratio * 100)}원입니다.`, look: "지금처럼 행사 뒤 대금을 제때 받는지 계속 보면 됩니다.", level: "ok" });
    else out.push({ title: "이익만큼 현금이 들어오지 않았습니다", body: `${span} 장부상 이익은 ${W(r.profit)}인데 본업 현금은 ${W(P.op)}입니다. ${P.op > 0 ? `이익 100원당 현금 ${Math.round(ratio * 100)}원입니다. ` : "이익은 났는데 본업 현금은 오히려 빠져나갔습니다. "}돈이 아직 다른 곳(주로 받을 돈)에 묶여 있다는 뜻입니다.`, look: "「못 받은 매출 대금」 줄과 받을 돈 목록을 함께 보세요.", level: "warn" });
  } else if (r.profit < 0) out.push({ title: "장부상 손실입니다", body: `${span} 장부상 이익이 ${W(r.profit)}(손실)입니다. 본업 현금은 ${W(P.op)}입니다.`, look: "손실이 이어지면 통장 돈이 줄어듭니다. 비용 항목을 보세요.", level: "warn" });
  if (r.ar < 0 && -r.ar >= Math.max(Math.abs(r.profit) * 0.3, BIG)) out.push({ title: "못 받은 매출 대금이 늘었습니다", body: `${span} 아직 입금되지 않은 매출 대금이 ${W(-r.ar)} 늘었습니다. 그만큼 이익은 났지만 통장에는 아직 없습니다.`, look: "입금일이 지난 고객이 있는지 받을 돈 목록에서 확인하세요.", level: "warn" });
  else if (r.ar >= BIG) out.push({ title: "밀린 대금을 많이 받았습니다", body: `${span} 예전에 매출로 잡아 둔 대금 중 ${W(r.ar)}이 들어와 받을 돈이 줄었습니다.`, look: "이번 기간 현금이 이익보다 많은 이유입니다. 다음 기간에도 같은 수준을 기대하긴 어렵습니다.", level: "info" });
  if (r.ap >= BIG) out.push({ title: "곧 나갈 돈이 쌓였습니다", body: `${span} 아직 주지 않은 업체·카드·급여 대금이 ${W(r.ap)} 늘었습니다. 지금 통장 잔액에는 이 돈이 아직 남아 있습니다.`, look: "자금 전망의 지급 일정에 이 금액이 잡혀 있는지 확인하세요.", level: "info" });
  let run = 0;
  for (let i = cf.months.length - 1; i >= 0 && cf.months[i]!.op < 0; i--) run++;
  if (run >= 2) out.push({ title: `본업 현금이 ${run}달 연속 마이너스입니다`, body: `최근 ${run}달 동안 본업에서 들어온 돈보다 나간 돈이 많았습니다(합계 ${W(cf.months.slice(-run).reduce((n, m) => n + m.op, 0))}).`, look: "행사가 몰려 비용이 먼저 나간 것인지, 대금 회수가 늦어진 것인지 받을 돈 변화와 같이 보세요.", level: "warn" });
  if (P.op < 0 && P.fin > 0) out.push({ title: "본업에서 빠진 돈을 빌린 돈으로 메웠습니다", body: `${span} 본업 현금은 ${W(P.op)}인데 빌리고 갚은 돈으로 ${W(P.fin)}이 들어왔습니다.`, look: "빌린 돈은 갚을 돈입니다. 대출 만기·상환 일정과 앞으로의 대금 회수를 같이 보세요.", level: "warn" });
  else if (P.op < 0 && P.total < 0) out.push({ title: "본업에서 빠진 만큼 통장 돈이 줄었습니다", body: `${span} 본업 현금 ${W(P.op)}, 통장 잔액은 ${W(-P.total)} 줄었습니다.`, look: "남은 잔액으로 몇 달을 버틸 수 있는지 자금 전망을 함께 보세요.", level: "warn" });
  else if (P.op > 0 && P.fin < 0) out.push({ title: "번 돈으로 빚을 갚았습니다", body: `${span} 본업 현금 ${W(P.op)} 중 ${W(-P.fin)}을 대출·대표이사 돈 갚는 데 썼습니다.`, look: "빚이 줄어 이자 부담이 가벼워집니다.", level: "ok" });
  const outs = ITEMS.filter(([k, s]) => s === "op" && c[k] < 0).map(([k]) => [k, -c[k]] as [CashKey, number]);
  const totOut = outs.reduce((n, [, v]) => n + v, 0);
  if (totOut > 0) {
    const [k, v] = outs.reduce((a, b) => (b[1] > a[1] ? b : a));
    out.push({ title: `본업에서 가장 많이 나간 곳은 「${label(k)}」입니다`, body: `${span} 본업으로 나간 돈 ${W(totOut)} 중 ${W(v)}(${Math.round((v * 100) / totOut)}%)이 ${label(k)}입니다.`, look: k === "카드" ? "법인카드 대금이 크면 카드 결제일에 통장 돈이 한꺼번에 빠집니다." : "이 항목이 매출과 같은 비율로 움직이는지 달마다 보세요.", level: "info" });
  }
  const dep = c["정기넣음"] + c["정기찾음"];
  if (c["정기넣음"] && Math.abs(dep) >= 1_000_000) out.push({ title: "정기예금·적금으로 옮긴 돈이 있습니다", body: `${span} 정기예금·적금에 ${W(-c["정기넣음"])}을 넣고 ${W(c["정기찾음"])}을 찾았습니다(차이 ${dep > 0 ? "+" : ""}${W(dep)}).`, look: "정기예금은 통장 잔액에서 빠져 있지만 회사 돈입니다. 급할 때 깰 수 있는지(만기) 확인해 두세요.", level: "info" });
  if (cf.months.length > 1) {
    const low = cf.months.reduce((a, b) => (b.end < a.end ? b : a)), last = cf.months.at(-1)!;
    out.push({ title: `월말 통장 잔액이 가장 낮았던 달은 ${low.month}월입니다`, body: `${low.month}월 말 잔액 ${W(low.end)}. 지금(${last.month}월 말) 잔액은 ${W(last.end)}입니다.`, look: "행사 대금이 들어오기 전 달에 잔액이 낮아지는지 해마다 같은 때를 비교해 보세요.", level: "info" });
  }
  return out;
}

export interface Improve { todo: string; why: string; effect: string }
/** 현금흐름을 좋게 하려면: 이 표의 숫자에서 나온 할 일과 근거·효과. 효과는 이 표의 숫자로 셀 수 있는 것만. */
export function improve(cf: CashStatement): Improve[] {
  const P = cf.Y, r = P.rec, c = P.cash, out: Improve[] = [];
  const span = `${cf.year}년 1월~${cf.months.length}월`;
  const y = Number(cf.to.slice(0, 4)), days = Math.max(1, Math.round((Date.UTC(y, Number(cf.to.slice(4, 6)) - 1, Number(cf.to.slice(6, 8))) - Date.UTC(y, 0, 1)) / 86_400_000) + 1), weeks = days / 7;
  if (r.ar < 0 && -r.ar >= BIG) out.push({ todo: "행사 대금 받는 날을 앞당기기", why: `${span} 못 받은 매출 대금이 ${W(-r.ar)} 늘었습니다. 본업 현금이 이익보다 적은 가장 큰 이유입니다.`, effect: `행사가 끝나면 바로 계산서를 내고, 입금일이 지난 건은 주마다 고객에게 확인합니다. 받는 만큼 본업 현금이 그대로 늘어납니다(예: 늘어난 금액의 절반이면 ${W(Math.floor(-r.ar / 2))}).` });
  if (P.op < 0 || r.pre < 0) out.push({ todo: "큰 행사는 고객에게서도 계약금 받기", why: `${r.pre < 0 ? `업체에 먼저 준 계약금이 ${W(-r.pre)} 늘었습니다. ` : ""}${span} 본업 현금은 ${W(P.op)}입니다. 행사 전에 업체 돈은 먼저 나가는데 고객 돈은 행사 뒤에 들어옵니다.`, effect: "계약할 때 고객 계약금(선금)을 받으면 업체에 먼저 주는 돈을 회사 돈 대신 고객 돈으로 낼 수 있습니다. 계약서·견적서 조건에 넣는 것이 시작입니다." });
  const biz = -c["업체"];
  if (P.op < 0 && biz > 0) { const wk = Math.round(biz / weeks); out.push({ todo: "업체 대금 지급일을 고객 입금일에 맞추기", why: `${span} 행사 업체에 보낸 돈이 ${W(biz)}, 한 주 평균 ${W(wk)}입니다.`, effect: `업체와 「행사 후 ○일 지급」처럼 기한을 정해 고객 대금이 들어온 뒤에 나가게 하면, 지급을 한 주만 늦춰도 통장에 ${W(wk)}쯤 더 남습니다(거래처와의 약속 범위 안에서).` }); }
  const card = -c["카드"], outs = ITEMS.reduce((n, [k, s]) => n + (s === "op" && c[k] < 0 ? -c[k] : 0), 0);
  if (card > 0 && outs && card / outs >= 0.15) out.push({ todo: "법인카드 결제일 정리", why: `${span} 법인카드 대금이 ${W(card)}으로 본업에서 나간 돈의 ${Math.round((card * 100) / outs)}%입니다.`, effect: "카드사별 결제일이 고객 대금이 많이 들어오는 날 뒤에 오도록 맞추면 결제일에 통장 잔액이 바닥나는 것을 막을 수 있습니다." });
  const paid = -c["이자낸"], got = c["이자받"];
  if (c["대출받음"] > 0 || (paid > 0 && P.fin > 0)) out.push({ todo: "대출 갚는 계획을 대금 회수에 맞추기", why: `${span} 대출로 ${W(c["대출받음"])}이 들어왔고, 대출 이자로 ${W(paid)}을 냈습니다.${c["정기넣음"] && got ? ` 같은 기간 예금 이자는 ${W(got)} 받았습니다.` : ""}`, effect: "못 받은 대금이 들어오면 그 돈으로 대출 원금을 먼저 갚는 순서를 정해 두면 이자가 줄고 「빌린 돈 의존형」에서 벗어납니다. 빌린 돈이 있는데 남는 돈을 정기예금에 넣으면 보통 받는 이자보다 내는 이자가 큽니다." });
  if (P.op > 0 && P.fin >= 0 && P.inv >= 0 && P.total > 0) out.push({ todo: "남는 돈 쓰임 정하기", why: `${span} 본업으로 ${W(P.op)}이 들어와 통장 돈이 ${W(P.total)} 늘었습니다.`, effect: "앞으로 3달 지급 예정만큼은 통장에 두고, 그보다 남는 돈은 대출 상환이나 짧은 정기예금으로 옮기면 놀고 있는 돈이 줄어듭니다." });
  return out;
}

export const GLOSSARY: [string, string][] = [
  ["현금흐름표", "한 기간 동안 통장에 돈이 어디서 들어오고 어디로 나갔는지 정리한 표. 손익계산서가 「얼마 벌었나」라면, 현금흐름표는 「돈이 실제로 얼마나 들어오고 나갔나」입니다."],
  ["장부상 이익", "일을 끝낸 시점에 매출과 비용을 잡아 계산한 이익. 돈이 들어오기 전에도 이익이 생길 수 있습니다."],
  ["미수금 (받을 돈)", "계산서를 냈거나 일을 끝냈지만 아직 받지 못한 돈."],
  ["미지급금·미지급비용 (줄 돈)", "비용은 생겼지만 아직 주지 않은 돈. 업체 대금, 카드 대금, 다음 달에 줄 급여 등."],
  ["선급금 (미리 준 돈)", "행사 전에 업체에 먼저 준 계약금. 행사가 끝나면 비용으로 바뀝니다."],
  ["부가세", "고객에게 받은 10%는 나라에 낼 돈이고, 업체에 준 10%는 돌려받을 돈. 둘의 차이를 분기마다 냅니다."],
  ["원천세·4대보험", "급여를 줄 때 미리 떼어 두었다가 다음 달 10일에 내는 세금과 보험료."],
  ["본업 현금", "행사를 하고 받은 돈에서 업체·카드·급여·세금으로 나간 돈을 뺀 것. 이 숫자가 꾸준히 플러스여야 회사가 스스로 굴러갑니다."],
  ["정기예금·적금 (묶어 둔 돈)", "회사 돈이지만 만기 전에는 바로 쓰기 어려워 통장 잔액과 따로 봅니다."],
  ["가수금", "회사 통장에 들어왔지만 성격이 정해지지 않은 돈. 이 회사에서는 대표이사가 회사에 잠시 넣어 둔 돈입니다."],
];
