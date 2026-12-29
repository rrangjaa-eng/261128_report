// 자료끼리 잇는 키를 한 곳에 둔다. 이름·글자 비교는 쓰지 않는다.
//
// 키(모두 원문 칸에서 바로 읽음):
// - 거래처코드: 분개장·자금계획·차입금현황·거래처별초기이월의 cd_trade. 자료마다 앞 0 개수가 달라(예: "0000000256"·"256")
//   앞 0을 뗀 값으로 비교한다(tradeKey). 예전 프로그램도 같은 규칙(_code)으로 실제 자료를 이었다.
// - 원전표: 자금계획 비고(rmk_fplan)의 '구분 - 거래처코드(10자리)-원전표일자(8자리)+순번(2자리)-[지급예정일:YYYY.MM.DD]-…'.
//   (예전 프로그램 ceo_report/fundplan.py, 2026-11-14 실제 152줄 모두 이 모양, 코드는 늘 그 줄 cd_trade 와 같음.
//    순번은 분개장 전표번호와 달라 쓰지 않는다.) 자금계획 줄 ↔ 그 돈을 만든 분개장 전표(외상매출금 차변·미지급금 대변).
// - 프로젝트: 분개장 nm_project 두 번째 [코드](journal.ts journalProjectCodes, 첫 번째는 위하고 코드) = 인트라넷 행사명 맨 앞 [코드](projectCode),
//   인트라넷 pro_num(링크 속 고유번호, 확장 0.4.2).
// - 팀: 분개장 nm_dept 앞 [부서 코드](journal.ts deptOf).
// - 계정: cd_acctit(accounts.ts).
import { str } from "./str";
import { payProject } from "./payments";
import { LOANS, TRADE_RECEIVABLE, inAny, isCode, plSection, type CodeSet } from "./accounts";
import type { JournalLine, RawRow } from "./journal";
import { normalizeJournal, projectCode } from "./journal";
import { planDirection, planOriginOf, tradeKey, type PlanOrigin } from "../../../server/planrow.mjs";
import { cnt, parseAmount, parseLooseAmount, wonT } from "./money";


/** 거래처코드 비교용(원천 server/planrow.mjs, 서버 자금계획 기록과 같은 한 벌): 숫자 코드면 앞 0을 뗀다("0000000256" = "256"). 비었거나 0뿐이면 "" (코드 없음). */
export { tradeKey, planOriginKey } from "../../../server/planrow.mjs";

/** 거래처 코드가 있다 = 위하고 숫자 거래처 코드(0만은 아님). 회수 습관·회수 성적표·매출 쏠림이 이 한 기준으로 거래처를 센다. */
export const hasTradeCode = (v: unknown): boolean => /^\d+$/.test(str(v)) && !!tradeKey(v);
/** 숫자 거래처 코드면 그 열쇠(tradeKey), 아니면 ""(이름을 열쇠로 쓴 장부 잔액 줄 등은 잇지 않음). */
export const codedTradeKey = (v: unknown): string => (hasTradeCode(v) ? tradeKey(v) : "");

/** 카드 거래처 → 카드사. 카드사는 위하고 거래처 이름 「카드사_끝번호」에만 있다(카드 목록 cd_ctrade 에도 카드사 칸 없음).
 *  카드인지·어느 카드사인지는 여기 한 곳에서만 정한다(자금 전망 recurring.ts·현금흐름표 cashstmt.ts). 2026-12-17 실제 장부: 카드 거래처코드 13개가 모두 한 카드사에만 붙음. */
export const cardTradeOf = (tradeName: string): { company: string; tail: string } | null => { const c = /^([^_\s]+)_(\d{3,4})$/.exec(tradeName.trim()); return c ? { company: c[1]!, tail: c[2]! } : null; };
export const cardCompanyOf = (tradeName: string): string | null => cardTradeOf(tradeName)?.company ?? null;

/** 거래처코드가 없는 줄을 묶는 이름. 이름 글자로 거래처를 가르지 않는다(매출·매입·미수·미지급 모두, 땜빵 조사 묶음 2). */
export const NO_TRADE = "거래처 코드 없음";

export type OriginResult = { ok: true; date: string; seq: string } | Extract<PlanOrigin, { ok: false }>;

/** 자금계획 비고 → 원전표 일자·순번. */
export function planOrigin(rmk: unknown, cdTrade: unknown): OriginResult {
  const o = planOriginOf(rmk, cdTrade);
  return o.ok ? { ok: true, date: o.date, seq: o.seq } : o;
}


/** 분개장 지급(차변) 적요에 적힌 원전표 날짜(거래처코드 10자리 + 날짜 8자리 + 순번 2자리가 붙어 있는 꼴). 없으면 "". 미지급 근거·지급까지 걸린 날이 함께 쓴다. */
export const paidOriginDate = (remark: string): string => /\d{10}(\d{8})\d{2}-\[/.exec(remark)?.[1] ?? "";
/** 한 거래처의 채무 줄을 원전표 날짜·금액이 같은 것끼리 묶는다: 세운 줄(대변) owed ↔ 적요가 그 원전표를 가리키는 지급(차변) pays.
 *  지급까지 걸린 날(paytiming.ts)과 미지급 근거(unplannedpay.ts)가 다른 짝짓기보다 먼저 쓴다. 양쪽 다 있는 묶음만. */
export function originPairs(ls: readonly JournalLine[]): { owed: JournalLine[]; pays: JournalLine[] }[] {
  const by = new Map<string, { owed: JournalLine[]; pays: JournalLine[] }>();
  for (const l of ls) {
    const from = l.credit > 0 ? l.date : l.debit > 0 ? paidOriginDate(l.remark) : "", amt = l.credit > 0 ? l.credit : l.debit;
    if (!from) continue;
    const k = `${from}|${Math.round(amt * 100)}`, g = by.get(k) ?? by.set(k, { owed: [], pays: [] }).get(k)!;
    (l.credit > 0 ? g.owed : g.pays).push(l);
  }
  return [...by.values()].filter((g) => g.owed.length && g.pays.length);
}

/** 원전표 열쇠, 사이트 저장값(확인함·짝·금요일 출금 체크·대표 보고 고친 값) 꼴 "거래처코드10자리-YYYYMMDDNN"(비고에 적힌 그대로). 저장된 값과 맞추는 열쇠라 꼴을 바꾸지 않는다. */
export function planRefOf(rmk: unknown, cdTrade: unknown): string | null {
  const o = planOriginOf(rmk, cdTrade);
  return o.ok ? `${o.code10}-${o.date}${o.seq}` : null;
}

/** 원전표 열쇠 두 꼴을 잇는다: planRefOf(거래처코드 10자리) → planOriginKey(앞 0 뗌). */
export const originKeyOfRef = (ref: string): string => { const [code = "", rest = ""] = ref.split("-"); return `${tradeKey(code)}-${rest}`; };

/** 자금계획 줄을 이을 때 필요한 칸만. cashflow.ts PlanItem 과 원문 줄 모두에서 만들 수 있다. */
export interface PlanKeyRow { id: string; direction: "in" | "out"; amount: number; /** 남은 미수까지 줄인 입금 줄의 계산서 금액(inflow.ts openPlan). */ billed?: number; tradeCode: string; remark: string }

// 원전표가 되는 분개장 줄: 입금 = 받을 돈이 생긴 줄(외상매출금·받을어음·미수금 차변),
// 지급 = 줄 돈이 생긴 줄(외상매입금·지급어음·미지급금·예수금·부가세예수금·미지급세금·미지급비용 대변).
export const ORIGIN_ACCOUNTS: Record<"in" | "out", readonly CodeSet[]> = { in: TRADE_RECEIVABLE, out: ["payable", "notesPayable", "accrued", "withholding", "vatPayable", "taxPayable", "accruedExpense"] };
export const isOriginAccount = (l: JournalLine, dir: "in" | "out") => inAny(l.account, ORIGIN_ACCOUNTS[dir]);

export type PlanLinkStatus = "하나" | "여럿" | "금액 다름" | "장부에 없음" | "원전표 없음";
export interface PlanLink {
  planId: string;
  status: PlanLinkStatus;
  /** 원전표 일자(비고에서). */
  originDate: string | null;
  /** 맞은 분개장 전표(날짜+전표번호). '하나'면 1개. '금액 불일치'이면 같은 날·거래처 전표(후보). */
  vouchers: string[];
  lines: JournalLine[];
  /** 맞은 줄의 계정 앞 세 자리(하나·여럿일 때, 모두 같으면). 세금 줄인지 알 때 씀(planTaxKind). */
  account: string | null;
  reason: string;
}

/**
 * 자금계획 줄이 어떤 세금 납부인지, 원전표 계정 코드로만 판단(이름으로 짐작하지 않음). 원전표로 못 이으면 null.
 * - 맞은 줄이 255 부가세예수금 → vat, 254 예수금 → wht.
 * - 맞은 줄이 261 미지급세금·253 미지급금이면 그 원전표 전표의 다른 줄을 본다: 255 차변이 있으면 vat(분기 부가세 정리 전표:
 *   255 차변 / 135 대변 / 261 대변), 254 차변이 있으면 wht, 998~999 법인세나 136 선납세금(중간예납) 차변이 있으면 corp(법인세·지방소득세). journal 을 주지 않으면 이 경우는 null.
 */
export function planTaxKind(link: PlanLink, journal?: JournalLine[]): "vat" | "wht" | "corp" | null {
  if (link.status !== "하나" && link.status !== "여럿") return null;
  if (isCode(link.account ?? "", "vatPayable")) return "vat";
  if (isCode(link.account ?? "", "withholding")) return "wht";
  if (inAny(link.account ?? "", ["taxPayable", "accrued"]) && journal) {
    const groups = groupByVoucher(journal);
    const same = link.vouchers.flatMap((v) => groups.get(v) ?? []).filter((l) => l.debit > 0);
    if (same.some((l) => isCode(l.account, "vatPayable"))) return "vat";
    if (same.some((l) => isCode(l.account, "withholding"))) return "wht";
    if (same.some((l) => plSection(l.account) === "법인세" || isCode(l.account, "prepaidTax"))) return "corp";
  }
  return null;
}

/** 장부와 근거 표의 기본 순서. */
export const voucherOrder = (a: Pick<JournalLine, "date" | "voucher">, b: Pick<JournalLine, "date" | "voucher">) =>
  a.date.localeCompare(b.date) || a.voucher.localeCompare(b.voucher);

/** 장부 전표 열쇠 「날짜-전표번호」: 같은 전표 줄 묶기·지급 맞추기·고친 전표 짝이 이것을 쓴다(중복 계산 묶음 10). 아직 직접 만드는 곳은 docs/REFACTOR.md. */
export const voucherKey = (l: Pick<JournalLine, "date" | "voucher">) => `${l.date}-${l.voucher}`;

/** 한 번에 여러 색인을 만드는 곳에서도 같은 전표 묶음 규칙을 쓴다. */
export function addVoucherLine(groups: Map<string, JournalLine[]>, line: JournalLine) {
  const key = voucherKey(line);
  const group = groups.get(key);
  if (group) group.push(line);
  else groups.set(key, [line]);
}

const voucherGroups = new WeakMap<readonly JournalLine[], ReadonlyMap<string, readonly JournalLine[]>>();
/**
 * 날짜·전표번호별 분개장 줄. 전표와 전표 안의 줄 모두 처음 나온 순서를 유지한다.
 * 같은 분개장(배열)이면 한 번 묶은 것을 함께 쓴다. 그래서 돌려준 묶음은 읽기만 하고, 넘긴 배열도 그 뒤에 바꾸지 않는다.
 */
export function groupByVoucher(lines: readonly JournalLine[]): ReadonlyMap<string, readonly JournalLine[]> {
  const known = voucherGroups.get(lines);
  if (known) return known;
  const groups = new Map<string, JournalLine[]>();
  for (const line of lines) addVoucherLine(groups, line);
  voucherGroups.set(lines, groups);
  return groups;
}

/** 원전표가 하나로 정해진 자금계획 줄만 그 전표의 줄들. 후보가 여럿이면 프로젝트가 서로 다를 수 있어 고르지 않는다. */
export const soleVoucherLines = (link: Pick<PlanLink, "status" | "vouchers"> | undefined, vouchers: ReadonlyMap<string, readonly JournalLine[]>): readonly JournalLine[] =>
  (link?.status === "하나" ? vouchers.get(link.vouchers[0]!) : undefined) ?? [];

/**
 * 자금계획 줄 ↔ 분개장 원전표: (방향, 원전표 일자, 거래처코드, 금액)이 같은 외상매출금 차변·미지급금 대변 줄.
 * 이름은 보지 않는다. 같은 키 전표가 여럿이면 '여럿'(금액은 같음), 같은 날·거래처는 있는데 금액이 다르면 '금액 다름'(일부 반제 등).
 */
export function linkPlanToJournal(plan: PlanKeyRow[], lines: JournalLine[], prevLines?: JournalLine[] | null): PlanLink[] {
  const idx = originIndex(lines, prevLines?.length ? prevLines : null);
  return plan.map((p) => {
    const o = planOrigin(p.remark, p.tradeCode);
    if (!o.ok) return { planId: p.id, status: "원전표 없음", originDate: null, vouchers: [], lines: [], account: null, reason: o.reason };
    const same = idx.get(`${p.direction}|${o.date}|${tradeKey(p.tradeCode)}`) ?? [];
    const hit = same.filter((l) => (p.direction === "in" ? l.debit : l.credit) === (p.billed ?? p.amount));
    const vs = (ls: JournalLine[]) => [...new Set(ls.map(voucherKey))].sort();
    if (hit.length) {
      const v = vs(hit);
      const accts = new Set(hit.map((l) => l.account.slice(0, 3)));
      return { planId: p.id, status: v.length === 1 ? "하나" : "여럿", originDate: o.date, vouchers: v, lines: hit, account: accts.size === 1 ? [...accts][0]! : null, reason: "" };
    }
    if (same.length) return { planId: p.id, status: "금액 다름", originDate: o.date, vouchers: vs(same), lines: same, account: null, reason: "같은 날·거래처 전표는 있는데 금액이 다름(일부만 남았을 수 있음)" };
    return { planId: p.id, status: "장부에 없음", originDate: o.date, vouchers: [], lines: [], account: null, reason: "원전표 일자·거래처코드로 분개장에서 미확인" };
  });
}

const NO_PREV: readonly JournalLine[] = [];
const originIdx = new WeakMap<readonly JournalLine[], WeakMap<readonly JournalLine[], Map<string, JournalLine[]>>>();
/** 원전표가 되는 줄을 「방향|날짜|거래처코드」로 찾는 표. 자금계획을 여러 계산이 저마다 이으므로 같은 분개장(배열)이면 한 번만 만든다(groupByVoucher 와 같은 약속: 넘긴 배열은 바꾸지 않는다). */
function originIndex(lines: readonly JournalLine[], prevLines: readonly JournalLine[] | null): ReadonlyMap<string, JournalLine[]> {
  const byPrev = originIdx.get(lines) ?? originIdx.set(lines, new WeakMap()).get(lines)!, known = byPrev.get(prevLines ?? NO_PREV);
  if (known) return known;
  const idx = new Map<string, JournalLine[]>();
  byPrev.set(prevLines ?? NO_PREV, idx);
  // 원전표는 작년 전표일 수 있다(1월엔 12월 계산서·작년 줄 대부분, 연도 넘어갈 때 점검 「가」): 작년 분개장(prevLines)도 함께 찾는다.
  for (const l of prevLines ? [...prevLines, ...lines] : lines) {
    const t = tradeKey(l.tradeCode);
    if (!t) continue;
    for (const dir of ["in", "out"] as const) {
      if (!isOriginAccount(l, dir)) continue;
      const amt = dir === "in" ? l.debit : l.credit;
      if (amt <= 0) continue;
      const k = `${dir}|${l.date}|${t}`;
      (idx.get(k) ?? idx.set(k, []).get(k)!).push(l);
    }
  }
  return idx;
}

/** 자금계획 원문 줄(위하고 키) → PlanKeyRow. 방향·금액을 못 읽으면 null. id 는 plan:줄번호(cashflow.ts parsePlan 과 같음). */
export function planKeyRow(r: RawRow, i: number): PlanKeyRow | null {
  const direction = planDirection(r.yn_inout);
  const amount = parseAmount(r.mn_fplan);
  if (!direction || amount === null) return null;
  return { id: `plan:${i}`, direction, amount, tradeCode: str(r.cd_trade), remark: str(r.rmk_fplan) };
}

// ── 잇는 키 점검(정합성 점검 칸에 보임) ─────────────────────────────

export interface LinkRaw {
  journal: JournalLine[];
  planRows: RawRow[];
  loanRows: RawRow[];
  openingRows: RawRow[];
  projectRows: RawRow[];
  paymentRows: RawRow[];
  /** 예전 인트라넷 프로젝트 줄(oldProjectRows). 지금 목록에 없는 장부 코드를 여기서 찾는다. */
  oldProjectRows?: RawRow[] | null;
  /** 작년 분개장 원문 줄. 올해 움직임이 없는 차입금은 작년 장부의 차입금 줄에서 찾는다. */
  prevJournalRows?: RawRow[] | null;
}

/** 한 줄: of 줄 중 ok 줄이 키로 이어짐. of=0 이면 자료 없음. examples 는 못 이은 것 몇 개(값 아닌 코드·번호만). */
export interface LinkStat { id: string; title: string; key: string; ok: number; of: number; note: string; misses: string[];
  /** 화면에 보일 업무 용어 이름(label), 「무엇이 몇 개 이어졌나」 앞말(what), 한 줄 까닭(why). title·key·note 는 확인함 열쇠·근거로 그대로 둔다(2026-12-07). */
  label: string; what: string; why: string;
  /** 이 비율이 일부만 다시 보는 더 넓은 비율의 id */ partOf?: string;
  /** 점검에서 줄마다 처리할 때 쓰는 전체 목록(misses 는 앞 20개 글). all = 못 이은 것 전부, lines = 금액이 남는 못 이은 장부 줄 전부. */
  all?: string[]; lines?: JournalLine[] }

const MISS_MAX = 20;

/** 자료 쌍마다 확실한 키로 이어지는 비율. 이름으로 잇는 쌍은 여기 넣지 않는다(계산 쪽에서 '확인 필요'로 따로 보임). */
export function linkStats(x: LinkRaw): LinkStat[] {
  const out: LinkStat[] = [];
  // 자금계획 원전표·거래처는 작년 전표일 수 있다(1월엔 대부분 작년 12월 계산서, 연도 넘어갈 때 점검 「가」): 작년 분개장도 함께 찾는다.
  const prevLines = x.prevJournalRows?.length ? normalizeJournal(x.prevJournalRows).lines : [];
  const jTrades = new Set([...prevLines, ...x.journal].map((l) => tradeKey(l.tradeCode)).filter(Boolean));
  const jProjects = new Set(x.journal.map((l) => l.projectCode).filter((c): c is string => !!c));

  // 서로 지워지는 줄: 키가 빈 줄을 계정 + 거래처코드로 묶어 차변 − 대변 합이 0이면 넣었다가 되돌린 줄이다(금액에 영향 없음). 남는 줄만 손봐야 한다.
  const split = (ls: JournalLine[]) => {
    const sum = new Map<string, number>();
    const k = (l: JournalLine) => `${l.account}|${tradeKey(l.tradeCode)}`;
    for (const l of ls) sum.set(k(l), (sum.get(k(l)) ?? 0) + l.debit - l.credit);
    const left = ls.filter((l) => sum.get(k(l)) !== 0);
    return { left, cancelled: ls.length - left.length, amount: left.reduce((t, l) => t + l.debit - l.credit, 0) };
  };
  const lineId = (l: JournalLine) => `${l.date} 전표 ${l.voucher} 계정 ${l.account} ${wonT(l.debit - l.credit)}`;

  // 1. 분개장 안: 거래처가 있어야 하는 계정 줄에 거래처코드가 있나.
  const needTrade = x.journal.filter((l) => inAny(l.account, [...TRADE_RECEIVABLE, "payable", "notesPayable", "accrued", "advanceReceived", "shortLoan", "longLoan"]));
  const noTrade = needTrade.filter((l) => !tradeKey(l.tradeCode));
  const nt = split(noTrade);
  out.push({ id: "journal-trade", title: "분개장 채권·채무·차입금 행 → 거래처코드", key: "cd_trade", label: "장부 채권·채무·차입금 줄 → 거래처 코드", what: "거래처 코드가 붙은 줄",
    why: noTrade.length ? `코드가 없는 줄은 거래처별 채권·채무에서 빠집니다. 0원 줄 ${cnt(nt.cancelled)}줄은 뺐습니다.` : "", ok: needTrade.length - noTrade.length, of: needTrade.length,
    note: `외상매출금·받을어음·미수금·외상매입금·지급어음·미지급금·선수금·차입금 행${noTrade.length ? ` · 코드 없는 줄 가운데 서로 지워져 0원인 줄 ${cnt(nt.cancelled)}줄 · 금액이 남는 줄 ${cnt(nt.left.length)}줄 ${wonT(nt.amount)}` : ""}`,
    misses: (nt.left.length ? nt.left : noTrade).slice(0, MISS_MAX).map(lineId) });

  // 2. 분개장 매출·원가 줄 → 프로젝트 [코드].
  const pl = x.journal.filter((l) => { const sec = plSection(l.account); return sec === "매출" || sec === "원가"; });
  const noProj = pl.filter((l) => !l.projectCode);
  const np = split(noProj);
  out.push({ id: "journal-project", title: "분개장 매출·원가 행 → 프로젝트 코드", key: "nm_project 맨 앞 [코드]", label: "장부 매출·원가 줄 → 프로젝트 코드", what: "프로젝트 코드가 붙은 줄",
    why: noProj.length ? `코드가 없는 줄은 프로젝트·팀 수익률에서 「프로젝트 미확인」으로 빠집니다. 0원 줄 ${cnt(np.cancelled)}줄은 뺐습니다.` : "", ok: pl.length - noProj.length, of: pl.length,
    note: `코드가 없는 행은 프로젝트·팀 수익률에서 '프로젝트 미확인'으로 빠짐${noProj.length ? ` · 그중 서로 지워져 0원인 줄 ${cnt(np.cancelled)}줄 · 금액이 남는 줄 ${cnt(np.left.length)}줄 ${wonT(np.amount)}(위하고에서 프로젝트를 넣으면 다음 수집부터 자동으로 이어짐)` : ""}`,
    misses: (np.left.length ? np.left : noProj).slice(0, MISS_MAX).map(lineId), lines: np.left });

  // 2-1. 그중 매출 줄만(팀별 매출은 이 코드로 인트라넷 팀을 찾음).
  const rev = pl.filter((l) => plSection(l.account) === "매출");
  const revNo = rev.filter((l) => !l.projectCode);
  out.push({ id: "journal-revenue-project", partOf: "journal-project", title: "분개장 매출 행 → 프로젝트 코드", key: "nm_project 맨 앞 [코드]", label: "장부 매출 줄 → 프로젝트 코드", what: "프로젝트 코드가 붙은 매출 줄",
    why: revNo.length ? "코드가 없는 매출은 팀별 매출에서 「부서 미지정」으로 빠집니다." : "", ok: rev.length - revNo.length, of: rev.length,
    note: "코드가 없는 매출은 팀별 매출에서 '부서 미지정'으로 빠짐", misses: revNo.slice(0, MISS_MAX).map((l) => `${l.date} 전표 ${l.voucher} 계정 ${l.account}`) });

  // 2-2. 매출 줄 → 부서 코드(팀별 매출은 이 코드로 나눔).
  const revNoDept = rev.filter((l) => !l.deptCode);
  out.push({ id: "journal-revenue-dept", title: "분개장 매출 행 → 부서(팀) 코드", key: "nm_dept 맨 앞 [코드]", label: "장부 매출 줄 → 부서(팀) 코드", what: "부서 코드가 붙은 매출 줄",
    why: revNoDept.length ? "부서 코드가 없는 매출은 팀별 매출에서 「부서 미지정」으로 빠집니다." : "", ok: rev.length - revNoDept.length, of: rev.length,
    note: "부서 코드가 없는 매출은 팀별 매출에서 '부서 미지정'", misses: revNoDept.slice(0, MISS_MAX).map((l) => `${l.date} 전표 ${l.voucher} 계정 ${l.account}`) });

  // 3. 자금계획 → 분개장 원전표.
  const plan = x.planRows.map(planKeyRow).filter((p): p is PlanKeyRow => !!p);
  const links = linkPlanToJournal(plan, x.journal, prevLines);
  const one = links.filter((l) => l.status === "하나" || l.status === "여럿");
  const by = (s: PlanLinkStatus) => links.filter((l) => l.status === s).length;
  out.push({ id: "plan-origin", title: "자금계획 → 분개장 원전표", key: "비고 속 원전표 일자 + cd_trade + 금액", label: "자금계획 → 장부 원전표", what: "장부 원전표를 찾은 자금계획 줄",
    why: links.length - one.length ? `금액 다름 ${by("금액 다름")} · 장부에 없음 ${by("장부에 없음")} · 비고에 원전표 없음 ${by("원전표 없음")}` : "", ok: one.length, of: links.length,
    note: `전표 하나 ${by("하나")} · 같은 키 전표 여럿 ${by("여럿")} · 금액 다름 ${by("금액 다름")} · 장부에 없음 ${by("장부에 없음")} · 비고에 원전표 없음 ${by("원전표 없음")}`,
    misses: links.filter((l) => l.status !== "하나" && l.status !== "여럿").slice(0, MISS_MAX).map((l) => `${l.planId} ${l.status}${l.originDate ? ` (원전표 ${l.originDate})` : ""}`) });

  // 4. 자금계획 거래처코드가 분개장에 있나.
  const pt = plan.filter((p) => tradeKey(p.tradeCode));
  const ptMiss = pt.filter((p) => !jTrades.has(tradeKey(p.tradeCode)));
  out.push({ id: "plan-trade", title: "자금계획 거래처코드 → 분개장 거래처", key: "cd_trade", label: "자금계획 거래처 → 장부 거래처", what: "장부에 있는 거래처 코드",
    why: plan.length - pt.length ? `거래처 코드가 빈 자금계획 줄 ${cnt(plan.length - pt.length)}줄은 세지 않았습니다.` : "", ok: pt.length - ptMiss.length, of: pt.length,
    note: `거래처코드가 빈 자금계획 행 ${cnt(plan.length - pt.length)}행`, misses: [...new Set(ptMiss.map((p) => tradeKey(p.tradeCode)))].slice(0, MISS_MAX) });

  // 5. 차입금현황 → 분개장 차입금(accounts.ts LOANS: 단기·유동성장기·사채·장기) 거래처. 올해 장부에 없으면(올해 빌리거나 갚은 적 없음) 작년 장부의 차입금 줄, 그래도 없으면
  //    올해 초기이월의 거래처별 차입금 줄에서 찾는다(두 해 넘게 움직임이 없는 차입금, 연도 넘어갈 때 점검).
  const isLoanAcct = (a: unknown) => inAny(str(a), LOANS);
  const loanTrades = new Set(x.journal.filter((l) => isLoanAcct(l.account)).map((l) => tradeKey(l.tradeCode)).filter(Boolean));
  const prevLoanTrades = new Set([
    ...(x.prevJournalRows ?? []).filter((r) => isLoanAcct(r.cd_acctit)).map((r) => tradeKey(r.cd_trade)),
    ...x.openingRows.filter((r) => isLoanAcct(r.cd_acctit) && (parseAmount(r.mn_amt) ?? 0) !== 0).map((r) => tradeKey(r.cd_trade)),
  ].filter(Boolean));
  const loans = x.loanRows.map((r) => tradeKey(r.cd_trade));
  const loanPrev = loans.filter((t) => t && !loanTrades.has(t) && prevLoanTrades.has(t));
  const loanMiss = loans.filter((t) => !t || (!loanTrades.has(t) && !prevLoanTrades.has(t)));
  out.push({ id: "loan-trade", title: "차입금현황 → 분개장 차입금 거래처(올해·작년)", key: "cd_trade", label: "차입금 현황 → 장부 차입금 거래처", what: "장부에서 찾은 차입금",
    why: `올해 장부 ${cnt(loans.length - loanMiss.length - loanPrev.length)}건 · 작년 장부·초기이월 ${cnt(loanPrev.length)}건(올해 움직임이 없는 차입금)`, ok: loans.length - loanMiss.length, of: loans.length,
    note: `올해 장부 ${cnt(loans.length - loanMiss.length - loanPrev.length)}건 · 작년 장부·초기이월 ${cnt(loanPrev.length)}건(올해 차입하거나 상환한 행이 없는 차입금)`, misses: loanMiss.slice(0, MISS_MAX).map((t) => t || "코드 없음") });

  // 6. 거래처별초기이월 거래처 줄 → 거래처코드.
  const opTrade = x.openingRows.filter((r) => "cd_trade" in r);
  const opMiss = opTrade.filter((r) => !tradeKey(r.cd_trade));
  out.push({ id: "opening-trade", title: "거래처별초기이월 거래처 행 → 거래처코드", key: "cd_trade", label: "거래처별 초기이월 → 거래처 코드", what: "거래처 코드가 있는 줄",
    why: opTrade.length ? "" : "받은 초기이월에 거래처 항목이 없습니다(계정 합계만).", ok: opTrade.length - opMiss.length, of: opTrade.length,
    note: opTrade.length ? "" : "받은 초기이월에 거래처 항목이 없음(계정 합계만)", misses: opMiss.slice(0, MISS_MAX).map((r) => `계정 ${str(r.cd_acctit)}`) });

  // 7. 분개장 프로젝트 코드 → 인트라넷 프로젝트(지금 목록, 없으면 예전 목록). 장부가 기준이므로 장부 코드가 인트라넷에서 찾아지는지를 센다.
  const projs = x.projectRows.map((r) => ({ code: projectCode(r.행사명), pro: str(r.pro_num) }));
  const pc = projs.filter((p) => p.code);
  const pCodes = new Set(pc.map((p) => p.code!));
  const oCodes = new Set((x.oldProjectRows ?? []).map((r) => projectCode(r.행사명)).filter((c): c is string => !!c));
  const jCodes = [...jProjects].sort();
  const viaOld = jCodes.filter((c) => !pCodes.has(c) && oCodes.has(c));
  const nowhere = jCodes.filter((c) => !pCodes.has(c) && !oCodes.has(c));
  const noLedger = pc.filter((p) => !jProjects.has(p.code!));
  out.push({ id: "project-journal", title: "분개장 프로젝트 코드 → 인트라넷 프로젝트(지금·예전)", key: "nm_project 인트라넷 [코드] = 행사명 [코드]", label: "장부 프로젝트 → 인트라넷 프로젝트", what: "인트라넷에서 찾은 장부 프로젝트",
    why: `지금 인트라넷 ${cnt(jCodes.length - viaOld.length - nowhere.length)}개 · 예전 인트라넷 ${cnt(viaOld.length)}개 · 어느 목록에도 없음 ${cnt(nowhere.length)}개`, ok: jCodes.length - nowhere.length, of: jCodes.length,
    note: `지금 인트라넷 ${cnt(jCodes.length - viaOld.length - nowhere.length)}개 · 예전 인트라넷 ${cnt(viaOld.length)}개 · 어느 목록에도 없음 ${cnt(nowhere.length)}개`
      + ` · 행사명에 [코드]가 없는 인트라넷 프로젝트 ${cnt(projs.length - pc.length)}개 · 아직 장부 행이 없는 인트라넷 프로젝트 ${cnt(noLedger.length)}개(장부에 들어오면 자동으로 이어짐)`,
    misses: nowhere.slice(0, MISS_MAX), all: nowhere });

  // 8. 지급 요청 → 인트라넷 프로젝트(pro_num). 행사명 [코드]와 pro_num 프로젝트의 [코드]가 다르면 못 이음으로 센다.
  // 코드가 서로 다른지는 대표 보고·프로젝트와 같은 payProject(calc/payments.ts) 한 판단(중복 계산 묶음 12).
  const proSet = new Set(projs.filter((p) => p.pro).map((p) => p.pro)), projRef = projs.filter((p) => p.pro && p.code).map((p) => ({ code: p.code!, proNum: p.pro }));
  const pays = x.paymentRows.map((r) => ({ no: str(r.번호), pro: str(r.pro_num), conflict: payProject(r, projRef).conflict }));
  const payMiss = pays.filter((p) => !p.pro || !proSet.has(p.pro) || p.conflict);
  out.push({ id: "payment-project", title: "지급 요청 → 인트라넷 프로젝트", key: "pro_num(링크 속 고유번호)", label: "지급 요청 → 인트라넷 프로젝트", what: "프로젝트를 찾은 지급 요청",
    why: !payMiss.length ? "" : pays.some((p) => p.pro) ? "프로젝트 번호가 없거나, 목록에 없거나, 행사명 [코드]와 다른 요청입니다." : "확장 0.4.2부터 받는 칸이라 다시 모으면 생깁니다.", ok: pays.length - payMiss.length, of: pays.length,
    note: pays.some((p) => p.pro) ? "pro_num 이 없거나 프로젝트 목록에 없거나 행사명 [코드]와 다른 요청" : "확장 0.4.2부터 받는 칸이라 다시 수집하면 생김",
    misses: payMiss.slice(0, MISS_MAX).map((p) => `요청 ${p.no || "번호 없음"}${p.pro ? ` pro_num ${p.pro}` : " pro_num 없음"}`) });

  // 9. 지급 요청 금액 칸을 읽을 수 있나(이후 장부·자금계획과 금액으로 맞출 때 필요).
  const badAmt = x.paymentRows.filter((r) => parseLooseAmount(r.금액) === null);
  out.push({ id: "payment-amount", title: "지급 요청 금액 읽기", key: "금액", label: "지급 요청 금액 읽기", what: "금액을 읽은 지급 요청",
    why: badAmt.length ? "금액을 못 읽은 요청은 장부·자금계획과 맞추지 못합니다." : "", ok: x.paymentRows.length - badAmt.length, of: x.paymentRows.length,
    note: "", misses: badAmt.slice(0, MISS_MAX).map((r) => `요청 ${str(r.번호)}`) });
  return out;
}
