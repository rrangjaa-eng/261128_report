import { describe, it, expect } from "vitest";
import { afterWithholding, parseProjects, projectResults, unbookedPending } from "./projects";
import { line } from "./testdata";
import type { JournalLine } from "./journal";

import { normTradeName } from "./trades";
const C = (n: string) => (n ? `C${normTradeName(n)}` : "");
const L = (d: string, v: string, acct: string, dr: number, cr: number, code: string | null, trade = "", name = "", tcode = C(trade)): JournalLine =>
  ({ ...line(d, v, acct, dr, cr), projectCode: code, tradeName: trade, accountName: name, tradeCode: tcode });

const rows = [
  { 번호: "1", 행사명: "[P1]봄 행사", 클라이언트: "갑", 국: "1국", 팀: "가팀", 행사일: "2026-10-01", 계산서: "", 사전견적: "900", 견적금액: "1,000", 실행가: "600", 수익률: "40%", 대표이사: "승인" },
  { 번호: "2", 행사명: "[P2]여름 행사", 팀: "나팀", 행사일: "2026-11-25", 계산서: "500", 사전견적: "800", 견적금액: "", 실행가: "", 수익률: "", 대표이사: "" },
  { 번호: "3", 행사명: "코드 없는 행사", 팀: "나팀" },
];

describe("parseProjects", () => {
  const r = parseProjects(rows);
  it("행사명 [코드]로 잇고, 견적금액이 비면 사전견적", () => {
    expect(r.items.map((p) => [p.code, p.team, p.quote, p.quoteFrom, p.budget, p.planRate])).toEqual([
      ["P1", "가팀", 1_000, "견적금액", 600, 40],
      ["P2", "나팀", 800, "사전견적", null, null],
    ]);
    expect(r.items[0]).toMatchObject({ name: "봄 행사", client: "갑", eventDate: "20261001", ceoApproved: true });
    expect(r.items[1]!.ceoApproved).toBe(false);
  });
  it("대표이사 칸이 '미승인'·'반려'면 승인 아님, '승인완료'면 승인", () => {
    const at = (v: string) => parseProjects([{ 행사명: "[P9]가", 대표이사: v }]).items[0]!.ceoApproved;
    expect([at("미승인"), at("반려"), at("승인완료"), at("")]).toEqual([false, false, true, false]);
  });
  it("팀장 칸이 '승인완료'일 때만 팀장 승인, 팀장 칸이 없는 예전 자료는 승인으로 본다(사용자 2026-12-02)", () => {
    const at = (v?: string) => parseProjects([{ 행사명: "[P9]가", ...(v === undefined ? {} : { 팀장: v }) }]).items[0]!.leadApproved;
    expect([at("승인완료"), at("미승인"), at(""), at(undefined)]).toEqual([true, false, false, true]);
  });
  it("코드 없는 줄은 따로", () => {
    expect(r.unreadable.length).toBe(1);
  });
});

describe("projectResults (점검 6: 프로젝트 원가 합 + 미지정 = 전사 원가)", () => {
  const lines = [
    L("20261005", "1", "40100", 0, 1_000, "P1"),
    L("20261006", "2", "45100", 300, 0, "P1", "(주)가"),
    L("20261007", "3", "61100", 100, 0, "P1", "", "외주비(도)"),   // 6xx 도급원가 → 원가
    L("20261008", "4", "81100", 50, 0, "P1", "", "복리후생비"),     // 판관비 → 프로젝트 원가 아님
    L("20261009", "5", "45100", 40, 0, null),                      // 미지정 원가
    L("20261010", "6", "40100", 0, 70, null),                      // 미지정 매출
    L("20261011", "7", "45101", 20, 0, "P9"),                       // 인트라넷에 없는 코드(세목 계정)
    L("20261201", "8", "45100", 999, 0, "P1"),                     // 기준일 뒤
  ];
  const payments = [
    { 번호: "11", 행사명: "[P1]봄 행사", 파트너: "가", 금액: "330원" },   // 장부 300 + 부가세 → 이미 장부에 있음
    { 번호: "12", 행사명: "[P1]봄 행사", 파트너: "나", 금액: "200원" },   // 아직 장부에 없음
    { 번호: "13", 행사명: "[P2]여름 행사", 파트너: "다", 금액: "x" },     // 금액 못 읽음
  ];
  const r = projectResults(lines, parseProjects(rows).items, payments, "20261130");
  const p1 = r.projects.find((p) => p.code === "P1")!;
  it("확정 매출·원가·이익·수익률, 계획과 함께", () => {
    expect(p1).toMatchObject({ revenue: 1_000, cost: 400, profit: 600, rate: 0.6 });
    expect(p1.plan).toEqual({ quote: 1_000, budget: 600, profit: 400, rate: 0.4, unbilled: 0 });   // 견적 1,000 − 장부 매출 1,000
    expect(p1.budgetUse).toBeCloseTo(400 / 600);
    expect(p1.evidence.cost).toEqual(["jl:20261006-2-45100-300-0", "jl:20261007-3-61100-100-0"]);
  });
  it("지급 요청 중 장부에 없는 것만 예정 비용(확정 원가와 섞지 않음)", () => {
    expect(p1.pending).toMatchObject({ amount: 200, ids: ["pay:n12"] });
    expect(p1.cost).toBe(400);
    expect(r.unreadablePayments.length).toBe(1);
  });
  it("대표가 반려한 요청은 예정 비용에 넣지 않는다(사용자 2026-12-04)", () => {
    const rej = projectResults(lines, parseProjects(rows).items, [{ 번호: "14", 행사명: "[P1]봄 행사", 파트너: "라", 금액: "200원", 사장님승인: "반려" }], "20261130");
    expect(rej.projects.find((p) => p.code === "P1")!.pending).toMatchObject({ amount: 0, ids: [] });
  });
  it("매출 0 이면 수익률 null, 인트라넷에 없는 코드도 나온다", () => {
    const p9 = r.projects.find((p) => p.code === "P9")!;
    expect(p9).toMatchObject({ revenue: 0, cost: 20, rate: null, inIntranet: false });
    const p2 = r.projects.find((p) => p.code === "P2")!;
    expect(p2).toMatchObject({ revenue: 0, cost: 0, inIntranet: true });
    expect(p2.plan).toEqual({ quote: 800, budget: null, profit: null, rate: null, unbilled: 800 });   // 장부 매출 0
  });
  it("미지정과 점검", () => {
    expect(r.unassigned).toMatchObject({ revenue: 70, cost: 40 });
    expect(r.totals).toEqual({ revenue: 1_070, cost: 460 });
    expect(r.check.status).toBe("ok");
    expect(r.unassignedShare).toEqual({ revenue: 70 / 1_070, cost: 40 / 460 });
  });
});

describe("parseProjects 리뷰 반영", () => {
  it("견적금액이 적혀 있는데 못 읽으면 사전견적으로 바꾸지 않고 null + warnings", () => {
    const p = parseProjects([{ 행사명: "[A]a", 견적금액: "12,000,000원(VAT별도)", 사전견적: "9,000,000" }]).items[0]!;
    expect(p.quote).toBeNull();
    expect(p.quoteFrom).toBeNull();
    expect(p.warnings[0]).toMatch(/견적금액/);
  });
});

describe("지급 요청 ↔ 장부: 후보가 여럿이면 맞추지 않고 확인 필요", () => {
  it("같은 프로젝트·이름·금액 원가 줄이 둘이면 ambiguous", () => {
    const lines = [L("20261101", "1", "45100", 300, 0, "P1", "가"), L("20261102", "2", "45100", 300, 0, "P1", "가")];
    const r = projectResults(lines, parseProjects(rows).items, [{ 번호: "5", 행사명: "[P1]a", 파트너: "가", 금액: "300" }], "20261130");
    const p1 = r.projects.find((p) => p.code === "P1")!;
    expect(p1.pending).toMatchObject({ amount: 0, ids: [] });
    expect(p1.ambiguous).toEqual(["pay:n5"]);
  });
});

describe("지급 요청 ↔ 장부: 후보 여럿 좁히기(같은 프로젝트·거래처코드·금액, 요청 수 = 줄 수)", () => {
  const two = [L("20261101", "1", "45100", 300, 0, "P1", "가", "", "X1"), L("20261201", "2", "45100", 300, 0, "P1", "가", "", "X1")];
  const req = (no: string, reg: string) => ({ 번호: no, 행사명: "[P1]a", 파트너: "가", 금액: "300", 등록일: reg });
  it("요청 2건 ↔ 원가 줄 2줄이면 둘 다 장부에 있음. 등록일 순 ↔ 전표일 순으로 짝", () => {
    const r = projectResults(two, parseProjects(rows).items, [req("6", "2026-11-25 10:00:00"), req("5", "2026-10-25 10:00:00")], "20261231");
    expect(r.projects.find((p) => p.code === "P1")!.ambiguous).toEqual([]);
    expect(r.matched.map((m) => [m.payId, m.line.date]).sort()).toEqual([["pay:n5", "20261101"], ["pay:n6", "20261201"]]);
  });
  it("요청이 줄보다 많거나 적으면 그대로 확인 필요", () => {
    const three = projectResults(two, parseProjects(rows).items, [req("5", "2026-10-25"), req("6", "2026-11-25"), req("7", "2026-11-26")], "20261231");
    expect(three.projects.find((p) => p.code === "P1")!.ambiguous).toEqual(["pay:n5", "pay:n6", "pay:n7"]);
    const one = projectResults(two, parseProjects(rows).items, [req("5", "2026-10-25")], "20261231");
    expect(one.projects.find((p) => p.code === "P1")!.ambiguous).toEqual(["pay:n5"]);
  });
});

describe("지급 요청 ↔ 장부: 거래처코드로 맞춤", () => {
  it("파트너 이름으로 코드를 찾고, 같은 프로젝트·금액·코드인 원가 줄이면 장부에 있음(장부 이름이 달라도)", () => {
    const lines = [L("20261101", "1", "45100", 300, 0, "P1", "가 상사", "", "X1"), L("20261001", "9", "25300", 0, 1, null, "가", "", "X1")];
    const r = projectResults(lines, parseProjects(rows).items, [{ 번호: "5", 행사명: "[P1]a", 파트너: "가", 금액: "330" }], "20261130");
    expect(r.projects.find((p) => p.code === "P1")!.pending.amount).toBe(0);
  });
  it("이름에 코드가 여럿이라 거래처를 못 정해도, 같은 프로젝트·금액 원가 줄이 하나뿐이면 그 줄(프로젝트 코드 + 금액이 열쇠)", () => {
    const ls = [L("20261101", "1", "45100", 300, 0, "P1", "가", "", "X2"), L("20261001", "9", "25300", 0, 1, null, "가", "", "X1")];
    const r = projectResults(ls, parseProjects(rows).items, [{ 번호: "5", 행사명: "[P1]a", 파트너: "가", 금액: "300" }], "20261130");
    expect(r.projects.find((p) => p.code === "P1")!.ambiguous).toEqual([]);
    expect(r.matched.map((x) => x.payId)).toEqual(["pay:n5"]);
    // 같은 금액 줄이 둘이면 확인 필요
    const two = [...ls, L("20261102", "2", "45100", 300, 0, "P1", "가", "", "X3")];
    expect(projectResults(two, parseProjects(rows).items, [{ 번호: "5", 행사명: "[P1]a", 파트너: "가", 금액: "300" }], "20261130").projects.find((p) => p.code === "P1")!.ambiguous).toEqual(["pay:n5"]);
  });
  it("÷1.1 끝수가 1원 안쪽으로 달라도 같은 금액(87,909 vs 96,700÷1.1=87,909.09)", () => {
    const lines = [L("20261101", "1", "45100", 87_910, 0, "P1", "가 상사", "", "X1"), L("20261001", "9", "25300", 0, 1, null, "가", "", "X1")];
    const r = projectResults(lines, parseProjects(rows).items, [{ 번호: "5", 행사명: "[P1]a", 파트너: "가", 금액: "96,700" }], "20261130");
    expect(r.projects.find((p) => p.code === "P1")!.pending.amount).toBe(0);
  });
  it("원천세를 뗀 금액으로 요청한 것도 같은 건(800,000 − 3.3% = 773,600)", () => {
    expect(afterWithholding(800_000, 0.03, 0.1)).toBe(773_600);
    expect(afterWithholding(3_583_860, 0.03, 0.1)).toBe(3_465_600);
    expect(afterWithholding(1_000_000, 0.08, 0.1)).toBe(912_000);
    const lines = [L("20261101", "1", "45100", 800_000, 0, "P1", "가 상사", "", "X1"), L("20261001", "9", "25300", 0, 1, null, "가", "", "X1")];
    const r = projectResults(lines, parseProjects(rows).items, [{ 번호: "5", 행사명: "[P1]a", 파트너: "가", 금액: "773,600" }], "20261130");
    expect(r.projects.find((p) => p.code === "P1")!.pending.amount).toBe(0);
  });
  it("장부·자금계획에 없는 이름이면 장부에 없는 요청(예정 비용)", () => {
    const r = projectResults([], parseProjects(rows).items, [{ 번호: "6", 행사명: "[P1]a", 파트너: "처음 보는 곳", 금액: "110" }], "20261130");
    expect(r.projects.find((p) => p.code === "P1")!.pending).toMatchObject({ amount: 110, ids: ["pay:n6"] });
  });
});

describe("검수 반영: 프로젝트 코드·금액이 기준, 이름은 좁히기만", () => {
  const ps = parseProjects([{ 번호: "1", 행사명: "[P1]봄", pro_num: "101" }, { 번호: "2", 행사명: "[P2]여름", pro_num: "102" }]).items;
  it("이름이 표에 없어도 같은 프로젝트·금액 원가 줄이 하나 있으면 장부에 있는 요청(예정 비용 아님)", () => {
    const ls = [L("20261101", "1", "45100", 300, 0, "P1", "가 상사", "", "X1")];
    const r = projectResults(ls, ps, [{ 번호: "7", 행사명: "[P1]a", 파트너: "표기 다른 이름", 금액: "330" }], "20261130");
    const p1 = r.projects.find((p) => p.code === "P1")!;
    expect(p1.pending).toMatchObject({ amount: 0, ids: [] });
    expect(p1.ambiguous).toEqual([]);
    expect(r.matched.map((x) => x.payId)).toEqual(["pay:n7"]);
  });
  it("이름으로 찾은 코드와 다른 코드의 줄만 있으면 확인 필요", () => {
    const ls = [L("20261101", "1", "45100", 300, 0, "P1", "나", "", "X2"), L("20261001", "9", "25300", 0, 1, null, "가", "", "X1")];
    const r = projectResults(ls, ps, [{ 번호: "8", 행사명: "[P1]a", 파트너: "가", 금액: "300" }], "20261130");
    expect(r.projects.find((p) => p.code === "P1")!.ambiguous).toEqual(["pay:n8"]);
  });
  it("요청의 프로젝트는 pro_num 으로, 행사명 [코드]와 다르면 확인 필요 목록", () => {
    const r = projectResults([], ps, [{ 번호: "9", 행사명: "", pro_num: "102", 파트너: "가", 금액: "100" }, { 번호: "10", 행사명: "[P1]a", pro_num: "102", 파트너: "가", 금액: "100" }], "20261130");
    expect(r.projects.find((p) => p.code === "P2")!.pending).toMatchObject({ amount: 100, ids: ["pay:n9"] });
    expect(r.projectConflicts).toEqual(["pay:n10"]);
  });
});

describe("대표 승인까지 끝난 지급 요청 = 이미 출금됨(사용자 규칙 2026-11-30)", () => {
  it("장부에서 못 찾았어도 날짜와 상관없이 예정 비용에 넣지 않고 stalePayments 로 알림, 승인 전만 예정 비용", () => {
    const pays = [
      { 번호: "21", 행사명: "[P1]a", 파트너: "가", 금액: "500", 지급요청일: "2026.12.20", 사장님승인: "수락완료" },
      { 번호: "22", 행사명: "[P1]a", 파트너: "나", 금액: "700", 지급요청일: "2026.12.20", 사장님승인: "미승인" },
    ];
    const r = projectResults([], parseProjects(rows).items, pays, "20261130");
    expect(r.projects.find((p) => p.code === "P1")!.pending).toMatchObject({ amount: 700, ids: ["pay:n22"] });
    expect(r.stalePayments.map((x) => x.id)).toEqual(["pay:n21"]);
  });
  it("원가 줄 금액이 끝수로 달라도 같은 프로젝트 코드·꼭 같은 금액의 미지급금 줄이 있으면 장부에 있음(2026-12-02)", () => {
    const pays = [
      { 번호: "31", 행사명: "[P1]a", 파트너: "가", 금액: "405000", 사장님승인: "수락완료" },
      { 번호: "32", 행사명: "[P1]a", 파트너: "가", 금액: "405000", 사장님승인: "수락완료" },
      { 번호: "33", 행사명: "[P2]b", 파트너: "가", 금액: "405000", 사장님승인: "수락완료" },
    ];
    // 원가 368,175 + 부가세 36,825 = 미지급금 405,000 (÷1.1 이면 368,182). P1 에만 미지급금 줄 하나.
    const ls = [L("20261007", "1", "45100", 368175, 0, "P1", "가"), L("20261007", "1", "25300", 0, 405000, "P1", "가")];
    const r = projectResults(ls, parseProjects(rows).items, pays, "20261130");
    expect(r.bookedByLiability.map((x) => x.payId)).toEqual(["pay:n31"]);
    expect(r.stalePayments.map((x) => x.id)).toEqual(["pay:n32", "pay:n33"]);
  });
  it("같은 프로젝트·같은 거래처 코드 요청 여러 건의 합이 미지급금 한 줄과 꼭 같으면 함께 장부에 있음", () => {
    const pays = [
      { 번호: "41", 행사명: "[P1]a", 파트너: "가", 금액: "9570000", 사장님승인: "수락완료" },
      { 번호: "42", 행사명: "[P1]a", 파트너: "가", 금액: "1958000", 사장님승인: "수락완료" },
      { 번호: "43", 행사명: "[P1]a", 파트너: "가", 금액: "88000", 사장님승인: "수락완료" },
      { 번호: "44", 행사명: "[P1]a", 파트너: "가", 금액: "5000", 사장님승인: "수락완료" },
    ];
    const ls = [L("20261001", "1", "45100", 10560000, 0, "P1", "가"), L("20261001", "1", "25300", 0, 11616000, "P1", "가"),
      L("20261020", "2", "25300", 11616000, 0, "P1", "가")];
    const r = projectResults(ls, parseProjects(rows).items, pays, "20261130");
    expect(r.bookedByLiability.map((x) => x.payId).sort()).toEqual(["pay:n41", "pay:n42", "pay:n43"]);
    expect(r.bookedByLiability[0]!.line.debit).toBe(11616000);
    expect(r.stalePayments.map((x) => x.id)).toEqual(["pay:n44"]);
  });
  it("합이 맞는 묶음이 둘 이상이면 잇지 않음", () => {
    const pays = ["51", "52", "53"].map((n) => ({ 번호: n, 행사명: "[P1]a", 파트너: "가", 금액: "100", 사장님승인: "수락완료" }));
    const ls = [L("20261001", "1", "25300", 200, 0, "P1", "가")];
    const r = projectResults(ls, parseProjects(rows).items, pays, "20261130");
    expect(r.bookedByLiability).toEqual([]);
    expect(r.stalePayments).toHaveLength(3);
  });
});

describe("지급 요청 ↔ 장부: 프로젝트 안에서 줄 고르기(2026-12-02)", () => {
  const ps = parseProjects(rows).items;
  const R = (l: JournalLine, remark: string): JournalLine => ({ ...l, remark });
  it("같은 날 같은 거래처코드·계정에 금액이 반대인 음수 줄이 있으면 취소된 줄은 후보에서 빼고 남은 한 줄과 잇는다", () => {
    const ls = [L("20261101", "50002", "45100", 300, 0, "P1", "가", "", "X1"), L("20261101", "50003", "45100", -300, 0, "P1", "가", "", "X1"), L("20261101", "50004", "45100", 300, 0, "P1", "가", "", "X1")];
    const r = projectResults(ls, ps, [{ 번호: "5", 행사명: "[P1]a", 파트너: "가", 금액: "330" }], "20261130");
    expect(r.projects.find((p) => p.code === "P1")!.ambiguous).toEqual([]);
    expect(r.matched.map((m) => [m.payId, m.line.voucher])).toEqual([["pay:n5", "50004"]]);
    expect(r.projects.find((p) => p.code === "P1")!.cost).toBe(300);
  });
  it("음수 줄이 다른 날이어도 줄 하나는 취소된 것이라 남은 한 줄과 잇는다(두 줄이 다 살아 있는 것으로 보지 않음, 2026-12-29)", () => {
    const ls = [L("20261101", "50002", "45100", 300, 0, "P1", "가", "", "X1"), L("20261105", "50003", "45100", -300, 0, "P1", "가", "", "X1"), L("20261101", "50004", "45100", 300, 0, "P1", "가", "", "X1")];
    const r = projectResults(ls, ps, [{ 번호: "5", 행사명: "[P1]a", 파트너: "가", 금액: "330" }], "20261130");
    expect(r.projects.find((p) => p.code === "P1")!.ambiguous).toEqual([]);
    expect(r.matched).toHaveLength(1); expect(r.projects.find((p) => p.code === "P1")!.cost).toBe(300);
  });
  it("원천세 줄(거래처 사업소득·기타소득)은 적요 끝의 이름이 파트너에 있는 줄과 잇고, 다른 사람 줄은 잡지 않는다", () => {
    const ls = [R(L("20261101", "1", "45100", 500000, 0, "P1", "사업소득", "", "147"), "사업소득정산_가나다"), R(L("20261108", "1", "45100", 500000, 0, "P1", "기타소득", "", "148"), "행사강연료_라마바")];
    const pays = [{ 번호: "9", 행사명: "[P1]a", 파트너: "강사_라마바", 금액: "483500" }, { 번호: "8", 행사명: "[P1]a", 파트너: "강사_가나다", 금액: "483500" }];
    const r = projectResults(ls, ps, pays, "20261130");
    expect(r.matched.map((m) => [m.payId, m.line.date]).sort()).toEqual([["pay:n8", "20261101"], ["pay:n9", "20261108"]]);
  });
  it("법인카드로 낸 요청은 장부 거래처(가맹점)와 코드가 달라도 같은 프로젝트·금액 줄이 하나면 잇는다", () => {
    const ls = [L("20261101", "1", "45100", 300, 0, "P1", "호텔", "", "X2"), L("20261001", "9", "25300", 0, 1, null, "법인카드(1234)", "", "X9")];
    const r = projectResults(ls, ps, [{ 번호: "8", 행사명: "[P1]a", 파트너: "법인카드(1234)", 금액: "330" }], "20261130");
    expect(r.matched.map((m) => m.payId)).toEqual(["pay:n8"]);
  });
  it("대표 승인 끝난 요청을 미지급금 줄로 찾을 때 거래처코드가 다른 줄은 잇지 않는다", () => {
    const ls = [L("20261101", "1", "25300", 0, 330, "P1", "나", "", "X2"), L("20261001", "9", "25300", 0, 1, null, "가", "", "X1")];
    const r = projectResults(ls, ps, [{ 번호: "8", 행사명: "[P1]a", 파트너: "가", 금액: "330", 사장님승인: "수락완료" }], "20261130");
    expect(r.bookedByLiability).toEqual([]);
    expect(r.stalePayments.map((s) => s.id)).toEqual(["pay:n8"]);
  });
});

describe("행사일 기간 꼴(2026-12-17 실제: 「2027.02.01-2027.02.01」)", () => {
  it("기간이면 끝나는 날을 행사일로 읽는다(해 넘김·여러 해 포함)", () => {
    const ev = (d: string) => parseProjects([{ 행사명: "[P1]가", 행사일: d }]).items[0]!.eventDate;
    expect(ev("2027.02.01-2027.02.01")).toBe("20270201");
    expect(ev("2027.07.04-2027.07.05")).toBe("20270705");
    expect(ev("2028.12.30 - 2029.01.02")).toBe("20290102");
    expect(ev("2030.02.28~2030.03.01")).toBe("20300301");
    expect(ev("2029.12.31")).toBe("20291231");
  });
  it("끝나는 날이 시작보다 앞서거나 달력에 없으면 모름", () => {
    const ev = (d: string) => parseProjects([{ 행사명: "[P1]가", 행사일: d }]).items[0]!.eventDate;
    expect(ev("2027.03.01-2027.02.01")).toBeNull();
    expect(ev("2027.02.01-2027.02.30")).toBeNull();
  });
  it("시작하는 날도 함께 읽는다(하루짜리는 시작 = 끝, 모르면 둘 다 모름 — 차이 목록의 「행사 시작 전」, 2026-12-17)", () => {
    const st = (d: string) => { const p = parseProjects([{ 행사명: "[P1]가", 행사일: d }]).items[0]!; return [p.eventStart, p.eventDate]; };
    expect(st("2028.12.30 - 2029.01.02")).toEqual(["20281230", "20290102"]);
    expect(st("2029.12.31")).toEqual(["20291231", "20291231"]);
    expect(st("2027.03.01-2027.02.01")).toEqual([null, null]);
    expect(st("")).toEqual([null, null]);
  });
});

describe("projectResults plTo — 손익은 넣은 전표 전부, 남은 예산 바탕(wholeToday)은 asOf(사용자 카드 2026-12-17)", () => {
  for (const y of [2026, 2027, 2028, 2029, 2030]) {
    it(`${y}년: 기준일 뒤 그해 원가 줄은 cost·whole·전사 합에만, wholeToday 와 다음 해 줄은 빼고`, () => {
      const projects = parseProjects([{ 행사명: "[P1]가", 팀: "가팀", 행사일: `${y}-12-01`, 견적금액: "1,000", 실행가: "600" }]).items;
      const lines = [
        L(`${y}1201`, "1", "40100", 0, 1_000, "P1", "갑"),
        L(`${y}1210`, "2", "45100", 100, 0, "P1", "을"),
        L(`${y}1218`, "3", "45100", 50, 0, "P1", "을"),
        L(`${y}1219`, "4", "45100", 7, 0, null, "병"),
        L(`${y + 1}0105`, "5", "45100", 999, 0, "P1", "을"),
      ];
      const r = projectResults(lines, projects, [], `${y}1217`, null, {}, `${y}1219`);
      const p = r.projects.find((x) => x.code === "P1")!;
      expect([p.revenue, p.cost, p.profit]).toEqual([1_000, 150, 850]);
      expect([p.whole.revenue, p.whole.cost]).toEqual([1_000, 150]);
      expect(p.wholeToday).toEqual({ revenue: 1_000, cost: 100 });
      expect([r.unassigned.cost, r.totals.cost]).toEqual([7, 157]);
      expect(r.check.status).toBe("ok");
      const base = projectResults(lines, projects, [], `${y}1217`, null, {});
      expect(base.projects.find((x) => x.code === "P1")!.cost).toBe(100);
    });
  }
});

describe("projectResults plTo — 미리 넣은 원가 줄에 이미 들어간 요청(matchedAhead, 사용자 카드 2026-12-17)", () => {
  for (const y of [2026, 2027, 2028, 2029, 2030]) {
    it(`${y}년: 승인 전 요청은 자금용 pending 에 남기고 ahead 표시, 대표 승인 끝난 요청은 못 찾음에서 빠짐`, () => {
      const projects = parseProjects([{ 행사명: "[P1]가", 행사일: `${y}-12-01`, 실행가: "1,000" }]).items;
      const lines = [L(`${y}1210`, "1", "45100", 600, 0, "P1", "을"), L(`${y}1220`, "2", "45100", 300, 0, "P1", "병"), L(`${y}1221`, "3", "45100", 50, 0, "P1", "정")];
      const pays = [
        { 번호: "1", 행사명: "[P1]가", 파트너: "병", 금액: "330" },
        { 번호: "2", 행사명: "[P1]가", 파트너: "정", 금액: "55", 사장님승인: "수락완료" },
      ];
      const r = projectResults(lines, projects, pays, `${y}1217`, null, {}, `${y}1221`);
      const p = r.projects[0]!;
      expect(p.pending.amount).toBe(330);
      expect(p.pending.items.map((q) => !!q.ahead)).toEqual([true]);
      expect(r.matchedAhead.map((m) => m.line.date)).toEqual([`${y}1220`, `${y}1221`]);
      expect(r.stalePayments).toEqual([]);
      const base = projectResults(lines, projects, pays, `${y}1217`, null, {});
      expect(base.matchedAhead).toEqual([]);
      expect(base.stalePayments.length).toBe(1);
      expect(base.projects[0]!.pending.items.map((q) => !!q.ahead)).toEqual([false]);
    });
  }
});

describe("프로젝트 수익률: 장부 원가 0원 이하면 비움(사용자 카드 2026-12-23)", () => {
  it("환불로 원가가 마이너스인 프로젝트는 rate·whole.rate 가 null, 금액은 장부 그대로", () => {
    const projects = parseProjects([{ 행사명: "[M]환불", 행사일: "2026-10-01" }]).items;
    const r = projectResults([L("20261001", "1", "40100", 0, 100, "M"), L("20261002", "2", "45100", -20, 0, "M")], projects, [], "20261130").projects.find((x) => x.code === "M")!;
    expect([r.revenue, r.cost, r.profit, r.rate, r.whole.rate]).toEqual([100, -20, 120, null, null]);
  });
});

describe("승인 전 요청의 미지급금이 장부에 있는지(2026-12-27)", () => {
  // 원가 줄은 금액이 달라(판관비로 적었거나 부가세가 1/11 이 아님) 못 잇지만 같은 프로젝트·거래처·금액의 미지급금을 세운 줄이 있는 것.
  const pay = (id: string, over = {}) => ({ 번호: id, 행사명: "[P1]봄 행사", 파트너: "을", 금액: "330", 등록일: "2026-11-20", ...over });
  const liab = (v: string, d = "20261118") => [L(d, v, "81100", 330, 0, "P1", "을", "복리후생비"), L(d, v, "25300", 0, 330, "P1", "을", "미지급금")];
  const run = (ls: JournalLine[], ps: Record<string, string>[]) => projectResults(ls, parseProjects(rows).items, ps, "20261130").projects.find((p) => p.code === "P1")!;
  it("미지급금 줄이 있으면 liab 표시만 하고 자금 전망에 쓰는 pending 금액은 그대로", () => {
    const p = run(liab("1"), [pay("1")]);
    expect(p.pending.amount).toBe(330);
    expect(p.pending.items.map((q) => !!q.liab)).toEqual([true]);
    expect(unbookedPending(p)).toEqual([]);
  });
  it("미지급금이 하나인데 요청이 둘이면 하나만 장부에 있는 것", () => {
    expect(unbookedPending(run(liab("1"), [pay("1"), pay("2")])).length).toBe(1);
  });
  it("다른 요청과 이미 이어진 전표의 미지급금은 쓰지 않는다(매달 같은 금액)", () => {
    const oct = [L("20261018", "9", "45500", 300, 0, "P1", "을", "외주용역비"), L("20261018", "9", "13500", 30, 0, "P1", "을", "부가세대급금"), L("20261018", "9", "25300", 0, 330, "P1", "을", "미지급금")];
    const p = run(oct, [pay("1", { 사장님승인: "수락완료", 등록일: "2026-10-15" }), pay("2")]);
    expect(unbookedPending(p).map((q) => q.id)).toEqual(["pay:n2"]);
  });
  it("승인 끝난 요청이 갚은 줄로 이어졌으면 그 미지급금은 남은 것으로 세지 않는다", () => {
    const paid = [...liab("1", "20261018"), L("20261030", "3", "25300", 330, 0, "P1", "을", "미지급금")];
    const p = run(paid, [pay("1", { 사장님승인: "수락완료", 등록일: "2026-10-15" }), pay("2")]);
    expect(unbookedPending(p).map((q) => q.id)).toEqual(["pay:n2"]);
  });
  it("요청과 이어지지 않은 출금으로 이미 갚았거나, 음수 전표·반대 전표로 취소한 미지급금은 남은 것이 아니다", () => {
    const again = [pay("2")], left = (ls: JournalLine[]) => unbookedPending(run(ls, again)).length;
    expect(left([...liab("1", "20260310"), L("20260410", "3", "25300", 330, 0, "P1", "을", "미지급금")])).toBe(1);
    expect(left([...liab("1"), L("20261118", "2", "25300", 0, -330, "P1", "을", "미지급금")])).toBe(1);
    expect(left([...liab("1"), L("20261119", "2", "25300", 330, 0, "P1", "을", "미지급금")])).toBe(1);
    // 옛것은 갚고 새로 선 것이 남았으면 장부에 있는 것
    expect(left([...liab("1", "20260310"), L("20260410", "3", "25300", 330, 0, "P1", "을", "미지급금"), ...liab("5")])).toBe(0);
  });
  it("여러 미지급금을 한 번에 묶어 갚은 것도 끝난 것으로 본다(금액이 딱 맞는 지급이 먼저, 나머지는 먼저 세운 것부터)", () => {
    const L2 = (d: string, v: string, dr: number, cr: number) => L(d, v, "25300", dr, cr, "P1", "을", "미지급금");
    const left = (ls: JournalLine[]) => unbookedPending(run(ls, [pay("2")])).length;
    expect(left([...liab("1", "20260310"), ...liab("2", "20260410"), L2("20260510", "3", 660, 0)])).toBe(1);
    expect(left([...liab("1", "20260310"), ...liab("2", "20260410"), L2("20260510", "3", 660, 0), ...liab("5")])).toBe(0);   // 묶어 갚은 뒤 새로 선 것은 남아 있다
    expect(left([...liab("1", "20260910"), L2("20261010", "2", 0, 500), L2("20261110", "3", 500, 0)])).toBe(0);   // 다른 금액을 딱 맞게 갚은 것은 이 미지급금과 상관없다
    expect(left([...liab("1", "20260910"), L2("20261010", "2", 100, 0)])).toBe(0);   // 일부만 갚은 것은 아직 남은 것
  });
  it("한 전표에 여러 거래처가 있어도 다른 거래처의 요청 때문에 빠지지 않는다", () => {
    const both = [...liab("1"), L("20261118", "1", "45500", 500, 0, "P1", "병", "외주용역비"), L("20261118", "1", "25300", 0, 500, "P1", "병", "미지급금")];
    expect(unbookedPending(run(both, [pay("1"), pay("2", { 파트너: "병", 금액: "500", 사장님승인: "수락완료" })]))).toEqual([]);
  });
  it("거래처나 프로젝트가 다르면 없는 것", () => {
    const known = L("20260101", "8", "81100", 1, 0, "P2", "을", "복리후생비");
    expect(unbookedPending(run([...liab("1").map((l) => ({ ...l, tradeCode: C("병"), tradeName: "병" })), known], [pay("1")])).length).toBe(1);
    expect(unbookedPending(run(liab("1").map((l) => ({ ...l, projectCode: "P2" })), [pay("1")])).length).toBe(1);
  });
  // 판관비로만 적고 미지급금이 없는 것(바로 지급). 원가 줄·미지급금만 보면 장부에 없는 요청으로 남는다(2026-12-29).
  const sga = (v: string, debit = 300, over: Partial<JournalLine> = {}) => ({ ...L("20261118", v, "81100", debit, 0, "P1", "을", "복리후생비"), ...over });
  const open = (ls: JournalLine[], ps: Record<string, string>[]) => unbookedPending(run(ls, ps)).map((q) => q.id);
  it("판관비로만 적은 요청도 장부에 있는 것. 줄 하나는 요청 하나에만", () => {
    expect(open([sga("1")], [pay("1")])).toEqual([]);
    expect(open([sga("1")], [pay("1"), pay("2")])).toHaveLength(1);
    expect(open([sga("1"), sga("2")], [pay("1")])).toEqual(["pay:n1"]);   // 어느 줄인지 못 정하면 잇지 않는다
  });
  it("거래처·프로젝트·금액이 다르거나 취소된 판관비 줄은 잇지 않는다", () => {
    expect(open([sga("1", 300, { tradeCode: C("병"), tradeName: "병" }), L("20260101", "8", "81100", 1, 0, "P2", "을", "복리후생비")], [pay("1")])).toEqual(["pay:n1"]);
    expect(open([sga("1", 300, { projectCode: "P2" })], [pay("1")])).toEqual(["pay:n1"]);
    expect(open([sga("1", 299)], [pay("1")])).toEqual(["pay:n1"]);
    expect(open([sga("1"), sga("2", -300)], [pay("1")])).toEqual(["pay:n1"]);
  });
  it("대표 승인이 끝난 요청이 그 판관비 줄이면 장부에서 찾은 것이고, 승인 전 요청은 그 줄을 쓰지 않는다", () => {
    const paid = pay("1", { 사장님승인: "수락완료" }), r = projectResults([sga("1")], parseProjects(rows).items, [pay("2"), paid], "20261130");
    expect(r.stalePayments).toEqual([]);
    expect(r.bookedByLiability.map((x) => x.payId)).toEqual(["pay:n1"]);
    expect(unbookedPending(r.projects.find((p) => p.code === "P1")!).map((q) => q.id)).toEqual(["pay:n2"]);
  });
  const res = (ls: JournalLine[], ps: Record<string, string>[], asOf = "20261130", plTo?: string) => projectResults(ls, parseProjects(rows).items, ps, asOf, null, {}, plTo);
  const at = (d: string, l: JournalLine): JournalLine => ({ ...l, date: d });
  const owe = (v: string, credit: number, d = "20261118") => L(d, v, "25300", 0, credit, "P1", "을", "미지급금");
  const paid = (id: string, over = {}) => pay(id, { 사장님승인: "수락완료", ...over });
  for (const [name, acct] of [["판관비", "81100"], ["원가", "45500"]] as const) {
    const x = (v: string, dr: number, cr = 0, over: Partial<JournalLine> = {}): JournalLine => ({ ...L("20261118", v, acct, dr, cr, "P1", "을", "비용"), ...over });
    it(`취소된 ${name} 줄은 다른 날 음수·대변으로 되돌린 것·거래처코드가 없는 것도 알아본다`, () => {
      expect(open([x("1", 300), at("20261125", x("5", -300))], [pay("1")])).toEqual(["pay:n1"]);
      expect(open([x("1", 300), at("20261125", x("5", 0, 300))], [pay("1")])).toEqual(["pay:n1"]);
      expect(open([x("1", 300, 0, { tradeCode: "" }), x("2", -300, 0, { tradeCode: "" })], [pay("1")])).toEqual(["pay:n1"]);
      // 취소하고 다시 적은 것은 새 줄이 그 요청의 것. 취소보다 뒤에 적은 줄은 취소된 것이 아니다.
      expect(open([x("1", 300), at("20261125", x("5", -300)), at("20261126", x("6", 300))], [pay("1")])).toEqual([]);
      expect(open([at("20261101", x("1", -300)), x("2", 300)], [pay("1")])).toEqual([]);
    });
    it(`요청 등록일보다 90일 넘게 앞선 ${name} 전표는 그 요청의 것이 아니다`, () => {
      expect(open([at("20260710", x("1", 300))], [pay("1")])).toEqual(["pay:n1"]);
      expect(open([at("20260825", x("1", 300))], [pay("1")])).toEqual([]);
      expect(open([at("20260710", x("1", 300))], [pay("1", { 등록일: "" })])).toEqual([]);
    });
  }
  it("등록일보다 90일 넘게 앞선 미지급금도 그 요청의 것이 아니다", () => {
    expect(open([owe("1", 330, "20260710")], [pay("1")])).toEqual(["pay:n1"]);
    expect(res([owe("1", 330, "20260710")], [paid("1")]).stalePayments.map((q) => q.id)).toEqual(["pay:n1"]);
  });
  it("같은 전표에 합친 미지급금이 있어도 판관비 줄로 잇는다(미지급금 금액으로는 어느 요청인지 못 정함)", () => {
    const two = [sga("1"), sga("1", 500), owe("1", 880)];
    expect(open(two, [pay("1")])).toEqual([]);
    expect(res([...two, L("20261125", "7", "25300", 880, 0, "P1", "을", "미지급금")], [paid("1")]).stalePayments).toEqual([]);
    // 합친 미지급금을 이미 다 갚았으면 승인 전 요청의 것이 아니다
    expect(open([...two, L("20261125", "7", "25300", 880, 0, "P1", "을", "미지급금")], [pay("1")])).toEqual(["pay:n1"]);
  });
  it("거래처 이름을 못 찾아도 맞는 판관비 줄이 하나면 잇고, 그 미지급금을 이미 갚았으면 잇지 않는다", () => {
    const one = [sga("1"), owe("1", 330)];
    expect(open(one, [pay("1", { 파트너: "모르는 이름" })])).toEqual([]);
    expect(open([...one, L("20261125", "7", "25300", 330, 0, "P1", "을", "미지급금")], [pay("1", { 파트너: "모르는 이름" })])).toEqual(["pay:n1"]);
  });
  it("같은 거래처·금액의 요청 수와 판관비 줄 수가 같으면 모두 잇는다(원가 줄과 같은 규칙)", () => {
    const two = [at("20261018", sga("1")), sga("2")];
    expect(open(two, [pay("1", { 등록일: "2026-10-15" }), pay("2")])).toEqual([]);
    expect(open(two, [pay("1"), pay("2"), pay("3")])).toHaveLength(3);
    const r = res(two, [paid("1", { 등록일: "2026-10-15" }), pay("2")]);   // 승인 끝난 것과 승인 전이 섞여도
    expect(r.stalePayments).toEqual([]); expect(unbookedPending(r.projects.find((p) => p.code === "P1")!)).toEqual([]);
  });
  it("미지급금을 갚은 줄로 이어진 요청의 전표(세운 줄·판관비)를 다음 요청이 또 쓰지 않는다", () => {
    const one = [sga("1"), owe("1", 330), L("20261125", "7", "25300", 330, 0, "P1", "을", "미지급금")];
    expect(res(one, [paid("1"), paid("2")]).stalePayments.map((q) => q.id)).toEqual(["pay:n2"]);
    expect(res(one, [paid("1"), paid("2"), paid("3")]).stalePayments).toHaveLength(2);
    // 요청 두 건을 합친 미지급금도 같다
    const both = [sga("1"), sga("1", 500), owe("1", 880), L("20261125", "7", "25300", 880, 0, "P1", "을", "미지급금")];
    expect(res(both, [paid("1"), paid("2", { 금액: "550" }), paid("3")]).stalePayments).toHaveLength(1);
    expect(res(both, [paid("1"), paid("2", { 금액: "550" }), paid("3", { 파트너: "모르는 이름" })]).stalePayments.map((q) => q.id)).toEqual(["pay:n3"]);
  });
  it("기준일 뒤 날짜로 미리 넣은 판관비도 원가처럼 미리 넣은 것으로 본다", () => {
    const r = res([at("20261210", sga("1"))], [pay("1")], "20261130", "20261231");
    expect(r.matchedAhead.map((x) => x.payId)).toEqual(["pay:n1"]);
    expect(res([at("20261210", sga("1"))], [pay("1")]).matchedAhead).toEqual([]);
  });
  // ── 다시 검토에서 나온 것(2026-12-29) ──
  const payOff = (v: string, debit: number, d = "20261125") => L(d, v, "25300", debit, 0, "P1", "을", "미지급금");
  const stale = (ls: JournalLine[], ps: Record<string, string>[]) => res(ls, ps).stalePayments.map((q) => q.id);
  it("요청 수와 줄 수가 같아도, 짝지은 줄이 그 요청의 것일 수 없으면(90일 넘게 앞섬, 이미 갚음) 잇지 않는다", () => {
    const old = [at("20260110", sga("1")), at("20260310", sga("2"))];
    expect(open(old, [pay("1", { 등록일: "2026-03-15" }), pay("2")])).toContain("pay:n2");
    expect(stale(old, [paid("1", { 등록일: "2026-03-15" }), paid("2")])).toContain("pay:n2");
    const sum = (v: string, d: string) => [at(d, sga(v)), at(d, sga(v, 500)), owe(v, 880, d)];
    const three = [...sum("1", "20261001"), ...sum("2", "20261002"), payOff("7", 880, "20261020"), payOff("8", 880, "20261021"), at("20261101", sga("3"))];
    expect(open(three, [paid("1", { 등록일: "2026-10-01" }), pay("2", { 등록일: "2026-10-02" }), pay("3", { 등록일: "2026-11-01" })]).length).toBeGreaterThan(0);
  });
  it("기준일까지 이미 적힌 판관비·미지급금이 있으면 그것이 먼저이고, 미리 넣은 줄은 그다음(매달 같은 금액)", () => {
    for (const now of [[sga("1")], [owe("1", 330)]]) for (const next of [sga("9"), { ...sga("9"), account: "45500" }]) {
      const r = res([...now, at("20261210", next)], [pay("1")], "20261130", "20261231");
      expect(r.matchedAhead).toEqual([]);
      expect(r.projects.find((p) => p.code === "P1")!.pending.items.map((q) => [!!q.liab, !!q.ahead])).toEqual([[true, false]]);
    }
  });
  it("미리 넣은 줄도 취소된 것은 그 요청의 것이 아니다", () => {
    for (const acct of ["81100", "45500"]) {
      const y = (v: string, dr: number) => ({ ...at("20261210", sga(v, dr)), account: acct });
      expect(res([y("1", 300), y("2", -300)], [pay("1")], "20261130", "20261231").matchedAhead).toEqual([]);
    }
  });
  it("합친 미지급금도 등록일보다 90일 넘게 앞서면 그 요청들의 것이 아니다", () => {
    const two = [paid("1"), paid("2", { 금액: "550" })];
    expect(stale([owe("1", 880, "20260710")], two)).toHaveLength(2);
    expect(stale([owe("1", 880)], two)).toEqual([]);
  });
  it("취소된 전표의 미지급금은 승인 끝난 요청의 것도 아니다(음수 대변, 비용과 함께 반대로 적은 차변)", () => {
    for (const acct of ["81100", "45500"]) {
      const cost = (v: string, dr: number, cr = 0) => ({ ...sga(v, dr), account: acct, credit: cr });
      expect(stale([cost("1", 300), owe("1", 330), cost("2", -300), owe("2", -330)], [paid("1")])).toEqual(["pay:n1"]);
      expect(stale([cost("1", 300), owe("1", 330), cost("2", 0, 300), payOff("2", 330, "20261118")], [paid("1")])).toEqual(["pay:n1"]);
      expect(stale([cost("1", 300), cost("1", 500), owe("1", 880), cost("2", -300), cost("2", -500), owe("2", -880)], [paid("1"), paid("2", { 금액: "550" })])).toHaveLength(2);
    }
    expect(stale([owe("1", 330), payOff("2", 330)], [paid("1")])).toEqual([]);   // 그냥 갚은 것은 취소가 아니다
  });
  it("코드가 여럿인 이름의 요청이 있어도 요청 순서에 따라 결과가 달라지지 않는다", () => {
    const o = (v: string, name: string, code: string) => L("20261118", v, "25300", 0, 330, "P1", name, "미지급금", code);
    const known = [L("20260101", "8", "81100", 1, 0, "P2", "가", "복리후생비", "X"), L("20260101", "9", "81100", 1, 0, "P2", "가", "복리후생비", "Y")];
    const ls = [...known, o("1", "다", "X"), o("2", "라", "Y")], many = pay("1", { 파트너: "가" }), one = pay("2", { 파트너: "다" });
    expect(open(ls, [many, one])).toEqual([]);
    expect(open(ls, [one, many])).toEqual([]);
    expect(open(ls, [many])).toEqual(["pay:n1"]);   // 어느 거래처인지 못 정하면 잇지 않는다
    expect(open([...known, o("2", "라", "Y")], [many])).toEqual([]);
  });
  it("같은 날 취소하고 다시 적은 것은 앞서 적은 옛 줄이 취소된 것이고 새 줄이 남는다", () => {
    for (const acct of ["81100", "45500"]) {
      const y = (d: string, v: string, dr: number) => ({ ...at(d, sga(v, dr)), account: acct });
      expect(open([y("20260715", "1", 300), y("20261118", "1", -300), y("20261118", "2", 300)], [pay("1")])).toEqual([]);
    }
  });
  it("원가 줄로 이어진 요청의 전표(세운 줄·갚은 줄)를 승인 끝난 다음 요청이 또 쓰지 않는다", () => {
    const one = [{ ...sga("1"), account: "45500" }, owe("1", 330)];
    for (const ls of [one, [...one, payOff("7", 330)]]) expect(stale(ls, [paid("1"), paid("2")])).toHaveLength(1);
  });
  it("이름을 모르는 요청도 요청 순서에 따라 결과가 달라지지 않는다", () => {
    const ls = [sga("1"), sga("2", 300, { tradeCode: C("병"), tradeName: "병" })], x = pay("1", { 파트너: "모르는 이름" }), y = pay("2");
    expect(open(ls, [x, y])).toEqual([]); expect(open(ls, [y, x])).toEqual([]);
  });
  it("프로젝트 둘로 나눈 판관비의 미지급금이 한 프로젝트에만 서 있어도, 안 갚았으면 잇고 갚았으면 잇지 않는다", () => {
    const ls = [sga("1"), sga("1", 300, { projectCode: "P2" }), { ...owe("1", 660), projectCode: "P2" }];
    expect(open(ls, [pay("1")])).toEqual([]);
    expect(open([...ls, { ...payOff("7", 660), projectCode: "P2" }], [pay("1")])).toEqual(["pay:n1"]);
  });
  it("어느 단계에서든 요청이 적힌 순서에 따라 결과가 달라지지 않는다", () => {
    const by2 = (l: JournalLine): JournalLine => ({ ...l, tradeCode: C("병"), tradeName: "병" }), cost = (l: JournalLine): JournalLine => ({ ...l, account: "45500" });
    const left = (ls: JournalLine[], ps: Record<string, string>[], to?: string) => [ps, [...ps].reverse()].map((q) => { const r = res(ls, q, "20261130", to), p = r.projects.find((x) => x.code === "P1")!; return [...unbookedPending(p).map((x) => x.id), ...r.stalePayments.map((x) => x.id), ...p.ambiguous]; });
    const named = pay("1"), other = pay("2", { 파트너: "병" }), unknown = pay("3", { 파트너: "모르는 이름" });
    expect(left([cost(sga("1")), by2(sga("2"))], [other, named])).toEqual([[], []]);                                  // 원가 하나, 판관비 하나
    expect(left([cost(sga("1"))], [named, paid("4")])).toEqual([["pay:n1"], ["pay:n1"]]);                              // 승인 끝난 요청이 먼저
    expect(left([cost(sga("1")), by2(cost(sga("2")))], [unknown, named])).toEqual([[], []]);
    expect(left([sga("1")], [unknown, named])).toEqual([["pay:n3"], ["pay:n3"]]);                                     // 이름으로 찾은 요청이 먼저
    expect(left([owe("1", 330), by2(owe("2", 330))], [paid("3", { 파트너: "모르는 이름" }), paid("1")])).toEqual([[], []]);
    expect(left([at("20261210", cost(sga("1"))), by2(at("20261210", cost(sga("2"))))], [unknown, named], "20261231")).toEqual([[], []]);
  });
  it("금액이 다른 두 묶음(330원, 300원)이 같은 비용 줄을 함께 쓰지 않는다", () => {
    const r = res([sga("1"), sga("2")], [pay("1"), pay("2"), pay("3", { 금액: "300" }), pay("4", { 금액: "300" })]);
    expect(unbookedPending(r.projects.find((p) => p.code === "P1")!)).toHaveLength(2);
  });
  it("취소된 미지급금은 취소된 비용과 같은 전표의 것이다", () => {
    const ls = [{ ...at("20261101", sga("1")), account: "45500" }, owe("1", 330, "20261101"), sga("2"), owe("2", 330), { ...at("20261120", sga("3", -300)), account: "45500" }, owe("3", -330, "20261120")];
    expect(open(ls, [pay("1", { 파트너: "모르는 이름" })])).toEqual([]);
  });
  it("갚으면서 같은 전표에서 그 비용을 다른 프로젝트로 옮긴 것은 취소가 아니다", () => {
    const c = (v: string, dr: number, code = "P1") => ({ ...sga(v, dr), account: "45500", projectCode: code });
    expect(stale([at("20261018", c("1", 300)), owe("1", 330, "20261018"), c("7", -300), c("7", 300, "P2"), payOff("7", 330, "20261118")], [paid("1")])).toEqual([]);
  });
  it("원가 줄로 모두 이어진 전표의 합친 미지급금을 다음 요청들이 또 쓰지 않는다", () => {
    const c = (dr: number) => ({ ...sga("1", dr), account: "45500" });
    expect(stale([c(300), c(500), owe("1", 880)], [paid("1"), paid("2", { 금액: "550" }), paid("3"), paid("4", { 금액: "550" })])).toHaveLength(2);
  });
  it("한 전표에 여러 건의 미지급금이 있으면 금액이 맞는 것으로만 갚았는지 본다", () => {
    const ls = [sga("1"), sga("1", 500), owe("1", 330), owe("1", 550), payOff("7", 330)];
    expect(open(ls, [pay("1")])).toEqual(["pay:n1"]);
  });
});

describe("세 해에 걸친 프로젝트: 재작년 장부까지 더함(사용자 카드 2026-12-28 「함께 고치기」)", () => {
  const cur = parseProjects([{ 번호: "1", 행사명: "[P1]긴 행사", 행사일: "2027-03-01", 견적금액: "1,000", 실행가: "600" }]).items;
  const now = [L("20270110", "1", "40100", 0, 300, "P1", "갑"), L("20270110", "2", "45100", 100, 0, "P1", "을")];
  const prev = [L("20261210", "1", "40100", 0, 200, "P1", "갑"), L("20261210", "2", "45100", 50, 0, "P1", "을")];
  const older = [L("20251210", "1", "40100", 0, 500, "P1", "갑"), L("20251210", "2", "45100", 100, 0, "P1", "을"), L("20251211", "3", "40100", 0, 9, "GONE", "갑")];
  const run = (o: JournalLine[] | null, pays: Parameters<typeof projectResults>[2] = []) => projectResults(now, cur, pays, "20270131", prev, {}, undefined, undefined, o);
  const of = (r: ReturnType<typeof run>) => r.projects.find((p) => p.code === "P1")!;
  it("장부 전체 매출·원가·안 낸 매출·근거에 재작년 몫이 들어가고 올해 숫자는 그대로", () => {
    const r = of(run(older));
    expect([r.revenue, r.cost]).toEqual([300, 100]);
    expect(r.prior).toMatchObject({ revenue: 700, cost: 150 }); expect(r.prior!.evidence).toHaveLength(4);
    expect([r.whole.revenue, r.whole.cost, r.wholeToday.cost, r.plan.unbilled]).toEqual([1_000, 250, 250, 0]);
    expect(of(run(null)).plan.unbilled).toBe(500);
  });
  it("재작년에만 있는 코드는 만들지 않는다", () => expect(run(older).projects.map((p) => p.code)).toEqual(["P1"]));
  it("지급 요청 맞추기는 작년·올해 줄에서만 고른다(재작년의 같은 금액 줄이 후보를 늘리지 않음)", () => {
    const pay = [{ 번호: "7", 행사명: "[P1]긴 행사", 파트너: "을", 금액: "100", 등록일: "2027-01-05" }];
    const r = run(older, pay);
    expect(r.matched.map((m) => m.line.date)).toEqual(["20270110"]); expect(of(r).ambiguous).toEqual([]);
  });
  it("재작년에 낸 선급금은 이미 낸 지출로만 세고, 금액이 같은 지급 요청의 짝으로 쓰지 않는다", () => {
    const r = run([...older, L("20251215", "9", "13100", 80, 0, "P1", "을")], [{ 번호: "8", 행사명: "[P1]긴 행사", 파트너: "을", 금액: "80", 등록일: "2027-01-05" }]);
    expect(r.matched).toEqual([]); expect(of(r).pending.ids).toHaveLength(1); expect(of(r).prepaid.amount).toBe(80);
  });
  it("작년 장부가 없으면 재작년만 따로 더하지 않는다", () => {
    const r = projectResults(now, cur, [], "20270131", null, {}, undefined, undefined, older).projects.find((p) => p.code === "P1")!;
    expect(r.prior).toBeNull(); expect(r.whole.revenue).toBe(300);
  });
  it("재작년에 낸 선급금도 아직 원가로 안 바뀌었으면 이미 낸 지출로 센다", () => {
    expect(of(run([...older, L("20251215", "9", "13100", 80, 0, "P1", "을")])).prepaid.amount).toBe(80);
  });
});
