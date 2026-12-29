// 프로젝트: 계획(인트라넷 견적금액·실행가·수익률) 대 실제(분개장 nm_project 코드의 매출·원가).
// 지급 요청 중 아직 장부에 없는 것은 예정 비용으로 따로 적고, 확정 원가와 더하지 않는다.
import { str } from "./str";
import { cnt, isBlank, parseLooseAmount, wonT } from "./money";
import { profitRatio, projectMargin } from "./profit";
import { inAny, PAYABLES } from "./accounts";
import { projectTitle, normDate, projectCode, type JournalLine, type RawRow, type Unreadable } from "./journal";
import { daysBetween, lineId } from "./util";
import { buildTradeIndex, resolveTrade, tradeCodes, type TradeLinks } from "./trades";
import { tradeKey, voucherKey } from "./keys";
import { payProject } from "./payments";
import { evIso, type CheckResult } from "./checks";
import { isCardPay, payDue, payIdOf, payReg } from "./payreq";
import { isCeoRejected, isPaidApproval, isProjectApproved } from "./approval";
import { netOfGross } from "./vat";
import { prepayments, type Prepaid } from "./prepaid";
import { plRows, plSum, plValue } from "./profit";
import { localOf, tenWon, withholdOf, type Withhold } from "../closing/rules";

const EPS = 1e-6;

export interface Project {
  code: string; name: string; client: string; dept: string; team: string;
  /** 행사일(기간이면 끝나는 날). eventStart = 시작하는 날(하루짜리는 eventDate 와 같음). 둘 다 eventSpanOf 한 곳에서 읽는다. */
  eventDate: string | null; eventStart: string | null;
  /** 계산서 칸: 비었거나 0 이면 미발행으로 봄. 글자(예: '발행')면 발행으로 봄(가정, 실제 값 모양 확인 전). */
  invoicedRaw: string;
  quote: number | null; quoteFrom: "견적금액" | "사전견적" | null;
  /** 사전견적 칸(원문 그대로, 비었거나 못 읽으면 null). 예산 = 사전견적 × 원가율(예전 프로그램과 같음, 사용자 2026-12-04). */
  pre: number | null;
  budget: number | null; planRate: number | null;
  ceoApproved: boolean;
  /** 관리팀 칸이 '승인…'(인트라넷 '최종완료건' 기준). 끝난 프로젝트로 본다(실제 2026-11-30: 관리팀 승인 55건 원가 ÷ 실행가 99.8%). */
  mgmtApproved: boolean;
  /** 팀장 칸이 '승인…'(담당자 → 팀장 승인까지 끝남). 손익·프로젝트는 이 프로젝트만 가져온다(사용자 2026-12-02). 팀장 칸이 없는 예전 자료는 true. */
  leadApproved: boolean;
  /** 팀장 칸이 실제로 '승인…'(칸이 없으면 false). 팀장 승인까지 끝난 프로젝트의 남은 예산은 예상 출금에서 뺀다(사용자 2026-12-04). */
  leadDone: boolean;
  /** 인트라넷 프로젝트 고유번호(pro_num, 확장 0.4.2부터). 없으면 "". */
  proNum: string;
  /** 값이 적혀 있는데 못 읽은 칸. */
  warnings: string[];
}

/** 인트라넷 프로젝트 원문 → 프로젝트. 행사명 맨 앞 [코드]가 없으면 unreadable. 견적금액이 비거나 0 이면 사전견적. */
/** 인트라넷 견적·실행가 → 프로젝트 계획 칸(계획 이익·이익률·계산서 안 낸 매출). 지금·예전 인트라넷이 함께 쓴다. */
export function planOf(quote: number | null, budget: number | null, wholeRevenue: number): ProjectResult["plan"] {
  const profit = quote !== null && budget !== null ? quote - budget : null;
  return { quote, budget, profit, rate: profit !== null && quote !== null ? profitRatio(quote, profit) : null, unbilled: quote !== null ? quote - wholeRevenue + 0 : null };
}

export function parseProjects(rows: RawRow[]): { items: Project[]; unreadable: Unreadable[] } {
  const items: Project[] = [];
  const unreadable: Unreadable[] = [];
  for (const r of rows) {
    const code = projectCode(r.행사명);
    if (!code) { unreadable.push({ row: r, reason: `행사명에 [코드]가 없음: ${str(r.행사명)}` }); continue; }
    const warnings: string[] = [];
    const read = (k: string) => {
      const n = parseLooseAmount(r[k]);
      if (n === null && !isBlank(r[k])) warnings.push(`${k}을 읽을 수 없음: ${str(r[k])}`);
      return n;
    };
    const q = read("견적금액"), pre = read("사전견적"), budget = read("실행가");
    const planRate = parseLooseAmount(r.수익률, ["%"]);
    if (planRate === null && !isBlank(r.수익률)) warnings.push(`수익률을 읽을 수 없음: ${str(r.수익률)}`);
    // 견적금액이 비었거나 0 일 때만 사전견적. 적혀 있는데 못 읽으면 바꾸지 않고 모름.
    const qBlank = isBlank(r.견적금액) || q === 0;
    const [quote, quoteFrom] = q !== null && q !== 0 ? [q, "견적금액" as const] : qBlank && pre !== null ? [pre, "사전견적" as const] : [null, null];
    const span = eventSpanOf(r.행사일);
    items.push({
      code, name: str(r.행사명).replace(/^\s*\[[^\]]*\]\s*/, ""), client: str(r.클라이언트), dept: str(r.국), team: str(r.팀),
      eventDate: span?.end ?? null, eventStart: span?.start ?? null, invoicedRaw: str(r.계산서),
      quote, quoteFrom, pre, budget, planRate,
      // 대표이사 칸은 늘 글자가 있다(실제 2026-11-30: 미승인 112·승인완료 40). '승인…'만 승인(예전엔 칸이 차 있으면 승인으로 봐 모두 끝난 것이 됐음).
      ceoApproved: isProjectApproved(r.대표이사), mgmtApproved: isProjectApproved(r.관리팀), leadApproved: r.팀장 === undefined || isProjectApproved(r.팀장), leadDone: isProjectApproved(r.팀장), proNum: str(r.pro_num), warnings,
    });
  }
  return { items, unreadable };
}

/** 인트라넷 행사일 → 시작·끝(YYYYMMDD). 하루짜리는 시작 = 끝. 기간(「2027.02.01-2027.02.01」, 2026-12-17 실제 5건)이면 둘 다.
 *  끝이 시작보다 앞서거나 달력에 없는 날이면 모름(null). */
export function eventSpanOf(v: unknown): { start: string; end: string } | null {
  const m = /^\s*(\d{4}[-./]?\d{1,2}[-./]?\d{1,2})\s*[-~]\s*(\d{4}[-./]?\d{1,2}[-./]?\d{1,2})\s*$/.exec(String(v ?? ""));
  if (!m) { const d = normDate(v); return d ? { start: d, end: d } : null; }
  const a = normDate(m[1]), b = normDate(m[2]);
  return a && b && b >= a ? { start: a, end: b } : null;
}
/** 인트라넷 행사일. 기간이면 끝나는 날: 행사 뒤 대금 지급·계산서 기준이 행사가 끝난 날이라서. */
export function eventDateOf(v: unknown): string | null {
  return eventSpanOf(v)?.end ?? null;
}

export interface ProjectResult {
  code: string; name: string; inIntranet: boolean;
  /** 팀 = 이 프로젝트 올해 매출·원가 줄의 분개장 부서 코드. 줄마다 부서가 다르거나(여러 팀) 줄이 없으면 null. team 은 그 부서 이름(표시용). */
  teamCode: string | null; team: string;
  /** revenue·cost·profit·rate 는 올해 분개장만(전사 합과 맞춰 보는 숫자). */
  revenue: number; cost: number; profit: number; rate: number | null;
  /** 앞선 해(작년, 받아 둔 재작년) 분개장에 있는 이 프로젝트의 매출·원가(해를 넘긴 프로젝트). 작년 분개장을 안 넘기면 null(모름). */
  prior: { revenue: number; cost: number; evidence: string[] } | null;
  /** 프로젝트 전체(재작년 + 작년 + 올해). 작년 분개장이 없으면 올해 숫자와 같다. 수익률·실행가 대비는 이 숫자로 본다. */
  whole: { revenue: number; cost: number; profit: number; rate: number | null };
  /** whole 과 같되 올해 몫은 asOf(오늘)까지만. 남은 예산(자금 전망)의 바탕 — 잔액·예상은 오늘 기준(사용자 카드 2026-12-17). plTo 가 없으면 whole 과 같다. */
  wholeToday: { revenue: number; cost: number };
  /** unbilled = 계산서 안 낸 매출(견적 − 장부 매출 전부(앞선 해 몫 포함)). 견적이 없으면 null. 결산 남은 달 예상·대표 보고 「계산서 낼 것」·프로젝트 단계가 이 한 값을 쓴다(문턱만 화면별, 중복 계산 묶음 8). */
  plan: { quote: number | null; budget: number | null; profit: number | null; rate: number | null; unbilled: number | null };
  /** 확정 원가(재작년 + 작년 + 올해) ÷ 실행가. 실행가를 모르면 null. */
  budgetUse: number | null;
  /** 장부에 아직 없는 지급 요청. items = 요청마다 금액(부가세 포함 원문)·예정일(지급예정일, 없으면 지급요청일, 둘 다 없으면 null)·거래처. */
  pending: { amount: number; ids: string[]; items: { id: string; amount: number; date: string | null; partner: string; /** 등록일 */ reg?: string | null;
    /** 기준일 뒤 날짜로 미리 넣은 원가 줄에 이미 들어감(matchedAhead). 자금 전망(남은 예산의 요청 몫)에는 그대로 남기고, 장부와 견주는 곳(차이·「장부에 없는 요청」)에서는 뺀다. */
    ahead?: true;
    /** 원가 줄로는 못 이었지만 같은 프로젝트·거래처코드·금액의 미지급금이 장부에 서 있거나(판관비로 적었거나 부가세가 1/11 이 아닌 것) 판관비 줄과 하나로 이어짐. ahead 처럼 자금 전망에는 남기고 장부와 견주는 곳에서만 뺀다. */
    liab?: true }[] };
  /** 장부 원가 줄 후보가 둘 이상이라 장부에 있는지 정하지 못한 요청(확인 필요). 예정 비용에 넣지 않음. */
  ambiguous: string[];
  /** 아직 원가로 대체되지 않은 선급금(이미 낸 지출, prepaid.ts open). 원가·수익률에는 넣지 않고 남은 예산의 쓴 금액에만 더한다. */
  prepaid: { amount: number; evidence: string[] };
  /** 이 프로젝트 코드가 붙은 판관비(재작년 + 작년 + 올해, asOf 까지). 원가·수익률에는 넣지 않지만 이미 쓴 비용이라 남은 예산의 쓴 금액에 더한다(사용자 카드 2026-12-29). */
  sgaToday: number;
  evidence: { revenue: string[]; cost: string[] };
  /** 지금 인트라넷엔 없고 예전 인트라넷(2026년 3월 이전) 목록에서 계획을 붙인 프로젝트(oldintranet.ts). 끝난 행사. */
  old?: { client: string; eventDate: string | null; eventStart: string | null; mgmtApproved?: boolean; ceoApproved?: boolean };
}

/** 승인 전 요청 가운데 장부에 아직 없는 것: 미리 넣은 원가 줄(ahead)이나 미지급금·판관비(liab)로 이미 장부에 있는 것은 뺀다. 장부와 견주는 곳(차이·「장부에 아직 없는 지급 요청」)은 모두 이것을 쓴다. */
export const unbookedPending = (r: Pick<ProjectResult, "pending">) => r.pending.items.filter((q) => !q.ahead && !q.liab);

export interface ProjectResults {
  projects: ProjectResult[];
  unassigned: { revenue: number; cost: number; evidence: string[] };
  totals: { revenue: number; cost: number };
  unassignedShare: { revenue: number | null; cost: number | null };
  unreadablePayments: Unreadable[];
  /** 금액을 못 읽은 요청 가운데 아직 나갈 것(대표 승인·반려 전)의 프로젝트 코드(payProject: pro_num 먼저) → 건수. 남은 예산을 「모름」으로 두는 근거(사용자 카드 Q3). */
  unknownRequests: Map<string, number>;
  /** pro_num 프로젝트와 행사명 [코드]가 달라 프로젝트를 정하지 못한 지급 요청 id(확인 필요). */
  projectConflicts: string[];
  /** 장부에서 못 찾았지만 대표 승인(사장님승인 '수락완료')이 끝난 요청.
   *  대표 승인까지 끝난 요청은 이미 출금된 것(사용자 규칙 2026-11-30)이라 요청·예상 출금에 넣지 않고, 장부와 못 맞춘 것만 점검에 알린다. */
  stalePayments: { id: string; code: string; amount: number; date: string | null; partner?: string }[];
  /** 대표 승인 끝난 요청 중 원가 줄은 금액이 달라 못 잇지만, 같은 프로젝트 코드·같은 금액의 미지급금·미지급비용 줄(세운 것 또는 갚은 것)이 장부에 있는 것.
   *  공급가액·부가세를 1/11 이 아니게 나눠 적었거나(끝수) 판관비 계정에 적은 건(2026-12-02 실제 22건). 미지급금 없이 판관비로만 적은 건도 그 판관비 줄로 여기 넣는다(2026-12-29). 장부에 있음으로 본다. */
  bookedByLiability: { payId: string; line: JournalLine }[];
  /** 장부 원가 줄과 하나로 이어진 요청(프로젝트 코드 + 금액, 후보가 여럿이면 거래처로 좁혀 하나일 때). */
  matched: { payId: string; partner: string; reg: string | null; line: JournalLine }[];
  /** 기준일(asOf) 뒤 plTo 까지 날짜로 미리 넣은 원가 줄과 이어진 요청(같은 규칙: 프로젝트 코드 + 금액, 거래처로 좁혀 하나). asOf 까지 맞추기가 끝난 뒤 남은 요청만 본다.
   *  승인 전 요청은 pending 에 ahead 표시로 남고(자금 전망 그대로), 대표 승인 끝난 요청은 stalePayments 에서 빠진다(사용자 카드 2026-12-17). */
  matchedAhead: { payId: string; line: JournalLine }[];
  /** 선급금 한 번만 세기(prepaid.ts). 자금계획·미지급 점검도 이 결과를 함께 쓴다. */
  prepaid: Prepaid;
  check: CheckResult;
}

/**
 * asOf(포함)까지 분개장 줄로 프로젝트별 확정 매출(매출 계정)·원가(accounts.ts isCost). 판관비는 프로젝트 원가가 아님.
 * 지급 요청이 이미 장부에 있는지: 파트너 이름으로 분개장 이름→거래처코드 표에서 코드를 찾고(여럿이면 확인 필요), 같은 프로젝트의 원가 줄 중 그 코드이고 금액이 요청액 또는 요청액÷1.1(부가세 뺌, 반올림)과 같은 줄.
 * prevLines(작년 분개장, 있으면): 올해 목록에 있는 프로젝트의 작년 매출·원가를 prior·whole 에 더한다(재작년은 olderLines). 올해 숫자(revenue·cost)와 전사 합 점검에는 넣지 않는다.
 * olderLines(재작년 분개장, 있으면): 세 해에 걸친 프로젝트의 매출·원가를 prior·whole 에 함께 더하고 선급금도 이어 센다(사용자 카드 2026-12-28 「함께 고치기」).
 *   지급 요청 맞추기에는 쓰지 않는다(요청 목록은 올해 앞뒤 한 해뿐이라, 재작년의 같은 금액 줄은 후보만 늘려 못 고르게 한다).
 * 앞선 해에만 있고 올해 줄도 인트라넷 목록에도 없는 프로젝트는 만들지 않는다. 지급 요청이 작년 장부에 이미 있는지도 함께 본다.
 * 장부 줄 하나는 요청 하나에만 맞춘다. 후보가 둘 이상이면 맞추지 않고 ambiguous(확인 필요). 점검 6: 프로젝트 원가 합 + 미지정 = 전사 원가(따로 셈).
 * plTo(asOf 뒤, 그해 안): 손익 숫자(revenue·cost·profit·rate·근거·미지정·전사 합)는 그날까지 넣은 전표 전부(사용자 카드 2026-12-17: 보고·결산 손익 = 넣은 전표 전부).
 *   whole(재작년+작년+올해)도 그날까지. 남은 예산(자금 전망)은 wholeToday(asOf 까지), 지급 요청 맞추기도 asOf 까지 그대로(잔액·예상은 오늘 기준).
 */
export function projectResults(lines: JournalLine[], projects: Project[], payments: RawRow[], asOf: string, prevLines: JournalLine[] | null = null, links: TradeLinks = {}, plTo?: string, prepaid?: Prepaid, olderLines: JournalLine[] | null = null): ProjectResults {
  const to = plTo && plTo > asOf ? plTo : asOf;
  const local = withholdOf(+asOf.slice(0, 4));   // 원천징수 맞추기의 세율·개인지방소득세 비율(기준일 해 기준표, 한 번만 읽음)
  const toNow = new Map<string, { revenue: number; cost: number }>();   // asOf 까지 올해 몫(whole 바탕)
  const intranet = new Map(projects.map((p) => [p.code, p]));
  const by = new Map<string, ProjectResult>();
  const get = (code: string) => {
    let r = by.get(code);
    if (!r) {
      const p = intranet.get(code);
      r = { code, name: p?.name ?? "", teamCode: null, team: "", inIntranet: !!p, revenue: 0, cost: 0, profit: 0, rate: null,
        prior: prevLines ? { revenue: 0, cost: 0, evidence: [] } : null, whole: { revenue: 0, cost: 0, profit: 0, rate: null }, wholeToday: { revenue: 0, cost: 0 },
        plan: { quote: null, budget: null, profit: null, rate: null, unbilled: null }, budgetUse: null, pending: { amount: 0, ids: [], items: [] }, ambiguous: [], prepaid: { amount: 0, evidence: [] }, sgaToday: 0, evidence: { revenue: [], cost: [] } };
      by.set(code, r);
    }
    return r;
  };
  for (const p of projects) get(p.code);
  const unassigned = { revenue: 0, cost: 0, evidence: [] as string[] };
  const costLines = new Map<string, JournalLine[]>();
  const aheadLines = new Map<string, JournalLine[]>(), aheadSga = new Map<string, JournalLine[]>();   // asOf 뒤 plTo 까지 원가·판관비 줄(미리 넣은 전표)
  const sgaNow = new Map<string, number>(), sgaLines = new Map<string, JournalLine[]>();   // 프로젝트 코드 → asOf 까지 판관비(재작년 + 작년 + 올해)와 요청의 짝 후보인 그 줄(작년 + 올해)
  const addSga = (l: JournalLine, v: number, match: boolean) => {
    const c = l.projectCode!;
    sgaNow.set(c, (sgaNow.get(c) ?? 0) + v);
    if (match) (sgaLines.get(c) ?? sgaLines.set(c, []).get(c)!).push(l);
  };
  const depts = new Map<ProjectResult, Map<string, string>>();
  for (const x of plRows(lines)) {
    const l = x.line;
    if (x.sec === "판관비" && l.projectCode) {
      if (l.date <= asOf) addSga(l, x.v, true);
      else if (l.date <= to) (aheadSga.get(l.projectCode) ?? aheadSga.set(l.projectCode, []).get(l.projectCode)!).push(l);
    }
    if (l.date > to || (x.sec !== "매출" && x.sec !== "원가")) continue;
    const rev = x.sec === "매출";
    if (!l.projectCode) {
      if (rev) unassigned.revenue += x.v; else unassigned.cost += x.v;
      unassigned.evidence.push(lineId(l));
      continue;
    }
    const r = get(l.projectCode);
    // 인트라넷 목록에 없는 프로젝트(3월 이전 예전 인트라넷 등)는 분개장 프로젝트 칸의 이름을 쓴다(표시용).
    if (!r.name) r.name = projectTitle(l);
    if (l.deptCode) (depts.get(r) ?? depts.set(r, new Map()).get(r)!).set(l.deptCode, l.deptName || l.deptCode);
    const now = l.date <= asOf ? (toNow.get(r.code) ?? toNow.set(r.code, { revenue: 0, cost: 0 }).get(r.code)!) : null;
    if (rev) { r.revenue += x.v; r.evidence.revenue.push(lineId(l)); if (now) now.revenue += x.v; }
    else {
      r.cost += x.v; r.evidence.cost.push(lineId(l));
      if (now) { now.cost += x.v; (costLines.get(l.projectCode) ?? costLines.set(l.projectCode, []).get(l.projectCode)!).push(l); }
      else (aheadLines.get(l.projectCode) ?? aheadLines.set(l.projectCode, []).get(l.projectCode)!).push(l);
    }
  }

  for (const [r, d] of depts) if (d.size === 1) { const [c, n] = [...d.entries()][0]!; r.teamCode = c; r.team = n; }

  // 앞선 해 분개장(재작년·작년): 올해 줄이 있거나 인트라넷 목록에 있는 프로젝트만. 요청의 짝 후보(costLines)는 작년 줄만.
  for (const [ls, match] of [[prevLines && olderLines, false], [prevLines, true]] as const) for (const x of plRows(ls ?? [])) {
    const l = x.line;
    if (x.sec === "판관비" && l.projectCode) addSga(l, x.v, match);
    if (!l.projectCode || !by.has(l.projectCode) || (x.sec !== "매출" && x.sec !== "원가")) continue;
    const pr = by.get(l.projectCode)!.prior!;
    if (x.sec === "매출") pr.revenue += x.v;
    else { pr.cost += x.v; if (match) (costLines.get(l.projectCode) ?? costLines.set(l.projectCode, []).get(l.projectCode)!).push(l); }
    pr.evidence.push(lineId(l));
  }

  // 선급금: 아직 원가로 대체되지 않은 것은 이미 낸 지출이다. 지급요청과 잇는 장부 줄 후보에 넣고(같은 열쇠: 프로젝트 코드 + 금액),
  // 남은 예산의 쓴 금액에 더한다(budget.ts). 원가·수익률에는 넣지 않는다(장부 원가만). 같은 지출은 어디 있든 한 번만(사용자 2026-12-17).
  const pre = prepaid ?? prepayments([...(olderLines ?? []), ...(prevLines ?? []), ...lines], asOf);
  const preLines = new Map<string, JournalLine[]>(), tooOld = new Set(olderLines ?? []);   // 재작년 줄은 원가와 같이 요청의 짝 후보가 아니다
  for (const p of pre.open) {
    const code = p.line.projectCode;
    if (!code || !by.has(code)) continue;
    const r = by.get(code)!;
    r.prepaid.amount += p.left; r.prepaid.evidence.push(lineId(p.line));
    if (p.left === p.line.debit && !tooOld.has(p.line)) (preLines.get(code) ?? preLines.set(code, []).get(code)!).push(p.line);   // 일부 대체된 줄은 금액이 달라 요청 짝으로 쓰지 않는다
  }

  // 프로젝트별 미지급금·미지급비용 줄(올해 + 작년). 대표 승인 끝난 요청을 장부에서 찾을 때 원가 줄 다음으로 본다.
  const isLiab = (l: JournalLine) => inAny(l.account, PAYABLES);
  const liabLines = new Map<string, JournalLine[]>();
  for (const l of [...(prevLines ?? []), ...lines]) {
    if (l.date > asOf || !l.projectCode || !isLiab(l)) continue;
    (liabLines.get(l.projectCode) ?? liabLines.set(l.projectCode, []).get(l.projectCode)!).push(l);
  }
  const own = (l: JournalLine) => `${voucherKey(l)}|${tradeKey(l.tradeCode)}`;
  /** 전표·거래처마다 비용·미지급금 줄의 계정과 금액(늘면 +, 줄면 −). */
  const parts = new Map<string, string[]>(), part = (l: JournalLine, v: number) => `${l.account}|${v}`;
  const addPart = (l: JournalLine, v: number) => { (parts.get(own(l)) ?? parts.set(own(l), []).get(own(l))!).push(part(l, v)); };
  for (const m of [costLines, sgaLines, aheadLines, aheadSga]) for (const l of [...m.values()].flat()) addPart(l, plValue(l));
  for (const l of [...liabLines.values()].flat()) addPart(l, l.credit || -l.debit);
  /** 되돌린 전표 n 과 l 의 전표가 얼마나 꼭 반대인지(반대로 있는 줄 수 − 그 밖의 줄 수). 취소는 전표째로 하므로 가장 꼭 맞는 전표가 취소된 것이다. */
  const mirrored = (n: JournalLine, l: JournalLine) => {
    const undo = [...(parts.get(own(n)) ?? [])], mine = parts.get(own(l)) ?? [];
    return mine.reduce((sum, x) => { const k = x.lastIndexOf("|"), at = undo.indexOf(`${x.slice(0, k)}|${-Number(x.slice(k + 1))}`); if (at < 0) return sum - 1; undo.splice(at, 1); return sum + 1; }, 0);
  };

  // 취소된 줄을 요청의 짝 후보에 두면 「같은 금액 줄이 둘」이 되어 못 고르거나(실제 27묶음), 없는 비용에 요청이 이어져 남은 원가가 빠진다. 장부 원가 합은 그대로(음수 줄이 이미 뺌).
  const cancelled = new Set([costLines, sgaLines, aheadLines, aheadSga].flatMap((m) => [...m.values()].flatMap((ls) => cancelledLines(ls, plValue, mirrored))));
  // 원천세 건은 장부 거래처가 「사업소득」·「기타소득」 한 곳이라 거래처코드로는 사람을 못 가른다. 적요 끝의 「_이름」으로 가른다.
  const squash = (v: string) => v.replace(/\s+/g, "");
  const personOf = (l: JournalLine) => { if (!/^(사업소득|기타소득)$/.test(l.tradeName.trim())) return ""; const i = l.remark.lastIndexOf("_"); const n = i < 0 ? "" : squash(l.remark.slice(i + 1)); return n.length >= 2 ? n : ""; };

  const unreadablePayments: Unreadable[] = [];
  const unknownRequests = new Map<string, number>();
  const stalePayments: ProjectResults["stalePayments"] = [];
  const matched: ProjectResults["matched"] = [];
  const used = new Set<JournalLine>();
  /** 전표·거래처마다 세운 미지급금 줄(뒤에 취소된 것도: 비용만 남은 전표를 「미지급금 없이 바로 낸 것」으로 보지 않게). */
  const raised = new Map<string, JournalLine[]>();
  for (const l of [...liabLines.values()].flat()) if (l.credit > 0) (raised.get(own(l)) ?? raised.set(own(l), []).get(own(l))!).push(l);
  /** 전표·거래처마다 비용 줄(프로젝트 상관없이). */
  const spent = new Map<string, JournalLine[]>();
  for (const m of [costLines, sgaLines]) for (const l of [...m.values()].flat()) (spent.get(own(l)) ?? spent.set(own(l), []).get(own(l))!).push(l);
  // 취소된 전표의 미지급금은 세운 줄도 되돌린 줄도 누구의 것도 아니다. 되돌린 줄 = 음수 대변, 또는 같은 전표에서 그만큼의 비용을 함께 되돌린 차변(비용이 그대로이거나 다른 프로젝트로 옮기기만 한 차변은 갚은 것).
  const reverses = (l: JournalLine) => {
    const xs = (spent.get(own(l)) ?? []).map(plValue), net = xs.reduce((a, x) => a + x, 0);
    return net < 0 && [net, ...xs].some((x) => x < 0 && fitsPay(-x, l.debit, local));
  };
  const deadLiab = new Set<JournalLine>();
  for (const [code, ls] of liabLines) {
    const off = new Set(cancelledLines(ls, (l) => (l.credit ? l.credit : l.debit > 0 && reverses(l) ? -l.debit : 0), mirrored));
    for (const l of off) deadLiab.add(l);
    if (off.size) liabLines.set(code, ls.filter((l) => !off.has(l)));
  }
  const liabUsed = new Set<JournalLine>();
  const bookedByLiability: ProjectResults["bookedByLiability"] = [];
  const idx = buildTradeIndex(prevLines ? [...prevLines, ...lines] : lines, [], links);
  const projectConflicts: string[] = [];
  /** 이 요청의 전표일 수 있는 줄: 금액이 같고, 다른 요청이 쓰지 않았고, 취소되지 않았고, 등록일보다 훨씬 앞서지 않은 것. 원가·선급금·판관비·미리 넣은 줄이 모두 이 한 곳을 쓴다. */
  const fitting = (pool: readonly JournalLine[] | undefined, amt: number, reg: string | null | undefined) =>
    (pool ?? []).filter((l) => !used.has(l) && !cancelled.has(l) && !beforeRequest(l, reg) && fitsPay(l.debit, amt, local));
  /** 요청이 쓴 미지급금 줄. 세운 줄(대변)과 그것을 갚은 줄(차변)은 한 건이라 어느 쪽으로 이었든 함께 쓴 것이다. */
  const takeLiab = (l: JournalLine) => {
    liabUsed.add(l);
    const paidLine = l.debit > 0;
    const other = liabLines.get(l.projectCode!)!.filter((x) => !liabUsed.has(x) && tradeKey(x.tradeCode) === tradeKey(l.tradeCode) && (paidLine ? x.credit === l.debit && x.date <= l.date : x.debit === l.credit && x.date >= l.date)).sort((a, b) => a.date.localeCompare(b.date))[0];
    if (other) liabUsed.add(other);
  };
  type Ask = { id: string; code: string; trade: string; amt: number; partner: string; reg: string | null; due: string | null; paid: boolean; rejected: boolean; item?: ProjectResult["pending"]["items"][number] };
  /** 후보 줄: 적요에 다른 사람 이름이 적힌 원천세 줄은 이 요청의 후보가 아니다. */
  const candsOf = (x: Ask, pool: readonly JournalLine[] | undefined) => fitting(pool, x.amt, x.reg).filter((l) => !personOf(l) || squash(x.partner).includes(personOf(l)));
  /** 이름으로 하나로 정해지는 줄: 적요의 사람 이름(원천세), 거래처코드. 이름→코드는 후보를 좁히는 데만 쓴다. */
  const byName = (x: Ask, pool: readonly JournalLine[] | undefined) => {
    const cands = candsOf(x, pool), named = cands.filter(personOf), narrowed = x.trade ? cands.filter((l) => tradeKey(l.tradeCode) === x.trade) : [];
    return named.length === 1 ? named[0]! : narrowed.length === 1 ? narrowed[0]! : null;
  };
  /** 이름을 못 찾아도 후보가 하나뿐이면 프로젝트 코드 + 금액만으로 같은 건. 법인카드로 낸 요청은 파트너가 카드이고 장부 거래처는 가맹점이라 이름을 못 찾은 것과 같이 본다. */
  const byAmount = (x: Ask, pool: readonly JournalLine[] | undefined) => { const c = candsOf(x, pool); return c.length === 1 && (!x.trade || isCardPay(x.partner)) ? c[0]! : null; };
  /**
   * 요청을 비용 줄에 잇는 한 곳(원가·선급금, 판관비, 미리 넣은 줄이 함께 쓴다). 이어지지 않은 요청을 돌려준다.
   * 대표 승인이 끝난 요청 먼저, 이름으로 정해지는 것 먼저, 그다음 금액만으로 하나인 것, 그다음 요청 수 = 줄 수인 묶음. 더 이어지는 것이 없을 때까지 되풀이해 요청이 적힌 순서와 상관없게 한다.
   */
  const settle = (xs: readonly Ask[], poolOf: (x: Ask) => readonly JournalLine[] | undefined, book: (x: Ask, l: JournalLine) => void): Ask[] => {
    const done = new Set<Ask>(), rank = (x: Ask) => (x.paid ? 0 : x.rejected ? 2 : 1), sorted = [...xs].sort((a, b) => rank(a) - rank(b));
    const take = (x: Ask, l: JournalLine | null) => { if (l) { used.add(l); done.add(x); book(x, l); } return !!l; };
    const rest = () => sorted.filter((x) => !done.has(x));
    for (let n = -1; n !== done.size;) {
      n = done.size;
      do untilStill(rest(), (x) => take(x, byName(x, poolOf(x)))); while (rest().some((x) => take(x, byAmount(x, poolOf(x)))));
      for (const ys of [rest().filter((x) => x.paid), null]) evenPairs(ys ?? rest(), (x) => candsOf(x, poolOf(x)), take);
    }
    return xs.filter((x) => !done.has(x));
  };
  const asks: Ask[] = [];
  for (const pay of payments) {
    const pid = payIdOf(pay);
    const pp = payProject(pay, projects);
    if (pp.conflict) { projectConflicts.push(pid); continue; }
    const code = pp.code;
    if (!code) continue;
    const amt = parseLooseAmount(pay.금액);
    if (amt === null) {
      unreadablePayments.push({ row: pay, reason: `금액을 읽을 수 없음: ${str(pay.금액)}` });
      if (!isPaidApproval(pay) && !isCeoRejected(pay)) unknownRequests.set(code, (unknownRequests.get(code) ?? 0) + 1);
      continue;
    }
    get(code);
    const partner = str(pay.파트너), t = resolveTrade(idx, partner);
    asks.push({ id: pid, code, trade: t.status === "ok" ? t.code : "", amt, partner, reg: payReg(pay), due: payDue(pay), paid: isPaidApproval(pay), rejected: isCeoRejected(pay) });
  }

  // 확실한 키는 프로젝트 코드 + 금액(또는 ÷1.1). 그런 원가 줄이 없을 때만 장부에 없는 요청(예정 비용).
  // ÷1.1 은 원 단위 끝수를 버리거나 올려 적기도 해서(실제 34건) 1원 안쪽 차이는 같은 금액으로 본다.
  // 프리랜서·강사 등은 원천세를 떼고 준 금액을 요청한다(실제 61건): 장부 원가(총액)에서 사업소득·기타소득 원천세(소득세 + 지방소득세)를 뗀 값이 요청액이면 같은 건.
  const costOf = (x: Ask) => [...(costLines.get(x.code) ?? []), ...(preLines.get(x.code) ?? [])];
  const noCost = settle(asks, costOf, (x, l) => matched.push({ payId: x.id, partner: x.partner, reg: x.reg, line: l }));
  // 대표 승인까지 끝난 요청 = 이미 출금됨(사용자 규칙). 승인 전 요청만 예정 비용. 원가 줄 후보가 남아 있는데 하나로 못 정하면 확인 필요.
  const maybe = new Set<JournalLine>();
  let paidLeft: Ask[] = [];
  for (const x of noCost) {
    const r = get(x.code), cands = candsOf(x, costOf(x));
    if (cands.length) { r.ambiguous.push(x.id); cands.forEach((l) => maybe.add(l)); }
    else if (x.paid) paidLeft.push(x);
    else if (!x.rejected) {
      x.item = { id: x.id, amount: x.amt, date: x.due, partner: x.partner, reg: x.reg };
      r.pending.amount += x.amt; r.pending.ids.push(x.id); r.pending.items.push(x.item);
    }
  }

  // 원가 줄로 이은 요청은 그 전표의 미지급금(세운 줄·갚은 줄)도 쓴 것이다: 같은 금액의 다음 요청이 같은 전표를 또 쓰지 않게.
  for (const l of used) { const x = raised.get(own(l))?.find((o) => !liabUsed.has(o) && !deadLiab.has(o) && fitsPay(l.debit, o.credit, local)); if (x) takeLiab(x); }
  // 여러 줄을 합쳐 세운 미지급금은 그 전표의 비용 줄이 모두 쓰였으면 쓴 것이다.
  for (const k of new Set([...used].map(own))) if ((spent.get(k) ?? []).every((l) => used.has(l))) for (const o of raised.get(k) ?? []) if (!liabUsed.has(o) && !deadLiab.has(o)) takeLiab(o);

  // 대표 승인 끝난 요청의 미지급금. 확실한 키: 같은 프로젝트 코드 + 요청액과 꼭 같은 미지급금·미지급비용 줄. 갚은 줄(차변, 출금)을 먼저, 없으면 세운 줄(대변).
  // 이름의 거래처코드를 알면 그 코드의 줄만(같은 프로젝트·같은 금액이어도 다른 거래처 줄은 다른 건). 모르거나 여럿이면 맞는 줄이 한 거래처의 것뿐일 때만. 아는 이름을 먼저 본다.
  const known = (x: Ask) => (x.trade ? 0 : 1);
  untilStill([...paidLeft].sort((a, b) => known(a) - known(b)), (x) => {
    const codes = tradeCodes(idx, x.partner);
    const ls = (liabLines.get(x.code) ?? []).filter((l) => (l.debit === x.amt || l.credit === x.amt) && !liabUsed.has(l) && !beforeRequest(l, x.reg) && (!codes.length || codes.includes(tradeKey(l.tradeCode))));
    if (new Set(ls.map((l) => tradeKey(l.tradeCode))).size !== 1) return false;
    const hit = ls.find((l) => l.debit === x.amt) ?? ls[0]!;
    takeLiab(hit); bookedByLiability.push({ payId: x.id, line: hit });
    paidLeft = paidLeft.filter((y) => y !== x);
    return true;
  });

  // 요청 여러 건이 세금계산서 한 장(장부 미지급금 한 줄)으로 합쳐진 것(2026-12-02 사용자 결정 A).
  // 확실한 키: 같은 프로젝트 코드 + 같은 거래처 코드(파트너 → 코드가 하나로 정해진 것만) + 요청 2건 이상의 합이 그 거래처 미지급금 줄 금액과 꼭 같음.
  // 그런 묶음이 꼭 하나일 때만 잇는다(갚은 줄 먼저). 한 묶음은 12건까지만 따진다.
  const groups = new Map<string, Ask[]>(), joined = new Set<Ask>();
  for (const x of paidLeft) if (x.trade) { const k = `${x.code}|${x.trade}`; (groups.get(k) ?? groups.set(k, []).get(k)!).push(x); }
  for (const [k, is] of groups) {
    if (is.length < 2 || is.length > 12) continue;
    const [code, trade] = k.split("|") as [string, string];
    const ls = (liabLines.get(code) ?? []).filter((l) => !liabUsed.has(l) && tradeKey(l.tradeCode) === trade);
    for (const side of ["debit", "credit"] as const) {
      for (const l of ls) {
        if (liabUsed.has(l) || l[side] <= 0) continue;
        const free = is.filter((i) => !joined.has(i) && !beforeRequest(l, i.reg));
        const subsets: Ask[][] = [];
        for (let m = 1; m < 1 << free.length; m++) {
          const pick = free.filter((_, b) => m & (1 << b));
          if (pick.length < 2) continue;
          if (pick.reduce((a, i) => a + i.amt, 0) === l[side]) subsets.push(pick);
        }
        if (subsets.length !== 1) continue;
        takeLiab(l);
        for (const i of subsets[0]!) { joined.add(i); bookedByLiability.push({ payId: i.id, line: l }); }
      }
    }
  }
  paidLeft = paidLeft.filter((x) => !joined.has(x));

  // 승인 전 요청의 미지급금이 장부에 서 있는지(2026-12-27). 같은 프로젝트·거래처코드·금액의 세운 줄(대변)만 보고, 줄 하나는 요청 하나에만.
  // 갚았거나 취소한 것(openLiabs)은 빼고, 다른 요청과 이어졌거나 후보인 전표의 그 거래처 미지급금도 그 요청의 것이라 뺀다.
  const taken = new Set([...used, ...maybe].map(own));
  /** 프로젝트·거래처마다 아직 남은 세운 줄. */
  const still = new Map<string, JournalLine[]>();
  const openOf = (code: string, trade: string) => { const k = `${code}|${trade}`; return still.get(k) ?? still.set(k, openLiabs((liabLines.get(code) ?? []).filter((l) => tradeKey(l.tradeCode) === trade))).get(k)!; };
  // 이름의 코드가 여럿이면 맞는 줄이 한 거래처의 것뿐일 때만 잇는다. 이어질 때마다 남은 것이 하나로 좁혀질 수 있어 더 이어지는 것이 없을 때까지 본다(요청 순서와 상관없게).
  const pendings = asks.flatMap((x) => (x.item ? [{ x, item: x.item, trades: tradeCodes(idx, x.partner) }] : [])).sort((a, b) => a.trades.length - b.trades.length);
  untilStill(pendings, ({ x, item, trades }) => {
    const hits = trades.flatMap((t) => openOf(x.code, t)).filter((l) => l.credit === x.amt && !liabUsed.has(l) && !taken.has(own(l)) && !beforeRequest(l, x.reg));
    if (new Set(hits.map((l) => tradeKey(l.tradeCode))).size !== 1) return false;
    liabUsed.add(hits[0]!); item.liab = true;
    return true;
  });

  // 판관비로만 적은 요청(2026-12-29): 원가 줄·미지급금만 보면 장부에 없는 요청으로 남아 남은 예산에서 판관비와 요청으로 두 번 빠진다. 대표 승인이 끝난 요청이 먼저 제 줄을 가져간다.
  // 같은 전표에 그 판관비의 미지급금이 섰으면 위에서 정한 것을 따른다: 다른 요청이 이미 쓴 것과, 승인 전 요청이면 이미 갚은 것은 이 요청의 것이 아니다.
  //   그 판관비의 미지급금 = 금액이 맞는 것(fitsPay), 없으면(여러 줄을 합쳐 세움) 그 전표·거래처의 미지급금 모두.
  const sgaFree = (code: string, paid: boolean) => {
    // 비용을 프로젝트 둘로 나눠도 미지급금은 한쪽에만 서기도 한다: 갚았는지는 그 미지급금이 선 프로젝트에서 본다.
    const isOpen = (l: JournalLine) => openOf(l.projectCode!, tradeKey(l.tradeCode)).includes(l);
    return sgaLines.get(code)?.filter((l) => {
      const all = raised.get(own(l)) ?? [], fit = all.filter((x) => fitsPay(l.debit, x.credit, local)), mine = fit.length ? fit : all;
      return !mine.length || mine.some((x) => !liabUsed.has(x) && (paid || isOpen(x)));
    });
  };
  const notYet = () => asks.filter((x) => x.item && !x.item.liab && !x.item.ahead);
  const noSga = new Set(settle([...paidLeft, ...notYet()], (x) => sgaFree(x.code, x.paid), (x, l) => { if (x.item) x.item.liab = true; else bookedByLiability.push({ payId: x.id, line: l }); }));
  paidLeft = paidLeft.filter((x) => noSga.has(x));

  // 기준일 뒤 날짜로 미리 넣은 원가·판관비 줄(plTo 까지)에 이미 들어간 요청. 맨 나중에 본다: 기준일까지 맞춘 결과는 그대로 두고(자금 전망이 바뀌지 않게) 남은 요청만 같은 규칙으로.
  const matchedAhead: ProjectResults["matchedAhead"] = [];
  for (const ahead of [aheadLines, aheadSga]) if (ahead.size) {
    const left = new Set(settle([...paidLeft, ...notYet()], (x) => ahead.get(x.code), (x, l) => { if (x.item) x.item.ahead = true; matchedAhead.push({ payId: x.id, line: l }); }));
    paidLeft = paidLeft.filter((x) => left.has(x));
  }
  // 이은 차례가 아니라 요청이 적힌 차례로 돌려준다.
  const nth = new Map(asks.map((x, i) => [x.id, i]));
  for (const xs of [matched, matchedAhead, bookedByLiability]) xs.sort((a, b) => nth.get(a.payId)! - nth.get(b.payId)!);
  stalePayments.push(...paidLeft.map((x) => ({ id: x.id, code: x.code, amount: x.amt, date: x.due ?? x.reg, partner: x.partner })));

  for (const r of by.values()) {
    r.revenue += 0; r.cost += 0;
    r.profit = r.revenue - r.cost + 0;
    r.rate = projectMargin(r.revenue, r.cost);
    const wr = r.revenue + (r.prior?.revenue ?? 0) + 0, wc = r.cost + (r.prior?.cost ?? 0) + 0;
    r.whole = { revenue: wr, cost: wc, profit: wr - wc + 0, rate: projectMargin(wr, wc) };
    const now = toNow.get(r.code) ?? { revenue: 0, cost: 0 };
    r.wholeToday = { revenue: now.revenue + (r.prior?.revenue ?? 0) + 0, cost: now.cost + (r.prior?.cost ?? 0) + 0 };
    r.sgaToday = sgaNow.get(r.code) ?? 0;
    const p = intranet.get(r.code);
    if (p) {
      r.plan = planOf(p.quote, p.budget, r.whole.revenue);
      r.budgetUse = p.budget ? r.whole.cost / p.budget : null;
    }
  }

  const bySec = plSum(lines, { to, secs: ["매출", "원가"], key: (x) => x.sec });
  const totals = { revenue: bySec.get("매출") ?? 0, cost: bySec.get("원가") ?? 0 };
  const list = [...by.values()].sort((a, b) => b.revenue - a.revenue || a.code.localeCompare(b.code));
  const sumCost = list.reduce((s, r) => s + r.cost, 0) + unassigned.cost;
  const sumRev = list.reduce((s, r) => s + r.revenue, 0) + unassigned.revenue;
  const ok = Math.abs(sumCost - totals.cost) < EPS && Math.abs(sumRev - totals.revenue) < EPS;
  const check: CheckResult = {
    id: "project-cost", title: "프로젝트별 원가·매출 합", status: ok ? "ok" : "fail",
    detail: ok ? `프로젝트 ${cnt(list.length)}개 합과 미지정을 더하면 전사 원가·매출과 같습니다.` : `프로젝트 합 + 미지정(원가 ${sumCost}, 매출 ${sumRev})이 전사(원가 ${totals.cost}, 매출 ${totals.revenue})와 다릅니다.`,
    evidence: {
      facts: [["견준 것", "프로젝트별 장부 매출·원가 합 + 프로젝트 코드 없는 몫 = 전사 매출·원가(기준일까지 분개장)"], ["기준일", evIso(to)], ["전사 매출", wonT(totals.revenue, "모름")], ["프로젝트 합 + 미지정 매출", wonT(sumRev, "모름")], ["전사 원가", wonT(totals.cost, "모름")], ["프로젝트 합 + 미지정 원가", wonT(sumCost, "모름")]],
      tables: [{ title: `프로젝트 ${cnt(list.length)}개`, heads: ["코드", "프로젝트", "매출(원)", "원가(원)"], rows: [...list.map((r) => [r.code, r.name, r.revenue, r.cost]), ["", "프로젝트 코드 없음", unassigned.revenue, unassigned.cost], ["", "합계", sumRev, sumCost]] }],
    },
  };
  return {
    projects: list, unassigned, totals, unreadablePayments, unknownRequests, projectConflicts, stalePayments, bookedByLiability, matched, matchedAhead, prepaid: pre, check,
    unassignedShare: {
      revenue: Math.abs(totals.revenue) > EPS ? unassigned.revenue / totals.revenue : null,
      cost: Math.abs(totals.cost) > EPS ? unassigned.cost / totals.cost : null,
    },
  };
}

/**
 * 한 프로젝트·거래처의 미지급금 줄에서 아직 남은 세운 줄(대변), 먼저 세운 것부터.
 * 갚은 줄(차변)과 취소한 음수 대변은 금액이 같은 세운 줄부터 하나씩 지우고, 짝이 없는 것(여러 건을 묶어 냄)은 그날까지 세운 것 중 먼저 세운 것부터 금액만큼 지운다. 일부만 갚은 줄은 남은 것이다.
 */
function openLiabs(ls: readonly JournalLine[]): JournalLine[] {
  const byDate = (a: JournalLine, b: JournalLine) => a.date.localeCompare(b.date);
  const owed = ls.filter((l) => l.credit > 0).sort(byDate).map((line) => ({ line, left: line.credit }));
  const bundled = ls.filter((l) => l.debit > 0 || l.credit < 0).sort(byDate).map((l) => ({ date: l.date, pay: l.debit - l.credit })).filter((p) => {
    const same = owed.find((o) => o.left === p.pay);
    if (same) same.left = 0;
    return !same;
  });
  for (const p of bundled) for (const o of owed) if (o.line.date <= p.date) { const x = Math.min(p.pay, o.left); o.left -= x; p.pay -= x; }
  return owed.filter((o) => o.left > EPS).map((o) => o.line);
}

/**
 * 취소된 줄과 그것을 되돌린 줄. valueOf 는 적은 금액(되돌린 줄은 음수, 상관없는 줄은 0). 되돌린 줄 하나는 그날까지 적은 같은 계정·거래처코드(둘 다 없으면 없는 것끼리)·같은 금액 줄 하나를 지운다.
 * 전표째로 가장 꼭 맞는(mirrored) 전표의 줄 가운데서, 같은 날 앞(같은) 전표 → 앞선 날의 가장 가까운 줄 → 같은 날 뒤 전표 순서로 고른다: 취소하고 같은 날 다시 적은 새 줄을 지우지 않게.
 */
function cancelledLines(ls: readonly JournalLine[], valueOf: (l: JournalLine) => number, mirrored: (undo: JournalLine, l: JournalLine) => number): JournalLine[] {
  const out = new Set<JournalLine>();
  const undo = ls.filter((l) => valueOf(l) < 0).sort(byEntry);
  if (!undo.length) return [];
  const sorted = [...ls].sort(byEntry);
  for (const n of undo) {
    const same = sorted.filter((l) => !out.has(l) && valueOf(l) === -valueOf(n) && l.date <= n.date && l.account === n.account && tradeKey(l.tradeCode) === tradeKey(n.tradeCode));
    const score = new Map(same.map((l) => [l, mirrored(n, l)])), best = Math.max(...score.values()), pick = same.filter((l) => score.get(l) === best);
    const hit = pick.filter((l) => l.date < n.date || l.voucher <= n.voucher).at(-1) ?? pick[0];
    if (hit) out.add(hit).add(n);
  }
  return [...out];
}
/** 적은 순서: 날짜, 전표번호. */
const byEntry = (a: JournalLine, b: JournalLine) => a.date.localeCompare(b.date) || (a.voucher < b.voucher ? -1 : a.voucher > b.voucher ? 1 : 0);

/** 하나가 이어지면 남은 것이 좁혀질 수 있으니, 더 이어지는 것이 없을 때까지 되풀이한다(적힌 순서와 상관없게). */
function untilStill<T>(xs: readonly T[], tryOne: (x: T) => boolean): void {
  for (let rest = xs, n = -1; rest.length !== n;) { n = rest.length; rest = rest.filter((x) => !tryOne(x)); }
}

/** 같은 프로젝트·거래처코드·금액의 요청 수와 맞는 줄 수가 같으면 남김없이 서로 맞는 것(매달 같은 금액 등, 사용자 결정 2026-12-02): 등록일 순 ↔ 전표일 순으로 짝짓는다. 수가 다르거나 거래처를 모르면 짝짓지 않는다. 짝지은 줄이 그 요청의 후보가 아니면(등록일보다 훨씬 앞섬, 이미 갚음) 그 묶음은 잇지 않는다. */
function evenPairs<T extends { code: string; trade: string; amt: number; reg: string | null }>(asks: readonly T[], candsOf: (a: T) => readonly JournalLine[], take: (a: T, l: JournalLine) => void): void {
  const groups = new Map<string, T[]>();
  for (const a of asks) if (a.trade) { const k = `${a.code}|${a.trade}|${a.amt}`; (groups.get(k) ?? groups.set(k, []).get(k)!).push(a); }
  for (const g of groups.values()) {
    const cands = new Map(g.map((a) => [a, candsOf(a)]));
    const ls = [...new Set([...cands.values()].flat())].filter((l) => tradeKey(l.tradeCode) === g[0]!.trade).sort((a, b) => a.date.localeCompare(b.date));
    if (ls.length !== g.length) continue;
    const pairs = [...g].sort((a, b) => (a.reg ?? "").localeCompare(b.reg ?? "")).map((a, i): [T, JournalLine] => [a, ls[i]!]);
    if (pairs.every(([a, l]) => cands.get(a)!.includes(l))) for (const [a, l] of pairs) take(a, l);
  }
}

/** 전표가 요청 등록일보다 이 날수보다 더 앞서면 그 요청의 전표로 보지 않는다(사용자 카드 2026-12-28 「훨씬 앞선 전표는 짚지 않게」). 요청 맞추기와 차이 원인 추정(gapclues.ts)이 함께 쓴다.
 *  실제 자료(2026-12-28)에서 제대로 이어진 요청 749건 가운데 가장 이른 전표는 등록 70일 전. */
export const REQ_LEAD_DAYS = 90;
export const beforeRequest = (l: JournalLine, reg: string | null | undefined): boolean => !!reg && daysBetween(l.date, reg) > REQ_LEAD_DAYS;

/** 원 단위 끝수 차이(1원 미만)인지. ÷1.1 은 끝수를 버리거나 올려 적으므로 이만큼만 같은 금액으로 본다. */
export const sameWon = (a: number, b: number) => Math.abs(a - b) < 1;
/**
 * 지급요청 금액과 장부 원가 한 줄이 같은 건인지(맞추기 규칙 하나, 손익·프로젝트 맞추기와 차이 원인 추정이 함께 씀):
 * 같음 · 요청 ÷ 1.1 의 끝수(1원 미만) · 원천세 뗀 금액(세금 끝수까지 정확히, 사용자 카드 2026-12-16).
 */
export function fitsPay(line: number, pay: number, w: Withhold): boolean {
  return line === pay || sameWon(line, netOfGross(pay)) || w.rates.some((r) => afterWithholding(line, r, w.local) === pay);
}

/** 원천징수 뒤 지급액: 총액 − 소득세(총액 × rate, 10원 미만 버림) − 지방소득세(rules.ts localOf: 소득세 × 개인지방소득세 비율, 10원 미만 버림). rate 0.03 사업소득(2027년부터 0.02), 0.08 기타소득(필요경비 60% 뒤 20%). */
export function afterWithholding(gross: number, rate: number, local: number): number {
  const tax = tenWon(gross * rate);
  return gross - tax - localOf(tax, local);
}
