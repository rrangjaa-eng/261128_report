// 중복 입력 의심 전표(예전 프로그램 review_checks.py, 실제로 같은 고객·같은 금액 매출전표 2건이 있었음).
// 같은 날, 줄 묶음(계정코드·거래처코드·차변·대변)이 똑같은데 전표번호만 다른 매출·매입 전표. 지우거나 빼지 않고 목록만 보인다.
// 매출(401~450) 또는 원가·판관비 줄이 있고, 거래처코드가 있는 줄이 하나라도 있는 전표만 본다(급여·카드 묶음 같은 내부 전표는 뺌).
import { isRevenue, plSection } from "./accounts";
import type { JournalLine } from "./journal";
import { tradeKey, voucherKey } from "./keys";
import { lineId } from "./util";
import type { CheckResult } from "./checks";

export interface DupGroup { date: string; vouchers: string[]; amount: number; tradeName: string; lineIds: string[][] }

export function duplicateVouchers(lines: JournalLine[], from: string, to: string): { groups: DupGroup[]; check: CheckResult } {
  const vs = new Map<string, JournalLine[]>();
  for (const l of lines) {
    if (l.date < from || l.date > to) continue;
    const k = voucherKey(l);
    (vs.get(k) ?? vs.set(k, []).get(k)!).push(l);
  }
  const bySig = new Map<string, { date: string; voucher: string; ls: JournalLine[] }[]>();
  for (const ls of vs.values()) {
    const first = ls[0]!;
    const pl = ls.some((l) => isRevenue(l.account) || plSection(l.account) === "원가" || plSection(l.account) === "판관비");
    if (!pl || !ls.some((l) => tradeKey(l.tradeCode))) continue;
    const sig = first.date + "|" + ls.map((l) => `${l.account}:${tradeKey(l.tradeCode)}:${l.debit}:${l.credit}`).sort().join(",");
    (bySig.get(sig) ?? bySig.set(sig, []).get(sig)!).push({ date: first.date, voucher: first.voucher, ls });
  }
  const groups: DupGroup[] = [];
  for (const xs of bySig.values()) {
    if (xs.length < 2) continue;
    const ls = xs[0]!.ls;
    const t = ls.find((l) => tradeKey(l.tradeCode));
    groups.push({
      date: xs[0]!.date, vouchers: xs.map((x) => x.voucher).sort(),
      amount: ls.reduce((s, l) => s + Math.max(l.debit, 0), 0), tradeName: t?.tradeName || t?.tradeCode || "",
      lineIds: xs.map((x) => x.ls.map(lineId)),
    });
  }
  groups.sort((a, b) => b.amount - a.amount);
  const won = (n: number) => Math.round(n).toLocaleString("ko-KR");
  const md = (d: string) => `${+d.slice(4, 6)}/${+d.slice(6, 8)}`;
  const check: CheckResult = {
    id: "dup-vouchers", title: "중복 입력 의심 전표",
    status: groups.length ? "unknown" : "ok",
    detail: groups.length
      ? `같은 날·같은 계정·거래처·금액인데 전표번호만 다른 전표 ${groups.length}묶음: ${groups.slice(0, 3).map((g) => `${md(g.date)} ${g.tradeName} ${won(g.amount)}원(전표 ${g.vouchers.join("·")})`).join(", ")}${groups.length > 3 ? ` 외 ${groups.length - 3}묶음` : ""}. 두 번 입력됐는지 위하고에서 확인하세요.`
      : "같은 날·같은 계정·거래처·금액인데 전표번호만 다른 매출·매입 전표가 없습니다.",
  };
  return { groups, check };
}
