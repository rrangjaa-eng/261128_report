// 화면 시안용 가짜 자료. 가상 회사 「가나다상사」, 실제 회사·금액과 관계없다.
// 계산 결과(web/src/calc)가 준비되면 이 파일 대신 그 결과로 ReportModel 을 채운다.
import type { EvidenceLine, MonthFlow, CashDay, Project, ReportModel, Won } from "../report/model";
import { BUDGET_CAT } from "../calc/budget";

const M = 1_000_000;

const projects: Project[] = [
  { id: "P2601", name: "봄 신제품 발표회", teamId: "t1", client: "하늘전자", planRevenue: 180 * M, planCost: 140 * M, actualRevenue: 180 * M, actualCost: 133 * M, requested: 0, done: true },
  { id: "P2604", name: "지역 축제 운영", teamId: "t1", client: "푸른시청", planRevenue: 320 * M, planCost: 262 * M, actualRevenue: 240 * M, actualCost: 228 * M, requested: 20 * M, done: false },
  { id: "P2607", name: "임직원 체육대회", teamId: "t1", client: "바다건설", planRevenue: 95 * M, planCost: 71 * M, actualRevenue: 95 * M, actualCost: 69 * M, requested: 0, done: true },
  { id: "P2611", name: "연말 시상식", teamId: "t1", client: "하늘전자", planRevenue: 210 * M, planCost: 168 * M, actualRevenue: 60 * M, actualCost: 92 * M, requested: 90 * M, done: false },
  { id: "P2602", name: "산업 박람회 부스", teamId: "t2", client: "들녘식품", planRevenue: 140 * M, planCost: 105 * M, actualRevenue: 140 * M, actualCost: 98 * M, requested: 0, done: true },
  { id: "P2605", name: "모터쇼 전시관", teamId: "t2", client: "별빛자동차", planRevenue: 460 * M, planCost: 382 * M, actualRevenue: 300 * M, actualCost: 310 * M, requested: 98 * M, done: false },
  { id: "P2609", name: "도서전 특별관", teamId: "t2", client: "푸른시청", planRevenue: 75 * M, planCost: 60 * M, actualRevenue: 40 * M, actualCost: 31 * M, requested: 22 * M, done: false },
  { id: "P2603", name: "브랜드 리뉴얼", teamId: "t3", client: "들녘식품", planRevenue: 60 * M, planCost: 36 * M, actualRevenue: 60 * M, actualCost: 33 * M, requested: 0, done: true },
  { id: "P2608", name: "홍보 영상 제작", teamId: "t3", client: "바다건설", planRevenue: 42 * M, planCost: 30 * M, actualRevenue: 21 * M, actualCost: 17 * M, requested: 11 * M, done: false },
  { id: "P2610", name: "전시 그래픽 일체", teamId: "t3", client: "별빛자동차", planRevenue: 38 * M, planCost: 25 * M, actualRevenue: 0, actualCost: 9 * M, requested: 14 * M, done: false },
];

// 월별 자금: 올해 1~11월(11월은 아직 다 안 들어옴) + 앞으로 12월~내년 6월(계획).
const monthRows: [string, Won, Won, boolean][] = [
  ["2026-01", 310 * M, 295 * M, true], ["2026-02", 260 * M, 288 * M, true], ["2026-03", 405 * M, 352 * M, true],
  ["2026-04", 380 * M, 371 * M, true], ["2026-05", 455 * M, 402 * M, true], ["2026-06", 330 * M, 365 * M, true],
  ["2026-07", 290 * M, 318 * M, true], ["2026-08", 350 * M, 334 * M, true], ["2026-09", 470 * M, 421 * M, true],
  ["2026-10", 415 * M, 438 * M, true], ["2026-11", 362 * M, 349 * M, false],
  ["2026-12", 520 * M, 498 * M, true], ["2027-01", 280 * M, 336 * M, true], ["2027-02", 300 * M, 312 * M, true],
  ["2027-03", 420 * M, 365 * M, true], ["2027-04", 390 * M, 377 * M, true], ["2027-05", 440 * M, 401 * M, true],
  ["2027-06", 360 * M, 372 * M, true],
];
const events: Record<string, MonthFlow["events"]> = {
  "2026-03": [{ date: "2026-03-31", kind: "세금", label: "법인세", amount: 38 * M }],
  "2026-06": [{ date: "2026-06-30", kind: "대출 상환", label: "운영자금 대출 원금", amount: 50 * M }],
  "2026-12": [{ date: "2026-12-26", kind: "대출 상환", label: "운영자금 대출 원금", amount: 50 * M }],
  "2027-01": [{ date: "2027-01-25", kind: "세금", label: "부가가치세", amount: 46 * M }],
  "2027-03": [{ date: "2027-03-31", kind: "세금", label: "법인세", amount: 41 * M }],
};
// 앞으로 달마다 예상(자금계획에 아직 없는 프로젝트 입금·지급 예상). 잔액에 넣지 않고 따로 보인다.
const expected: Record<string, [Won, Won]> = {
  "2026-12": [44 * M, 23_100_000], "2027-01": [60 * M, 45 * M], "2027-02": [30 * M, 52 * M],
  "2027-03": [0, 38 * M], "2027-04": [55 * M, 20 * M], "2027-05": [0, 30 * M], "2027-06": [40 * M, 25 * M],
};
let bal = 401_200_000;
const months: MonthFlow[] = monthRows.map(([month, i, o, complete]) => {
  bal += i - o;
  const [expIn, expOut] = expected[month] ?? [0, 0];
  return { month, in: i, out: o, end: bal, expIn, expOut, complete, events: events[month] ?? [] };
});

// 날짜별 잔액: 달마다 들어오고 나가는 돈을 며칠에 나눠 놓는다. 말일은 그 달 월말 잔액과 같다(추정도 같게).
const DAY_SPLIT: { day: number; in: number; out: number }[] = [{ day: 5, in: 0.1, out: 0.15 }, { day: 10, in: 0.2, out: 0.35 }, { day: 15, in: 0.05, out: 0.1 }, { day: 20, in: 0.25, out: 0 }, { day: 25, in: 0.1, out: 0.4 }, { day: 28, in: 0.3, out: 0 }];
function sampleDays(): CashDay[] {
  const out: CashDay[] = [];
  let rough = 0;
  for (const f of months.filter((m) => m.month >= "2026-11" && m.month <= "2027-05")) {
    const start = f.end - f.in + f.out, last = new Date(+f.month.slice(0, 4), +f.month.slice(5), 0).getDate(), before = rough;
    rough += f.expIn - f.expOut;
    for (let d = 1; d <= last; d++) {
      const part = (k: "in" | "out") => DAY_SPLIT.filter((x) => x.day <= d).reduce((a, x) => a + x[k], 0);
      const bal = d === last ? f.end : Math.round(start + f.in * part("in") - f.out * part("out"));
      out.push({ date: `${f.month}-${String(d).padStart(2, "0")}`, bal, balExp: bal + before + Math.round((f.expIn - f.expOut) * (d >= 20 ? 1 : 0)) });
    }
  }
  return out;
}

// 근거 전표: 숫자 하나를 2~3줄로 나눠 만든다(줄 합 = 숫자).
let voucher = 1000;
function lines(total: Won, date: string, account: string, client: string, memo: string, parts = 2): EvidenceLine[] {
  const out: EvidenceLine[] = [];
  let left = total;
  for (let k = 0; k < parts; k++) {
    const amt = k === parts - 1 ? left : Math.round((total / parts) / 10_000) * 10_000;
    left -= amt;
    out.push({ date, no: String(++voucher), account, client, memo: `${memo}${parts > 1 ? ` ${k + 1}/${parts}` : ""}`, amount: amt });
  }
  return out;
}

const payouts = [
  { id: "p1", client: "한빛음향", amount: 18_400_000, checked: true, request: { id: "w1", date: "2026-11-24", requester: "김민수", client: "한빛음향", amount: 18_400_000, reason: "[P2611] 시상식 음향", project: { code: "P2611", name: "연말 시상식" }, item: "음향", detail: "무대 음향 장비·기사" } },
  { id: "p2", client: "도담무대", amount: 32_750_000, checked: true, request: { id: "w2", date: "2026-11-25", requester: "이서연", client: "도담무대", amount: 32_750_000, reason: "[P2605] 전시관 무대 2차", project: { code: "P2605", name: "모터쇼 전시관" }, item: "무대", detail: "2차 시공" } },
  { id: "p3", client: "새솔인쇄", amount: 4_180_000, checked: true, request: { id: "w3", date: "2026-11-25", requester: "박지훈", client: "새솔인쇄", amount: 4_180_000, reason: "[P2609] 도서전 현수막", project: { code: "P2609", name: "도서전 특별관" }, item: "인쇄", detail: "현수막 12장" } },
  { id: "p4", client: "늘봄케이터링", amount: 9_900_000, checked: true, request: { id: "w4", date: "2026-11-26", requester: "김민수", client: "늘봄케이터링", amount: 9_900_000, reason: "[P2604] 축제 스탭 식사", project: { code: "P2604", name: "지역 축제 운영" }, item: "식대", detail: "스탭 3일분" } },
  { id: "p5", client: "빛나래조명", amount: 12_600_000, checked: true, request: { id: "w5", date: "2026-11-26", requester: "최유진", client: "빛나래조명", amount: 12_100_000, reason: "[P2611] 시상식 조명", project: { code: "P2611", name: "연말 시상식" }, item: "조명", detail: "조명 장비·기사" } },
  { id: "p6", client: "온누리렌탈", amount: 6_270_000, checked: true, request: null },
];
const overdue = [
  { id: "r1", client: "별빛자동차", amount: 66_000_000, dueDate: "2026-10-31", daysLate: 30 },
  { id: "r2", client: "푸른시청", amount: 27_500_000, dueDate: "2026-11-10", daysLate: 20 },
  { id: "r3", client: "바다건설", amount: 8_800_000, dueDate: "2026-11-20", daysLate: 10 },
];
const invoicesDue = [
  { id: "i1", code: "S1", date: "2026-12-01", client: "하늘전자", amount: 66_000_000 },
  { id: "i2", code: "S2", date: "2026-12-05", client: "들녘식품", amount: 15_400_000 },
  { id: "i3", code: "S3", date: "2026-12-15", client: "별빛자동차", amount: 110_000_000 },
];
const inItems = [
  { id: "a1", label: "별빛자동차 모터쇼 중도금", amount: 165_000_000 },
  { id: "a2", label: "하늘전자 발표회 잔금", amount: 99_000_000 },
  { id: "a3", label: "푸른시청 축제 1차", amount: 88_000_000 },
  { id: "a4", label: "기타 7건", amount: 10_000_000 },
];
const outItems = [
  { id: "b1", label: "외주·장비 대금", amount: 170_000_000 },
  { id: "b2", label: "급여·4대보험", amount: 118_000_000 },
  { id: "b3", label: "사무실 임대료", amount: 14_000_000 },
  { id: "b4", label: "부가가치세", amount: 39_000_000 },
  { id: "b5", label: "기타 23건", amount: 8_000_000 },
];
const teams = [
  { id: "t1", name: "행사1팀", targetYear: 820 * M, actualYtd: 748 * M, actualMonth: 61 * M },
  { id: "t2", name: "전시팀", targetYear: 640 * M, actualYtd: 655 * M, actualMonth: 72 * M },
  { id: "t3", name: "디자인팀", targetYear: 150 * M, actualYtd: 118 * M, actualMonth: 9 * M },
];
const unplannedRequests = [
  { id: "q1", date: "2026-11-27", requester: "최유진", client: "하람트러스", amount: 7_700_000, reason: "[P2605] 전시관 구조물 추가", project: { code: "P2605", name: "모터쇼 전시관" }, item: "구조물", detail: "추가 시공" },
  { id: "q2", date: "2026-11-28", requester: "박지훈", client: "새솔인쇄", amount: 1_650_000, reason: "[P2610] 시안 출력", project: { code: "P2610", name: "전시 그래픽 일체" }, item: "인쇄", detail: "시안 출력" },
];

// 앞으로 4주 날마다 들어올·나갈(금요일 출금 빼고).
const flows = [
  { date: "2026-12-01", in: 66_000_000, out: 3_200_000 },
  { date: "2026-12-03", in: 0, out: 11_500_000 },
  { date: "2026-12-07", in: 15_400_000, out: 0 },
  { date: "2026-12-10", in: 0, out: 121_000_000 },   // 급여·4대보험
  { date: "2026-12-11", in: 0, out: 46_800_000 },
  { date: "2026-12-15", in: 110_000_000, out: 0 },
  { date: "2026-12-18", in: 0, out: 38_400_000 },
  { date: "2026-12-22", in: 27_500_000, out: 14_000_000 },
  { date: "2026-12-26", in: 0, out: 50_000_000 },    // 대출 원금
];

const accounts = [
  { id: "k1", bank: "가람은행", name: "운영", balance: 286_400_000 },
  { id: "k2", bank: "가람은행", name: "급여", balance: 41_300_000 },
  { id: "k3", bank: "나래은행", name: "정기예금", balance: 120_000_000 },
];

const sales = [
  { id: "s1", client: "별빛자동차", month: 60 * M, ytd: 455 * M },
  { id: "s2", client: "하늘전자", month: 40 * M, ytd: 420 * M },
  { id: "s3", client: "푸른시청", month: 30 * M, ytd: 330 * M },
  { id: "s4", client: "들녘식품", month: 0, ytd: 200 * M },
  { id: "s5", client: "바다건설", month: 12 * M, ytd: 116 * M },
];
const purchases = [
  { id: "u1", client: "도담무대", month: 74 * M, ytd: 402 * M },
  { id: "u2", client: "한빛음향", month: 38 * M, ytd: 211 * M },
  { id: "u3", client: "빛나래조명", month: 22 * M, ytd: 133 * M },
  { id: "u4", client: "늘봄케이터링", month: 17 * M, ytd: 96 * M },
  { id: "u5", client: "새솔인쇄", month: 6 * M, ytd: 41 * M },
];

const profit = {
  month: { label: "11월", complete: false, revenue: 142 * M, cost: 123_100_000, depreciation: 2_100_000 },
  ytd: { label: "1~11월 누계", complete: false, revenue: 1_521 * M, cost: 1_341_100_000, depreciation: 23_100_000 },
  depreciationYear: 25_200_000,
};

const evidence: Record<string, EvidenceLine[]> = {};
for (const p of payouts) evidence[`pay-${p.id}`] = lines(p.amount, "2026-11-26", "외상매입금", p.client, "지급 요청");
for (const r of overdue) evidence[`ar-${r.id}`] = lines(r.amount, r.dueDate, "외상매출금", r.client, "세금계산서 발행");
for (const p of projects) evidence[`proj-${p.id}`] = lines(p.actualCost, "2026-11-20", "외주비", p.client, `[${p.id}] 비용`, 3);
for (const x of inItems) evidence[`in-${x.id}`] = lines(x.amount, "2026-11-15", "보통예금", x.label.split(" ")[0], "입금");
for (const x of outItems) evidence[`out-${x.id}`] = lines(x.amount, "2026-11-25", "보통예금", "", x.label);
for (const a of accounts) evidence[`acct-${a.id}`] = lines(a.balance, "2026-11-30", "보통예금", a.bank, `${a.name} 잔액`, 1);

export function makeSample(): ReportModel {
  return structuredClone({
    company: "가나다상사",
    asOf: "2026-11-30",
    sample: true,
    payouts,
    plannedTransfers: [], banks: [],
    fourWeeks: {
      opening: accounts.reduce((a, k) => a + k.balance, 0),
      payDate: "2026-12-04",
      weeks: [
        { from: "2026-11-30", to: "2026-12-06" }, { from: "2026-12-07", to: "2026-12-13" },
        { from: "2026-12-14", to: "2026-12-20" }, { from: "2026-12-21", to: "2026-12-27" },
      ],
      flows,
      expected: [
        { id: "e1", date: "2026-12-18", kind: "들어옴", label: "푸른시청 미수(매출 11/10, 자금계획에 없음)", amount: 44_000_000, cat: "자금계획에 없는 미수" },
        { id: "budget_P2604", project: { code: "P2604", name: "지역 축제 운영" }, date: "2026-12-25", kind: "나감", label: "[P2604] 축제 남은 예산", amount: 15_400_000, cat: BUDGET_CAT, how: [["예산", 30_000_000, "인트라넷 실행가"], ["− 장부 원가", 16_000_000], ["= 남은 예산", 14_000_000, "부가세 별도"], ["= 예상 출금", 15_400_000, "부가세 10.0% 포함"]] },
        { id: "budget_P2609", project: { code: "P2609", name: "도서전 특별관" }, date: "2026-12-25", kind: "나감", label: "[P2609] 도서전 남은 예산", amount: 7_700_000, cat: BUDGET_CAT, how: [["예산", 20_000_000, "인트라넷 실행가"], ["− 장부 원가", 13_000_000], ["= 남은 예산", 7_000_000, "부가세 별도"], ["= 예상 출금", 7_700_000, "부가세 10.0% 포함"]] },
        { id: "e4", date: "2026-12-10", kind: "나감", label: "임차료", amount: 8_000_000, cat: "고정 지출" },
        { id: "e5", date: "2026-12-15", kind: "나감", label: "카드 대금", amount: 12_000_000, cat: "카드 대금" },
        { id: "e6", date: "2026-12-11", kind: "나감", label: "지급 요청(장부에 없음)", amount: 3_300_000, cat: "지급 요청(장부에 없음)" },
      ],
    },
    overdue,
    minCash: 100 * M,
    lastWeek: { payTotal: 24_500_000, opening: 512_300_000, low: 301_000_000, end4w: 340_200_000, overdue: 93_500_000, sales: 98 * M },
    prevMonth: { month: "2026-10", in: 415 * M, out: 438 * M, sales: 179 * M, profit: 28_900_000, end: 482_200_000, overdue: 74_800_000 },
    monthSales: { month: "2026-11", complete: false, sales: 142 * M, invoicesDue },
    lastMonth: (() => { const inTotal = inItems.reduce((a, x) => a + x.amount, 0), outTotal = outItems.reduce((a, x) => a + x.amount, 0), end = months.find((x) => x.month === "2026-11")?.end ?? accounts.reduce((a, k) => a + k.balance, 0);
      return { month: "2026-11", complete: false, inItems, outItems, inTotal, outTotal, start: end - inTotal + outTotal, end }; })(),
    sixMonths: months.filter((m) => m.month >= "2026-12" && m.month <= "2027-05"),
    cashDays: sampleDays(),
    teams,
    profit,
    yearMonths: months.filter((m) => m.month.startsWith("2026")),
    nextYear: months.filter((m) => m.month.startsWith("2027")),
    projects,
    plMonths: [95, 110, 150, 130, 160, 120, 105, 140, 190, 179, 142].map((r, i) => ({
      month: `2026-${String(i + 1).padStart(2, "0")}`, revenue: r * M, cost: [88, 99, 128, 117, 135, 108, 96, 118, 160, 148, 121][i] * M + 2_100_000 })),   // 감가상각비 달마다 2.1백만 포함(합 = profit.ytd.cost)
    advice: [
      { text: "12월 10~11일 급여·외주 대금이 나간 뒤 잔액이 4주 중 가장 낮습니다. 별빛자동차 미수금이 그 전에 들어오는지 확인하세요.", figure: 66_000_000, ref: "ar-r1" },
      { text: "자금계획에 없는 지급 요청이 2건 있습니다. 넣을지 정하세요.", figure: 9_350_000, ref: "req" },
    ],
    checks: [
      { status: "ok", title: "시산표와 계정 잔액", detail: "모든 계정이 같습니다." },
      { status: "ok", title: "전표 차변·대변 합", detail: "모두 같습니다." },
      { status: "unknown", title: "11월 자료", detail: "11월 마감 전이라 아직 다 안 들어왔습니다." },
    ],
    accounts,
    trades: { monthLabel: "11월", ytdLabel: "1~11월", sales, purchases },
    unplannedRequests,
    unreadRequests: [],
    costAccounts: [
      { code: "45100", name: "외주용역비", month: 64 * M, ytd: 700 * M, subs: [
        { code: "45101", name: "무대·구조물", month: 40 * M, ytd: 430 * M },
        { code: "45102", name: "음향·조명", month: 16 * M, ytd: 180 * M },
        { code: "45103", name: "인쇄·출력", month: 8 * M, ytd: 90 * M }] },
      { code: "64300", name: "행사진행비", month: 18 * M, ytd: 190 * M, subs: [
        { code: "64301", name: "현장 F&B", month: 9 * M, ytd: 100 * M },
        { code: "64302", name: "스탭식대", month: 6 * M, ytd: 60 * M },
        { code: "64303", name: "현장 운송", month: 3 * M, ytd: 30 * M }] },
      { code: "80200", name: "급여", month: 31 * M, ytd: 340 * M, subs: [
        { code: "80201", name: "직원급여", month: 27 * M, ytd: 300 * M },
        { code: "80202", name: "상여", month: 4 * M, ytd: 40 * M }] },
      { code: "81900", name: "임차료", month: 4_600_000, ytd: 51 * M, subs: [] },
      { code: "81800", name: "감가상각비", month: 2_100_000, ytd: 23_100_000, subs: [] },
      { code: "81100", name: "복리후생비", month: 3_400_000, ytd: 37 * M, subs: [
        { code: "81101", name: "식대", month: 2_200_000, ytd: 25 * M },
        { code: "81102", name: "경조사", month: 1_200_000, ytd: 12 * M }] },
    ],
    evidence,
  });
}
