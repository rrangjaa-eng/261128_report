// 늦게 입력되는 비용 찾기(법인카드·급여·4대보험·임차료 같은 매달 전표).
// 예전 프로그램에서 배운 것(사용자 2026-11-13·14): 카드 전표는 전월분을 카드사 묶음으로 한꺼번에 넣는다.
//   - 덜 들어온 달은 비용이 적어 이익이 부풀어 보인다 → 그 달을 '잠정'으로 표시하고, 덜 잡힌 금액을 어림으로 따로 보인다.
//   - 카드는 금액으로 '적음'을 보지 않는다(카드 사용은 달마다 크게 오르내림). 그달 전표가 하나도 없을 때만 알린다.
//   - 카드는 카드 번호가 아니라 카드사로 묶는다(카드를 바꾸면 옛 번호는 0 이 됨).
// 어림은 확정 손익에 더하지 않는다. 장부 숫자는 그대로 두고 옆에 따로 보인다.
import { groupOf, inGroup, plSection } from "./accounts";
import type { JournalLine } from "./journal";
import type { CheckResult } from "./checks";
import { addMonths, endOfMonth, lineId, monthOf } from "./util";
import { tradeKey } from "./keys";

const SMALL = 100_000;   // 앞 석 달 평균이 이보다 작으면 보지 않음
const THIN = 0.3;        // 판관비: 앞 석 달 평균의 30% 이하면 '적음'
const GRACE_DAYS = 5;    // 이번 달: 보통 들어오던 날 + 5일이 지나도록 없으면 '아직 없음'

export type LateKind = "없음" | "적음" | "아직 없음";
export interface LateFinding {
  month: string;
  /** sga:계정묶음(판관비 계정, 예 sga:801) · card:카드사 · ap:거래처코드(미지급금 대변). */
  key: string; label: string; kind: LateKind;
  /** 그달 장부 금액. */
  amount: number;
  /** 앞 석 달 평균. */
  average: number;
  /** 덜 잡힌 것으로 어림한 금액(평균 − 그달 금액). 확정 손익에 더하지 않는다. */
  estimate: number;
  text: string;
}
export interface LateMonth {
  month: string;
  /** closed = 달이 끝남. 진행 중인 달은 늘 잠정. */
  closed: boolean; provisional: boolean;
  /** 판관비 계정에서 덜 잡힌 어림 합(부가세 제외, 장부 기준). */
  expenseShort: number;
  /** 미지급금(카드·매달 거래처)에서 덜 잡힌 어림 합(청구액 기준, 부가세 포함일 수 있음). expenseShort 와 같은 비용일 수 있어 더하지 않는다. */
  payableShort: number;
  findings: LateFinding[];
}

/** 카드 거래처 이름 '카드사_끝번호'(예전 프로그램 D11, 실제 자료에서 확인된 모양). 묶어서 알림을 줄이는 데만 쓰고 금액을 잇는 데는 쓰지 않는다. */
const cardCompany = (name: string) => /^([^_\s]+)_\d{3,4}$/.exec(name.trim())?.[1] ?? null;
const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
const mm = (m: string) => `${+m.slice(4, 6)}월`;
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor((s.length - 1) / 2)]!; };

/**
 * asOf 가 든 달(진행 중)과 그 앞 끝난 두 달을 본다. history(작년 분개장 줄, 있으면)는 1~3월에 앞 석 달을 채우는 데만 쓴다.
 * - 끝난 달: 앞 석 달 모두 있었고 평균이 10만 원 이상인데 그달 0 → '없음'. 판관비 계정은 평균의 30% 이하도 '적음'.
 * - 진행 중인 달: 앞 석 달 모두 있었는데 이번 달 아직 없고, 보통 들어오던 날(앞 석 달 마지막 전표일의 가운데) + 5일이 지남 → '아직 없음'.
 * 원가 계정(451~799)은 보지 않는다(행사에 따라 달마다 다름, 프로젝트·지급 요청 쪽에서 봄). 감가상각은 따로 나눠 잡으므로 뺀다.
 * 미지급금 거래처도 같은 전표(날짜+전표번호)에 판관비 줄이 있는 것만 본다(원가 매입 미지급금은 뺌).
 */
export function lateEntries(lines: JournalLine[], asOf: string, history: JournalLine[] = []): { months: LateMonth[]; findings: LateFinding[]; check: CheckResult } {
  type Cell = { amount: number; lastDay: number };
  const series = new Map<string, { label: string; per: Map<string, Cell> }>();
  const add = (key: string, label: string, l: JournalLine, v: number) => {
    const s = series.get(key) ?? { label, per: new Map<string, Cell>() };
    if (!series.has(key)) series.set(key, s);
    const m = monthOf(l.date), c = s.per.get(m) ?? { amount: 0, lastDay: 0 };
    c.amount += v; c.lastDay = Math.max(c.lastDay, +l.date.slice(6, 8));
    s.per.set(m, c);
  };
  // 미지급금 거래처는 같은 전표에 판관비 줄이 있을 때만 본다. 원가(행사) 매입은 행사에 따라 달마다 달라 「매달 있던 전표」가 아니다.
  const vkey = (l: JournalLine) => `${l.date}|${l.voucher}`;
  // 카드·미지급금 대변은 그 전표의 판관비 몫만 센다(점검 2026-12-02: 카드 합계에 원가 매입이 섞이던 것).
  // 몫 = 판관비 차변 ÷ (판관비 + 원가 차변). 원가만 있는 전표는 0, 판관비만 있으면 1.
  const sgaVouchers = new Set<string>();
  const vSga = new Map<string, number>(), vCost = new Map<string, number>();
  for (const l of [...history, ...lines]) {
    const sec = plSection(l.account, l.accountName), k = vkey(l);
    if (sec === "판관비" && !inGroup(l.account, "depreciation")) { sgaVouchers.add(k); vSga.set(k, (vSga.get(k) ?? 0) + l.debit); }
    else if (sec === "원가") vCost.set(k, (vCost.get(k) ?? 0) + l.debit);
  }
  const sgaShare = (l: JournalLine) => { const k = vkey(l), a = vSga.get(k) ?? 0, c = vCost.get(k) ?? 0; return c <= 0 ? 1 : a <= 0 ? 0 : a / (a + c); };
  for (const l of [...history, ...lines]) {
    if (l.date > asOf) continue;
    if (plSection(l.account, l.accountName) === "판관비" && !inGroup(l.account, "depreciation")) {
      const g = groupOf(l.account)!;
      add(`sga:${g}`, l.accountName ? `${l.accountName.replace(/\(.*\)$/, "")}(${g})` : `판관비 ${g}`, l, l.debit - l.credit);
    } else if ((inGroup(l.account, "accrued") || groupOf(l.account) === "262") && l.credit > 0) {
      // 카드 전표는 미지급금(253)이나 미지급비용(262, 예전 프로그램 실제 자료)에 들어온다.
      const card = cardCompany(l.tradeName), t = tradeKey(l.tradeCode);
      const share = sgaShare(l);
      if (card) { if (share > 0) add(`card:${card}`, `${card} 카드(카드사 합계)`, l, Math.round(l.credit * share)); }
      else if (t && inGroup(l.account, "accrued") && sgaVouchers.has(vkey(l))) add(`ap:${t}`, `${l.tradeName || t} 미지급금`, l, Math.round(l.credit * share));
    }
  }

  const cur = monthOf(asOf);
  const curClosed = endOfMonth(cur) <= asOf;
  const closedMonths = curClosed ? [addMonths(cur, -1), cur] : [addMonths(cur, -2), addMonths(cur, -1)];
  const findings: LateFinding[] = [];
  for (const [key, s] of series) {
    const amt = (m: string) => s.per.get(m)?.amount ?? 0;
    const base = (m: string) => [1, 2, 3].map((k) => addMonths(m, -k));
    const sga = key.startsWith("sga:");
    for (const m of closedMonths) {
      const b = base(m).map(amt);
      const avg = (b[0]! + b[1]! + b[2]!) / 3;
      if (!b.every((x) => x > 0) || avg < SMALL) continue;
      const a = amt(m);
      if (a <= 0) findings.push({ month: m, key, label: s.label, kind: "없음", amount: a, average: avg, estimate: avg, text: `${mm(m)} ${s.label} 전표가 하나도 없습니다. 앞 석 달은 매달 있었습니다(평균 ${won(avg)}).` });
      else if (sga && a <= THIN * avg) findings.push({ month: m, key, label: s.label, kind: "적음", amount: a, average: avg, estimate: avg - a, text: `${mm(m)} ${s.label} ${won(a)}은 앞 석 달 평균 ${won(avg)}의 ${Math.round((100 * a) / avg)}%입니다. 덜 들어왔을 수 있습니다.` });
    }
    if (!curClosed) {
      const b = base(cur);
      const avg = b.reduce((x, m) => x + amt(m), 0) / 3;
      if (b.every((m) => amt(m) > 0) && avg >= SMALL && amt(cur) <= 0) {
        const usual = median(b.map((m) => s.per.get(m)!.lastDay));
        if (+asOf.slice(6, 8) > usual + GRACE_DAYS) findings.push({ month: cur, key, label: s.label, kind: "아직 없음", amount: 0, average: avg, estimate: avg, text: `${s.label}: 앞 석 달은 매달 ${usual}일쯤까지 들어왔는데 ${mm(cur)}은 아직 없습니다(평균 ${won(avg)}).` });
      }
    }
  }
  findings.sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0) || b.estimate - a.estimate || a.key.localeCompare(b.key));

  const months: LateMonth[] = [...new Set([...closedMonths, cur])].sort().map((month) => {
    const f = findings.filter((x) => x.month === month);
    const closed = endOfMonth(month) <= asOf;
    return {
      month, closed, provisional: !closed || f.length > 0, findings: f,
      expenseShort: f.filter((x) => x.key.startsWith("sga:")).reduce((s, x) => s + x.estimate, 0),
      payableShort: f.filter((x) => !x.key.startsWith("sga:")).reduce((s, x) => s + x.estimate, 0),
    };
  });
  const id = "late-entries", title = "늦게 들어오는 비용";
  const hasBase = [...series.values()].some((s) => s.per.size >= 3);
  const check: CheckResult = !hasBase
    ? { id, title, status: "unknown", detail: "석 달 넘게 쌓인 매달 전표가 없어 빠진 것을 판단할 수 없습니다." }
    : findings.length
      ? { id, title, status: "fail", detail: `매달 있던 전표 ${findings.length}건이 빠졌거나 적습니다. 그 달 비용이 적게, 이익이 많게 보일 수 있습니다.`, rows: findings.map((x) => ({ month: x.month, item: x.label, kind: x.kind, amount: Math.round(x.amount), average: Math.round(x.average), estimate: Math.round(x.estimate) })) }
      : { id, title, status: "ok", detail: "매달 있던 판관비·카드·미지급금 전표가 지난 두 달에 모두 있습니다." };
  return { months, findings, check };
}

/** 전표 근거: 그 열쇠의 그달 줄 id(화면에서 근거로 열 때). */
export function lateEvidence(lines: JournalLine[], key: string, month: string): string[] {
  const [kind, v] = [key.slice(0, key.indexOf(":")), key.slice(key.indexOf(":") + 1)];
  return lines.filter((l) => monthOf(l.date) === month && (
    kind === "sga" ? groupOf(l.account) === v && plSection(l.account, l.accountName) === "판관비"
      : kind === "card" ? (inGroup(l.account, "accrued") || groupOf(l.account) === "262") && l.credit > 0 && cardCompany(l.tradeName) === v
      : inGroup(l.account, "accrued") && l.credit > 0 && tradeKey(l.tradeCode) === v
  )).map(lineId);
}
