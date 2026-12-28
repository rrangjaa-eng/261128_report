// 회사 기한: 세금 신고 일정(calendar.ts) + 차입금 만기 + 본인이 날짜를 넣은 기한(임대차·보험·확인서 등)을 앞으로 석 달 한 표로.
// 업무일지는 「기한이 있을 만한 일」을 짚어 주기만 한다. 날짜는 글에서 짐작하지 않고 본인이 한 번 넣는다.
import type { Loan } from "../report/model";
import { addMonths, endOfMonth, toIso, toYmd } from "../calc/util";
import type { Filing } from "./calendar";

export interface OwnDate { id: string; /** YYYY-MM-DD */ date: string; what: string; todo: string }
export interface Deadline { date: string; what: string; todo: string; from: "신고" | "차입금" | "직접" }

const AHEAD = 3;
export function deadlines(o: { asOf: string; filings: readonly Filing[]; loans: readonly Loan[]; dates: readonly OwnDate[] }): Deadline[] {
  const from = toYmd(o.asOf), month = addMonths(from.slice(0, 6), AHEAD), same = month + from.slice(6), to = same < endOfMonth(month) ? same : endOfMonth(month);
  // 자금계획이 다 갚는 차입금은 갚는 날(payoff)이 기한이고, 나머지는 만기일.
  const loanRow = (l: Loan) => (l.payoff ? { date: toIso(l.payoff), what: `${l.name} 차입금 상환`, todo: "자금계획의 상환" } : l.due ? { date: toIso(l.due), what: `${l.name} 차입금 만기`, todo: l.repay ? "만기 상환" : "연장 진행" } : null);
  const rows: Deadline[] = [
    ...o.filings.map((f) => ({ date: toIso(f.date), what: f.what, todo: f.who === "세무사" ? "세무사 신고" : "장부 반영 마감", from: "신고" as const })),
    ...o.loans.flatMap((l) => { const r = l.balance > 0 ? loanRow(l) : null; return r ? [{ ...r, from: "차입금" as const }] : []; }),
    ...o.dates.map((d) => ({ date: d.date, what: d.what, todo: d.todo, from: "직접" as const })),
  ];
  return rows.filter((r) => toYmd(r.date) >= from && toYmd(r.date) <= to).sort((a, b) => a.date.localeCompare(b.date));
}

/** 업무일지 글에서 찾는 기한 종류. 직접 넣은 기한의 내용(what)이 종류 이름과 같으면 이미 넣은 것으로 본다. */
const KINDS: [kind: string, find: RegExp, not?: RegExp][] = [
  ["임대차 계약 만료", /임대차|임차\s*계약/],
  ["보험 만기", /보험/, /4대\s*보험|고용\s*보험|산재\s*보험|건강\s*보험|보험료|취득|상실/],
  ["중소기업확인서 유효기간", /중소기업\s*확인서/],
  ["기업 인증 유효기간", /벤처\s*인증|벤처기업\s*확인|이노비즈|메인비즈|여성기업\s*확인/],
  ["차입금 만기", /대출\s*(연장|만기)|차입금?\s*(연장|만기)/],
  ["임원 임기 만료", /임기|중임\s*등기|임원\s*변경\s*등기/],
];
export interface DeadlineHint { kind: string; id: string; date: string; text: string }
export function deadlineHints(entries: readonly { id: string; date: string; text: string; deleted?: boolean }[], dates: readonly OwnDate[]): DeadlineHint[] {
  const have = new Set(dates.map((d) => d.what)), live = entries.filter((e) => !e.deleted);
  return KINDS.filter(([kind]) => !have.has(kind)).flatMap(([kind, find, not]) => {
    const hit = live.filter((e) => find.test(e.text) && !not?.test(e.text)).reduce<(typeof live)[number] | null>((a, e) => (!a || e.date > a.date ? e : a), null);
    return hit ? [{ kind, id: hit.id, date: hit.date, text: hit.text }] : [];
  });
}
