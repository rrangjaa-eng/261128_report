// 「경영 살핌」 메뉴의 계산 입구(사용자 2026-12-17: 경영관리 살필 항목·비용 보강을 새 메뉴 하나에).
// 화면 틀(디자인 작업)은 이 파일의 WatchRow·WatchDetail 꼴과 buildWatch 하나만 읽는다.
// 여기서는 숫자를 새로 더하지 않는다: 비용은 costs/table.ts(비용표·plSum)의 결과를 화면 꼴로 옮기기만 한다.
// 「주의」는 화면에만 보인다(할 일·점검에 넣지 않음, 사용자 카드 2026-12-17).
import { firstMonthOf } from "./prev";
import { cnt, eokT, pct, pctPt, withUnit, wonT } from "./money";
import { josa } from "./str";
import { AR_DAYS } from "./inflow";
import type { JournalLine } from "./journal";
import { costFixedVar, costLabor, costLeafNames, costMonths, costPair, ymd, costSavings, costTrend, costWhy, isSalary, type WhyRow, monthSales, OUTPACE_MIN, share, type Period, type WhyBy } from "../costs/table";
import { staffPayOf } from "../closing/headcount";
import { inAny, isCode, STAFF_WAGE } from "./accounts";
import { plSum } from "./profit";
import { addDays, daysBetween, seoulIso, toIso } from "./util";
import type { Breakeven } from "./breakeven";
import type { Remaining } from "../closing/remaining";
import { isTeam, teamCosts, teamMonths, teamProfit } from "./teamprofit";
import { salesConcentration } from "./sales";
import type { CashStatement } from "../closing/cashstmt";
import { hasTradeCode, tradeKey } from "./keys";
import type { Scorecard } from "./scorecard";
import { concLevel } from "../closing/creditrating";
import type { Loan, Project } from "../report/model";
import { projectSizeBands, teamCostRates, type TeamCostRate } from "../report/derive";
import type { Worklog } from "../worklog/model";
import { kindMonths, leadText, type KindMonth } from "../worklog/measures";
import { cardByUseMonth, inputLag, type Ledger } from "../worklog/ledger";
import type { RequestVsEvent } from "./stages";
import type { CardUse } from "./recurring";
import { payLabel } from "./payreq";
import { howRows, type How, type HowRow } from "./how";

/** 칸 단위. "%" 값은 비율(0.123 = 12.3%) — 글자로 바꾸는 일은 money.ts pct. */
export type WatchUnit = "원" | "%" | "일" | "곳" | "명" | "달" | "건" | "개";
export type WatchFlag = "주의" | null;
/** 표 한 줄: 항목 · 지금 · 작년(모르면 null) · 재작년(나란히 보일 뿐 달라진 폭·「주의」에 쓰지 않음, 재작년 장부를 쓸 수 있고 작년과 견주는 항목에만 있음) · 확인할 것과 까닭. say = 확인할 것(주의 줄에만), why = 주의면 어디서 그런지 이름이나 숫자 하나로 짧게(자세한 숫자는 펼친 표의 칸, WatchAlert), 아니면 덧붙일 말이나 숫자를 비운 까닭(할 말이 없으면 ""). */
export interface WatchRow { key: string; group: string; label: string; now: number | null; prev: number | null; prev2?: number | null; unit: WatchUnit; flag: WatchFlag; say: string; why: string }
/** 눈에 띄게 달라졌나(경영 살핌의 첫 표에 넣는 기준 한 곳): 주의이거나 작년 같은 기간보다 비율은 3%p, 나머지는 10% 넘게 달라진 것. 견줄 값이 없으면 null. */
export function bigChange(r: Pick<WatchRow, "now" | "prev" | "unit" | "flag">): boolean | null {
  if (r.flag) return true;
  if (r.now === null || r.prev === null) return null;
  const d = Math.abs(r.now - r.prev);
  return r.unit === "%" ? d >= 0.03 - 1e-9 : r.prev === 0 ? d > 0 : d >= Math.abs(r.prev) * 0.1 - 1e-9;
}
/** 표 칸 머리. unit null = 글자 칸. */
/** part = 달 칸의 묶음 이름(monthCols). 표가 칸보다 넓으면 화면이 묶음마다 탭으로 나눈다. 없으면 이름·합계 칸. */
export interface WatchCol { label: string; unit: WatchUnit | null; part?: string }
/** 표 한 줄. cells 는 cols 순서, 모르는 값은 null. key 는 그 줄을 고를 때(원인 표) 넘기는 값. */
/** 칸 하나. t = 이름(sub = 이름 아래 작은 글자, up = 그 이름에서 늘어난 금액(원)). 금액을 글자로 바꾸는 일은 화면(만 원·원 단위 전환). */
export type WatchCell = string | number | null | { t: string; sub?: string; up?: number };
export interface WatchLine { key: string; cells: WatchCell[]; flag: WatchFlag }
/** 「주의」가 붙은 까닭(사용자 2026-12-27·28): 긴 문장으로 잇지 않고 값으로 넘겨 화면이 칸으로 그린다. note = 표 위에 한 번만 보이는 한 줄(무엇끼리 견줬는지).
 *  table = 「주의」 줄만 모은 표(그 줄의 까닭이 원래 표의 칸에 없을 때만), rest = 그 아래 원래 표의 제목. */
export interface WatchAlert { note: string; table?: { title: string; cols: WatchCol[]; rows: WatchLine[]; rest: string } }
/** alert: 「주의」 줄이 있는 표에는 꼭 있다(watch.test.ts 가 막음). */
export interface WatchTable { cols: WatchCol[]; rows: WatchLine[]; alert?: WatchAlert }
const flagIf = (on: boolean): WatchFlag => (on ? "주의" : null);
const alertIf = (on: boolean, note: string): { alert?: WatchAlert } => (on ? { alert: { note } } : {});
/** 펼친 자세히: 그 항목의 표 + (표에서 한 줄을 고르면) 아래 「왜 늘었나」 원인 표들 + 계산식·쓴 자료·기간 설명. */
/** pickWhy: 표에서 줄을 고르면 why(원인 표)가 나오는 항목. hint = 고르기 전 안내, title = 고른 뒤 표 제목(「<줄 이름> · title」). 없으면 화면은 줄을 고르게 하지 않는다. */
/** notes: 자세히 아래에 붙일 직접 넣는 칸 입력 표(종류마다 하나, 화면 watch/notesForm.ts). options = 고르는 칸(select)의 보기. */
export interface WatchNoteForm { kind: NoteKind; options?: { value: string; label: string }[] }
export interface WatchDetail extends WatchTable { pickWhy?: { hint: string; title: string }; notes?: WatchNoteForm[]; why?: (WatchTable & { by: string })[]; extra?: (WatchTable & { title: string })[]; how: How;
  /** 숫자를 읽기 전에 알아야 할 것(표 바로 위에 보임): 작년 중간에 세워 작년 금액의 달 수가 적을 때. */ caution?: string }

/** 장부에 없어 직접 넣는 칸(사용자 카드 2026-12-17: 장부 + 직접 넣는 칸). 저장은 이 브라우저에 두고 버킷에도 백업(backup/settings.ts), WATCH_NOTES 한 값. */
export const WATCH_NOTES = "watchNotes";
/** 칸 꼴: text 글, month 달(YYYYMM), date 날(YYYYMMDD), number 0 이상 숫자, select 보기에서 고름(글). */
export type NoteType = "text" | "month" | "date" | "number" | "select";
export interface NoteField { key: string; label: string; type: NoteType; ph?: string }
/** 직접 넣는 칸 종류 한 곳: 칸 이름·꼴(읽기·입력 표·막기가 모두 이것). 첫 칸이 빈 줄은 줄로 치지 않는다. */
export const NOTE_SPECS = {
  subsidy: { name: "지원금 조건", fields: [
    { key: "name", label: "지원금", type: "text", ph: "예: 청년 일자리 지원" }, { key: "start", label: "받기 시작", type: "month" },
    { key: "until", label: "유지 기한", type: "date" }, { key: "terms", label: "조건", type: "text", ph: "예: 6개월 고용 유지" }] },
  leave: { name: "남은 연차", fields: [
    { key: "dept", label: "부서", type: "text", ph: "예: 행사1팀" }, { key: "days", label: "남은 연차(일)", type: "number" }, { key: "asOf", label: "기준일", type: "date" }] },
  giftAcct: { name: "경품·상품권 계정", fields: [{ key: "code", label: "계정", type: "select" }] },
  giftStock: { name: "남은 상품권", fields: [
    { key: "asOf", label: "확인한 날", type: "date" }, { key: "amount", label: "남은 금액(원)", type: "number" }, { key: "memo", label: "메모", type: "text", ph: "예: 문화상품권 10만 원권 5장" }] },
} as const satisfies Record<string, { /** 직접 적는 값의 줄 이름 */ name: string; fields: readonly NoteField[] }>;
export type NoteKind = keyof typeof NOTE_SPECS;
/** 줄마다 이름(id): 다른 PC와 합칠 때 같은 줄을 알아보는 열쇠(server/value-sync.mjs withIds). 예전에 넣은 줄에는 없다. */
interface NoteRow { id?: string }
/** 정부지원금 조건 한 건: 이름·받기 시작한 달(YYYYMM)·고용 유지 기한(YYYYMMDD)·조건 글. 모르면 "". */
export interface SubsidyNote extends NoteRow { name: string; start: string; until: string; terms: string }
/** 부서별 남은 연차(사람 이름 없이): 부서 글·남은 일수(모르면 null)·기준일(YYYYMMDD, 모르면 ""). */
export interface LeaveNote extends NoteRow { dept: string; days: number | null; asOf: string }
/** 경품·상품권으로 볼 계정 코드(비용표 세목 코드, 사용자 카드 2026-12-17: 설정에서 직접 고르기). */
export interface GiftAcctNote extends NoteRow { code: string }
/** 남은 상품권: 확인한 날·남은 금액(원, 모르면 null)·메모. */
export interface GiftStockNote extends NoteRow { asOf: string; amount: number | null; memo: string }
export interface WatchNotes { subsidy: SubsidyNote[]; leave: LeaveNote[]; giftAcct: GiftAcctNote[]; giftStock: GiftStockNote[] }
const realYmd = (d: string) => /^\d{8}$/.test(d) && addDays(d, 0) === d;   // 달력에 있는 날(20261399 같은 것은 버림)
const realYm = (m: string) => /^\d{6}$/.test(m) && realYmd(`${m}01`);
/** 칸 하나 읽기(꼴이 틀리면 글은 "", 숫자는 null). 화면 입력 표의 막기도 이것으로 판정한다. */
export function noteValue(type: NoteType, x: unknown): string | number | null {
  if (type === "number") return typeof x === "number" && Number.isFinite(x) && x >= 0 ? x : null;
  const v = typeof x === "string" ? x.trim() : "";
  return type === "month" ? (realYm(v) ? v : "") : type === "date" ? (realYmd(v) ? v : "") : v;
}
/** 저장된 값 읽기: 종류마다 꼴이 틀린 줄(첫 칸이 빈 줄·객체가 아닌 것)은 버리고, 꼴이 틀린 칸은 ""·null. */
export function readWatchNotes(v: unknown): WatchNotes {
  const kind = (k: NoteKind) => {
    const list = v && typeof v === "object" && Array.isArray((v as Record<string, unknown>)[k]) ? (v as Record<string, unknown[]>)[k]! : [];
    const fields: readonly NoteField[] = NOTE_SPECS[k].fields, first = fields[0]!;
    return list.filter((x): x is Record<string, unknown> => !!x && typeof x === "object" && typeof (x as Record<string, unknown>)[first.key] === "string")
      .map((x) => Object.fromEntries([...fields.map((f) => [f.key, noteValue(f.type, x[f.key])]), ...(typeof x.id === "string" && x.id ? [["id", x.id]] : [])]))
      .filter((x) => x[first.key] !== "");
  };
  return { subsidy: kind("subsidy") as unknown as SubsidyNote[], leave: kind("leave") as unknown as LeaveNote[],
    giftAcct: kind("giftAcct") as unknown as GiftAcctNote[], giftStock: kind("giftStock") as unknown as GiftStockNote[] };
}

export interface WatchInput {
  /** 올해 분개장 줄: costs/table.ts costLines(마감 대체 전표 뺌)의 lines 를 그대로. */
  lines: JournalLine[];
  /** 작년 분개장 줄: costLines 의 prevLines. 없으면 null(작년 칸은 모름으로). */
  prevLines: JournalLine[] | null;
  /** 재작년 분개장 줄: costLines 의 prev2Lines. 없으면 재작년 칸을 만들지 않는다. */
  prev2Lines?: JournalLine[] | null;
  /** 설립일(YYYYMMDD, 결산 모델의 founded). 작년 중간에 세운 회사의 설립 전 달을 빠진 자료로 보지 않는다. 답하지 않았으면 null. */
  founded: string | null;
  /** 보는 해와 달 범위(1~12). 보통 1월 ~ 끝난 달. */
  year: string; from: number; to: number;
  /** 결산 계산이 이미 낸 남은 달 예상(closing/build.ts 모델의 remain). 계정별 연말 예상은 이것을 나누기만 한다. 결산을 못 냈으면 null(연말 예상 비움). */
  remain: Remaining | null;
  /** 손익분기(calc/breakeven.ts, 본인 확인표·대표 월간이 함께 쓰는 값 — report 모델의 breakeven). 못 냈으면 null. */
  breakeven: Breakeven | null;
  /** 거래처별 회수 성적표(calc/scorecard.ts — report 모델의 scorecard, 본인 확인표와 같은 값). 못 냈으면 null. */
  scorecard: Scorecard | null;
  /** 오늘(YYYYMMDD) — 지원금 유지 기한까지 남은 날. */
  today: string;
  /** 직접 넣은 칸(readWatchNotes 로 읽은 값). */
  notes: WatchNotes;
  /** 프로젝트 목록(report 모델의 projects — 손익·프로젝트 표와 같은 값, 장부 매출·원가·끝남). 못 냈으면 null. */
  projects: Project[] | null;
  /** 팀 이름(report 모델의 teams: id·name). 못 냈으면 null(팀 id 그대로 보임). */
  teams: { id: string; name: string }[] | null;
  /** 현금흐름표(closing/cashstmt.ts — 결산 모델의 cash, 자금 현황 보유 개월 수와 같은 값). 못 냈으면 null. */
  cash: CashStatement | null;
  /** 업무일지(업무일지 화면이 읽은 값 그대로). 아직 못 읽었으면 null(운영 효율 마 비움). */
  worklog: Worklog | null;
  /** 업무 보고용 장부 전표 목록(worklog/ledger.ts getLedger — 업무일지 단계가 만든 값 그대로). 없으면 null(운영 효율 바 비움). */
  ledger: Ledger | null;
  /** 지급 요청 등록일 ↔ 행사일(stages.ts requestsVsEvent, 대표 보고 모델 requestVsEvent). 없으면 null. */
  requests: RequestVsEvent[] | null;
  /** 차입금(대표 보고 모델 loans, 장부 잔액·올해 이자). 없으면 null. */
  loans: Loan[] | null;
  /** 최소 보유현금(설정, 대표 보고 모델 minCash). 정하지 않으면 null. */
  minCash: number | null;
  /** 위하고 카드 목록 사용 줄(recurring.ts cardUses, 대표 보고 모델 cardUses). 없으면 null. */
  cards: CardUse[] | null;
}
export interface Watch {
  rows: WatchRow[];
  /** key = 목록 줄 key, pick = 자세히 표에서 고른 줄 key(원인 표). 없는 줄이면 null. */
  detail(key: string, pick?: string): WatchDetail | null;
}

const WHY: { by: WhyBy; label: string }[] = [{ by: "trade", label: "거래처" }, { by: "dept", label: "팀" }, { by: "project", label: "프로젝트" }];
const col = (label: string, unit: WatchUnit | null): WatchCol => ({ label, unit });
/** 달마다 한 칸(yyyymm 순서). 여섯 달까지는 「달마다」 한 묶음, 넘으면 여섯 달씩(「1~6월」「7~11월」). */
export function monthCols(yms: readonly string[], unit: WatchUnit): WatchCol[] {
  const m = yms.map((ym) => +ym.slice(4));
  return m.map((x, k) => {
    const six = m.slice(k - (k % 6), k - (k % 6) + 6), a = six[0]!, b = six[six.length - 1]!;
    return { ...col(`${x}월`, unit), part: m.length <= 6 ? "달마다" : a === b ? `${a}월` : `${a}~${b}월` };
  });
}

export function buildWatch(i: WatchInput): Watch {
  const p: Period = { year: i.year, from: i.from, to: i.to, founded: i.founded };
  const pair = costPair(i.lines, i.prevLines, p, i.prev2Lines);   // 비용표 한 벌을 두 탭이 같이 씀
  const save = costSavings(pair), trend = costTrend(pair, i.remain);
  const span = i.from === i.to ? `${i.from}월` : `${i.from}~${i.to}월`;
  // 팀별: 팀 이익 계산 한 곳(teamProfit, 대표 월간 팀 표·결산 팀 예산과 같은 규칙)을 같은 기간으로. 작년은 비용표가 작년 장부로 그 달들을 다 덮을 때만.
  const py = String(+i.year - 1), py2 = String(+i.year - 2);
  // 재작년 장부를 쓸 수 있을 때만(costPair 가 정함) 작년 칸 뒤에 재작년 칸을 둔다. y2 = 그때만 표 머리·칸에 끼우는 값.
  const lines2 = pair.prev2 ? i.prev2Lines! : null, y2 = <T,>(...xs: T[]): T[] => (lines2 ? xs : []);
  const tp = teamProfit(i.lines, ymd(i.year, i.from, "01"), ymd(i.year, i.to, "31"));
  // 평균 인원을 회사가 있던 달로만 내려고 설립 전 달은 기간에서 뺀다.
  const prevFrom = firstMonthOf(py, i.from, i.founded), prev2From = firstMonthOf(py2, i.from, i.founded);
  // 자세히 표 「계산 방법」의 줄 몇 개는 여러 항목이 같다: 기간, 끝난 프로젝트의 범위, 작년 칸(비운 까닭 또는 어디서 온 값인지).
  const period: HowRow = ["기간", `${i.year}년 ${span}`];
  const ended: HowRow = ["끝난 프로젝트", "인트라넷 관리팀·대표 승인 또는 예전 인트라넷 프로젝트"];
  const prevHow = (known: boolean, from = "작년 분개장 같은 달"): How => known
    ? howRows(["작년 칸", from], lines2 && ["재작년 칸", "재작년 분개장 같은 달. 늘어난 금액과 「주의」는 작년과만 비교"])
    : howRows(["작년 칸", "비움", "작년 장부가 그 달들을 다 포함하지 않음"], !i.founded && ["할 일", `${py}년 중간에 세운 회사면 결산·세금의 설립일을 답하세요. 세운 달부터 비교합니다`]);
  const tpPrev = pair.prev && i.prevLines ? teamProfit(i.prevLines, ymd(py, prevFrom, "01"), ymd(py, i.to, "31")) : null;
  const tpPrev2 = lines2 ? teamProfit(lines2, ymd(py2, prev2From, "01"), ymd(py2, i.to, "31")) : null;
  const team = teamCosts(tp);
  // 운영 효율 나: 팀 1인당 매출총이익 = 팀 총이익(teamCosts gp) ÷ 인원(teamProfit heads). 팀 = 올해 isTeam(자세히 표 줄과 같은 팀, 작년 칸도 그 팀들).
  // 합계는 그 팀들의 총이익 합 ÷ 인원 합. 인원을 모르거나 0명인 팀(줄에서 비우는 팀)이 하나라도 있으면 합계도 모름.
  const teamRows = team.filter(isTeam), prevTeam = new Map(tpPrev ? teamCosts(tpPrev).map((t) => [t.code, t]) : []), prevTeam2 = new Map(tpPrev2 ? teamCosts(tpPrev2).map((t) => [t.code, t]) : []);
  const gpHead = (ts: ({ gp: number; heads: number | null } | undefined)[]): number | null => {
    if (!ts.length || ts.some((x) => !x || !x.heads)) return null;
    return ts.reduce((a, x) => a + x!.gp, 0) / ts.reduce((a, x) => a + x!.heads!, 0);
  };
  const perGp = (x: { gp: number; heads: number | null } | undefined) => (x && x.heads ? x.gp / x.heads : null);
  // 거래처별: 「왜 늘었나」와 같은 셈(costWhy)을 계정을 고르지 않고 모든 비용으로. 쓴 달은 아래 「매달」 한 규칙.
  const nMonths = i.to - i.from + 1;
  // 「매달」 한 규칙(매달 나간 거래처·반복 카드 결제): 쓴 달 = 그 달 합이 0보다 큰 달(돌려받기·취소만 한 달은 뺌), 매달 = 고른 달 모두 쓴 것.
  const usedMonths = (perMonth: number[]) => perMonth.filter((v) => v > 0).length;
  const everyMonth = (x: { used: number }) => x.used === nMonths;
  // 거래처 코드 없는 줄(급여·감가상각 등)은 표에 한 줄로 두되 「곳」 수와 「매달 나간 거래처」에서는 뺀다(해지·재협상할 거래처가 아님).
  const trades = costWhy(i.lines, i.prevLines, { ...p, code: null }, "trade", lines2).map((t) => ({ ...t, used: usedMonths(t.months) }));
  // 급여(퇴직급여 빼고)만 나간 거래처 코드는 직원 급여 묶음이다: 거래처 수·순위·「매달」에서 빼고 표에서는 거래처 뒤에 「급여」로 둔다(2026-12-29).
  // 비용이 모두 급여 계정(퇴직급여 포함)이고 퇴직급여만은 아닌 거래처 코드가 급여 묶음이다(퇴직급여만 있으면 퇴직연금 회사). 올해와 작년을 함께 본다.
  const salaryOf = (code: (c: string) => boolean) => new Map(costWhy(i.lines, i.prevLines, { ...p, code }, "trade", lines2).map((t) => [t.key, t]));
  const wages = salaryOf(isSalary), pension = salaryOf((c) => isCode(c, "retirePay"));
  const isPay = (t: { key: string; now: number; prev: number | null }) => {
    const g = wages.get(t.key), r = pension.get(t.key);
    return !!t.key && !!g && g.now === t.now && (g.prev ?? 0) === (t.prev ?? 0) && ((r?.now ?? 0) !== g.now || (r?.prev ?? 0) !== (g.prev ?? 0));
  };
  trades.sort((a, b) => +isPay(a) - +isPay(b) || b.now - a.now);
  const active = trades.filter((t) => t.now !== 0);
  const named = (t: (typeof trades)[number]) => hasTradeCode(t.key) && !isPay(t);   // 거래처 수 세기 한 기준(keys.ts, 숫자 코드만)
  const monthly = active.filter((t) => named(t) && everyMonth(t));
  const fv = costFixedVar(pair, save.salesNow), fixed = fv[0]!, be = i.breakeven;
  // 매출 거래처 쏠림: salesConcentration 한 값(신용평가 집중도와 같음). 작년은 비용표가 작년 장부로 그 달들을 다 덮을 때만.
  const conc = salesConcentration(i.lines, ymd(i.year, i.from, "01"), ymd(i.year, i.to, "31"));
  const concPrev = pair.prev && i.prevLines ? salesConcentration(i.prevLines, ymd(py, i.from, "01"), ymd(py, i.to, "31")) : null;
  const concPrev2 = lines2 ? salesConcentration(lines2, ymd(py2, i.from, "01"), ymd(py2, i.to, "31")) : null;
  const sc = i.scorecard;
  // 행사 대금 시차: 달별 장부 매출(salesTotal)·원가(비용표 변동비 줄)와 현금흐름표 달별 고객 입금·업체 지급(cashstmt 항목 「고객」「업체」).
  // 현금흐름표는 그 해(cash.year)의 것만: 다른 해를 고르면 현금 칸은 모름.
  const cf = i.cash && i.cash.year === +i.year ? i.cash : null;
  const cashM = (cf?.months ?? []).filter((m) => m.month >= i.from && m.month <= i.to);
  const cogs = fv.find((r) => r.kind === "변동비(원가)")!;
  const gapMonths = cashM.filter((m) => -m.cash["업체"] > m.cash["고객"]);
  // 인건비 추세: 비용표 급여 계정(801~806·808) 달별(costLabor) + 직원 수(직원 수 세기 한 곳 StaffPay, 직원 인건비 802~805 — 상시근로자·팀 예산과 같은 묶음).
  const labor = costLabor(pair, save), sales = monthSales(i.lines, labor.months);
  // 직원 수는 작년+올해 장부를 한 번 묶은 StaffPay 하나로(달마다 heads·perHead, 모르는 달은 null). 작년 칸은 비용표가 작년 장부로 그 달들을 덮을 때만.
  const sp = staffPayOf([...(i.prevLines ?? []), ...i.lines]);
  const sp2 = lines2 ? staffPayOf(lines2) : null;   // 재작년 칸에만: 작년+올해 셈(지원금 「주의」의 직원 수)에 섞지 않는다
  const prevYm = (ym: string) => `${py}${ym.slice(4)}`;
  // 정부지원금: 장부 정부지원금수익(922)을 손익 합 한 곳(plSum)으로 달별. 조건(유지 기한)은 직접 넣은 칸, 직원 수는 StaffPay(작년 장부까지 이어서).
  // 영업외 계정 하나를 달별로(장부 손익 합 한 곳 plSum) — 정부지원금·이자가 같이 씀. 키 = 달(MM).
  const nonopBy = (lines: JournalLine[], y: string, sec: "영업외수익" | "영업외비용", set: Parameters<typeof isCode>[1]) =>
    plSum(lines, { from: ymd(y, i.from, "01"), to: ymd(y, i.to, "31"), secs: [sec], key: (r) => (isCode(r.line.account, set) ? r.ym.slice(4) : null) });
  const subsidyBy = (lines: JournalLine[], y: string) => nonopBy(lines, y, "영업외수익", "subsidy");
  const subNow = subsidyBy(i.lines, i.year), subPrev = pair.prev && i.prevLines ? subsidyBy(i.prevLines, py) : null, subPrev2 = lines2 ? subsidyBy(lines2, py2) : null;
  const subSum = (m: Map<string, number> | null) => (m ? [...m.values()].reduce((a, b) => a + b, 0) : null);
  const endYm = ymd(i.year, i.to, "").slice(0, 6);   // 남은 연차는 고른 기간 끝 달 급여로 계산
  const latestPay = sp.lastMonth();
  const latestHeads = latestPay ? sp.heads(latestPay) : null;
  const subNotes = i.notes.subsidy.map((n, k) => {
    const left = n.until ? daysBetween(i.today, n.until) : null, a = n.start ? sp.heads(n.start) : null, b = latestHeads, dash = (m: string) => `${m.slice(0, 4)}-${m.slice(4)}`;
    return { key: String(k), cells: [n.name, n.start ? dash(n.start) : null, n.until ? toIso(n.until) : null, left, n.terms, a, b],
      flag: flagIf(left !== null && left >= 0 && a !== null && b !== null && b < a) };
  });
  // 운영 효율 가: 프로젝트 규모별 수익률(report/derive projectSizeBands 한 곳).
  const sizes = i.projects ? projectSizeBands(i.projects) : null;
  const costRate = i.projects ? teamCostRates(i.projects) : null;
  // 운영 효율 라: 계정 묶음 × 거래처를 「왜 늘었나」와 같은 셈(costWhy account-trade) 한 번으로. 거래처 코드(숫자, keys.ts hasTradeCode — 거래처 수 세기 한 기준) 없는 줄은 견줄 거래처가 아니라 뺌.
  // 같은 계정에 거래처 코드 있는 곳이 둘 이상(올해 금액 > 0)인 계정만. 몫 = 그 거래처 ÷ 그 계정의 코드 있는 거래처 합.
  const vendorBy = new Map<string, WhyRow[]>();
  for (const v of costWhy(i.lines, i.prevLines, { ...p, code: null }, "account-trade", lines2))
    if (hasTradeCode(v.trade) && v.now > 0) vendorBy.set(v.account!, [...(vendorBy.get(v.account!) ?? []), { ...v, key: v.trade! }]);
  const acctName = new Map(save.rows.map((r) => [r.code, r.name]));
  const vendors = [...vendorBy].filter(([, vs]) => vs.length >= 2).map(([code, vs]) => {
    const sorted = [...vs].sort((a, b) => b.now - a.now), total = sorted.reduce((n, v) => n + v.now, 0);
    return { code, name: acctName.get(code) ?? code, vs: sorted, total };
  }).sort((a, b) => b.total - a.total);
  // 운영 효율 마: 업무일지 구분별 일지 수·재작업·할 일 처리 소요일 — 업무 보고 「월별 관리 지표」와 같은 셈(worklog/measures kindMonths). 작년 같은 달은 그 달들에 일지가 있을 때만.
  // 작년은 작년 첫 달(from, 작년 중간에 세웠으면 세운 달) 안에 이미 일지가 있을 때만 — 일지를 쓰기 시작한 달이 기간 중간이면 일부 달만으로 견주게 되므로 비움(다른 줄의 「그 달들을 다 덮을 때만」과 같은 뜻).
  const firstLog = i.worklog?.entries.filter((e) => !e.deleted).reduce<string | null>((a, e) => (a === null || e.date < a ? e.date : a), null) ?? null;
  const km = i.worklog ? kindMonths(i.worklog, i.year, i.from, i.to) : null;
  const kmOf = (y: string, start: number) => (i.worklog && firstLog && start <= i.to && firstLog <= `${y}-${String(start).padStart(2, "0")}-31` ? kindMonths(i.worklog, y, i.from, i.to) : null);
  const kmPrev = kmOf(py, prevFrom), kmPrev2 = lines2 && kmOf(py2, prev2From);
  const issueShare = (ms: KindMonth[] | null) => { const t = ms?.reduce((n, m) => n + m.total, 0) ?? 0; return t ? ms!.reduce((n, m) => n + m.kinds.이슈, 0) / t : null; };
  // 운영 효율 바: 장부 정리 속도 — 업무 보고 「월별 관리 지표」·「장부 전표 처리」와 같은 셈(ledger.ts inputLag·cardByUseMonth), 고친·지운 전표는 업무일지에 남은 기록(분개장 받을 때 앞 자료와 견줌).
  const ym = (y: string, m: number) => `${y}-${String(m).padStart(2, "0")}`;
  const months = Array.from({ length: i.to - i.from + 1 }, (_, k) => i.from + k);
  const lagOf = (y: string, m: number, src: string) => (i.ledger ? inputLag(i.ledger, ym(y, m)).find((x) => x.src === src)?.median ?? null : null);
  // 입력 날짜 범위는 거르지 않으려고 넓게(해 밖 달이 섞여도 아래에서 그 해 달만 꺼냄). 다음 달 중순 전인 마지막 달은 카드 전표 수가 덜 찬 값.
  const cards = new Map(i.ledger ? cardByUseMonth(i.ledger, `${i.year}-01-01`, "9999-12-31").map((c) => [c.ym, c]) : []);
  const edits = (m: number) => (i.worklog?.ledgerEdits ?? []).filter((e) => seoulIso(e.at).startsWith(ym(i.year, m)));
  const lastLag = [...months].reverse().find((m) => lagOf(i.year, m, "전자세금계산서") !== null) ?? null;
  // 운영 효율 사: 지급 요청을 행사가 끝난 뒤 등록한 몫 — 등록한 달(고른 기간)별. 요청↔행사일은 stages.ts requestsVsEvent 한 곳(프로젝트 코드로만 이음).
  const reqIn = (i.requests ?? []).filter((q) => q.reg.slice(0, 4) === i.year && +q.reg.slice(4, 6) >= i.from && +q.reg.slice(4, 6) <= i.to);
  const lateIn = reqIn.filter((q) => q.days > 0);
  const reqMonths = months.map((m) => { const all = reqIn.filter((q) => +q.reg.slice(4, 6) === m), late = all.filter((q) => q.days > 0);
    return { m, all, late }; }).filter((x) => x.all.length);
  // 운영 효율 아: 쉬고 있는 현금과 이자 — 이자비용(931)·이자수익(901) 달별(nonopBy), 달 말 통장 잔액은 결산·세금 현금흐름표(그 해 것만), 차입금은 대표 보고 차입금(장부 잔액·올해 이자).
  const intOf = (lines: JournalLine[], y: string) => ({ exp: nonopBy(lines, y, "영업외비용", "interestExpense"), inc: nonopBy(lines, y, "영업외수익", "interestIncome") });
  const intNow = intOf(i.lines, i.year), intPrev = pair.prev && i.prevLines ? intOf(i.prevLines, py) : null, intPrev2 = lines2 ? intOf(lines2, py2) : null;
  const netInt = (x: { exp: Map<string, number>; inc: Map<string, number> }, mm?: string) =>
    mm === undefined ? (subSum(x.exp) ?? 0) - (subSum(x.inc) ?? 0) : (x.exp.get(mm) ?? 0) - (x.inc.get(mm) ?? 0);
  // 운영 효율 자: 반복 카드 결제 — 위하고 카드 목록(cardUses 한 읽기)을 가맹점 거래처코드로 묶어, 고른 달마다 결제 합이 0보다 큰 가맹점(usedMonths·everyMonth, 「매달 나간 거래처」와 한 규칙).
  const cardIn = (i.cards ?? []).filter((u) => hasTradeCode(u.shop) && u.date.slice(0, 4) === i.year && +u.date.slice(4, 6) >= i.from && +u.date.slice(4, 6) <= i.to);
  const shops = new Map<string, CardUse[]>();
  for (const u of cardIn) { const l = shops.get(u.shop); if (l) l.push(u); else shops.set(u.shop, [u]); }
  const shopMonth = (us: CardUse[], m: number) => us.filter((u) => +u.date.slice(4, 6) === m);
  const repeat = [...shops].map(([shop, us]) => {
    const last = us.reduce((a, u) => (u.date >= a.date ? u : a));
    return { shop, name: last.shopName, acct: last.acctName, used: usedMonths(months.map((m) => shopMonth(us, m).reduce((a, u) => a + u.amount, 0))), n: us.length, sum: us.reduce((a, u) => a + u.amount, 0), us };
  }).filter(everyMonth).sort((a, b) => b.sum - a.sum);
  const teamLabel = (id: string) => i.teams?.find((t) => t.id === id)?.name ?? (id === "unknown" ? "팀 모름" : id);
  // 살필 항목 10 퇴직연금(DC, 사용자 카드: 한 해에 한 번 냄) — 비용표 세목을 달별로 모으기만(costMonths). 직원 급여 = 802~805(STAFF_WAGE, 인건비 직원 수와 같은 묶음).
  // 주의 = 1~12월을 보고 그 해가 끝났는데 퇴직급여가 직원 급여의 12분의 1보다 적음(근로자퇴직급여 보장법 DC 최소 부담금, 해 중간에는 아직 안 냈을 수 있어 표시 안 함).
  const retire = costMonths(pair, (c) => isCode(c, "retirePay")), wage = costMonths(pair, (c) => inAny(c, STAFF_WAGE));
  const dcShort = i.from === 1 && i.to === 12 && i.today > `${i.year}1231` && retire.total < wage.total / 12 ? wage.total / 12 - retire.total : null;
  // 연차(사용자 16:37Z 「연차 넣어봐」): 장부·수집 자료에 없어 직접 넣은 부서별 남은 일수 × 1일 임금 어림.
  // 1일 임금 = 기간 끝 달 직원 1인당 급여(StaffPay perHead, 상여·수당 포함 평균) ÷ 209시간 × 8시간(주 40시간 월 소정근로시간) — 통상임금이 아니라 어림.
  const dayPay = (() => { const ph = sp.perHead(endYm); return ph === null ? null : ph / 209 * 8; })();
  const leaveRows = i.notes.leave.map((n, k) => ({ key: String(k), cells: [n.dept, n.days, n.asOf ? toIso(n.asOf) : null, dayPay === null ? null : Math.round(dayPay),
    dayPay === null || n.days === null ? null : Math.round(n.days * dayPay)] as (string | number | null)[], flag: null }));
  const leaveSum = dayPay !== null && i.notes.leave.some((n) => n.days !== null) ? i.notes.leave.reduce((a, n) => a + (n.days === null ? 0 : Math.round(n.days * dayPay)), 0) : null;
  // 살필 항목 5 경품·상품권(사용자 카드: 설정에서 계정 직접 고르기) — 고른 세목 코드만 비용표에서. 보기 = 올해·작년 비용표의 세목.
  const giftCodes = new Set(i.notes.giftAcct.map((g) => g.code));
  const leaves = costLeafNames(pair);
  const giftOptions = [...leaves].sort(([a], [b]) => a.localeCompare(b)).map(([value, label]) => ({ value, label: `${label} (${value})` }));
  const giftBy = [...giftCodes].map((code) => ({ code, name: leaves.get(code) ?? code, m: costMonths(pair, (c) => c === code) }));
  const gift = giftCodes.size ? costMonths(pair, (c) => giftCodes.has(c)) : null;
  // 확인할 것(say)과 까닭(why)은 위에서 이미 센 값만 읽는다. 여기서 새로 더하지 않는다.
  const noRep = "고른 해의 대표 보고 자료가 없습니다.", top = <T,>(xs: readonly T[], f: (x: T) => string, none = "") => (xs.length ? f(xs[0]!) : none);
  const slow = (sc?.rows ?? []).filter((r) => r.slowing), saveFlags = save.rows.filter((r) => r.flag), subShort = subNotes.flatMap((n) => (n.flag ? [n] : []));
  const conc1 = conc?.rows[0], grew = (r: { same: number; prev: number | null }) => (r.prev === null ? 0 : r.same - r.prev);
  const up1 = [...save.rows].sort((a, b) => grew(b) - grew(a))[0];
  const teamTop = [...team].sort((a, b) => b.total - a.total)[0], teamBest = teamRows.filter((t) => perGp(t) !== null).sort((a, b) => perGp(b)! - perGp(a)!)[0];
  const noTeamHead = teamRows.some((t) => !t.heads), sum = (ms: Map<string, number>) => subSum(ms) ?? 0, kinds = km?.reduce((n, m) => ({ all: n.all + m.total, issue: n.issue + m.kinds.이슈 }), { all: 0, issue: 0 });
  // 「주의」의 까닭: 문장으로 잇지 않고 값으로 넘긴다(WatchAlert, 사용자 2026-12-28). 표시 규칙과 같은 달끼리(pair.since) 견준 값만 쓴다.
  const spanSame = pair.since === i.to ? `${i.to}월` : `${pair.since}~${i.to}월`;
  const growth = save.salesPrev ? save.salesSame / save.salesPrev - 1 : 0, flat = Math.abs(growth) < 0.0005, more = growth > 0 && !flat;
  const than = more ? "매출 증가보다" : flat ? "매출에 견줘" : "매출만큼 줄었을 때보다";
  /** 매출이 달라진 만큼보다 더 쓴 금액. 작년이 0이면 올해 전부, 작년이 마이너스면 견줄 뜻이 없어 null. */
  const overBy = (x: { same: number; prev: number | null }) => ((x.prev ?? 0) < 0 ? null : x.same - (x.prev ?? 0) * (1 + growth));
  const amounts = (x: { same: number; prev: number | null }) => [x.prev ?? 0, x.same, grew(x), (x.prev ?? 0) > 0 ? grew(x) / x.prev! : null, overBy(x)];
  const alertRow = (key: string, name: string, x: { same: number; prev: number | null }, code: string | typeof isSalary, bys: typeof WHY, rest: WatchCell[] = []): WatchLine => {
    const parts = bys.map((w) => costWhy(i.lines, i.prevLines, { ...p, from: pair.since, code }, w.by));
    // 가장 많이 늘어난 한 곳씩. 코드 없는 줄(열쇠 "")이 가장 크면 가리킬 곳이 없어 비운다.
    const tops = parts.map((rs): WatchCell => (rs[0]?.key && (rs[0].diff ?? 0) > 0 ? { t: rs[0].name, up: rs[0].diff! } : null));
    const used = i.to > pair.since && x.same > 0 ? new Set((parts[0] ?? []).flatMap((r) => r.months.flatMap((v, k) => (v ? [pair.since + k] : [])))) : new Set<number>();
    return { key, flag: "주의", cells: [used.size === 1 ? { t: name, sub: `${[...used][0]}월 한 달에만` } : name, ...amounts(x), ...tops, ...rest] };
  };
  const outpaceAlert = (title: string, first: string, bys: typeof WHY, rest: string, rows: WatchLine[], extraCols: WatchCol[] = []): WatchAlert => ({
    note: `작년과 올해 ${spanSame}끼리 견준 금액입니다. 매출은 ${flat ? "작년과 비슷한데 아래 비용은 늘었습니다." : more ? `${pct(growth)} 늘었는데 아래 비용은 그보다 더 늘었습니다.` : `${pct(-growth)} 줄었는데 아래 비용은 늘었습니다.`}`,
    table: { title, rest, rows, cols: [col(first, null), col(`작년 ${spanSame}`, "원"), col(`올해 ${spanSame}`, "원"), col("늘어난 금액", "원"), col("늘어난 비율", "%"), col(`${than} 더 쓴 금액`, "원"),
      ...bys.map((w) => col(`가장 많이 늘어난 ${w.label}`, null)), ...extraCols] } });
  const upFlags = [...saveFlags].sort((a, b) => grew(b.joint ?? b) - grew(a.joint ?? a) || (a.joint?.name ?? a.name).localeCompare(b.joint?.name ?? b.name) || a.name.localeCompare(b.name));
  // 이름이 같은 다른 계정이 있으면 「주의」를 정한 합계를 그 이름 줄들 바로 아래에 한 줄로.
  const saveAlert = () => outpaceAlert("매출보다 빨리 늘어난 계정", "계정", WHY, "모든 계정", upFlags.flatMap((r, k) => [alertRow(r.code, r.name, r, r.code, WHY),
    ...(r.joint && upFlags[k + 1]?.joint?.name !== r.joint.name ? [{ key: `${r.code}+`, flag: null, cells: ["이름이 같은 계정과 합계", ...amounts(r.joint), ...WHY.map(() => null)] }] : [])]));
  const byDept = WHY.filter((w) => w.by === "dept");
  const laborAlert = () => outpaceAlert("매출보다 빨리 늘어난 인건비", "구분", byDept, "달마다", [alertRow("labor", "인건비", labor, isSalary, byDept, [sp.heads(prevYm(endYm)), sp.heads(endYm)])],
    [col(`작년 ${i.to}월 직원 수`, "명"), col(`올해 ${i.to}월 직원 수`, "명")]);
  const laborOver = overBy(labor);
  const later = (r: (typeof slow)[number]) => Math.round(r.recentAvg!) - Math.round(r.avgDays!);
  const small = sizes?.smallWorse ? sizes.bands[0]! : null, pt = (v: number) => Math.round(v * 1000) / 10;
  const smallGap = small ? pt(sizes!.total!.rate!) - pt(small.rate!) : 0, lower = smallGap > 0.05 ? `${pctPt(smallGap)}p` : "조금";
  const big = !!conc && ["주의", "나쁨"].includes(concLevel(100 * conc.top1));
  /** 목록 줄에는 이름만: 넷까지는 모두, 더 많으면 셋과 「외 N개」. */
  const names = (xs: readonly string[], unit: string) => `${xs.length > 4 ? `${xs.slice(0, 3).join(", ")} 외 ${cnt(xs.length - 3)}${unit}` : xs.join(", ")}입니다.`;
  /** 재작년 같은 기간 값(작년과 견주는 항목). 재작년 장부를 쓸 수 없으면 비어 있고 줄에도 칸이 생기지 않는다. */
  const prev2Of: Record<string, number | null> = lines2 ? {
    "sales-conc": concPrev2?.top1 ?? null, labor: labor.prev2, subsidy: subSum(subPrev2), dc: retire.prev2Total,
    "team-gp-head": gpHead(teamRows.map((t) => prevTeam2.get(t.code))), "work-kind": issueShare(kmPrev2), "ledger-speed": lastLag === null ? null : lagOf(py2, lastLag, "전자세금계산서"), interest: netInt(intPrev2!),
    "cost-save": save.prev2, "cost-trend": save.prev2, "cost-team": tpPrev2!.total.cost + tpPrev2!.total.sga, "cost-trade": trades.filter((t) => named(t) && (t.prev2 ?? 0) !== 0).length, "cost-fixed": fixed.prev2, gift: gift?.prev2Total ?? null,
  } : {};
  const row = (group: string, key: string, label: string, unit: WatchUnit, now: number | null, prev: number | null, why: string, warn: { say: string; why: string } | null = null): WatchRow =>
    ({ key, group, label, now, prev, ...(key in prev2Of ? { prev2: prev2Of[key]! } : {}), unit, flag: warn ? "주의" : null, say: warn?.say ?? "", why: warn?.why ?? why });   // 주의면 확인할 것(say)과 까닭(why)이 늘 함께
  const S = "매출과 입금", P = "사람", W = "일하는 방식", C = "비용";
  const byTrade = (x: typeof concPrev) => new Map((x?.rows ?? []).map((r) => [tradeKey(r.tradeCode), r.amount])), prevBy = byTrade(concPrev), prevBy2 = byTrade(concPrev2);   // 코드 앞 0 무시(keys.ts)
  const prev1 = conc1 && concPrev ? share(prevBy.get(tradeKey(conc1.tradeCode)) ?? 0, concPrev.sum) : null;
  const rows: WatchRow[] = [
    row(S, "sales-conc", "가장 큰 거래처의 매출 비율", "%", conc?.top1 ?? null, concPrev?.top1 ?? null, conc1 ? `${conc1.tradeName}입니다.` : "거래처를 아는 매출이 없습니다.",
      big ? { say: `매출의 ${pct(conc!.top1)}가 한 거래처에서 나옵니다.`, why: `${conc1!.tradeName}입니다.${prev1 === null ? "" : `\n이 거래처는 작년 같은 기간에 ${pct(prev1)}였습니다.`}` } : null),
    row(S, "event-gap", "업체 지급이 고객 입금보다 많은 달", "달", cf ? gapMonths.length : null, null, cf ? (gapMonths.length ? `${gapMonths.map((m) => `${m.month}월`).join(", ")}입니다.` : "") : "그 해의 현금흐름표가 없습니다."),
    row(S, "sales-days", "입금까지 걸린 날", "일", sc?.total.avgDays ?? null, null, !sc ? noRep : sc.total.avgDays === null ? "다 받은 매출이 없습니다." : "",
      slow.length ? { say: `최근 입금이 느려진 거래처가 ${cnt(slow.length)}곳 있습니다.`, why: names([...slow].sort((a, b) => b.openBalance - a.openBalance).map((r) => r.tradeName), "곳") } : null),
    row(P, "labor", "인건비", "원", labor.now, labor.prev, "", labor.flag ? { say: "매출보다 빨리 늘었습니다.", why: laborOver === null ? "작년 같은 달 인건비가 마이너스라 견줄 금액이 없습니다." : !labor.prev ? "작년 같은 달에는 인건비가 없었습니다." : `${than} ${eokT(laborOver)} 더 썼습니다.` } : null),
    row(P, "subsidy", "정부지원금", "원", subSum(subNow), subSum(subPrev), i.notes.subsidy.length ? "" : "지켜야 할 조건은 직접 적는 값에 넣습니다.",
      subShort.length ? { say: `고용을 유지할 기한이 남았는데 직원이 줄어든 지원금이 ${cnt(subShort.length)}건 있습니다.`, why: names(subShort.map((n) => String(n.cells[0])), "건") } : null),
    row(P, "dc", "퇴직연금(DC) 부담금", "원", retire.total, retire.prevTotal, "", dcShort !== null ? { say: "퇴직급여가 직원 급여의 12분의 1보다 적습니다.", why: `${eokT(dcShort)} 모자랍니다.` } : null),
    row(P, "leave", "남은 연차 수당(어림)", "원", leaveSum, null, !i.notes.leave.some((n) => n.days !== null) ? "남은 연차를 적으면 계산합니다." : dayPay === null ? `${+endYm.slice(4)}월 직원 급여를 몰라 계산하지 못했습니다.` : `하루 임금을 ${wonT(dayPay)}으로 보았습니다.`),
    row(W, "proj-size", "작은 프로젝트의 수익률", "%", sizes?.bands[0]?.rate ?? null, null, !sizes ? noRep : sizes.bands.length ? `전체 수익률은 ${pct(sizes.total?.rate ?? null)}입니다.` : "끝난 프로젝트 가운데 장부 매출과 원가가 있는 것이 없습니다.",
      small ? { say: "작은 프로젝트의 수익률이 전체보다 낮습니다.", why: `전체 수익률보다 ${lower} 낮고, ${small.loss ? `${cnt(small.n)}건 가운데 ${cnt(small.loss)}건이 적자입니다.` : "적자는 없습니다."}` } : null),
    row(W, "team-gp-head", "팀 1인당 매출총이익", "원", gpHead(teamRows), tpPrev ? gpHead(teamRows.map((t) => prevTeam.get(t.code))) : null,
      !teamRows.length ? "매출이 있는 팀이 없습니다." : noTeamHead ? "인원을 모르는 팀이 있어 합계를 비웠습니다." : `${teamBest!.name}${josa(teamBest!.name, "이", "가")} ${wonT(perGp(teamBest))}으로 가장 많습니다.`),
    row(W, "proj-costrate", "끝난 프로젝트의 장부 원가율", "%", costRate?.total.ledger.rate ?? null, null, !costRate ? noRep : costRate.total.ledger.rate === null ? "끝난 프로젝트 가운데 장부 매출과 원가가 있는 것이 없습니다." : costRate.total.plan.rate === null ? "" : `견적에서 잡은 실행가 비율은 ${pct(costRate.total.plan.rate)}입니다.`),
    row(W, "vendor-compare", "여러 거래처에 맡긴 계정", "개", vendors.length, null, top(vendors, (v) => `금액이 가장 큰 것은 ${v.name}, 거래처 ${cnt(v.vs.length)}곳입니다.`)),
    row(W, "work-kind", "요청·이슈 대응 비율", "%", issueShare(km), issueShare(kmPrev), !km ? "업무일지를 아직 읽지 못했습니다." : kinds!.all ? `업무일지 ${cnt(kinds!.all)}건 가운데 ${cnt(kinds!.issue)}건입니다.` : "이 기간에 쓴 업무일지가 없습니다."),
    row(W, "ledger-speed", "계산서를 장부에 넣기까지 걸린 날", "일", lastLag === null ? null : lagOf(i.year, lastLag, "전자세금계산서"), lastLag === null ? null : lagOf(py, lastLag, "전자세금계산서"), lastLag === null ? "입력이 끝난 달의 계산서 전표가 없습니다." : `${lastLag}월 계산서 기준입니다.`),
    row(W, "pay-late", "행사 뒤에 등록한 지급 요청 비율", "%", reqIn.length ? lateIn.length / reqIn.length : null, null, !i.requests ? noRep : reqIn.length ? `행사일을 아는 요청 ${cnt(reqIn.length)}건 가운데 ${cnt(lateIn.length)}건입니다.` : "행사일을 아는 지급 요청이 없습니다."),
    row(W, "interest", "순이자(이자비용 − 이자수익)", "원", netInt(intNow), intPrev ? netInt(intPrev) : null, `이자비용 ${wonT(sum(intNow.exp))}, 이자수익 ${wonT(sum(intNow.inc))}입니다.`),
    row(W, "card-repeat", "매달 결제한 카드 가맹점", "곳", i.cards ? repeat.length : null, null, !i.cards ? "위하고 카드 목록이 없습니다." : top(repeat, (r) => `금액이 가장 큰 곳은 ${r.name}, ${wonT(r.sum)}입니다.`)),
    row(C, "cost-save", "비용 합계와 늘어난 계정", "원", save.now, save.prev, up1 && grew(up1) > 0 ? `${up1.name}${josa(up1.name, "이", "가")} ${wonT(grew(up1))} 늘어 가장 많이 늘었습니다.` : "",
      saveFlags.length ? { say: `매출보다 빨리 늘어난 계정이 ${cnt(saveFlags.length)}개 있습니다.`, why: names([...new Set(upFlags.map((r) => r.name))], "개") } : null),
    row(C, "cost-trend", "계정별 추이와 연말 예상", "원", save.now, save.prev, ""),
    row(C, "cost-team", "팀별 비용(원가 + 판관비)", "원", tp.total.cost + tp.total.sga, tpPrev ? tpPrev.total.cost + tpPrev.total.sga : null, teamTop ? `${teamTop.name}${josa(teamTop.name, "이", "가")} ${wonT(teamTop.total)}으로 가장 많습니다.` : ""),
    row(C, "cost-trade", "비용이 나간 거래처", "곳", active.filter(named).length, save.prev === null ? null : trades.filter((t) => named(t) && (t.prev ?? 0) !== 0).length, top(active.filter(named), (t) => `가장 큰 곳은 ${t.name}, ${wonT(t.now)}입니다.`)),
    row(C, "cost-monthly", "매달 비용이 나간 거래처", "곳", monthly.length, null, monthly.length ? `이 거래처들에 나간 금액은 모두 ${wonT(monthly.reduce((n, t) => n + t.now, 0))}입니다.` : ""),
    row(C, "cost-fixed", "고정비(판관비)", "원", fixed.now, fixed.prev, `변동비(원가)는 ${wonT(cogs.now)}입니다.`),
    row(C, "cost-breakeven", "한 달 손익분기 매출", "원", be?.amount ?? null, null, !be ? noRep : be.amount === null ? be.reason || "계산할 자료가 모자랍니다." : be.avgRevenue === null ? "" : `올해 달 평균 매출은 ${wonT(be.avgRevenue)}입니다.`),
    row(C, "gift", "경품·상품권 비용", "원", gift?.total ?? null, gift?.prevTotal ?? null, giftBy.length ? `${giftBy.map((g) => g.name).join(", ")} 계정입니다.` : "경품·상품권으로 볼 계정을 고르면 나옵니다."),
  ];
  const cum = (conc?.rows ?? []).map((_, k, a) => a.slice(0, k + 1).reduce((n, r) => n + r.amount, 0) / conc!.sum);
  const details: Record<string, (pick?: string) => WatchDetail> = {
    "sales-conc": () => ({
      cols: [col("거래처", null), col("올해 매출", "원"), col("몫", "%"), col("누적 몫", "%"), col("작년 같은 기간", "원"), ...y2(col("재작년 같은 기간", "원"))],
      rows: (conc?.rows ?? []).map((r, k) => ({ key: r.tradeCode, cells: [r.tradeName, r.amount, r.amount / conc!.sum, cum[k]!, concPrev ? prevBy.get(tradeKey(r.tradeCode)) ?? 0 : null, ...y2(concPrev2 ? prevBy2.get(tradeKey(r.tradeCode)) ?? 0 : null)], flag: flagIf(big && k === 0) })),
      ...alertIf(big, "노란 줄 거래처의 일이 줄면 매출이 그만큼 빠집니다."),
      how: howRows(period, ["묶는 기준", "장부 매출(매출 계정 대변 − 차변)을 거래처 코드로 묶음. 코드 없는 매출과 0 이하는 제외"], ["몫", "그 거래처 매출 ÷ 합계"],
        ["주의", "상위 1곳 몫 30% 이상"], ["신용평가 기준", "20% 미만 좋음 · 30% 미만 보통 · 50% 미만 주의 · 그 위 나쁨"],
        ...prevHow(!!concPrev, "작년 분개장 같은 달, 같은 거래처 코드")),
    }),
    "event-gap": () => ({
      cols: [col("달", null), col("장부 매출", "원"), col("장부 원가", "원"), col("고객 입금", "원"), col("업체 지급(외주·매입·경비)", "원"), col("입금 − 지급", "원"), col("본업 현금 증감", "원"), col("달 말 통장 잔액", "원")],
      rows: cashM.map((m) => {
        const k = m.month - i.from, inn = m.cash["고객"], out = -m.cash["업체"];
        return { key: String(m.month), cells: [`${m.month}월`, sales[k] ?? null, cogs.months[k] ?? null, inn, out, inn - out, m.op, m.end],
          flag: flagIf(out > inn) };
      }),
      ...alertIf(gapMonths.length > 0, "노란 줄은 업체 지급이 고객 입금보다 많은 달입니다. 모자란 금액은 회사 통장에서 먼저 냈습니다."),
      how: cf ? howRows(period, ["장부 매출", "매출 계정(계산서 기준)"], ["장부 원가", "원가 계정. 고정비·변동비 줄과 같은 값"],
          ["입금·지급·잔액", "결산·세금 현금흐름표 그대로(통장 전표의 상대 계정으로 나눔, 부가세 포함). 그 표가 끝난 달까지만"],
          ["업체 지급", "외주·매입 대금에 협력업체 경비·미지급금·선급금 지급도 들어가 장부 원가보다 넓음"],
          ["주의", "그 달 업체 지급이 고객 입금보다 많음(원가를 먼저 내고 매출 대금은 늦게 받는 달)"], ["함께 볼 것", "큰 행사 달 두세 달 뒤의 잔액"])
        : [["비운 이유", i.cash ? `결산·세금 현금흐름표가 ${i.cash.year}년 것이라 ${i.year}년 달별 현금이 없음` : "결산·세금 현금흐름표가 없음"]],
    }),
    "sales-days": () => ({
      cols: [col("거래처", null), col("올해 매출", "원"), col("다 받은 건", "건"), col("평균 회수일", "일"), col("가장 오래 걸린 날", "일"), col(`${AR_DAYS}일 넘김 비율`, "%"),
        col("남은 외상매출금", "원"), col("가장 오래된 경과일", "일"), col("최근 3건 평균", "일"), col("최근 더 걸린 날", "일")],
      rows: (sc?.rows ?? []).map((r) => ({ key: r.tradeCode, cells: [r.tradeName, r.sales, r.settledCount, r.avgDays, r.maxDays, r.overRatio, r.openBalance, r.oldestAge, r.recentAvg, r.slowing ? later(r) : null], flag: flagIf(r.slowing) })),
      ...alertIf(slow.length > 0, "노란 줄은 최근 3건을 받는 데 평소 평균보다 더 오래 걸린 거래처입니다."),
      how: sc ? howRows(["자료", "본인 확인표의 회수 성적표와 같은 값"], ["기간", "올해 1월 1일 ~ 기준일(고른 달과 다를 수 있음)"], ["작년 칸", "비움(작년과 비교하지 않는 표)"], ["주의", "최근 느려진 거래처가 있음"], ...sc.how.filter(([k]) => k !== "기간"))
        : [["비운 이유", "본인 확인표의 회수 성적표가 없음"]],
    }),
    labor: () => ({
      cols: [col("달", null), col("인건비", "원"), col("작년 같은 달", "원"), ...y2(col("재작년 같은 달", "원")), col("직원 수", "명"), col("작년 직원 수", "명"), ...y2(col("재작년 직원 수", "명")), col("직원 1인당 급여", "원"), col("매출", "원"), col("매출 대비", "%")],
      rows: labor.months.map((ym, k) => {
        const v = labor.labor[k]!, m = sales[k]!, pp = sp.perHead(ym);
        return { key: ym, cells: [`${+ym.slice(4)}월`, v, labor.prevLabor?.[k] ?? null, ...y2(labor.prev2Labor?.[k] ?? null), sp.heads(ym), labor.prevLabor ? sp.heads(prevYm(ym)) : null, ...y2(sp2?.heads(`${py2}${ym.slice(4)}`) ?? null),
          pp === null ? null : Math.round(pp), m, share(v, m)], flag: null };
      }),
      ...(labor.flag ? { alert: laborAlert() } : {}),
      how: howRows(period, ["인건비", "급여·상여·퇴직급여(계정 801~806·808). 팀별 비용의 인건비와 같고 퇴직연금 DC 부담금도 들어감"],
        ["넣지 않는 것", "4대보험 회사 부담(세금과공과·보험료·복리후생비). 계정별 추이에서 봄"],
        ["직원 수", "그 달 직원 인건비(802~805)를 받은 사원 수. 임원급여 801 제외, 주주 사원은 포함"], ["모름", "급여 줄이 없거나 사원 코드 없는 급여가 있는 달"],
        ["직원 1인당 급여", "그 사원들 급여 합 ÷ 직원 수"], ["매출 대비", "인건비 ÷ 그 달 장부 매출"],
        ["주의", `작년 같은 기간보다 늘었고 매출 대비 비율도 ${pct(OUTPACE_MIN)}p 이상 오름`], ...prevHow(labor.prev !== null)),
    }),
    subsidy: () => ({
      cols: [col("달", null), col("받은 금액", "원"), col("작년 같은 달", "원"), ...y2(col("재작년 같은 달", "원")), col("직원 수", "명")],
      rows: labor.months.map((ym) => ({ key: ym, cells: [`${+ym.slice(4)}월`, subNow.get(ym.slice(4)) ?? 0, subPrev ? subPrev.get(ym.slice(4)) ?? 0 : null, ...y2(subPrev2?.get(ym.slice(4)) ?? 0), sp.heads(ym)], flag: null })),
      notes: [{ kind: "subsidy" }],
      extra: [{ title: "직접 넣은 지원금 조건", cols: [col("지원금", null), col("받기 시작", null), col("유지 기한", null), col("남은 날", "일"), col("조건", null), col("시작 달 직원 수", "명"), col("지금 직원 수", "명")], rows: subNotes,
        ...alertIf(subShort.length > 0, "노란 줄은 유지 기한이 남았는데 직원 수가 받기 시작한 달보다 줄어든 지원금입니다.") }],
      how: howRows(period, ["받은 금액", "장부 정부지원금수익(계정 922, 대변 − 차변)"], ["직원 수", "그 달 직원 인건비(802~805)를 받은 사원 수(「인건비」와 같음)"],
        ["유지 기한·조건", "장부에 없어 직접 넣은 값"], ["남은 날", "오늘부터 유지 기한까지"],
        ["지금 직원 수", `마지막으로 급여를 받은 달(${latestPay ? latestPay.slice(0, 4) + "-" + latestPay.slice(4) : "급여 자료 없음"})의 인원. 모르면 비움`], ["시작 달 직원 수", "작년과 올해 장부에 있는 달만"],
        ["주의", "유지 기한이 남았는데 지금 직원 수가 받기 시작한 달보다 적음"], ["확인할 것", "고용 유지 조건은 지원금마다 다르므로 조건 글을 함께 봄"],
        ...prevHow(subPrev !== null)),
    }),
    dc: () => ({
      cols: [col("달", null), col("직원 급여(802~805)", "원"), col("퇴직급여(806·808)", "원"), col("급여의 12분의 1", "원"), col("작년 같은 달 퇴직급여", "원"), ...y2(col("재작년 같은 달 퇴직급여", "원"))],
      rows: [...pair.tNow.months.map((ym, k) => ({ key: ym, cells: [`${+ym.slice(4)}월`, wage.now[k]!, retire.now[k]!, Math.round(wage.now[k]! / 12), retire.prev ? retire.prev[k]! : null, ...y2(retire.prev2?.[k] ?? null)] as (string | number | null)[], flag: null })),
        { key: "total", cells: ["기간", wage.total, retire.total, Math.round(wage.total / 12), retire.prevTotal, ...y2(retire.prev2Total)], flag: flagIf(dcShort !== null) }],
      ...alertIf(dcShort !== null, "노란 줄은 한 해 합계입니다. 퇴직급여가 급여의 12분의 1보다 적습니다."),
      how: howRows(period, ["금액", "장부 퇴직급여(806·808)와 직원 급여(802~805). 임원급여 801 제외, 비용표 값"], ["볼 것", "부담금을 제때 냈는지(한 해에 한 번). DC형이라 회사 부채는 없음"],
        ["최소 부담금", "한 해 임금 총액의 12분의 1 이상(근로자퇴직급여 보장법)"], ["주의", "1~12월을 보고 그 해가 끝났는데 퇴직급여가 직원 급여의 12분의 1보다 적음"],
        ["어림인 까닭", "급여에 상여·수당이 섞이고 임원 부담금도 퇴직급여에 들어갈 수 있음"], ["정확한 부담금", "퇴직연금 사업자의 납입 내역으로 확인"], ...prevHow(retire.prev !== null)),
    }),
    leave: () => ({
      cols: [col("부서", null), col("남은 연차", "일"), col("기준일", null), col("1일 임금(어림)", "원"), col("미사용 수당(어림)", "원")],
      rows: leaveRows,
      notes: [{ kind: "leave" }],
      how: howRows(["남은 연차", "부서별로 직접 넣은 값(위하고·인트라넷 자료에 없음, 사람 이름은 넣지 않음)"], ["1일 임금(어림)", `${+endYm.slice(4)}월 직원 1인당 급여(802~805, 「인건비」와 같음) ÷ 209시간 × 8시간`],
        ["어림인 까닭", "상여·수당이 섞인 평균이라 실제 통상임금과 다름"], ["쓰임", "연말에 생길 수 있는 비용의 크기만 봄. 연차 사용 촉진을 했으면 수당을 주지 않을 수 있음"],
        dayPay === null && ["비운 이유", "그 달 직원 수를 몰라 1일 임금을 비움"]),
    }),
    gift: () => ({
      cols: [col("계정", null), ...monthCols(pair.tNow.months, "원"), col("기간", "원"), col("작년 같은 기간", "원"), ...y2(col("재작년 같은 기간", "원"))],
      rows: giftBy.map((g) => ({ key: g.code, cells: [g.name, ...g.m.now, g.m.total, g.m.prevTotal, ...y2(g.m.prev2Total)], flag: null })),
      notes: [{ kind: "giftAcct", options: giftOptions }, { kind: "giftStock" }],
      extra: [{ title: "남은 상품권(직접 넣은 것)", cols: [col("확인한 날", null), col("남은 금액", "원"), col("메모", null)],
        rows: i.notes.giftStock.map((n, k) => ({ key: String(k), cells: [toIso(n.asOf), n.amount, n.memo || null], flag: null })) }],
      how: howRows(period, ["금액", "아래에서 고른 계정(비용표 세목)의 장부 금액. 회사마다 달라 직접 고르고, 고르지 않으면 비움"],
        ["남은 상품권", "장부에 없어 직접 넣은 값"], ["맞춰 둘 것", "산 금액(장부), 나눠 준 기록, 남은 것이 맞으면 비용 근거가 됨"], ["세금", "경품은 받는 사람의 기타소득으로 원천징수 대상일 수 있어 세무 대리인과 확인"],
        ...(gift ? prevHow(gift.prev !== null) : [])),
    }),
    "team-gp-head": () => {
      const ms = teamMonths(i.lines, ymd(i.year, i.from, "01"), ymd(i.year, i.to, "31")).map((m) => ({ ym: m.ym, by: new Map(teamCosts(m.tp).map((t) => [t.code, t])) }));
      return {
        cols: [col("팀", null), ...monthCols(ms.map((m) => m.ym), "원"), col("기간", "원"), col("평균 인원", "명"), col("작년 같은 기간", "원"), ...y2(col("재작년 같은 기간", "원"))],
        rows: teamRows.map((t) => ({ key: t.code, cells: [t.name, ...ms.map((m) => perGp(m.by.get(t.code))), perGp(t), t.heads, tpPrev ? perGp(prevTeam.get(t.code)) : null, ...y2(perGp(prevTeam2.get(t.code)))], flag: null })),
        how: howRows(period, ["팀", "매출이 있는 부서(장부 부서 코드)"], ["1인당 매출총이익", "팀 총이익 ÷ 팀 인원"], ["팀 총이익", "매출 − 원가 − 프로젝트 코드 붙은 판관비(대표 월간 팀 표와 같음)"],
          ["팀 인원", "그 달 그 부서 직원 인건비(802~805)를 받은 사원 수. 기간은 달 평균(팀별 비용과 같음)"], ["비운 칸", "사원 코드 없는 급여가 있거나 0명인 팀. 그런 팀이 있으면 목록의 합계도 모름"],
          ...prevHow(!!tpPrev, "작년 분개장 같은 달, 올해 팀과 같은 부서 코드")),
      };
    },
    "vendor-compare": (pick) => {
      const v = vendors.find((x) => x.code === pick);
      return {
        cols: [col("계정", null), col("거래처 수", "곳"), col("올해", "원"), col("가장 큰 거래처", null), col("가장 큰 거래처 몫", "%")],
        rows: vendors.map((x) => ({ key: x.code, cells: [x.name, x.vs.length, x.total, x.vs[0]!.name, share(x.vs[0]!.now, x.total)], flag: null })),
        pickWhy: { hint: "계정을 누르면 거래처별 금액·건수를 봅니다.", title: "거래처별" },
        ...(v ? { why: [{ by: "거래처", cols: [col("거래처", null), col("올해", "원"), col("건수", "건"), col("1건당", "원"), col("몫", "%"), col("작년 같은 기간", "원"), ...y2(col("재작년 같은 기간", "원"))],
          rows: v.vs.map((t) => ({ key: t.key, cells: [t.name, t.now, t.n, t.n ? t.now / t.n : null, share(t.now, v.total), t.prev, ...y2(t.prev2)], flag: null })) }] } : {}),
        how: howRows(period, ["비용", "장부 원가·판관비·영업외비용을 계정(앞 세 자리 묶음)과 거래처 코드로 나눔"], ["넣는 계정", "거래처 코드 있는 곳이 둘 이상인 계정만. 거래처 코드 없는 줄은 제외"],
          ["몫", "그 거래처 ÷ 그 계정의 거래처 합"], ["건수", "서로 다른 전표 수(되돌림 전표도 1건)"], ["1건당", "올해 ÷ 건수"],
          ["쓰임", "같은 일을 묶어 단가를 맞출 곳을 찾음. 일의 내용은 장부에 없어 계정으로만 묶음"], ...prevHow(save.prev !== null)),
      };
    },
    "ledger-speed": () => ({
      cols: [col("달", null), col("계산서 입력 소요일", "일"), col("카드 입력 소요일", "일"), col("카드 전표", "건"), col("그 달 안에 넣은 카드", "건"), col("고친 전표", "건"), col("지운 전표", "건")],
      rows: i.ledger ? months.map((m) => { const c = cards.get(ym(i.year, m)), es = edits(m);
        return { key: String(m), cells: [`${m}월`, lagOf(i.year, m, "전자세금계산서"), lagOf(i.year, m, "카드"), c?.n ?? 0, c?.inMonth ?? 0, es.reduce((n, e) => n + e.changed.length, 0), es.reduce((n, e) => n + e.removed.length, 0)], flag: null }; }) : [],
      how: i.ledger ? howRows(period, ["달", "전표일자 기준"], ["입력 소요일", "전표일자에서 입력일까지 날수의 중앙값(계산서·카드만)"], ["세는 달", "장부 받은 날까지 다음 달 말일이 지난 달만(업무 보고 「월별 관리 지표」와 같음)"],
        ["카드 전표", "그 달 쓴 카드 전표 수와 그중 같은 달 안에 입력한 수(업무 보고 「장부 전표 처리」와 같음)"], ["고친·지운 전표", "분개장을 받을 때 앞 자료와 비교해 업무일지에 남긴 수. 받은 날 달 기준, 기록을 시작한 뒤부터"],
        ["목록 숫자", "계산서 입력 소요일이 있는 마지막 달"], ["작년 칸", "작년 같은 달"], lines2 && ["재작년 칸", "재작년 같은 달"])
        : [["비운 이유", "업무 보고용 장부 전표 목록이 없음"]],
    }),
    "pay-late": (pick) => {
      const x = reqMonths.find((r) => String(r.m) === pick);
      return {
        cols: [col("등록한 달", null), col("행사일 아는 요청", "건"), col("행사 뒤 등록", "건"), col("몫", "%"), col("행사 뒤 가장 늦은 날수", "일")],
        rows: reqMonths.map((r) => ({ key: String(r.m), cells: [`${r.m}월`, r.all.length, r.late.length, r.late.length / r.all.length, r.late.length ? Math.max(...r.late.map((q) => q.days)) : null], flag: null })),
        pickWhy: { hint: "달을 누르면 그 달 행사 뒤에 등록한 요청을 봅니다.", title: "행사 뒤 등록한 요청" },
        ...(x ? { why: [{ by: "요청", cols: [col("요청", null), col("프로젝트", null), col("행사 끝난 날", null), col("등록일", null), col("행사 뒤 날수", "일"), col("금액", "원")],
          rows: [...x.late].sort((a, b) => b.days - a.days).map((q) => ({ key: q.id, cells: [payLabel(undefined, q.id), q.code, toIso(q.event), toIso(q.reg), q.days, q.amount], flag: null })) }] } : {}),
        how: i.requests ? howRows(["기간", `${i.year}년 ${span}에 등록한 인트라넷 지급 요청서`], ["세는 요청", "프로젝트 코드로 행사일을 아는 것만. 기간 행사는 끝나는 날 기준, 대표 반려 요청도 포함"], ["빠지는 요청", "예전 인트라넷 프로젝트의 요청(행사일을 모름)"],
          ["행사 뒤 등록", "행사 끝난 날의 다음 날부터 등록한 것. 끝난 날 당일은 제외"], ["몫", "행사 뒤 등록 ÷ 행사일 아는 요청"], ["주의", "늦은 날수의 기준을 정하지 않아 표시하지 않음. 가장 늦은 날수와 요청 목록으로 봄"],
          ["작년 칸", "비움", "요청 목록이 작년 그 달들을 다 포함하는지 알 수 없음"])
          : [["비운 이유", "고른 해의 대표 보고 자료(인트라넷 지급 요청·프로젝트 목록)가 없음"]],
      };
    },
    interest: () => ({
      cols: [col("달", null), col("이자비용", "원"), col("이자수익", "원"), col("순이자", "원"), col("작년 같은 달 순이자", "원"), ...y2(col("재작년 같은 달 순이자", "원")), col("달 말 통장 잔액", "원"), col("최소 보유현금 넘는 잔액", "원")],
      rows: months.map((m) => { const mm = String(m).padStart(2, "0"), c = cashM.find((x) => x.month === m);
        return { key: String(m), cells: [`${m}월`, intNow.exp.get(mm) ?? 0, intNow.inc.get(mm) ?? 0, netInt(intNow, mm), intPrev ? netInt(intPrev, mm) : null, ...y2(intPrev2 && netInt(intPrev2, mm)),
          c ? c.end : null, c && c.end !== null && i.minCash !== null ? Math.max(0, c.end - i.minCash) : null], flag: null }; }),
      extra: [{ title: "차입금(차입처별)", cols: [col("차입처", null), col("장부 잔액", "원"), col("올해 이자", "원"), col("만기", null)],
        rows: (i.loans ?? []).map((l) => ({ key: l.key ?? l.name, cells: [l.name, l.balance, l.interest ?? null, l.due ? toIso(l.due) : null], flag: null })) }],
      how: howRows(period, ["이자", "이자비용(931)·이자수익(901) 장부 손익. 전표 날짜 달, 결산·세금 손익과 같은 합"], ["순이자", "이자비용 − 이자수익"],
        ["달 말 통장 잔액", cf ? "결산·세금 현금흐름표. 정기예금·적금은 들어가지 않음. 초기이월 자료가 없으면 비움" : "비움. 그 해의 결산·세금 현금흐름표가 없음"],
        ["최소 보유현금 넘는 잔액", i.minCash !== null ? "달 말 잔액 − 설정의 최소 보유현금(0 아래는 0)" : "비움. 최소 보유현금을 정하지 않음"],
        ["차입금 표", "대표 보고 차입금과 같은 값(장부 잔액, 올해 1월 1일 ~ 기준일 이자). 고른 달과 상관없음"], ["이자 합이 다른 까닭", "차입금 표는 잔액 남은 차입만 있고, 거래처코드 없는 이자가 빠짐"],
        ["쓰임", "남는 현금으로 이자가 높은 차입을 먼저 갚을지 봄"], ["주의", "갚을 금액·순서 기준을 정하지 않아 표시하지 않음"], ...prevHow(!!intPrev)),
    }),
    "card-repeat": (pick) => {
      const x = repeat.find((r) => r.shop === pick);
      return {
        cols: [col("가맹점", null), col("최근 계정", null), col("쓴 달", "달"), col("건수", "건"), col("기간 합", "원"), col("한 달 평균", "원")],
        rows: repeat.map((r) => ({ key: r.shop, cells: [r.name, r.acct, r.used, r.n, r.sum, r.sum / nMonths], flag: null })),
        pickWhy: { hint: "가맹점을 누르면 달별 결제를 봅니다.", title: "달별 결제" },
        ...(x ? { why: [{ by: "달", cols: [col("달", null), col("건수", "건"), col("금액", "원")],
          rows: months.map((m) => { const us = shopMonth(x.us, m); return { key: String(m), cells: [`${m}월`, us.length, us.reduce((a, u) => a + u.amount, 0)], flag: null }; }) }] } : {}),
        how: i.cards ? howRows(period, ["카드 목록", "위하고 카드사 매입(확정 가능·전표 확정·중복 전표·미추천). 예상 카드 대금과 같은 줄"], ["묶는 기준", "가맹점 거래처코드. 코드 없는 줄은 제외"],
          ["넣는 가맹점", "고른 달마다 결제 합이 0보다 큰 곳만. 취소로 0인 달은 안 쓴 달"], ["쓰임", "구독·정기 결제처럼 해지·묶음 계약을 살필 곳을 찾음"], ["최근 계정", "가장 늦게 쓴 줄의 차변 계정"], ["한 달 평균", "기간 합 ÷ 고른 달 수"],
          ["작년 칸", "비움", "카드 목록은 올해 것만 받음"], ["주의", "기준을 정하지 않아 표시하지 않음"])
          : [["비운 이유", "위하고 카드 목록이 없음"]],
      };
    },
    "work-kind": () => ({
      cols: [col("달", null), col("정기 업무", "건"), col("요청·이슈 대응", "건"), col("개선", "건"), col("계", "건"), col("요청·이슈 몫", "%"), col("재작업", "건"), col("할 일 처리 소요일(중앙값)", null)],
      rows: (km ?? []).map((m) => ({ key: m.month, cells: [`${+m.month.slice(5)}월`, m.kinds.정기, m.kinds.이슈, m.kinds.개선, m.total, m.total ? m.kinds.이슈 / m.total : null, m.redo, m.lead ? `${leadText(m.lead.median)}(${cnt(m.lead.n)}건)` : null], flag: null })),
      how: km ? howRows(period, ["업무 구분", "일지에 적은 요청·이슈나 개선. 적지 않았으면 정기 업무(업무일지 목록 표시와 같음)"], ["세지 않는 것", "지운 일지"], ["몫", "요청·이슈 대응 ÷ 계"],
        ["쓰임", "요청·이슈가 늘어 일이 밀려 드는지, 개선이 쌓이는지 봄"], ["재작업", "다시 작업한 일지 수"], ["할 일 처리 소요일", "그 달 끝낸 할 일의 등록에서 완료까지 중앙값(업무 보고 「월별 관리 지표」와 같음)"],
        issueShare(kmPrev) === null ? ["작년 칸", "비움", "작년 첫 달부터 쓴 일지가 없음"] : ["작년 칸", "작년 같은 달 일지"], issueShare(kmPrev) !== null && issueShare(kmPrev2) !== null && ["재작년 칸", "재작년 같은 달 일지"])
        : [["비운 이유", "업무일지를 아직 읽지 못함"]],
    }),
    "proj-costrate": () => {
      const line = (key: string, label: string, x: TeamCostRate) => ({ key, cells: [label, x.plan.n, x.plan.quote, x.plan.exec, x.plan.rate, x.ledger.n, x.ledger.revenue, x.ledger.cost, x.ledger.rate], flag: null });
      return {
        cols: [col("팀", null), col("견적 건수", "건"), col("사전견적 합", "원"), col("실행가 합", "원"), col("실행가율", "%"), col("장부 건수", "건"), col("장부 매출 합", "원"), col("장부 원가 합", "원"), col("장부 원가율", "%")],
        rows: costRate ? [...costRate.teams.map((t) => line(t.teamId, teamLabel(t.teamId), t)), ...(costRate.teams.length ? [line("total", "전체", costRate.total)] : [])] : [],
        how: costRate ? howRows(ended, ["실행가율", "인트라넷 실행가 합 ÷ 사전견적 합(둘 다 있는 프로젝트)"], ["장부 원가율", "장부 원가 합 ÷ 장부 매출 합(재작년·작년 몫 포함, 장부 매출 있는 프로젝트)"],
          ["빠진 프로젝트", `장부 원가가 0원 이하인 ${cnt(costRate.noCost)}건은 제외`], ["팀", "프로젝트의 장부 부서"], ["쓰임", "견적을 얼마나 잘 맞추는지 봄. 두 비율을 각각 계산하고 프로젝트끼리 잇지 않음"])
          : [["비운 이유", "프로젝트 목록이 없음"]],
      };
    },
    "proj-size": () => {
      const bs = sizes?.bands ?? [], name = (k: number) => (k === 0 && bs.length > 1 ? "1(작은 쪽)" : k === bs.length - 1 && bs.length > 1 ? `${k + 1}(큰 쪽)` : String(k + 1));
      const line = (key: string, label: string, b: NonNullable<typeof sizes>["bands"][number], on: boolean) => ({ key, cells: [label, b.min, b.max, b.n, b.revenue, b.profit, b.rate, b.loss], flag: flagIf(on) });
      return {
        cols: [col("묶음", null), col("가장 작은 매출", "원"), col("가장 큰 매출", "원"), col("건수", "건"), col("매출 합", "원"), col("이익 합", "원"), col("수익률", "%"), col("적자 건수", "건")],
        rows: [...bs.map((b, k) => line(String(k + 1), name(k), b, k === 0 && !!small)), ...(sizes?.total ? [line("total", "전체", sizes.total, false)] : [])],
        ...alertIf(!!small, `노란 줄은 매출이 가장 작은 묶음입니다. 전체 수익률보다 ${lower} 낮습니다.`),
        how: sizes ? howRows(ended, ["묶음", `장부 매출(재작년·작년 몫 포함)이 있는 ${cnt(sizes.total?.n ?? 0)}건을 매출 작은 순으로 건수가 같게 넷으로 나눔`], ["나누는 금액", "정하지 않음. 넷보다 적으면 건수만큼"],
          ["빠진 프로젝트", `장부 원가가 0원 이하인 ${cnt(sizes.noCost)}건(수익률 순위와 같음)`], ["이익", "장부 매출 − 장부 원가(프로젝트 화면 수익률과 같은 값)"], ["수익률", "이익 합 ÷ 매출 합"],
          ["주의", "가장 작은 묶음의 수익률이 전체보다 낮음"], ["쓰임", "작은 행사가 일손은 들고 남는 것이 적은지 봄"])
          : [["비운 이유", "프로젝트 목록이 없음"]],
      };
    },
    "cost-save": (pick) => ({
      cols: [col("계정", null), col("올해", "원"), col("작년 같은 기간", "원"), ...y2(col("재작년 같은 기간", "원")), col("늘어난 금액", "원"), col("늘어난 비율", "%"), col("매출 대비(올해)", "%"), col("매출 대비(작년)", "%"), ...y2(col("매출 대비(재작년)", "%"))],
      rows: save.rows.map((r) => ({ key: r.code, cells: [r.name, r.now, r.prev, ...y2(r.prev2), r.diff, r.rate, r.shareNow, r.sharePrev, ...y2(r.sharePrev2)], flag: r.flag })),
      ...(saveFlags.length ? { alert: saveAlert() } : {}),
      pickWhy: { hint: "줄을 누르면 거래처·팀·프로젝트별로 왜 늘었는지 봅니다.", title: "왜 늘었나" },
      ...(pick && save.rows.some((r) => r.code === pick) ? { why: WHY.map((w) => ({
        by: w.label, cols: [col(w.label, null), col("올해", "원"), col("작년 같은 기간", "원"), ...y2(col("재작년 같은 기간", "원")), col("늘어난 금액", "원")],
        rows: costWhy(i.lines, i.prevLines, { ...p, code: pick }, w.by, lines2).map((x) => ({ key: x.key, cells: [x.name, x.now, x.prev, ...y2(x.prev2), x.diff], flag: null })),
      })) } : {}),
      how: howRows(period, ["비용", "장부 원가·판관비·영업외비용(차변 − 대변, 앞 세 자리 계정 묶음)"], ["매출 대비", "비용 ÷ 그 기간 장부 매출"],
        ["주의", `늘었고 매출 대비 비율도 ${pct(OUTPACE_MIN)}p(매출 1억 원에 20만 원) 이상 오른 계정`], ["주의에서 빼는 것", "매출이 는 만큼 는 것, 작은 금액, 넣는 계정만 바꾼 것(이름이 같은 원가·판관비 계정은 합쳐서 봄)"],
        ["더 쓴 금액", "올해 − 작년 × (올해 매출 ÷ 작년 매출)"], ...prevHow(save.prev !== null)),
    }),
    "cost-trend": () => ({
      cols: [col("계정", null), ...monthCols(trend.months, "원"), col("올해", "원"), col("작년 같은 기간", "원"), ...y2(col("재작년 같은 기간", "원")), col("작년 한 해", "원"), ...y2(col("재작년 한 해", "원")), col("연말 예상", "원")],
      rows: [
        ...trend.rows.map((r) => ({ key: r.code, cells: [r.name, ...r.months, r.now, r.prev, ...y2(r.prev2), r.prevYear, ...y2(r.prevYear2), r.yearEnd], flag: null })),
        ...(trend.cogsRest !== null ? [{ key: "cogs-rest", cells: ["원가 남은 달 예상(프로젝트별, 남은 달만)", ...trend.months.map(() => null), null, null, null, ...y2(null, null), trend.cogsRest], flag: null }] : []),
      ],
      how: howRows(period, ["비용", "원가·판관비·영업외비용(비용표와 같은 묶음)"],
        ...(trend.basis ? [["연말 예상", `${toIso(trend.basis)}까지 장부 + 결산·세금의 남은 판관비. 「올해」 칸과 끝 날이 다를 수 있음`], ["남은 판관비", "직전 달 − 이미 넣은 것. 아직 덜 들어온 계정 비율로 나눔(감가상각비 제외)"],
          ["원가 예상", "프로젝트별 남은 달 예상을 한 줄로"], ["비운 계정", "영업외비용·감가상각비(결산 연말 어림에 계정별 금액이 없음)"]] as const : [["연말 예상", "비움", "결산·세금의 남은 달 예상이 없음"]] as const),
        ...prevHow(pair.prev !== null, "작년 분개장 같은 달. 작년 한 해 칸은 1년 전체")),
    }),
    "cost-team": () => ({
      cols: [col("팀", null), col("매출", "원"), col("인건비", "원"), col("행사 원가", "원"), col("팀 경비", "원"), col("합계", "원"), col("매출 대비", "%"), col("평균 인원", "명"), col("1인당", "원"), col("팀 총이익", "원")],
      rows: team.map((t) => ({ key: t.code, cells: [t.name, t.revenue, t.labor, t.event, t.expense, t.total, t.share, t.heads, t.perHead, t.gp], flag: null })),
      how: howRows(period, ["나누는 기준", "장부 부서 코드"], ["인건비", "급여·상여·퇴직급여(계정 801~806·808)"], ["행사 원가", "원가 + 프로젝트 코드 붙은 판관비"], ["팀 경비", "그 밖의 판관비(영업외비용 제외)"],
        ["팀 총이익", "매출 − 원가 − 프로젝트 코드 붙은 판관비(대표 월간 팀 표와 같음)"], ["평균 인원", "달마다 직원 인건비(802~805) 받은 사원 수의 평균. 사원 코드 없는 급여가 있으면 모름"], ["매출 대비", "매출이 없는 부서는 비움"]),
    }),
    "cost-trade": () => ({
      cols: [col("거래처", null), col("올해", "원"), col("작년 같은 기간", "원"), ...y2(col("재작년 같은 기간", "원")), col("늘어난 금액", "원"), col("쓴 달", "달"), col("달 평균", "원")],
      rows: trades.map((t) => ({ key: t.key, cells: [isPay(t) ? { t: t.name, sub: "급여" } : t.name, t.now, t.prev, ...y2(t.prev2), t.diff, t.used, t.used ? Math.round(t.now / t.used) : null], flag: null })),
      how: howRows(period, ["비용", "장부 원가·판관비·영업외비용을 거래처 코드로 나눔(코드 앞 0 무시)"], ["거래처 코드 없는 줄", "「거래처 코드 없음」 한 줄로 모으고 「곳」 수에서 제외"], ["급여", "급여만 나간 줄은 거래처가 아니라 「곳」 수와 순위에서 제외"], ["넣는 거래처", `작년${lines2 ? "이나 재작년" : ""}에만 비용이 있던 곳도 표시`],
        ["쓴 달", "그 거래처 비용이 0보다 큰 달 수"], ["달 평균", "올해 ÷ 쓴 달"], ...prevHow(save.prev !== null)),
    }),
    "cost-monthly": () => ({
      cols: [col("거래처", null), ...monthCols(trend.months, "원"), col("올해", "원"), col("달 평균", "원"), col("작년 같은 기간", "원"), ...y2(col("재작년 같은 기간", "원"))],
      rows: monthly.map((t) => ({ key: t.key, cells: [t.name, ...t.months, t.now, Math.round(t.now / nMonths), t.prev, ...y2(t.prev2)], flag: null })),
      how: howRows(period, ["넣는 거래처", "모든 달에 비용(원가·판관비·영업외비용)이 0보다 큰 곳. 거래처 코드 없는 줄과 급여는 제외"], ["쓰임", "임차·리스·정기 구독·용역 계약처럼 해지·재협상을 살필 곳을 찾음"], ["순서", "금액 큰 순(금액 기준 없음)"],
        ...prevHow(save.prev !== null)),
    }),
    "cost-fixed": () => ({
      cols: [col("구분", null), ...monthCols(trend.months, "원"), col("올해", "원"), col("작년 같은 기간", "원"), ...y2(col("재작년 같은 기간", "원")), col("매출 대비(올해)", "%")],
      rows: fv.map((r) => ({ key: r.kind, cells: [r.kind, ...r.months, r.now, r.prev, ...y2(r.prev2), r.share], flag: null })),
      how: howRows(period, ["고정비", "판관비 전부(급여·임차료·보험료 등). 프로젝트 코드 붙은 판관비도 포함, 손익분기와 같은 규칙"], ["변동비", "원가(행사 원가)"], ["영업외비용", "이자 등은 따로"], ["금액", "비용표 계정 값을 구분별로 모은 것"], ["매출 대비", "그 기간 장부 매출에 대한 비율"],
        ...prevHow(save.prev !== null)),
    }),
    "cost-breakeven": () => ({
      cols: [col("한 달 고정비", "원"), col(be && be.rateYear !== i.year ? `매출총이익률(${be.rateYear}년)` : "매출총이익률", "%"), col("손익분기 매출", "원"), col("올해 달 평균 매출", "원"), col("차이", "원")],
      rows: be ? [{ key: "breakeven", cells: [be.sgaAvg === null ? null : Math.round(be.sgaAvg), be.grossMargin, be.amount, be.avgRevenue === null ? null : Math.round(be.avgRevenue), be.gap], flag: null }] : [],
      how: be ? howRows(be.reason ? ["비운 이유", be.reason] : null, ...be.how) : [["비운 이유", "본인 확인표의 손익분기 계산이 없음"]],
    }),
  };
  const caution = pair.prev && prevFrom > i.from ? `회사를 ${py}년 ${prevFrom}월에 세워 작년 금액은 ${prevFrom}월부터입니다.`
    : lines2 && prev2From > i.from ? `회사를 ${py2}년 ${prev2From}월에 세워 재작년 금액은 ${prev2From}월부터입니다.` : null;
  const hasPrevCol = (d: WatchDetail) => [d, ...(d.why ?? []), ...(d.extra ?? [])].some((t) => t.cols.some((c) => c.label.startsWith("작년")));
  return { rows, detail: (key, pick) => { const d = details[key]?.(pick); return d ? (caution && hasPrevCol(d) ? { ...d, caution } : d) : null; } };
}
