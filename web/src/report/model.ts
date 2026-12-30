// 보고 화면 다섯 개(본인·대표 주간/월간/연간·팀장 월간)가 받는 자료 한 덩어리.
// 지금은 web/src/mock/sample.ts 의 가짜 숫자로 채우고, 나중에 계산(web/src/calc) 결과로 바꿔 끼운다.
// 모양은 "보고서가 답하는 질문" 그대로: 금액은 모두 원(정수), 날짜는 "YYYY-MM-DD", 달은 "YYYY-MM".
// 합계·잔액 흐름·수익률처럼 다른 값에서 나오는 숫자는 넣지 않는다(report/derive.ts 가 계산).
import type { Judgement, Verdict } from "../calc/judge";
import type { StatementRow } from "../calc/statement";
import type { Evidence } from "../calc/checks";
import type { Hold, HoldOf } from "../calc/freshness";
import { profitPct } from "../calc/profit";
import type { SoonCash } from "../closing/cashread";
import { teamGp } from "../calc/teamprofit";

import type { Billed, Clue } from "../calc/gapclues";
import type { NotDue } from "../calc/unbilled";
import type { PlanChange } from "./changes";
import type { How } from "../calc/how";
export type Won = number;

/** 아직 자료가 다 안 들어온 기간이면 false. 화면에 "아직 다 안 입금"이 붙는다. */
export interface Completeness { complete: boolean }

/** 1. 이번 금요일 출금 한 건(자금계획). request: 인트라넷 지급요청서와 대조해 찾은 요청(없으면 null).
 *  checked: 본인 화면에서 내보낼지(기본 true). */
export interface Payout {
  id: string; client: string; amount: Won; request: PaymentRequest | null; checked: boolean;
  /** 금요일 출금 체크 열쇠(payouts/keys.ts). 본인 확인표·대표 보고·지급(대량이체)이 같은 체크를 쓴다(payouts/checks.ts). */
  pick?: string;
  legacyPick?: string;
  /** 당일 이미 지급해 표에서 빠진 건까지 포함한 같은 전표의 체크 열쇠. */
  legacyKeys?: string[];
  /** 대표 보고에서 고칠 때 쓰는 열쇠(자금계획 비고의 원 전표 "plan:거래처코드-YYYYMMDDNN"). 없으면 고칠 수 없음. */
  key?: string | null;
  /** 같은 줄을 가리키는 다른 열쇠(fromCalc planEditKeys alt). key 로 고친 값이 없을 때만 찾는다. */
  keyAlt?: string | null;
  /** 대표 보고에서 고친 프로젝트·내용(없으면 지급요청서 것). */
  project?: { code: string; name: string } | null; what?: string;
  /** 위하고 자금항목 코드·이름(자금계획 줄). 대표 주간 표에서 요청서 없는 같은 항목을 한 줄로 묶는 데 쓴다. */
  item?: string; itemName?: string;
  /** 자금 화면에서 직접 넣은 예정 출금(calc/manualout fridayManualOut). 자금계획·대량이체에는 없는 줄. */
  manual?: boolean;
  /** 보고서에서 「이번 보고에서 빼기」로 고친 건(edits.ts). 체크로는 다시 넣을 수 없다. */
  dropped?: boolean;
}

/** 2. 앞으로 4주. 금요일 출금(payouts)은 flows 에 넣지 않고 payDate 에 따로 더한다. */
export interface FourWeeks {
  opening: Won;                                   // 오늘 아침 잔액(계좌 합)
  /** 통장 잔액을 모른다(시산표 없음): opening 0 은 자리만 채운 값이다. 잔액으로 보이거나 판단에 쓰지 않는다. */
  noBalance?: true;
  /** 어림 예상까지 넣었을 때의 시작 잔액(다음 지급 주에서만 opening 과 다르다). */
  openingExp?: Won;
  /** 아직 오지 않은 다음 지급 주를 미리 센 것(nextWeek.ts): opening 이 어떻게 나왔는지. today = 장부 잔액, in·out = 이번 지급일(payDate)이 든 주 끝(until)까지의 입금·출금 예정, lines = 그 건별 줄, from·plan = 이번 주에 남은 첫날과 자금계획 줄(지난 보고와 바뀐 일정을 견줄 때). */
  ahead?: { from: string; plan: PlanFlow[]; payDate: string; until: string; today: Won; in: Won; out: Won; lines: { date: string; label: string; sign: "+" | "−"; amount: Won }[] };
  payDate: string;                                // 이번 금요일
  weeks: { from: string; to: string }[];          // 4개
  flows: { date: string; in: Won; out: Won }[];   // 확정: 날마다 들어올·나갈(자금계획, 금요일 출금 빼고)
  expected: ExpectedItem[];                        // 예상: 잔액에 넣지 않고 "예상까지 반영하면"으로 따로 보인다
  /** 4주 안 자금계획 줄 하나하나(금요일 출금 포함). 인쇄 때 남겨 다음 주에 "바뀐 일정"을 찾는다. */
  plan?: PlanFlow[];
  /** 지금 장부로 센 날마다 끝 잔액(최근 60일, 날짜 YYYY-MM-DD). 예상 정확도는 장부가 다 들어온 날만 이것으로 채점한다(사용자 2026-12-04). */
  cashAt?: Record<string, Won>;
  /** 기준일까지 최근 두 달 장부로 실제 들고 난 것. 지난주 보고보다 바뀐 일정에서 일찍 들고 난 몫을 가린다. */
  settled?: SettledFlow[];
}

/** 자금계획 한 줄. key = 거래처코드(없으면 item:자금항목 코드) — 받을 때마다 바뀌는 줄 번호 대신 쓰는 묶음 열쇠. ref = 원전표 열쇠(2026-12-27 부터 남김, 원전표를 모르는 줄과 옛 기록엔 없음): 있으면 지난 보고의 줄과 이것으로 잇는다. */
export interface PlanFlow { ref?: string; key: string; date: string; kind: "들어옴" | "나감"; label: string; amount: Won }
/** 장부로 실제 들고 난 것 한 건(통장 줄 하나, 통장 간 이체·정기예금 뺌). key 는 PlanFlow 와 같은 꼴(t:거래처코드, 없으면 a:계정). */
export interface SettledFlow { key: string; label?: string; date: string; kind: "들어옴" | "나감"; amount: Won }

/** 예상 금액 한 건(프로젝트 지급 예상·예상 입금 등, 자금계획에 아직 없는 것). */
/** cat: 추정 종류(대표 보고 붙임의 묶음). how: 이 금액·날짜를 어떻게 냈는지(계산식·쓴 자료·기간·숫자). */
export interface ExpectedItem { id: string; date: string; kind: "들어옴" | "나감"; label: string; amount: Won; cat?: string; basis?: "soFar" | "rough"; how?: How; /** 이 예상이 나온 프로젝트(남은 예산, calc/cashflow CashEvent.project) */ project?: { code: string; name: string } }

/** 6개월 전망 잔액에 넣은 입출금 한 건(자금계획 줄·대출 만기·세금). key = 거래처코드(t:) · 자금항목(item:) · 대출·세금 id. */
export interface ForecastLine { date: string; kind: "들어옴" | "나감"; source: "자금계획" | "대출 상환" | "세금" | "그 밖"; key: string; label: string; amount: Won }

/** 3. 늦어진 미수금. notExpected: 그 거래처가 받아 온 것보다 더 밀려 예상 입금에는 넣지 않은 미수. */
export interface Receivable {
  id: string; client: string; amount: Won; dueDate: string; daysLate: number; notExpected?: boolean;
  /** 대표 보고에서 고칠 때 쓰는 열쇠(자금계획 원 전표 또는 거래처코드+매출 전표 줄). 없으면 고칠 수 없음. */
  key?: string | null;
  /** 같은 줄을 가리키는 다른 열쇠(fromCalc planEditKeys alt). */
  keyAlt?: string | null;
}

/** 입금 한 건의 계산서(매출 전표)에서 읽은 것. 전표 하나로 이어지지 않으면 비운다. key = 거래처(PlanFlow.key 와 같은 꼴). */
export interface InvoiceInfo { /** 자금계획에 없는 장부 미수: 날짜는 평균 회수일로 본 날 */ guess?: true; /** 자금계획 줄의 원전표 열쇠 */ ref?: string; invoice: string | null; net: Won | null; vat: Won | null; projects: { code: string; name: string }[]; key: string }
/** 앞으로 들어올 자금계획 입금 한 줄(오늘 것부터). in4w = 주간 보고의 4주 안. */
export interface Incoming { id: string; key: string; client: string; due: string; amount: Won; in4w: boolean }

/** 행사가 지났는데 장부 매출이 견적보다 적은 프로젝트 한 줄. */
export interface InvoiceRow { id: string; /** 프로젝트 코드(인트라넷 행사명 [코드]). client 글에서 다시 뽑지 않는다. */ code: string; date: string; client: string;
  /** 인트라넷 견적금액(없으면 사전견적) − 장부 매출. 견적이 없으면 null(금액 모름, 0원으로 보이지 않게). */ amount: Won | null;
  /** 미발행이 아니라는 반대 근거(calc/gapclues.ts billedElsewhere). all = 모자란 금액이 모두 설명됨. */ billed?: Billed;
  /** 답할 때 함께 적을 금액(calc/unbilled.ts invoiceSig). */ sig?: string;
  /** 「더 끊을 것」이라고 답해 기다리는 중: 보고서에는 세고, 묻지는 않는다. */ more?: true;
  /** 「더 끊을 것」이라고 답했는데 오래 안 끊겨 다시 묻는 까닭. */ again?: string }
/** 4. 이번 달 매출과 계산서 날 것. */
export interface MonthSales extends Completeness {
  month: string; sales: Won;
  /** 계산서 미발행(calc/unbilled.ts 판정). 첫 화면·대표 보고·경영관리 보고가 모두 이 목록의 건수·합계를 쓴다. */
  invoicesDue: InvoiceRow[];
  /** 매출이 모자라지만 미발행으로 세지 않은 것과 그 까닭. 본인 확인표에만 보인다. */
  invoicesOther?: (InvoiceRow & { why: NotDue })[];
}

/** 5. 지난달 들고 남(큰 항목). */
export interface FlowItem { id: string; label: string; amount: Won }
/** deposit: 정기예금·적금에 넣은 돈(뺀 돈은 −). 들어온·나간 돈에 넣지 않는다. 달초 잔액 = 달말 − 들어온 + 나간 + deposit. */
/** start·end: 월초·월말 잔액(분개장 현금·예금, 정기예금 빼고). end = 올해 달마다 자금(yearMonths)의 그 달, start = end − 입금 + 출금 + 정기예금 예치. 화면은 다시 빼지 않고 이 값을 읽는다. */
export interface MonthInOut extends Completeness { month: string; inItems: FlowItem[]; outItems: FlowItem[]; inTotal: Won; outTotal: Won; deposit?: Won; start: Won; end: Won }

/** 6·연간: 한 달 자금 흐름. events: 대출 상환·세금 낼 날. */
export interface CashEvent { date: string; kind: "대출 상환" | "세금"; label: string; amount: Won }
/** in·out·end 는 확정(자금계획·실제 + 확실한 예상). expIn·expOut 은 그 달 어림 예상(프로젝트 남은 예산·미수 입금, 잔액에 안 넣음). */
/** noPlan: 그 달 자금계획 줄이 하나도 없음(잔액은 앞 달 그대로라 '계획 없음'으로 보인다). */
/** 하루 끝 잔액. bal = 확정, balExp = 추정 입출금까지. */
export interface CashDay { date: string; bal: Won; balExp: Won }
export interface MonthFlow extends Completeness { month: string; in: Won; out: Won; end: Won; expIn: Won; expOut: Won; events: CashEvent[]; deposit?: Won; noPlan?: boolean; /** 지급 계획만 있고 입금 계획·예상이 없는 달(입금 칸에 0 대신 「계획 없음」). */ noIn?: true;
  /** 그 달 말 정기예금·적금 잔액(장부). 달말 잔액(end)에는 없고, 「정기예금 포함」으로 따로 보인다. 지난 달에만. */
  depositEnd?: Won }

/** 7. 팀별 실적 대 목표. 팀 = 분개장 부서 코드. 목표(targetYear)는 본인이 넣은 한 해 매출 목표 그대로(1/12로 나누지 않음).
 *  profit: 그 부서의 매출 − 원가 − 판관비(급여 포함, 장부 감가상각 그대로). 모르면 null. */
export interface Team { id: string; name: string; targetYear: Won; actualYtd: Won; actualMonth: Won; profitYtd?: Won | null; profitMonth?: Won | null; /** 목표 수익률(팀 총이익률, %). 본인이 넣는 값, 없으면 null. */ targetRate?: number | null }

/** 부서별 손익(본인 화면). team: 매출이 있는 부서(팀). */
/** sgaProject: 판관비 가운데 프로젝트 코드가 붙은 줄(월간 보고 팀 비용 = 원가 + 이것). 없으면 0으로 본다. */
export interface DeptPL { id: string; name: string; team: boolean; month: DeptPLPeriod; ytd: DeptPLPeriod }
/** nonOpIn·nonOpOut: 그 부서로 잡힌 영업외 수익·비용(이자·지원금 등). 이익에는 넣지 않고 따로 보인다(경영관리 성과). */
/** salary: sga 가운데 프로젝트 코드 없는 직원급여(802). projectSalary: 프로젝트 코드 붙은 직원급여(팀이면 sgaProject 쪽, 아니면 급여 — calc/teamprofit teamSplit). heads: 평균 인원(달마다 급여 전표 사원 코드 수의 평균, 모르면 null). 둘 다 없으면 월간 팀 표에 급여·인원 칸을 안 보인다. */
export interface DeptPLPeriod { revenue: Won; cost: Won; sga: Won; sgaProject?: Won; nonOpIn?: Won; nonOpOut?: Won; salary?: Won; projectSalary?: Won; heads?: number | null }
/** 팀 총이익률(%). 매출 0·비용 0이면 null(calc/profit 이익률 판정 하나). */
export const teamGrossRate = (x: { revenue: Won; cost: Won; sgaProject?: Won }) => profitPct(x.revenue, teamGp(x));

/** 8. 이익. cost = 원가 + 판관비 전부(감가상각비 포함, 시산표와 같음). depreciation 은 그중 감가상각비 몫(보이기만, 다시 빼지 않음). */
/** 숫자는 모두 원장(분개장) 값 그대로. provisional: 비용 전표가 아직 들어오는 중(그 달과 다음 달 말까지) — 숫자를 고치지 않고 '잠정'만 붙인다. */
export interface ProfitPeriod extends Completeness { label: string; revenue: Won; cost: Won; depreciation: Won; provisional?: boolean; /** 영업외수익·영업외비용(장부 값). 이익(영업이익) + 수익 − 비용 = 세전 이익. */ nonOpIncome?: Won; nonOpExpense?: Won; /** 비용(cost) 가운데 판관비. 매출총이익 = 이익 + 판관비(현황 확인표). */ sga?: Won }
/** 위하고 합계잔액시산표와 보고서 손익의 대조표(올해 누계, 원 단위). 시산표 기준일이 보고 기준일과 다르면 null. */
export interface PLRecon { asOf: string; rows: { label: string; trial: Won; report: Won }[] }
/** 장부에 아직 없는 지급 요청 한 건(이익에 넣지 않고 따로 보이는 참고 목록). approved: 대표 승인까지 끝남(이미 나간 돈). */
export interface UnbookedRequest { id: string; date: string; client: string; project: string; amount: Won; approved: boolean }
export interface Profit { month: ProfitPeriod; ytd: ProfitPeriod; depreciationYear: Won; recon?: PLRecon | null; /** 프로젝트에 안 붙은 매출·원가(프로젝트 합 + 이것 = 회사 매출·원가) */ unassigned?: { revenue: Won; cost: Won } }

/** 프로젝트: 계획(계약·실행가=원가 예산) 대 실제. requested: 요청·계획됐지만 아직 장부에 없는 비용. done: 끝난 프로젝트. */
export interface Project {
  id: string; name: string; teamId: string; client: string;
  planRevenue: Won; planCost: Won;
  /** 사전견적 × 원가율(사용자 2026-12-04, 예전 프로그램 방식). 예산 = max(실행가 planCost, 이것). 없으면 실행가만. estHow: 계산식. */
  estBudget?: Won | null; estHow?: string;
  /** 인트라넷 팀장 승인까지 끝남: 남은 예산을 예상 출금에 넣지 않는다(사용자 2026-12-04). */
  leadDone?: boolean;
  actualRevenue: Won; actualCost: Won;
  requested: Won; done: boolean;
  /** 남은 예산에 쓴 금액 = 오늘까지 장부 원가(올해 + 재작년·작년 몫) + 프로젝트 코드가 붙은 판관비 + 아직 원가로 대체 안 된 선급금(계산 `calc/budget.ts` BudgetRow.spent 그대로). 계산에 없는 프로젝트는 장부 원가. */
  budgetSpent?: Won;
  /** 금액을 읽지 못한 승인 전 지급 요청 건수: 있으면 남은 예산은 모름, 요청 금액 옆에 「모름 N건」(BudgetRow.requestUnknown). */
  requestUnknown?: number;
  /** 해를 넘긴 프로젝트의 앞선 해(재작년·작년) 매출·원가(작년 분개장이 있을 때만). 올해 숫자에는 안 들어 있고, 예산·수익률에는 더한다. */
  prior?: { revenue: Won; cost: Won } | null;
  /** 인트라넷 팀장 승인 전 프로젝트(사용자 2026-12-02: 손익·프로젝트에는 팀장 승인까지 끝난 것만). 장부 숫자는 그대로 두고 손익·프로젝트 화면·할 일에서만 뺀다. */
  leadPending?: boolean;
  /** 행사일(YYYY-MM-DD, 인트라넷). 모르면 없음. */
  event?: string;
  /** 여러 날 행사의 시작일(YYYY-MM-DD). 하루짜리면 없음(event 와 같음). */
  eventStart?: string;
}

/** 작년 프로젝트 한 줄. 잇는 키는 분개장 nm_project 두 번째 [코드]. 계획(견적·실행가)·거래처는 지금 인트라넷, 없으면 예전 인트라넷 목록. */
export interface PrevYearProject {
  id: string; code: string; name: string; team: string; client: string;
  quote: Won | null; budget: Won | null; revenue: Won; cost: Won;
  /** 올해 장부에도 줄이 있음(올해 표에는 재작년·작년 몫까지 더해 나옴). */
  carried: boolean;
}

/** 프로젝트 이익 차이: 인트라넷(견적 − 실행가) ↔ 장부(매출 − 원가). 장부가 기준이고 인트라넷 이익은 대어 보는 값만(calc/profitgap.ts).
 *  parts 금액을 더하면 diff 와 원 단위로 같다. id = 프로젝트 id(proj-{id} 근거 전표와 같음). */
export interface ProfitGapRow { id: string; code: string; name: string; quote: Won; budget: Won; revenue: Won; cost: Won; iProfit: Won; bProfit: Won; diff: Won; parts: { key: string; name: string; amount: Won }[]; note: string; closed: boolean;
  /** 건별 추정 원인(calc/gapclues.ts, 사용자 2026-12-08). 영향 금액 큰 순. 차이 없는 줄은 빈 목록. */
  clues: Clue[];
  /** 매출이 모자란 까닭이 미발행이 아니라는 근거(calc/gapclues.ts billedElsewhere, monthSales.invoicesDue 와 같은 값). */
  billed?: Billed;
  /** 인트라넷 승인 단계: '승인 전' · '대표 승인(관리팀 전)'(예전 인트라넷이면 앞에 '예전 인트라넷 · '). 관리팀 승인 끝난 프로젝트는 rows 에 없다. */
  approval: string;
  /** 이 차이의 판정(calc/profitgap.ts judgeGaps)과 그때 금액. 끝남이면 확인할 것에서 뺀다. */
  v?: Verdict; sig?: string;
  /** 행사일(YYYY-MM-DD, 인트라넷). 오늘 할 일 「계산서 미발행」 판정에 쓴다(행사 지났는데 장부 매출 0). */
  event?: string }
export interface ProfitGapModel {
  /** 관리팀 승인까지 끝나 분석에서 뺀 프로젝트(수, 차이 있는 수, 인트라넷·장부 이익 합)와 그 줄의 값. 전체 표는 rows 와 이것만 읽고, 둘 다에 없으면 비교하지 않은 것이다. */
  excluded: { n: number; diffN: number; iProfit: Won; bProfit: Won; rows: { id: string; iProfit: Won; diff: Won }[] };
  rows: ProfitGapRow[];
  summary: { key: string; name: string; stays: string; todo: string; n: number; amount: Won }[];
  uncompared: { id: string; name: string; reason: string }[];
  unassigned: { revenue: Won; cost: Won; lines: number };
  balanced: boolean;
}

/** 계산서가 다른 곳. diff = 장부(매출 + 선수금) − 인트라넷 계산서. 근거 전표는 evidence[`bill-${id}`]. */
export interface InvoiceGapModel {
  rows: { id: string; code: string; name: string; client: string; /** 인트라넷 목록에 있음(false = 장부에만 있는 코드) */ listed: boolean; invoiced: Won; revenue: Won; advance: Won; diff: Won; event?: string; /** 여러 날 행사의 시작하는 날 */ eventStart?: string; approval: string }[];
  /** 견준 프로젝트 수. */ n: number; /** 계산서 칸을 못 읽어 견주지 못한 코드. */ unread: string[]; /** 작년 분개장이 없어 작년에 낸 계산서가 장부 쪽에 없다. */ noPrev: boolean; /** 재작년 분개장이 없어 재작년에 낸 계산서가 장부 쪽에 없다. */ noPrev2: boolean; /** 예전 인트라넷 파일이 없어 장부에만 있는 코드는 견주지 못했다. */ noOld: boolean;
}

/** 본인 화면 맨 위 조언 한 줄: 말 + 근거 숫자 + 그 숫자가 있는 본인 화면 항목. */
export interface Advice { text: string; figure: Won | null; ref: string; /** 같은 건을 줄마다 묻는 점검의 제목: 그 줄이 첫 화면에 오르면 이 합계 문장은 또 올리지 않는다 */ check?: string; /** 주의 > 확인 > 참고(없으면 확인으로 봄) */ level?: "주의" | "확인" | "참고" }
/** rows = 그 점검에 걸린 건 전체(있으면 화면에서 펼쳐 봄). 칸 이름은 첫 줄의 열쇠. */
/** title·detail 은 확인함 열쇠·값으로 쓰므로 바꾸지 않는다. 화면에는 label(업무 용어 이름)·brief(두 줄: 한 줄 요약 \n 까닭) 가 있으면 그것을 보인다(2026-12-07). */
/** evidence = 근거(무엇과 무엇을 견줬나·견준 자료 표), sources = 쓴 자료(이름·받은 때·행 수). 모든 점검에 있어야 한다(2026-12-08 사용자, checkEvidence.test.ts 가 강제). */
export interface Check { status: "ok" | "fail" | "unknown"; title: string; detail: string; label?: string; brief?: string; rows?: Record<string, string | number | null>[]; evidence?: Evidence; sources?: string[];
  /** 이 점검이 기대는 자료가 오래됐거나 일부만 와서 판단을 보류한 까닭(calc/freshness.ts). 있으면 어긋남(fail)이 아니라 미확인(unknown). */
  held?: string;
  /** 보류하지 않았으면 어긋남(fail)이었을 점검: 다시 모아 보류가 풀려도 새 문제로 세지 않는다. */
  heldFail?: true;
  /** 더 넓은 점검의 일부만 다시 보는 점검이면 그 점검 제목(같은 줄을 두 번 묻지 않게). */
  partOf?: string;
  /** 자료 자체를 보는 점검이면 그 자료와 까닭(보류 줄이 같은 말을 이미 하면 또 묻지 않게). */
  holdOf?: HoldOf }

export interface Account { id: string; bank: string; name: string; balance: Won }
/** 앞으로 낼 것 한 건(자금계획 출금 줄, 아직 안 낸 것). date = 전망에서 나가는 날. */
export interface ClientOut { date: string; amount: Won; projects: { code: string; name: string }[] }
/** 거래처 한 줄(거래처 표): 올해 매출·매입(부가세 뺀 장부)과 그것을 나눈 프로젝트, 장부 미수·미지급 잔액, 약속일 지난 미수, 다음 자금계획 입금, 앞으로 낼 것(날짜 순), 평균 회수일. key = 입금 예정(incoming)과 같은 거래처 열쇠(코드 없는 줄은 ""). */
export interface ClientRow { id: string; key: string; client: string; sales: Won; purchases: Won; ar: Won; arLate: Won; ap: Won; nextIn: { date: string; amount: Won } | null; outs: ClientOut[]; projects: { code: string; name: string; sales: Won; purchases: Won }[]; avgDays: number | null }
/** 지급 요청 한 줄(지급 요청 탭). 승인 전 요청만 앞으로 나갈 출금이다. */
export interface RequestRow { id: string; date: string; client: string; project: { code: string; name: string } | null; /** 못 읽으면 null(모름) */ amount: Won | null; state: "승인 전" | "승인 끝남"; /** 요청 하나의 판단 규칙 이름(calc/requestjudge.ts) */ rule?: string; approval: string; /** 요청에 적힌 지급요청일 */ due: string | null; /** 자금계획에 지급이 남아 있음 */ inPlan: boolean; /** 아직 안 낸 요청(rule planned)의 자금계획 줄이 전망에서 나가는 날 */ planOn?: string | null; /** 무엇에 대한 요청인지(상세의 품목·세부사항, 없으면 사유) */ what: string }
/** 지급 요청과 짝이 없거나 맞는지 봐야 하는 자금계획 지급 한 줄(「요청 안 올라온 지급」 표). missing = 요청이 안 올라옴, check = 요청이 없다고 정하지 못함(까닭 why), none = 원전표에 프로젝트 코드가 없어 원래 요청서 없이 내는 것. */
export interface PlanNoRequest { id: string; client: string; /** 원전표 날짜 */ booked: string | null; projects: { code: string; name: string }[]; what: string; due: string; amount: Won; kind: "missing" | "check" | "none"; why?: string }
export interface TradeRow { id: string; client: string; month: Won; ytd: Won }
/** 근거 전표 한 줄(위하고 분개장). 본인 화면에서 숫자 아래 펼쳐 본다. */
export interface EvidenceLine { date: string; no: string; account: string; client: string; memo: string; amount: Won }

/** 비용·원가 계정과목(코드 끝 00) 한 줄과 그 아래 세목(끝 두 자리 ≠ 00). 금액 합 = 이익 표의 비용. */
export interface CostLine { code: string; name: string; month: Won; ytd: Won }
export interface CostAccount extends CostLine { subs: CostLine[] }

/** 인트라넷 지급요청서 한 건. 프로젝트·품목·세부사항은 상세 수집(확장 0.5.0, 인트라넷 고유번호로 목록과 이음)의 칸을 그대로 쓴다.
 *  reason(사유 글자)에서 [코드]를 뽑지 않는다. project: 상세의 프로젝트 코드·이름(없으면 null). */
export interface PaymentRequest {
  id: string; date: string; requester: string; client: string; amount: Won; reason: string;
  project: { code: string; name: string } | null; item: string; detail: string;
}
/** 금액을 읽지 못한 승인 전 지급 요청(이번 금요일 몫). 합계·잔액에 넣지 않고 「금액 모름」으로 보인다(사용자 카드 Q3 2026-12-23). raw: 인트라넷 금액 칸 원문. */
export type UnreadRequest = Omit<PaymentRequest, "amount"> & { raw: string };

export interface ReportModel {
  company: string;
  asOf: string;                 // 기준일(오늘)
  /** 문서에 적을 작성·수신 이름(who.ts). 화면이 그릴 때 붙인다. */
  who?: import("./who").Who;
  /** 지난 보고(그 달 말일까지 다시 센 것): 지금 장부일. 앞날 숫자(6개월·내년)는 비어 있다. */
  past?: { latest: string };
  /** 오래됐거나 일부만 받아 판단에 쓰지 않는 자료(calc/freshness.ts). 지난 보고는 비어 있다. */
  holds?: Hold[];
  sample: boolean;              // 가짜 자료면 true — 화면 위에 "시안" 표시
  /** 최소 보유현금(늘 남겨 둘 돈). 여유 = 가장 적을 때 잔액 − 이것. 빈칸 = 정하지 않음 = null(사용자 카드 2026-12-17):
   *  그때는 최소 보유현금과 견주지 않고, 잔액이 0 아래로 갈 때만 「부족」. 0 을 적으면 0원으로 정한 것. */
  minCash: Won | null;
  /** 오늘 잔액과 곧 나갈 확실한 출금(sixMonths 의 출금 그대로). 현금 보유 개월 수와 결산의 배당 판단이 함께 쓴다. 잔액을 모르거나 지난 보고면 없음. */
  soon?: SoonCash | null;
  /** 현금 보유 개월 수: 결산 현금흐름표의 유동성 값 그대로(closing/cashshare.ts). 지난 보고나 최근 지출이 없으면 없음. */
  runway?: { months: number; level: "ok" | "warn" | "info"; how: How } | null;

  // 대표 주간
  payouts: Payout[];
  fourWeeks: FourWeeks;
  /** 다음 지급일의 출금과 그 주부터 4주(주간 「다음 지급 주 · 예상」의 재료, nextWeek.ts). 이번 주와 같은 규칙으로 만든다. 지난 보고면 없음. */
  nextPay?: Pick<FourWeeks, "payDate" | "weeks" | "flows" | "expected" | "plan"> & { payouts: Payout[]; unplannedRequests: PaymentRequest[]; unreadRequests: UnreadRequest[] };
  /** 직접 넣은 예정 이체(calc/transfers.ts). 날짜 YYYY-MM-DD, 통장 이름. state: done = 장부에 들어옴(앞뒤 3일), past = 예정일 지남, todo = 아직.
   *  금요일 출금 표에 그날 todo 인 것만 줄로 보인다. 출금 합계·잔액에는 넣지 않는다(사용자 카드 2026-12-17). */
  plannedTransfers: { id: string; date: string; from: string; to: string; amount: number; state: "done" | "past" | "todo" }[];
  /** 날짜가 지나 전망에서 빠진 직접 넣은 출금(calc/manualout.ts pastManualOut). 첫 화면에서 냈는지 묻는다. 날짜 YYYYMMDD. */
  manualPast?: { id: string; date: string; label: string; amount: number }[];
  /** 장부 통장 줄의 통장(은행) 목록. 예정 이체에서 고른다. */
  banks: { key: string; name: string }[];
  overdue: Receivable[];
  monthSales: MonthSales;
  /** 지난주 보고 때 같은 숫자(주간 비교용). 첫 보고면 null. */
  lastWeek: { payTotal: Won; /** 잔액 셋: 그때 통장 잔액을 몰랐으면 null(견주지 않음) */ opening: Won | null; low: Won | null; end4w: Won | null; overdue: Won; sales: Won; /** 보고를 저장한 시각(ISO, 2026-12-27 부터 남김) */ at?: string; /** 지난 보고의 금요일·기준일·4주 확정 입출금(2026-12-25 부터 남김, 옛 기록엔 없음) */ payDate?: string; asOf?: string; in4w?: Won; out4w?: Won; /** 그때의 4주 일정(줄마다). 입금 예정·자금계획 변동이 지금 일정과 잇는다(changes.ts flowPairs) */ plan?: PlanFlow[] } | null;
  // 대표 월간
  lastMonth: MonthInOut;
  sixMonths: MonthFlow[];
  /** 날짜별 잔액: 보고 달 1일 ~ 6개월 전망 끝(지난 보고는 기준일까지). 장부일까지는 장부 잔액, 그 뒤는 확정(bal)과 추정까지(balExp).
   *  달 말일 = 월말 잔액(end), 추정 말일 = withExpected 의 endExp. 월간 보고의 잔액 흐름·「3개월 최저 잔액」이 함께 쓴다(사용자 카드 2026-12-25). */
  cashDays: CashDay[];
  /** 지난달 같은 숫자(월간 비교용). 없으면 null. */
  prevMonth: { month: string; in: Won; out: Won; sales: Won; profit: Won; /** 통장 잔액을 모르면 null */ end: Won | null; overdue: Won | null; provisional?: boolean; sga?: Won; nonOpIncome?: Won; nonOpExpense?: Won; /** 그 달 보고 때 이익이 다르던 프로젝트 수(2026-12-25 부터 남김) */ gapN?: number; /** 그때 프로젝트마다의 이익 차이(id → 금액, 2026-12-25 부터 남김) */ gaps?: Record<string, Won> } | null;
  /** 확정한 월간 보고에 적힌 숫자가 지금 장부와 다른 것(화면 확인표에만). 보고 달마다. 없으면 싣지 않는다. */
  drift?: { month: string; items: { label: string; was: Won; now: Won }[] }[];
  teams: Team[];
  profit: Profit;
  // 대표 연간
  yearMonths: MonthFlow[];      // 올해 1월부터
  nextYear: MonthFlow[];        // 내년 1~6월
  projects: Project[];
  /** 프로젝트 이익 차이 원인(본인 확인표·경영관리 보고에만, 대표 보고엔 없음). 인트라넷 프로젝트가 없으면 null. */
  profitGap?: ProfitGapModel | null;
  /** 인트라넷 계산서 발행 금액과 장부 매출이 다른 프로젝트(본인 화면에만, calc/invoicegap.ts). 행사 시작 전도 있다. 지난 보고·인트라넷 목록이 없으면 없음. */
  invoiceGap?: InvoiceGapModel;
  /** 작년(장부일의 앞 해) 프로젝트: 작년 분개장 줄로만 센 그해 매출·원가(사용자 2026-12-02: 2025년에 끝난 프로젝트도 보이게). 작년 분개장이 없으면 null. */
  projectsPrev?: { year: string; rows: PrevYearProject[] } | null;
  /** 재작년 프로젝트(재작년 분개장 줄로만, 같은 셈). 재작년 분개장이 없으면 null. */
  projectsPrev2?: { year: string; rows: PrevYearProject[] } | null;
  plMonths: PLMonth[];   // 올해 달마다 매출·비용(원가 + 판관비, 감가상각 포함, 장부 값 그대로). 합 = profit.ytd.cost

  // 본인 화면에만
  advice: Advice[];
  /** 장부·자금 주제마다 대상 전체의 판단(calc/advice.ts judgeBook). 첫 화면(homeJudge)이 이어 쓴다. 지난 보고는 빈 목록. */
  judged?: Judgement[];
  checks: Check[];
  accounts: Account[];
  trades: { monthLabel: string; ytdLabel: string; sales: TradeRow[]; purchases: TradeRow[] };
  /** 거래처 한눈에(코드로 이은 것만). */
  clients?: ClientRow[];
  /** 입금 예정 표(incoming.ts): 앞으로 들어올 줄, 그 줄과 늦은 입금(overdue)의 계산서(id 로), 거래처가 지금까지 준 날(최근 것부터). */
  incoming?: { rows: Incoming[]; of: Record<string, InvoiceInfo>; paid: Record<string, { date: string; paidOn: string; days: number; amount: Won }[]> };
  /** 지급 요청 한눈에: 받은 요청 전부. 언제 등록한 것까지 볼지는 화면에서 고른다(requestSheet.ts). */
  requests?: RequestRow[];
  /** 요청 안 올라온 지급(낼 날 순). 지급 요청 자료를 받은 적이 없으면 없음(모두 안 올라왔다고 읽히지 않게). */
  planNoRequest?: PlanNoRequest[];
  costAccounts: CostAccount[];          // 이익 표 비용의 계정과목별 내역(세목은 펼쳐 봄)
  /** 금액을 못 읽은 승인 전 지급 요청(이번 금요일 몫): 합계에서 빼고 「금액 모름 N건」. */
  unreadRequests: UnreadRequest[];
  unplannedRequests: PaymentRequest[];  // 자금계획에 없는 지급 요청: 본인이 체크한 것만 금요일 출금에 더한다
  evidence: Record<string, EvidenceLine[]>; // 항목(ref) → 근거 전표 줄. 줄 합 = 그 숫자
  /** 부서별 손익(팀 수익). 없으면 빈 목록. */
  deptPL?: DeptPL[];
  /** 거래처별 입금까지 걸린 날(올해 다 받은 매출). */
  collection?: { id: string; client: string; count: number; amount: Won; avgDays: number; maxDays: number }[];
  /** 장부에 아직 없는 카드 사용(위하고 신용카드 전표상태 확정 가능·미추천) 건별, 최근 것부터. 카드 자료가 없으면 null. */
  cardWait?: { date: string; card: string; shop: string; account: string; state: string; amount: Won; cost: boolean }[] | null;
  /** 장부에 갚을 돈이 남았는데 자금계획 지급이 없거나 모자란 거래처. 전망에는 안 넣음. */
  unplannedPayables?: { id: string; client: string; balance: Won; planned: Won; gap: Won }[];
  /** 받은 자금계획의 마지막 달(YYYY-MM). 확장은 오늘 기준 3개월 뒤 달까지만 받는다(2026-12-02). */
  planUntil?: string;
  /** 지난주 인쇄한 보고보다 바뀐 4주 일정(큰 차이 순). 지난 기록이 없으면 null. */
  /** 장부에 아직 없는 지급 요청(이익·비용에 넣지 않음). */
  unbooked?: UnbookedRequest[];
  /** 6개월 예상 금액 전부(4주 밖 포함). 잔액에 안 넣음. 계산 방법을 보이는 데 쓴다. */
  expectedAll?: ExpectedItem[];
  /** 대표 보고에서 고친 칸("종류|열쇠|항목"). 화면에서 표시만 한다. */
  edited?: Set<string>;
  /** 대표 보고에서 고친 묶은 출금 줄의 이름·내용(자금항목 코드 → 고친 글). 없으면 기본 문구. */
  groupLabels?: Record<string, { name?: string; what?: string }>;
  /** 6개월 전망(sixMonths)에 넣은 입출금 건별. 달별 합 = sixMonths 의 들어올·나갈 돈. */
  forecastLines?: ForecastLine[];
  /** 작년 손익(작년 분개장, 결산 대체 전표를 뺀 장부 값). same = 작년 1월~올해와 같은 달까지. 작년 분개장이 없으면 null. */
  prevYear?: PrevYear | null;
  /** 재작년 손익(같은 꼴·같은 날까지, 사용자 2026-12-27 「재작년 칸 추가」). 숫자만 나란히 보이고 증감·주의는 작년과만 견준다. 재작년 분개장이 없으면 null. */
  prevYear2?: PrevYear | null;
  /** 받을 돈 전체(장부 외상매출금 잔액). 초기이월이 없어 모르면 null. */
  arTotal?: Won | null;
  /** 빌린 돈(위하고 차입금현황, 잔액 있는 것). expired: 만기가 지났는데 잔액이 남음(전망에 상환 없음). */
  loans?: Loan[];
  /** 결산표(재무상태표·손익계산서): 위하고 합계잔액시산표의 계정별 잔액(기준일이 다르면 분개장으로 그 사이를 더하고 뺌). 결산 전 장부 값. */
  statement?: Statement | null;
  /** 거래처별 회수 성적표(calc/scorecard.ts, 올해 1월 1일~기준일). 본인 확인표 표와 경영 살핌이 함께 씀. */
  scorecard?: import("../calc/scorecard").Scorecard | null;
  /** 지급 요청 등록일 ↔ 행사일(calc/stages.ts requestsVsEvent). 경영 살핌 「행사가 끝난 뒤 등록한 지급 요청」. */
  requestVsEvent?: import("../calc/stages").RequestVsEvent[];
  /** 위하고 카드 목록 사용 줄(calc/recurring.ts cardUses, 기준일까지). 경영 살핌 「반복 카드 결제」. 목록이 없으면 null. */
  cardUses?: import("../calc/recurring").CardUse[] | null;
  /** 본인 확인표 각 부분 맨 아래에 접어 두는 참고 표(그려 둔 HTML). 대표 보고·자금 전망 숫자에는 쓰지 않는다. */
  extra?: { scorecard?: string; backlog?: string; breakeven?: string; stages?: string; entryLag?: string };
  /** 올해 전망(결산 모델 outlook 그대로, 대표 월간·연간 「연말 전망」 항목) + 팀 연말 예상 수익률. 지난 보고·결산 모델이 없으면 null. */
  outlook?: (import("../calc/outlook").ReportOutlook & { teams: { id: string; revenue: Won; gp: Won; rate: number | null }[] }) | null;
  /** 손익분기(calc/breakeven.ts, 본인 참고 표와 같은 값). 지난 보고면 null. */
  breakeven?: import("../calc/breakeven").Breakeven | null;
  /** 대표에게 알릴 새 항목(사용자 2026-12-27). 보고서에 넣을지는 본인이 고른다(report/extras.ts). 앞의 둘은 오늘 기준이라 지난 보고에는 null. */
  usable?: import("../calc/usable").Usable | null;
  /** 한 달 고정비(장부가 다 들어온 최근 3달 판관비 평균, breakeven.sgaAvg). 앞으로 석 달 일감과 견준다. */
  fixedAvg?: Won | null;
  cardTeams?: import("../calc/cardteam").CardMonth | null;
  /** 작년 분개장이 없으면 null. */
  clientChange?: import("../calc/clientchange").ClientChange | null;
  staffCost?: import("../closing/staffcost").StaffCost | null;
  /** early: 지난 보고 뒤 장부에 일찍 들고 나 잔액 차이에서 뺀 몫(changes.ts). */
  planChanges?: PlanChange[] | null;
}

/** 한 달 손익. sga = cost 가운데 판관비. */
export interface PLMonth { month: string; revenue: Won; cost: Won; sga?: Won; nonOpIncome?: Won; nonOpExpense?: Won; provisional?: boolean }
export interface PLSum { revenue: Won; cost: Won; sga: Won; nonOpIncome: Won; nonOpExpense: Won }
/** 작년 손익. same = 작년 같은 날(until)까지, now = 올해 같은 날까지(누계 profit.ytd 는 뒤 날짜로 미리 넣은 전표도 세므로, 견줄 때는 now 를 쓴다). */
export interface PrevYear { year: number; full: PLSum; same: PLSum & { until: string }; now: PLSum; /** 열두 달. 합 = full */ months: PLMonth[] }
/** 차입금 한 건(차입처 = 거래처코드). balance = ledger = 장부 잔액(초기이월 + 분개장 차입금 계정의 그 거래처코드 줄).
 *  listed: 위하고 차입금현황 잔액(참고). due: 쓰는 만기일(dueFrom: 사이트 입력 → 차입금현황). kind: 차입금현황의 상환 방식.
 *  interestAfterDue: 차입금현황 만기 뒤에도 그 거래처코드로 이자비용 전표가 있으면 마지막 전표 날짜(대출이 이어지고 있다는 장부 근거).
 *  repaid·interest: 올해 원금 상환액·이자비용(장부). pay: 장부의 상환 패턴으로 본 분할 상환(매달 day 일에 amount, how = 근거). */
export interface Loan { key?: string; name: string; balance: Won; due: string | null; dueFrom?: "입력" | "차입금현황" | null; /** 직접 넣은 만기일의 상태: 완료(만기에 연장, 기본)·예정(연장 예정, 미확정)·상환(만기 상환 예정). */ dueState?: "완료" | "예정" | "상환" | null; /** 만기에 갚는 것(상환 예정이거나 자금계획에 상환이 있음). 아니면 연장으로 본다. */ repay?: boolean; /** 자금계획이 잔액을 다 갚는 날(YYYY-MM-DD). 없으면 그런 계획이 없음. */ payoff?: string; expired: boolean; kind: string; ledger?: Won | null; listed?: Won | null;
  interestAfterDue?: string | null; interestLast?: string | null; repaid?: Won; interest?: Won; pay?: { amount: Won; day: number; how: How } }
export type { StatementSection, StatementRow } from "../calc/statement";
export interface Statement { asOf: string; rows: StatementRow[]; /** 작년 말(작년 12/31 시산표) 자산·부채 총계. 없으면 null. */ prevEnd?: { assets: Won; liabilities: Won; rows?: StatementRow[] } | null; /** 재작년 말(재작년 12/31 시산표). 없으면 null. */ prevEnd2?: { assets: Won; liabilities: Won; rows?: StatementRow[] } | null }
