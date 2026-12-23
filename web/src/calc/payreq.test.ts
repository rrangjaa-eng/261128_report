import { describe, expect, it } from "vitest";
import { LEGACY_PAY_YEAR, legacyPayIndex, migratePayFixes, migrateRidList, payIdOf, payLabel, payReqKey, sameQuoRows } from "./payreq";
import { emptyFixes } from "./fixes";

const row = (번호: string, quo_num: string, 목록연도 = "2026") => ({ 번호, quo_num, pro_num: "1", 목록연도 });

describe("지급 요청 고유 열쇠", () => {
  it("quo_num(요청 고유번호)으로 구분한다. 목록 번호가 바뀌어도 같은 요청", () => {
    expect(payReqKey(row("12", "4836"))).toBe("q4836");
    expect(payReqKey(row("11", "4836"))).toBe("q4836");
    expect(payIdOf(row("12", "4836"))).toBe("pay:q4836");
  });
  it("여러 견적을 묶은 요청(4836,4837)도 한 열쇠", () => {
    expect(payReqKey(row("3", "4836,4837"))).toBe("q4836,4837");
  });
  it("다른 해 목록의 같은 번호는 다른 요청", () => {
    expect(payReqKey(row("5", "5100", "2027"))).not.toBe(payReqKey(row("5", "4000", "2026")));
  });
  it("quo_num 이 없는 줄(예전 자료)만 번호로", () => {
    expect(payReqKey({ 번호: "7" })).toBe("n7");
    expect(payReqKey({})).toBe("");
  });
});

describe("화면에 보이는 요청 이름", () => {
  it("목록 번호가 있으면 #번호, 없으면 고유 키", () => {
    expect(payLabel("2027-3", "pay:q4836_4837")).toBe("#2027-3");
    expect(payLabel("", "pay:q12")).toBe("#q12");
    expect(payLabel(undefined, "pay:n5")).toBe("#n5");
  });
});

describe("번호로 저장된 값 옮기기(한 번)", () => {
  it("2027년이 기본 연도가 되어 2026년 줄 번호가 「2026-5」꼴로 바뀌어도 옮길 수 있다", () => {
    const idx = legacyPayIndex([
      { 번호: "2026-5", quo_num: "100", 목록연도: "2026" },
      { 번호: "5", quo_num: "900", 목록연도: "2027" },
      { 번호: "2027-5", quo_num: "901", 목록연도: "2027" },
    ]);
    expect(idx).toEqual({ "5": "q100" });
  });

  const rows = [row("12", "4836"), row("13", "4900"), row("12", "5100", "2027")];
  it("예전 값은 모두 2026년 목록 번호다", () => {
    expect(LEGACY_PAY_YEAR).toBe("2026");
    expect(legacyPayIndex(rows)).toEqual({ "12": "q4836", "13": "q4900" });
  });
  it("2027년 목록이 「2027-12」처럼 붙은 번호여도 2026년 번호만 쓴다", () => {
    expect(legacyPayIndex([{ ...row("12", "4836") }, { 번호: "2027-12", quo_num: "5100", 목록연도: "2027" }])).toEqual({ "12": "q4836" });
  });
  it("직접 정한 것의 요청 열쇠를 고유번호로 옮긴다", () => {
    const f = {
      ...emptyFixes(),
      payDates: { "12": { date: "20260529", at: "a" } },
      planPairs: { "pay:12": { key: "ref:1", at: "a" } },
      vouchers: { "pay:13": { key: "20260515-00002", at: "a" } },
      amounts: { "pay:12": { side: "ledger" as const, request: 1, ledger: 2, at: "a" } },
      seen: { "stale:pay:12": { at: "a" }, "oddapproval:pay:13": { at: "a", sig: "x" }, "nodetail:pay_12": { at: "a" }, "dup:20260224:00003,00004": { at: "a" }, "notplan:pay:99": { at: "a" } },
    };
    const r = migratePayFixes(f, rows);
    expect(r.fixes.payDates).toEqual({ q4836: { date: "20260529", at: "a" } });
    expect(Object.keys(r.fixes.planPairs)).toEqual(["pay:q4836"]);
    expect(Object.keys(r.fixes.vouchers)).toEqual(["pay:q4900"]);
    expect(Object.keys(r.fixes.amounts)).toEqual(["pay:q4836"]);
    expect(Object.keys(r.fixes.seen).sort()).toEqual(["dup:20260224:00003,00004", "nodetail:pay_q4836", "notplan:pay:99", "oddapproval:pay:q4900", "stale:pay:q4836"]);
    expect(r.fixes.seen["oddapproval:pay:q4900"]).toEqual({ at: "a", sig: "x" });
    expect(r.moved).toBe(7);
    // 지금 목록에 없는 번호는 지우지 않고 그대로 둔다(다음에 다시 옮긴다).
    expect(r.left).toEqual(["seen notplan:pay:99"]);
  });
  it("옮길 것이 없으면 같은 객체(저장하지 않음)", () => {
    const f = { ...emptyFixes(), planPairs: { "pay:q4836": { key: "ref:1", at: "a" } } };
    expect(migratePayFixes(f, rows).fixes).toBe(f);
  });
  it("새 열쇠가 이미 있으면 새 것을 둔다", () => {
    const f = { ...emptyFixes(), vouchers: { "pay:12": { key: "old", at: "a" }, "pay:q4836": { key: "new", at: "b" } } };
    expect(migratePayFixes(f, rows).fixes.vouchers).toEqual({ "pay:q4836": { key: "new", at: "b" } });
  });
  it("금요일 출금 체크의 화면 id(pay_12)도 옮긴다", () => {
    expect(migrateRidList(["pay_12", "plan_1", "pay_99"], { "12": "q4836,4837" })).toEqual({ ids: ["pay_q4836_4837", "plan_1", "pay_99"], moved: 1 });
    const same = ["pay_q1"];
    expect(migrateRidList(same, { "12": "q1" }).ids).toBe(same);
  });
});

describe("지급 날·등록일·겹친 줄 열쇠 한 곳(중복 계산 묶음 7)", () => {
  it("payDue: 지급예정일, 없으면 지급요청일, 못 읽으면 null / payReg: 등록일 시각 앞 날짜", async () => {
    const { payDue, payReg } = await import("./payreq");
    expect(payDue({ 지급예정일: "2026.12.20", 지급요청일: "2026.12.10" })).toBe("20261220");
    expect(payDue({ 지급요청일: "2026-12-10" })).toBe("20261210");
    expect(payDue({ 지급요청일: "2026.02.31" })).toBeNull();
    expect(payDue({ 지급예정일: "미정", 지급요청일: "2026-12-10" })).toBe("20261210");   // 예정일을 못 읽으면 요청일
    expect(payDue(undefined)).toBeNull();
    expect(payReg({ 등록일: "2026-12-01 10:20:00" })).toBe("20261201");
    expect(payReg({ 등록일: "" })).toBeNull();
  });
  it("paymentKey 는 payReqKey 에서: quo_num 이면 같은 열쇠, 번호만이면 해 목록마다 따로", async () => {
    const { paymentKey } = await import("./parts");
    const { payReqKey } = await import("./payreq");
    expect(paymentKey({ quo_num: "77", 목록연도: "2026" })).toBe(payReqKey({ quo_num: "77" }));
    expect(paymentKey({ 번호: "3", 목록연도: "2026" })).not.toBe(paymentKey({ 번호: "3", 목록연도: "2027" }));
  });
});

describe("같은 견적 번호(quo_num) 지급요청 두 줄(사용자 카드 2026-12-23)", () => {
  const row = (번호: string, o: Record<string, string> = {}) => ({ 번호, quo_num: "5108", pro_num: "77", 파트너: "가거래처", 금액: "1,000", 지급요청일: "2026.12.19", 관리팀승인: "승인", ...o });
  it("금액·거래처·프로젝트·지급요청일이 모두 같으면 번호가 늦은 한 건만 센다", () => {
    const r = sameQuoRows([row("2027-2"), row("2027-3", { 관리팀승인: "반려" }), { 번호: "1", quo_num: "1", 금액: "5" }]);
    expect(r.rows.map((x) => x.번호)).toEqual(["2027-3", "1"]);
    expect(r.merged).toBe(1);
    expect(r.conflicts).toEqual([]);
  });
  it("하나라도 다르면 두 건으로 세고 열쇠를 따로 주며 「확인 필요」로 알린다", () => {
    const r = sameQuoRows([row("12"), row("13", { 금액: "2,000" })]);
    const k = r.rows.map(payReqKey);
    expect(k[0]).toMatch(/^q5108~h[0-9a-z]+$/);
    expect(k[1]).toMatch(/^q5108~h[0-9a-z]+$/);
    expect(k[0]).not.toBe(k[1]);
    expect(r.merged).toBe(0);
    expect(r.conflicts).toEqual([{ quo: "5108", nos: ["12", "13"], diff: ["금액"] }]);
  });
  it("지급요청일은 날짜로 견주고(점·하이픈 꼴 차이는 같음), 거래처는 예전 머리글 「파트너(페이먼트)」도 본다", () => {
    const r = sameQuoRows([row("4", { 지급요청일: "2026-12-19" }), { ...row("5"), 파트너: undefined as never, "파트너(페이먼트)": "가거래처" }]);
    expect(r.rows.map((x) => x.번호)).toEqual(["5"]);
  });
  it("다른 줄의 열쇠는 번호가 아니라 내용으로 정한다(목록 번호가 다시 매겨져도 저장한 값이 그 줄에 남음, 리뷰 2026-12-23)", () => {
    const a = sameQuoRows([row("12"), row("13", { 금액: "2,000" })]).rows.map(payReqKey);
    const b = sameQuoRows([row("40"), row("41", { 금액: "2,000" })]).rows.map(payReqKey);
    expect(b).toEqual(a);
    // 묶은 견적(q5108,7)과 화면 id 가 겹치지 않게 h 를 붙인다.
    expect(a[0]).not.toMatch(/^q5108~\d/);
  });
  it("세 줄: 서로 같은 줄은 한 건으로 합치고 내용이 다른 묶음만 따로 센다", () => {
    const r = sameQuoRows([row("12", { 금액: "2,000" }), row("13", { 금액: "2,000", 관리팀승인: "반려" }), row("14")]);
    expect(r.rows.map((x) => x.번호)).toEqual(["13", "14"]);
    expect(r.merged).toBe(1);
    expect(r.rows.map(payReqKey).every((k) => k.startsWith("q5108~h"))).toBe(true);
    expect(r.conflicts).toEqual([{ quo: "5108", nos: ["12", "13", "14"], diff: ["금액"] }]);
  });
  it("내용이 다른 줄 하나를 인트라넷에서 지워도 남은 줄이 지운 줄의 열쇠(저장한 값)를 넘겨받지 않는다(Codex 리뷰 2026-12-23)", () => {
    const both = sameQuoRows([row("12"), row("13", { 금액: "2,000" })]).rows.map(payReqKey);
    const left = sameQuoRows([row("12")]).rows.map(payReqKey);
    expect(both).not.toContain(left[0]);
  });
  it("quo_num 이 없는 줄은 건드리지 않는다", () => {
    const rows = [{ 번호: "1", 금액: "1" }, { 번호: "1", 금액: "1" }];
    expect(sameQuoRows(rows).rows).toHaveLength(2);
  });
});
