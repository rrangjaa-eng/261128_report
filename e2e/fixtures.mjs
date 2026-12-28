// 화면 검사용 가짜 자료. 가상 회사 「가나다상사」(web/src/mock/sample.ts 와 같은 가상 거래처·프로젝트 이름),
// 줄 모양은 web/src/report/fromCalc.test.ts 의 손자료와 같다. 실제 회사·금액·사람과 관계없다.
// 날짜는 검사하는 날 기준(올해 1월 ~ 이번 달)으로 만든다 — 날짜가 지나도 「이번 달」 화면이 비지 않게.

const M = 1_000_000;
const pad = (n) => String(n).padStart(2, "0");

// 가상 프로젝트(코드·이름·거래처·팀). sample.ts 의 이름을 줄여 쓴다.
const PROJECTS = [
  { code: "P01", name: "봄 신제품 발표회", client: "하늘전자", trade: "9001", dept: "[0001]기획1팀", rev: 18 * M, cost: 13 * M },
  { code: "P02", name: "지역 축제 운영", client: "푸른시청", trade: "9002", dept: "[0001]기획1팀", rev: 32 * M, cost: 26 * M },
  { code: "P03", name: "산업 박람회 부스", client: "들녘식품", trade: "9003", dept: "[0002]기획2팀", rev: 14 * M, cost: 10 * M },
  { code: "P04", name: "모터쇼 전시관", client: "별빛자동차", trade: "9004", dept: "[0002]기획2팀", rev: 46 * M, cost: 38 * M },
  { code: "P05", name: "홍보 영상 제작", client: "바다건설", trade: "9005", dept: "[0003]디자인팀", rev: 4 * M, cost: 3 * M },
];
const VENDOR = { trade: "9100", name: "가상외주" };

const j = (d, no, seq, acct, nm, dr, cr, t = "", tn = "", pj = "", dept = "", emp = "") =>
  ({ da_date: d, no_acct: String(no), sq_acttax2: String(seq), cd_acctit: acct, nm_acctit: nm, mn_bungae1: dr, mn_bungae2: cr, nm_gubun_bungae: dr ? "차변" : "대변",
    cd_trade: t, nm_trade: tn, nm_project: pj, nm_remark: "", nm_dept: dept, ...(emp ? { nm_emp: emp } : {}) });
// 가상 직원(사원 코드만, 이름 없음): 부서·달 급여. 합 = 달 600만(예전과 같음). 월간 팀 표의 급여·인원·1인당 영업이익용.
const STAFF = [
  { emp: "[E01]", dept: "[0001]기획1팀", pay: 1.5 * M }, { emp: "[E02]", dept: "[0001]기획1팀", pay: 1.5 * M },
  { emp: "[E03]", dept: "[0002]기획2팀", pay: 1 * M }, { emp: "[E04]", dept: "[0002]기획2팀", pay: 1 * M },
  { emp: "[E05]", dept: "[0009]기획본부", pay: 1 * M },
];

// 임차료 말고 달마다 나가는 작은 판관비(5만 원씩). 계정이 15개보다 많아야 이어 보기·「더 보기」와 「아직 안 편 줄 찾아가기」를 검사할 수 있다.
const SMALL_SGA = [["81100", "복리후생비"], ["81200", "여비교통비"], ["81300", "접대비"], ["81400", "통신비"], ["81500", "수도광열비"], ["81700", "세금과공과금"],
  ["82100", "보험료"], ["82200", "차량유지비"], ["82600", "도서인쇄비"], ["83000", "소모품비"], ["83100", "지급수수료"]];
const SMALL = 50_000, RENT = 1 * M - SMALL * SMALL_SGA.length;   // 합은 달 100만 원

/** 오늘(Date) → 확장 getAll 이 돌려주는 Captures 모양 { 이름: { label, parts: { 열쇠: { at, rows, info? } } } }. */
export function makeCaptures(now = new Date()) {
  // 날짜는 사이트와 같이 서울 날짜로(검사 기계 시간대가 UTC 여도 1일 0~9시·12/31 밤에 어긋나지 않게, 연도 넘어갈 때 점검 #12).
  const kst = new Date(now.getTime() + 9 * 3600 * 1000);
  const Y = kst.getUTCFullYear(), curM = kst.getUTCMonth() + 1;
  const at = now.toISOString();
  const lastDay = (m) => new Date(Date.UTC(Y, m, 0)).getUTCDate();
  const ymd = (m, d) => `${Y}${pad(m)}${pad(Math.min(d, lastDay(m)))}`;
  const rows = [], billed = PROJECTS.map(() => 0);   // billed: 프로젝트마다 장부에 잡힌 매출. 인트라넷 계산서 칸(실제 자료처럼 금액)을 이것과 같게 둔다
  let no = 1, seq = 1, cash = 0, ar = 0;
  const opening = 300 * M;
  for (let m = 1; m <= curM; m++) {
    PROJECTS.forEach((p, i) => {
      if ((m + i) % 2) return;   // 달마다 프로젝트 몇 개만
      const pj = `[W${i + 1}][${p.code}] ${p.name}`, rev = p.rev / 4, cost = p.cost / 4;
      rows.push(j(ymd(m, 5 + i), no, seq++, "10800", "외상매출금", rev, 0, p.trade, p.client, pj, p.dept), j(ymd(m, 5 + i), no++, seq++, "40100", "용역매출", 0, rev, p.trade, p.client, pj, p.dept));
      ar += rev; billed[i] += rev;
      rows.push(j(ymd(m, 12 + i), no, seq++, "45500", "외주용역비", cost, 0, VENDOR.trade, VENDOR.name, pj, p.dept), j(ymd(m, 12 + i), no++, seq++, "10300", "보통예금", 0, cost, VENDOR.trade, VENDOR.name, "", p.dept));
      cash -= cost;
      if (m < curM) {   // 지난 달 매출은 입금됨
        rows.push(j(ymd(m, 25), no, seq++, "10300", "보통예금", rev, 0, p.trade, p.client), j(ymd(m, 25), no++, seq++, "10800", "외상매출금", 0, rev, p.trade, p.client));
        cash += rev; ar -= rev;
      }
    });
    // 판관비(프로젝트 없음): 급여·임차료·작은 비용
    for (const e of STAFF) rows.push(j(ymd(m, 20), no, seq++, "80200", "직원급여", e.pay, 0, "", "", "", e.dept, e.emp));
    rows.push(j(ymd(m, 20), no++, seq++, "10300", "보통예금", 0, 6 * M));
    rows.push(j(ymd(m, 1), no, seq++, "81900", "지급임차료", RENT, 0, "9200", "가상빌딩"), ...SMALL_SGA.map(([a, n]) => j(ymd(m, 1), no, seq++, a, n, SMALL, 0)), j(ymd(m, 1), no++, seq++, "10300", "보통예금", 0, 1 * M, "9200", "가상빌딩"));
    cash -= 7 * M;
    // 영업외수익(이자)
    rows.push(j(ymd(m, 28), no, seq++, "10300", "보통예금", 50_000, 0), j(ymd(m, 28), no++, seq++, "90100", "이자수익", 0, 50_000));
    cash += 50_000;
  }
  const asOf = ymd(curM, kst.getUTCDate());
  const nm = curM === 12 ? 1 : curM + 1, ny = curM === 12 ? Y + 1 : Y;
  const planDate = (d) => `${ny}${pad(nm)}${pad(d)}`;
  // 이번 달 전표는 오늘 입력한 것으로(업무일지 확인할 초안·전표 내역은 입력 일시로 센다).
  const today = `${Y}-${pad(curM)}-${pad(kst.getUTCDate())}`;
  for (const r of rows) if (r.da_date.startsWith(`${Y}${pad(curM)}`)) r.dt_insert = `${today} 09:${pad(Number(r.no_acct) % 60)}:00`;
  // 작년 분개장: 작년에 끝난 가상 프로젝트(올해 표에는 없고 「작년」 표에만) + 해를 넘긴 P01 작년 몫. 차변 합 = 대변 합.
  const OLD = [
    { code: "071", name: "가을 사내 행사", client: "하늘전자", trade: "9001", dept: "[0001]기획1팀", rev: 22 * M, cost: 17 * M },
    { code: "084", name: "연말 시상식", client: "푸른시청", trade: "9002", dept: "[0002]기획2팀", rev: 12 * M, cost: 13 * M },
    { code: "092", name: "제품 체험관", client: "들녘식품", trade: "9003", dept: "[0003]디자인팀", rev: 9 * M, cost: 6 * M },
    { code: "P01", name: PROJECTS[0].name, client: PROJECTS[0].client, trade: PROJECTS[0].trade, dept: PROJECTS[0].dept, rev: 5 * M, cost: 4 * M },
  ];
  const prevRows = [];
  OLD.forEach((p, i) => {
    const d = `${Y - 1}${pad(6 + i)}15`, pj = `[V${i + 1}][${p.code}] ${p.name}`;
    prevRows.push(j(d, 900 + i, 9000 + i * 4, "10800", "외상매출금", p.rev, 0, p.trade, p.client, pj, p.dept), j(d, 900 + i, 9001 + i * 4, "40100", "용역매출", 0, p.rev, p.trade, p.client, pj, p.dept));
    prevRows.push(j(d, 950 + i, 9002 + i * 4, "45500", "외주용역비", p.cost, 0, VENDOR.trade, VENDOR.name, pj, p.dept), j(d, 950 + i, 9003 + i * 4, "10300", "보통예금", 0, p.cost, VENDOR.trade, VENDOR.name, "", p.dept));
  });
  return {
    wehago_journal_prev: { label: "작년 분개장", parts: { [`${Y - 1}`]: { at, rows: prevRows } } },
    wehago_journal: { label: "분개장", parts: { [`${Y}`]: { at, rows } } },
    wehago_trial_balance: { label: "시산표", parts: { t: { at, rows: [
      { cd_acctit: "10300", nm_acctit: "보통예금", llp: opening + cash, rrp: 0 },
      { cd_acctit: "10800", nm_acctit: "외상매출금", llp: ar, rrp: 0 },
    ], info: { 기준일: asOf } } } },
    wehago_opening: { label: "초기이월", parts: { bsflist_01: { at, rows: [
      { cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: opening },
    ] } } },
    wehago_plan_detail: { label: "자금계획", parts: { [`date=${ny}${pad(nm)}&cd_fitem=1`]: { at, rows: [
      { date: planDate(4), yn_inout: "지급", nm_fitem: "외주비", cd_trade: VENDOR.trade, nm_trade: VENDOR.name, mn_fplan: String(3 * M) },
      { date: planDate(10), yn_inout: "입금", nm_fitem: "매출", cd_trade: PROJECTS[0].trade, nm_trade: PROJECTS[0].client, mn_fplan: String(5 * M) },
      { date: planDate(18), yn_inout: "입금", nm_fitem: "매출", cd_trade: PROJECTS[3].trade, nm_trade: PROJECTS[3].client, mn_fplan: String(8 * M) },
    ] } } },
    // 위하고 신용카드 카드사 목록(묶음 6, 2026-12-17: 예전에는 카드 자료가 없어 카드 화면을 고쳐도 검사하지 못했다).
    // ty_trade 15 = 카드사 목록. ty_jungstat 2 = 전표확정(장부에 듦), 1 = 확정가능(장부에 아직 안 듦 → 카드 확정 대기).
    wehago_card: { label: "위하고 신용카드(카드사 매입)", parts: { [`dt_from=${Y}0101&dt_to=${Y}1231&gisu=2`]: { at, rows: [
      { ty_trade: "15", ty_jungstat: "2", da_sbook: ymd(curM, 2), mn_total: String(110000), cd_ctrade: "99601", nm_trade: "가상식당", cd_acctit_cha: "81100", nm_acctit_cha: "복리후생비" },
      { ty_trade: "15", ty_jungstat: "1", da_sbook: ymd(curM, 3), mn_total: String(55000), cd_ctrade: "99601", nm_trade: "가상문구", cd_acctit_cha: "83000", nm_acctit_cha: "소모품비" },
    ] } } },
    intranet_projects: { label: "프로젝트", parts: { p: { at, rows: PROJECTS.map((p, i) => ({ 번호: String(i + 1),
      행사명: `[${p.code}] ${p.name}`, 클라이언트: p.client, 팀: p.dept.replace(/^\[\d+\]/, ""), 행사일: `${Y}-${pad(Math.min(curM, 1 + i * 2))}-10`,
      계산서: billed[i].toLocaleString("en-US"), 견적금액: String(p.rev), 실행가: String(p.cost), pro_num: String(100 + i),
      // 관리팀 승인까지 끝난 프로젝트(장부 전표 없음): 본인이 인트라넷 수익을 확인한 것으로 업무일지에 올라온다(사용자 2026-12-26).
      // 계산서는 나갔는데 장부에 매출이 없어 「계산서가 다른 곳」에 나오는 한 곳이기도 하다.
    })).concat({ 번호: "6", 행사명: "[P06] 사내 교육 영상", 클라이언트: "바다건설", 팀: "디자인팀", 행사일: `${Y}-01-20`, 계산서: "2,000,000", 견적금액: "2,000,000", 실행가: "1,500,000", 수익률: "25%", 관리팀: "승인완료", pro_num: "105" }) } } },
    intranet_payments: { label: "지급", parts: { p: { at, rows: [
      { 번호: "1", 파트너: VENDOR.name, 금액: String(3 * M), 지급예정일: `${ny}-${pad(nm)}-04`, 행사명: `[${PROJECTS[1].code}] ${PROJECTS[1].name}`, pro_num: "101", quo_num: "1" },
      // 장부·자금계획에 없는 거래처(이름으로 잇지 않음) → 점검 「거래처 잇기」와 오늘 할 일 [잇기]
      { 번호: "2", 파트너: "가짜상사(미등록)", 금액: String(1 * M), 지급예정일: `${ny}-${pad(nm)}-04`, 행사명: `[${PROJECTS[1].code}] ${PROJECTS[1].name}`, pro_num: "101", quo_num: "2" },
      // 관리팀 칸 「반려」 = 관리팀이 승인한 요청(단추 글자, 2026-12-04) → 지급 요청 표에 「승인 전 · 관리팀 승인함 · 대표 승인 전」
      { 번호: "3", 파트너: VENDOR.name, 금액: String(2 * M), 지급예정일: `${ny}-${pad(nm)}-11`, 행사명: `[${PROJECTS[1].code}] ${PROJECTS[1].name}`, pro_num: "101", quo_num: "3", 사장님승인: "미승인", 관리팀승인: "반려" },
    ] } } },
  };
}

/** /api/latest 가 돌려주는 백업 파일(web/src/backup/format.ts Backup) — 읽기 전용 보기용. */
export function makeLatest(now = new Date()) {
  return { kind: "report-261128-backup", version: 1, madeAt: now.toISOString(), extension: makeCaptures(now),
    uploads: { upload_fundplan: { label: "자금계획서(엑셀)", parts: { "검사.xlsx": { at: now.toISOString(), rows: [{ a: "1" }, { a: "2" }] } } } } };
}

/** 월/일 → 오늘(서울)에 가장 가까운 해의 YYYY-MM-DD(작년·올해·내년 중). */
export function nearDate(m, d, now = new Date()) {
  const t = Date.parse(new Date(now.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10));
  const y = new Date(t).getUTCFullYear();
  const c = [y - 1, y, y + 1].map((yy) => `${yy}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`);
  return c.reduce((a, b) => (Math.abs(Date.parse(b) - t) < Math.abs(Date.parse(a) - t) ? b : a));
}

/** 메일·드라이브 초안 칸(worklog/inbox.json 모양). */
const inboxAt = new Date(Date.now() - 1000).toISOString(), seoulIsoOf = (t) => new Date(Date.parse(t) + 9 * 3600 * 1000).toISOString().slice(0, 10);
export const INBOX = { version: 1, readAt: inboxAt, projSeen: { 105: seoulIsoOf(inboxAt) }, items: [
  { id: "e2e-mail", from: "메일", kind: "한 일", at: inboxAt, text: "E2E 정산 자료 회신", why: "공단의 정산 자료 제출 요청", how: "가입자별 내역을 대조해 회신", url: "https://mail.google.com/mail/u/0/#all/e2e" },
  { id: "e2e-todo", from: "메일", kind: "할 일", at: inboxAt, text: "E2E 견적서 보내기", url: "https://mail.google.com/mail/u/0/#all/e2e2", due: "2099-01-09" },
  { id: "e2e-doc", from: "드라이브", kind: "한 일", at: inboxAt, text: "E2E 계약서 고침", url: "https://docs.google.com/document/d/e2e" },
] };
