// 중복 입력 의심 전표(예전 프로그램 review_checks.py, 실제로 같은 고객·같은 금액 매출전표 2건이 있었음).
// 같은 날, 줄 묶음(계정코드·거래처코드·차변·대변)이 똑같은데 전표번호만 다른 매출·매입 전표. 지우거나 빼지 않고 목록만 보인다.
// 매출(401~450) 또는 원가·판관비 줄이 있고, 거래처코드가 있는 줄이 하나라도 있는 전표만 본다(급여·카드 묶음 같은 내부 전표는 뺌).
import { isRevenue, plSection } from "./accounts";
import type { JournalLine } from "./journal";
import { tradeKey, groupByVoucher } from "./keys";
import { lineId } from "./util";
import { evIso, type CheckResult } from "./checks";
import { cnt, wonT } from "./money";
import { isSeen, type CheckFixes } from "./fixes";

export interface DupGroup { date: string; vouchers: string[]; amount: number; tradeName: string; lineIds: string[][] }

/** 묶음의 변하지 않는 열쇠(본인이 '확인 완료'으로 표시할 때 씀): 날짜와 전표번호들. */
export const dupKey = (g: { date: string; vouchers: string[] }) => `dup:${g.date}:${g.vouchers.join(",")}`;

/** 본인이 확인함(문제 없음)으로 내린 묶음인지: 확인할 때의 금액과 지금 금액이 같을 때만. */
export const dupSig = (g: { amount: number }) => String(g.amount);
const dupSeen = (seen: CheckFixes["seen"], g: DupGroup) => isSeen({ seen }, dupKey(g), dupSig(g));

/** 중복 입력 묶음 찾기(기간·확인함 거르기 없이). 중복 전표 판정은 여기 한 곳(점검 목록·프로젝트 차이 추정 원인이 함께 씀, 중복 계산 묶음 8).
 *  surplus = 원본 한 장을 뺀, 취소되지 않고 남은 나머지 전표들의 줄. */
export function dupGroupsOf(lines: JournalLine[]): { all: (DupGroup & { surplus: JournalLine[] })[]; vouchers: number; reversals: number } {
  const vs = groupByVoucher(lines);
  // 프로젝트(nm_project)가 다르면 다른 건이다(실제: 같은 날 같은 거래처·같은 금액 두 장이 [26049]·[26020] 다른 행사).
  // 마이너스(취소) 전표: 줄마다 금액이 원 전표의 음수. 같은 날 같은 전표 3장 + 취소 2장이면 남는 건 1장이라 중복이 아니다
  // (2026-11-30 실제 자료: 80묶음 대부분이 이렇게 취소된 것이었음).
  const linesSig = (ls: JournalLine[], sign: 1 | -1) => ls.map((l) => `${l.account}:${tradeKey(l.tradeCode)}:${l.project}:${sign * l.debit}:${sign * l.credit}`).sort().join(",");
  const reversals = new Map<string, string[]>();   // 원 전표 줄 묶음 → 취소 전표 날짜들
  const bySig = new Map<string, { date: string; voucher: string; ls: JournalLine[] }[]>();
  for (const ls of vs.values()) {
    const first = ls[0]!;
    const pl = ls.some((l) => isRevenue(l.account) || plSection(l.account) === "원가" || plSection(l.account) === "판관비");
    if (!pl || !ls.some((l) => tradeKey(l.tradeCode))) continue;
    if (ls.every((l) => l.debit <= 0 && l.credit <= 0) && ls.some((l) => l.debit < 0 || l.credit < 0)) {
      const k = linesSig(ls, -1);
      (reversals.get(k) ?? reversals.set(k, []).get(k)!).push(first.date);
      continue;
    }
    const sig = first.date + "|" + linesSig(ls, 1);
    (bySig.get(sig) ?? bySig.set(sig, []).get(sig)!).push({ date: first.date, voucher: first.voucher, ls });
  }
  // 취소 전표는 그날이나 그 뒤의 가장 가까운 앞 묶음에서 한 장씩 뺀다.
  const left = new Map<string, number>();
  const byLines = new Map<string, string[]>();
  for (const k of bySig.keys()) { const [d, ...rest] = k.split("|"); const lk = rest.join("|"); (byLines.get(lk) ?? byLines.set(lk, []).get(lk)!).push(d!); }
  for (const [lk, dates] of byLines) {
    const ds = [...dates].sort(), rs = [...(reversals.get(lk) ?? [])].sort();
    ds.forEach((d, i) => {
      const next = ds[i + 1];
      const n = bySig.get(`${d}|${lk}`)!.length;
      const mine = rs.filter((r) => r >= d && (next === undefined || r < next)).length;
      left.set(`${d}|${lk}`, n - Math.min(n, mine));
    });
  }
  const all: (DupGroup & { surplus: JournalLine[] })[] = [];
  for (const [sig, xs] of bySig) {
    const n = left.get(sig) ?? xs.length;
    if (n < 2) continue;
    const ls = xs[0]!.ls;
    const t = ls.find((l) => tradeKey(l.tradeCode));
    const byNo = [...xs].sort((a, b) => a.voucher.localeCompare(b.voucher, "en", { numeric: true }));
    all.push({
      date: xs[0]!.date, vouchers: xs.map((x) => x.voucher).sort(),
      amount: ls.reduce((s, l) => s + Math.max(l.debit, 0), 0), tradeName: t?.tradeName || t?.tradeCode || "",
      lineIds: xs.map((x) => x.ls.map(lineId)),
      surplus: byNo.slice(byNo.length - (n - 1)).flatMap((x) => x.ls),   // 남은 n 장 중 뒤에 넣은 n−1 장
    });
  }
  all.sort((a, b) => b.amount - a.amount);
  return { all, vouchers: vs.size, reversals: [...reversals.values()].reduce((k, x) => k + x.length, 0) };
}

/** 중복으로 더 들어간 줄(원본 한 장을 뺀 나머지). seen = 확인함(문제 없음)으로 내린 묶음은 뺀다. */
export function duplicateLines(lines: JournalLine[], seen: CheckFixes["seen"] = {}): Set<JournalLine> {
  const out = new Set<JournalLine>();
  for (const g of dupGroupsOf(lines).all) if (!dupSeen(seen, g)) for (const l of g.surplus) out.add(l);
  return out;
}

/** seen = 본인이 확인함(문제 없음)으로 표시한 묶음(dupKey). 목록·점검에서 뺀다. */
export function duplicateVouchers(lines: JournalLine[], from: string, to: string, seen: CheckFixes["seen"] = {}): { groups: DupGroup[]; seenGroups: DupGroup[]; check: CheckResult } {
  const found = dupGroupsOf(lines.filter((l) => l.date >= from && l.date <= to));
  const all: DupGroup[] = found.all.map(({ surplus: _s, ...g }) => g);
  const groups = all.filter((g) => !dupSeen(seen, g)), seenGroups = all.filter((g) => dupSeen(seen, g));
  const md = (d: string) => `${+d.slice(4, 6)}/${+d.slice(6, 8)}`;
  const check: CheckResult = {
    id: "dup-vouchers", title: "중복 입력 의심 전표",
    status: groups.length ? "unknown" : "ok",
    detail: groups.length
      ? `같은 날·같은 계정·거래처·금액인데 전표번호만 다른 전표 ${cnt(groups.length)}묶음: ${groups.slice(0, 3).map((g) => `${md(g.date)} ${g.tradeName} ${wonT(g.amount)}(전표 ${g.vouchers.join("·")})`).join(", ")}${groups.length > 3 ? ` 외 ${cnt(groups.length - 3)}묶음` : ""}. 두 번 입력됐는지 위하고에서 확인하세요.`
      : "같은 날·같은 계정·거래처·금액인데 전표번호만 다른 매출·매입 전표가 없습니다.",
    evidence: {
      facts: [["견준 것", "같은 날·같은 계정·거래처·프로젝트·금액인 손익 전표가 전표번호만 달리 두 장 넘게 있는지(취소 전표로 지워진 것은 뺌)"], ["기간", `${evIso(from)} ~ ${evIso(to)}`], ["살펴본 전표", `${cnt(found.vouchers)}개`], ["취소(마이너스) 전표", `${cnt(found.reversals)}장`], ["의심 묶음", `${cnt(groups.length)}묶음`], ["확인함으로 내린 묶음", `${cnt(seenGroups.length)}묶음`]],
      tables: all.length ? [{ title: `같은 전표 묶음 ${cnt(all.length)}개`, heads: ["날짜", "거래처", "전표번호", "금액(원)", "상태"], rows: all.map((g) => [evIso(g.date), g.tradeName, g.vouchers.join(" · "), g.amount, dupSeen(seen, g) ? "확인함" : "확인 필요"]) }] : [],
    },
  };
  return { groups, seenGroups, check };
}
