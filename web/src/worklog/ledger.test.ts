import { describe, expect, it } from "vitest";
import { cardByUseMonth, ledgerCount, ledgerFrom } from "./ledger";

const row = (da_date: string, no_acct: string, dt_insert: string, nm_yuh = "일반전표") => ({ da_date, no_acct, dt_insert, nm_yuh });

describe("장부 전표 건수", () => {
  it("전표 1건 = 전표일자+전표번호, 줄 수가 아니다. 입력일은 가장 이른 입력 일시", () => {
    const l = ledgerFrom([
      row("20261103", "00001", "2026-11-04T10:00:00"), row("20261103", "00001", "2026-11-04T10:00:00"),
      row("20261103", "00001", "2026-11-20T09:00:00"),            // 나중에 더한 줄
      row("20261103", "00002", "2026-11-05T10:00:00", "매입전표"),
      row("20261104", "00001", "2026-11-05T11:00:00", "매입전표"),  // 번호는 같아도 날짜가 다르면 다른 전표
    ]);
    expect(l.vouchers).toHaveLength(3);
    expect(ledgerCount(l, "2026-11-04", "2026-11-04")).toEqual({ n: 1, byType: [{ type: "일반전표", n: 1 }], bySrc: [{ src: "직접 입력", n: 1 }] });
    expect(ledgerCount(l, "2026-11-01", "2026-11-30")).toEqual({ n: 3, byType: [{ type: "매입전표", n: 2 }, { type: "일반전표", n: 1 }], bySrc: [{ src: "직접 입력", n: 3 }] });
  });
  it("결산전표·잉여금관련전표는 빼고, 입력 일시가 없으면 세지 않고 따로 센다", () => {
    const l = ledgerFrom([
      row("20251231", "00019", "2026-03-16T11:02:29", "결산전표"), row("20251231", "00027", "2026-03-16T17:56:31", "잉여금관련전표"),
      row("20260310", "00001", "", "매입전표"), row("20260311", "00001", "2026-03-11T09:00:00", "매출전표"),
    ]);
    expect(l.excluded).toBe(2);
    expect(l.noInsert).toBe(1);
    expect(ledgerCount(l, "2026-03-01", "2026-03-31").n).toBe(1);
  });
  it("복사·이동·복구전표[일반]은 일반전표로 센다", () => {
    const l = ledgerFrom([row("20261102", "00001", "2026-11-02T09:00:00", "복사전표[일반]"), row("20261102", "00002", "2026-11-02T09:00:00", "이동전표[일반]"), row("20261102", "00003", "2026-11-02T09:00:00")]);
    expect(ledgerCount(l, "2026-11-01", "2026-11-30").byType).toEqual([{ type: "일반전표", n: 3 }]);
  });
});

describe("카드 전표 미리 입력(테스트 자료)", () => {
  it("외부자료 코드 88 = 카드, 사용 월별 사용 월 안 입력·자료 받기 전 입력", () => {
    const row = (date: string, no: string, ins: string, ex: string) => ({ da_date: date, no_acct: no, dt_insert: ins, nm_yuh: "매입전표", no_exter2: ex });
    const l = ledgerFrom([row("20990310", "1", "2099-03-20T10:00:00", "88"), row("20990311", "1", "2099-04-11T10:00:00", "88"), row("20990312", "1", "2099-04-13T10:00:00", "88"), row("20990312", "2", "2099-04-13T10:00:00", "0")] as never);
    expect(cardByUseMonth(l, "2099-04-01", "2099-04-30", (ym) => (ym === "2099-03" ? "2099-04-12" : null))).toEqual([{ ym: "2099-03", n: 3, inMonth: 1, got: "2099-04-12", beforeGot: 2, inPeriod: 2 }]);
  });
});

describe("지급요청서 관리팀 승인(테스트 자료)", () => {
  it("관리팀 승인 전(「승인」 단추) 빼고 번호로 한 번, 등록일 기준", async () => {
    const { payReviewsFrom, payReviewCount } = await import("./payreview");
    const p = payReviewsFrom([{ 번호: "1", 등록일: "2099-03-02 10:00:00", 관리팀승인: "수락완료", 삭제: "" }, { 번호: "1", 등록일: "2099-03-02 10:00:00", 관리팀승인: "수락완료", 삭제: "" },
      { 번호: "2", 등록일: "2099-03-05 10:00:00", 관리팀승인: "승인", 삭제: "Y" }, { 번호: "3", 등록일: "2099-04-01 09:00:00", 관리팀승인: "수락완료", 삭제: "" }] as never);
    expect([payReviewCount(p, "2099-03-01", "2099-03-31"), payReviewCount(p, "2099-03-01", "2099-04-30")]).toEqual([1, 2]);
  });
});

describe("자료 출처·입력 소요일(테스트 자료)", () => {
  it("88 카드 · 86 전자세금계산서 · 0 직접 입력 · 129 사업소득, 소요일은 전표일자 달 기준 중앙값", async () => {
    const { ledgerLag } = await import("./ledger");
    const row = (date: string, no: string, ins: string, ex: string) => ({ da_date: date, no_acct: no, dt_insert: ins, nm_yuh: "매입전표", no_exter2: ex });
    const l = ledgerFrom([row("20990301", "1", "2099-03-02T09:00:00", "86"), row("20990301", "2", "2099-03-05T09:00:00", "86"), row("20990302", "3", "2099-03-09T09:00:00", "86"),
      row("20990310", "4", "2099-04-11T09:00:00", "88"), row("20990311", "5", "2099-03-11T09:00:00", "0"), row("20990312", "6", "2099-03-12T09:00:00", "129")] as never);
    expect(ledgerCount(l, "2099-03-01", "2099-04-30").bySrc).toEqual([{ src: "카드", n: 1 }, { src: "전자세금계산서", n: 3 }, { src: "직접 입력", n: 1 }, { src: "사업소득", n: 1 }]);
    expect(ledgerLag(l, "2099-03").find((x) => x.src === "전자세금계산서")).toEqual({ src: "전자세금계산서", n: 3, median: 4 });
    expect(ledgerLag(l, "2099-03").find((x) => x.src === "카드")!.median).toBe(32);
  });
  it("계산서·카드 입력 소요일은 장부 받은 날(서울) 기준으로 다음 달 말일이 지난 달만(업무 보고·경영 살핌 한 규칙 inputLag)", async () => {
    const { inputLag } = await import("./ledger");
    const row = (date: string, no: string, ins: string, ex: string) => ({ da_date: date, no_acct: no, dt_insert: ins, nm_yuh: "매입전표", no_exter2: ex });
    const at = (got: string | null) => ledgerFrom([row("20990301", "1", "2099-03-03T09:00:00", "86"), row("20990310", "4", "2099-04-11T09:00:00", "88"), row("20990311", "5", "2099-03-11T09:00:00", "0")] as never, got);
    expect(inputLag(at("2099-04-30T14:59:00Z"), "2099-03")).toEqual([]);   // 4월 30일 밤에 받은 장부: 4월이 다 차지 않음
    expect(inputLag(at(null), "2099-03")).toEqual([]);   // 받은 날을 모르면 다 찼는지도 모름
    expect(at("2099-04-30T15:00:00Z").asOf).toBe("2099-05-01");   // 받은 날은 서울 날짜
    expect(inputLag(at("2099-04-30T15:00:00Z"), "2099-03").map((x) => [x.src, x.median])).toEqual([["카드", 32], ["전자세금계산서", 2]]);   // 직접 입력은 뺌
  });
});

describe("받은 날은 서울 날짜(테스트 자료)", () => {
  it("작년 장부는 작년 장부를 받은 날로 판단(1월 뒤 새로 안 받은 12월 전표는 비움), 읽을 수 없는 받은 날은 모름", async () => {
    const { gotFor, inputLag } = await import("./ledger");
    const row = (date: string, no: string, ins: string) => ({ da_date: date, no_acct: no, dt_insert: ins, nm_yuh: "매입전표", no_exter2: "86" });
    const at = (prevAt: string) => ledgerFrom([row("20990105", "1", "2099-01-08T09:00:00")] as never, "2099-03-05T01:00:00Z", { rows: [row("20981210", "1", "2098-12-12T09:00:00")] as never, at: prevAt });
    const early = at("2098-12-30T01:00:00Z");
    expect([early.asOf, early.vouchers.length]).toEqual(["2099-03-05", 2]);
    expect(inputLag(early, "2098-12")).toEqual([]);
    expect(inputLag(early, "2099-01").map((x) => x.median)).toEqual([3]);
    expect(inputLag(at("2099-02-01T01:00:00Z"), "2098-12").map((x) => x.median)).toEqual([2]);
    // 재작년 장부도 재작년 것을 받은 날로. 한 해가 비어 있어도 다른 해는 제 받은 날.
    const year = (y: string, got: string, rows = [row(`${y}1210`, "1", `${y}-12-13T09:00:00`)] as never[]) => ({ rows, at: got });
    const three = ledgerFrom([row("20990105", "1", "2099-01-08T09:00:00")] as never, "2099-03-05T01:00:00Z", year("2098", "2099-02-01T01:00:00Z"), year("2097", "2097-12-30T01:00:00Z"));
    expect(["2097-12", "2098-12", "2099-01"].map((m) => gotFor(three, m))).toEqual(["2097-12-30", "2099-02-01", "2099-03-05"]);
    expect([inputLag(three, "2097-12"), inputLag(three, "2098-12").map((x) => x.median), three.vouchers.length]).toEqual([[], [3], 3]);
    expect(gotFor(ledgerFrom([], null, year("2098", "x", []), year("2097", "2099-02-01T01:00:00Z")), "2097-12")).toBe("2099-02-01");
    expect(inputLag(at("모름"), "2098-12")).toEqual([]);
    // 업무 보고의 「수집」 날짜도 같은 판단(gotFor): 작년 기간이면 작년 장부 받은 날. 첫 줄 날짜가 비어도 해를 안다.
    expect([gotFor(early, "2098-12-31"), gotFor(early, "2099-01-31")]).toEqual(["2098-12-30", "2099-03-05"]);
    const blank = ledgerFrom([], "2099-03-05T01:00:00Z", { rows: [row("", "", ""), row("20981210", "1", "2098-12-12T09:00:00")] as never, at: "2098-12-30T01:00:00Z" });
    expect(gotFor(blank, "2098-12")).toBe("2098-12-30");
    // 작년 장부를 못 받았으면 올해 장부 받은 날로 답하지 않는다(모름). 새해 첫 전표 전에는 올해 날도 올해 장부 받은 날.
    const only = ledgerFrom([row("20990105", "1", "2099-01-08T09:00:00")] as never, "2099-03-05T01:00:00Z");
    expect([gotFor(only, "2098-12-31"), gotFor(only, "2099-01-31")]).toEqual([null, "2099-03-05"]);
    expect(gotFor(ledgerFrom([], "2099-01-02T01:00:00Z", year("2098", "2099-01-02T01:00:00Z")), "2099-01-01")).toBe("2099-01-02");
    expect(gotFor(ledgerFrom([row("20981230", "1", "2098-12-30T09:00:00")] as never, "2099-01-02T01:00:00Z"), "2098-12-30")).toBe("2099-01-02");
  });
  it("지급요청 자료 받은 날도 같은 규칙", async () => {
    const { payReviewsFrom } = await import("./payreview");
    expect(payReviewsFrom([], "2099-04-30T15:00:00Z").asOf).toBe("2099-05-01");
    expect(payReviewsFrom([]).asOf).toBeNull();
  });
});

describe("기타소득(테스트 자료)", () => {
  it("직접 입력 전표 중 적요에 기타소득…예수가 있는 것만 기타소득", () => {
    const row = (no: string, remark: string, ex = "0") => ({ da_date: "20990310", no_acct: no, dt_insert: "2099-03-11T09:00:00", nm_yuh: "일반전표", no_exter2: ex, nm_remark: remark });
    const l = ledgerFrom([row("1", "기타소득지급시 소득세예수"), row("1", "경품"), row("2", "기타소득 지방세예수"), row("3", "기타소득정산"), row("4", "기타소득지급시 소득세예수", "88")] as never);
    expect(ledgerCount(l, "2099-03-01", "2099-03-31").bySrc).toEqual([{ src: "카드", n: 1 }, { src: "직접 입력", n: 1 }, { src: "기타소득", n: 2 }]);
  });
});

// 코덱스 검토 업무일지 M03: 1월에 여는 작년 업무 보고도 작년 분개장의 영업외 수익을 센다(마감 대체 전표는 뺌). 여러 해로 확인.
describe("영업외 수익: 올해·작년 분개장", () => {
  const r = (d: string, no: string, seq: string, acct: string, dr: number, cr: number) =>
    ({ da_date: d, no_acct: no, sq_acttax2: `${d}-${no}-${seq}`, cd_acctit: acct, nm_acctit: "", mn_bungae1: dr, mn_bungae2: cr, nm_dept: "[0009]경영관리" });
  it.each([2027, 2030])("작년 12월 이자수익은 작년 분개장으로, 마감 대체는 빼고(%i년 1월)", async (y) => {
    const { nonOpOfBooks, nonOpByDept } = await import("./ledger");
    const py = y - 1;
    const prev = [r(`${py}1210`, "1", "1", "10300", 100, 0), r(`${py}1210`, "1", "2", "90100", 0, 100),
      r(`${py}1231`, "9", "1", "90100", 100, 0), r(`${py}1231`, "9", "2", "40000", 0, 100)];
    const xs = nonOpOfBooks([], prev);
    expect(nonOpByDept(xs, `${py}-12-01`, `${py}-12-31`).map((d) => d.total)).toEqual([100]);
  });
  it("작년 분개장이 점검에서 어긋나면(차변 ≠ 대변) 작년 영업외 수익을 세지 않는다(calc/prev.ts 와 같은 점검)", async () => {
    const { nonOpOfBooks } = await import("./ledger");
    const prev = [r("20261210", "1", "1", "10300", 100, 0), r("20261210", "1", "2", "90100", 0, 90)];
    const cur = [r("20270110", "1", "1", "10300", 5, 0), r("20270110", "1", "2", "90100", 0, 5)];
    expect(nonOpOfBooks(cur, prev).map((x) => x.amount)).toEqual([5]);
  });
});
