// 업무일지 자동 초안(사용자 2026-12-25 「위하고 작업과 인트라넷 작업기록으로 자동 작성되고 내가 체크해서 수정하게만」).
// 본인 업무로 세는 것(사용자 2026-12-25): 위하고 전표 입력 전부, 인트라넷 지급요청 관리팀 승인, 출금 완료 뒤 누르는 대표 승인.
// (사용자 2026-12-26) 인트라넷 프로젝트 목록의 관리팀 승인 = 프로젝트별 인트라넷 수익 확인.
// (사용자 2026-12-28) 위하고 자금계획 등록과 예정일 변경(planentry.ts). 이것만은 업무 보고가 자료에서 세지 않고 넣은 것만 센다.
// 초안은 저장하지 않는다. 받은 자료에서 그때그때 셈하고, 확인한 것만 일지가 된다(확인 전에는 업무 보고에 없음).
// 건수는 처리량(qty)에 넣지 않는다: 업무 보고가 전표·승인 건수를 이미 자료에서 세므로(paper.ts) 두 번 세지 않게.
// 승인은 인트라넷에 시각이 없어 자료를 받아 처음 확인한 날로만 적는다(payreview.ts·projreview.ts).
import { cnt } from "../calc/money";
import { isoAddDays } from "../calc/util";
import { ledgerCount, type Ledger, type LedgerVoucher } from "./ledger";
import { evDismissed, type Area, type DraftLink, type Entry, putRow, type Worklog } from "./model";
import type { PayInfo, PayReviews } from "./payreview";
import type { PlanEntry } from "./planentry";
import { seenProjects, type ProjInfo, type ProjReviews } from "./projreview";

/** 이날부터 초안을 만든다(기능을 넣은 주의 월요일). 그 앞은 이미 직접 적었거나 승인 확인일이 등록일로 남아 있다. */
export const DRAFT_FROM = "2026-12-21";
/** 자금계획 등록만 앞에서부터: 줄 기록이 11월 30일에 시작해 12월 1일부터 등록한 날을 안다(사용자 카드 2026-12-28 「등록한 건 모두 세기」). */
const PLAN_FROM = "2026-12-01";
const DAYS = 30;
export type DraftKind = "전표" | "자금계획 등록" | "관리팀 승인" | "대표 승인" | "프로젝트 수익 확인";
const KINDS: Record<DraftKind, { area: Area; basis: string; like: RegExp }> = {
  전표: { area: "회계·증빙", basis: "위하고 분개장 입력 일시", like: /전표|분개/ },
  "자금계획 등록": { area: "자금·지급", basis: "위하고 자금계획, 등록을 확인한 날", like: /자금\s*계획/ },
  "관리팀 승인": { area: "자금·지급", basis: "인트라넷 지급요청서, 승인을 확인한 날", like: /지급\s*요청|관리팀\s*승인/ },
  "대표 승인": { area: "자금·지급", basis: "인트라넷 지급요청서, 승인을 확인한 날", like: /지급\s*요청|대표\s*승인/ },
  "프로젝트 수익 확인": { area: "회계·증빙", basis: "인트라넷 프로젝트 목록, 승인을 확인한 날", like: /프로젝트.{0,15}(?:수익|손익)|수익률/ },
};
export interface Draft {
  id: string; entryId: string; kind: DraftKind; date: string; area: Area; n: number; text: string; basis: string;   // entryId = 넣으면 될 일지 번호
  vouchers?: LedgerVoucher[]; pays?: PayInfo[]; projs?: ProjInfo[]; plans?: PlanEntry[]; keys?: string[];   // 근거(하나만). keys = 그 프로젝트·자금계획 줄의 고유번호
  off: boolean;                                   // 「안 씀」
  same: Entry[];                                  // 같은 날 직접 쓴 일지 중 같은 일로 보이는 것(사용자가 골라 붙임)
}

/** 그날 전표를 일지가 이미 가져간 것과 남은 것으로 나누는 한 곳(남은 초안 만들기와 일일 업무 보고의 처리 시각이 함께 쓴다).
 *  가져간 전표는 연결에 남긴 시각(at)으로 찾는다: 앞의 일지를 지워 순서가 밀려도 다른 전표를 집지 않는다. 시각이 없는 예전 연결은 앞에서부터.
 *  sure = 어느 전표를 가져갔는지 분명한가(아니면 남은 전표의 시각을 적지 않는다). */
export function splitVouchers<T extends { time?: string }>(sorted: T[], links: DraftLink[]): { left: T[]; sure: boolean } {
  let left = sorted, sure = true;
  const inside = (l: DraftLink) => left.filter((v) => v.time && v.time >= l.at![0] && v.time <= l.at![1]);
  const take = (xs: T[]) => { const gone = new Set(xs); left = left.filter((v) => !gone.has(v)); };
  const timed = links.filter((l) => l.at), plain = links.filter((l) => !l.at);
  while (timed.length) {   // 좁은 것부터: 넓은 것 안에 든 남의 몫이 먼저 빠진다.
    const l = timed.sort((a, b) => inside(a).length - inside(b).length).shift()!, xs = inside(l);
    if (xs.length !== l.n) sure = false;
    take(xs.slice(0, l.n));
    if (xs.length < l.n) plain.push({ ...l, n: l.n - xs.length });
  }
  for (const l of plain) { if (left.length > l.n) sure = false; take(left.slice(0, l.n)); }
  return { left, sure: sure || !left.length };
}
export const byTime = (a: { time?: string; key?: string }, b: { time?: string; key?: string }) => (`${a.time ?? ""}|${a.key ?? ""}` < `${b.time ?? ""}|${b.key ?? ""}` ? -1 : 1);
/** 초안 → 일지에 남기는 연결. */
const linkOf = (d: Draft): DraftLink => { const ts = (d.vouchers ?? []).map((v) => v.time).sort(); return { id: d.id, n: d.n, ...(ts.length && ts.every(Boolean) ? { at: [ts[0]!, ts.at(-1)!] as [string, string] } : {}), ...(d.keys ? { keys: d.keys } : {}) }; };

/** 고유번호를 아는 자료: 일지가 이미 가져간 바로 그것만 뺀다. */
const notHad = <T>(all: T[], links: DraftLink[], key: (x: T) => string): T[] => { const had = new Set(links.flatMap((l) => l.keys ?? [])); return all.filter((x) => !had.has(key(x))); };

const live = (wl: Worklog) => wl.entries.filter((e) => !e.deleted);

/** 최근 30일 초안: 「안 씀」은 맨 아래, 그 안에서 최근 날짜 먼저. 확인한 뒤 같은 날 건수가 늘면 는 만큼만. */
export function draftsOf(wl: Worklog, lg: Ledger | null, pr: PayReviews | null, today: string, projs: ProjReviews | null = null, plans: PlanEntry[] | null = null): Draft[] {
  const back = isoAddDays(today, -(DAYS - 1));
  const inRange = (d: string | undefined, start = DRAFT_FROM): d is string => !!d && d >= back && d >= start && d <= today;
  const entries = live(wl), done = new Map<string, DraftLink[]>();
  for (const e of entries) for (const d of e.drafts ?? []) done.set(d.id, [...(done.get(d.id) ?? []), d]);
  const out: Draft[] = [];
  function group<T>(kind: DraftKind, xs: [string, T][], make: (rest: T[], more: boolean, date: string) => Pick<Draft, "text" | "vouchers" | "pays" | "projs" | "plans" | "keys">, restOf = (all: T[], links: DraftLink[]) => all.slice(links.reduce((n, l) => n + l.n, 0))) {
    const by = new Map<string, T[]>();
    for (const [d, x] of xs) { const g = by.get(d); if (g) g.push(x); else by.set(d, [x]); }
    for (const [date, all] of by) {
      const id = `초안|${kind}|${date}`, links = done.get(id) ?? [], had = links.reduce((n, l) => n + l.n, 0), rest = restOf(all, links), k = KINDS[kind];
      if (!rest.length) continue;
      // 번호는 종류·날짜·시작 건수로 정해진다: 두 창에서 같은 초안을 넣어도 한 건. 살아 있는 일지의 번호는 다시 쓰지 않는다.
      let from = had; const no = () => `d-${kind.replace(" ", "")}-${date}-${from}`;
      while (entries.some((e) => e.id === no())) from++;
      out.push({ id, entryId: no(), kind, date, area: k.area, basis: k.basis, n: rest.length, ...make(rest, had > 0, date), off: evDismissed(wl, id),
        same: entries.filter((e) => e.date === date && !e.fromEvent && !e.drafts?.some((d) => d.id === id || d.made) && k.like.test(e.text)) });
    }
  }
  if (lg) {
    const vs = lg.vouchers.filter((v) => inRange(v.inserted)).sort(byTime);
    group("전표", vs.map((v) => [v.inserted, v]), (rest, more, date) => ({ vouchers: rest,
      text: `장부 전표 ${cnt(rest.length)}건 ${more ? "추가 " : ""}입력(${ledgerCount({ ...lg, vouchers: rest }, date, date).bySrc.map((x) => `${x.src} ${cnt(x.n)}`).join(" · ")})` }), (all, links) => splitVouchers(all, links).left);
  }
  if (pr) {
    // 지금 목록에 있는 요청만(업무 보고 승인 건수 approvalDates 와 같게).
    const seen = (keys: string[], days: Record<string, string> | undefined) => {
      const now = new Set(keys);
      return Object.entries(days ?? {}).filter(([k, d]) => now.has(k) && inRange(d)).map(([k, d]): [string, PayInfo] => [d, pr.info?.[k] ?? { no: k, partner: "", event: "", amount: "" }]);
    };
    const pays = (who: string, tail: string) => (rest: PayInfo[], more: boolean) => ({ pays: rest, text: `지급요청 ${who} 승인 ${cnt(rest.length)}건${more ? " 추가" : ""}${tail}` });
    group("관리팀 승인", seen(Object.keys(pr.regs ?? {}), wl.payApproved), pays("관리팀", ""));
    group("대표 승인", seen(pr.paid ?? [], wl.paidSeen), pays("대표", "(출금 완료 뒤)"));
  }
  if (projs) group("프로젝트 수익 확인", seenProjects(projs, wl.projSeen).filter(([, d]) => inRange(d)).map(([k, d]): [string, string] => [d, k]),
    (rest, more) => ({ projs: rest.map((k) => projs.get(k)!.info), keys: rest, text: `프로젝트별 인트라넷 수익 확인 ${cnt(rest.length)}건${more ? " 추가" : ""}` }),
    (all, links) => notHad(all, links, (k) => k));
  if (plans) group("자금계획 등록", plans.filter((x) => inRange(x.day, PLAN_FROM)).map((x) => [x.day, x]), (rest, more) => {
    const moved = rest.filter((x) => x.was).length;
    return { plans: rest, keys: rest.map((x) => x.key), text: `자금계획 등록 ${cnt(rest.length)}건${more ? " 추가" : ""}${moved ? `(${rest.length > moved ? `새 등록 ${cnt(rest.length - moved)} · ` : ""}예정일 변경 ${cnt(moved)})` : ""}` };
  }, (all, links) => notHad(all, links, (x) => x.key));
  const order = Object.keys(KINDS);
  return out.sort((a, b) => Number(a.off) - Number(b.off) || (a.date === b.date ? order.indexOf(a.kind) - order.indexOf(b.kind) : a.date < b.date ? 1 : -1));
}

/** 초안 → 일지. 자료 출처(basis)는 화면의 확인할 줄에만 보이고 일지·보고에는 적지 않는다(사용자 2026-12-01 「자료 수집 같은 건 업무에 넣지 마」). */
export const entryFromDraft = (d: Draft, now: string): Entry => ({ id: d.entryId, kind: "정기", date: d.date, area: d.area, text: d.text, drafts: [{ ...linkOf(d), made: d.text }], qty: [], createdAt: now, updatedAt: now });
export const addDraft = (wl: Worklog, d: Draft, now: string): Worklog => putRow(wl, entryFromDraft(d, now));
/** 직접 쓴 일지에 근거로 붙인다. 글·구분·분야는 그대로. */
export function attachDraft(wl: Worklog, d: Draft, entryId: string, now: string): Worklog {
  return { ...wl, entries: wl.entries.map((e) => (e.id !== entryId ? e : { ...e, detail: { ...e.detail, evidence: [...(e.detail?.evidence ?? []), { label: d.text, url: "" }] },
    drafts: [...(e.drafts ?? []), linkOf(d)], updatedAt: now })) };
}
export const draftKind = (id: string) => (id.split("|")[1] ?? "") as DraftKind;
/** 초안의 날짜 = 전표를 넣거나 승인한 날. */
export const draftDate = (id: string) => id.split("|")[2] ?? "";
/** 「넣기」로 만든 일지의 자료 종류. 직접 쓴 일지에 근거로 붙인 것(made 없음)은 아니다. */
export const madeKind = (e: Partial<Pick<Entry, "drafts">>): DraftKind | undefined => { const d = e.drafts?.find((x) => x.made); return d && draftKind(d.id); };
/** 이 종류의 초안을 「넣기」로 만든 일지인가(글·조치를 고쳤어도 같은 일). */
export const isDraftOf = (e: Entry, k: DraftKind): boolean => !!e.drafts?.length && e.drafts.every((d) => !!d.made && draftKind(d.id) === k);
/** 전표 초안을 그대로 확인하기만 한 일지: 하루 기록(flow.ts)에는 전표 입력 줄이 이미 있으므로 또 적지 않는다(한 일은 한 번만). */
export const onlyVoucherDraft = (e: Entry): boolean => isDraftOf(e, "전표") && !e.detail?.result?.trim() && e.drafts!.every((d) => d.made === e.text);
