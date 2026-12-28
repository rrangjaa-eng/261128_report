import { describe, it, expect } from "vitest";
import { inputsFromCaptures } from "./fromCaptures";
import type { Captures } from "../localstore";
import { emptyFixes } from "./fixes";
import { withPlanDirection } from "./plandir";
import { runIntegrity } from "./integrity";

const j = (sq: string) => ({ da_date: "20260105", no_acct: "1", sq_acttax2: sq, cd_acctit: "11100", mn_bungae1: "100", mn_bungae2: "0" });

const caps: Captures = {
  wehago_journal: { label: "위하고 분개장", parts: {
    "start_date=20260101&end_date=20261231": { at: "2026-11-30T01:00:00Z", rows: [j("1"), j("2")] },
    "start_date=20250101&end_date=20251231": { at: "2026-11-29T01:00:00Z", rows: [j("3")] },
  } },
  wehago_opening: { label: "위하고 거래처별초기이월", parts: {
    bsflist: { at: "2026-11-30T01:00:00Z", rows: [{ cd_acctit: "11100", mn_amt: 999 }], info: { 받은줄수: 1 } },
    "bsflist_01&gisu=4": { at: "2026-11-29T01:00:00Z", rows: [{ cd_acctit: "11100", mn_amt: 1 }], info: { 받은줄수: 1 } },
    "bsflist_01&gisu=5": { at: "2026-11-30T01:00:00Z", rows: [{ cd_acctit: "11100", mn_amt: 2 }, { cd_acctit: "25100", mn_amt: 3 }], info: { 받은줄수: 2, 전체건수: 2 } },
  } },
  wehago_trial_balance: { label: "위하고 합계잔액시산표", parts: {
    "end_date=20261031": { at: "2026-11-30T02:00:00Z", rows: [{ cd_acctit: "11100", llp: 1, rrp: 0 }], info: { 기준일: "2026-10-31", 기준일근거: "조회 조건(end_date)", 받은줄수: 1, 전체건수: 1 } },
    "end_date=20261127": { at: "2026-11-30T01:00:00Z", rows: [{ cd_acctit: "11100", llp: 2, rrp: 0 }, { cd_acctit: "1", llp: 2, rrp: 0 }], info: { 기준일: "2026-11-27", 기준일근거: "조회 조건(end_date)", 받은줄수: 2, 전체건수: 3 } },
  } },
  intranet_projects: { label: "인트라넷 프로젝트 목록", parts: { all: { at: "x", rows: [{ a: 1 }] } } },
};

describe("inputsFromCaptures", () => {
  const inp = inputsFromCaptures(caps);
  it("분개장은 모든 조각의 줄을 모은다", () => {
    expect(inp.journalRows.map((r) => r.sq_acttax2)).toEqual(["1", "2", "3"]);
  });
  it("장부·자금계획을 받은 날(서울, YYYYMMDD). 모르면 null", () => {
    expect(inp.bookDay).toBe("20261130");
    expect(inp.planDay).toBeNull();
    const x = inputsFromCaptures({ wehago_journal: { label: "", parts: { a: { at: "2026-12-24T16:00:00Z", rows: [j("1")] } } }, wehago_plan_detail: { label: "", parts: { a: { at: "2026-12-17T01:00:00Z", rows: [] } } } });
    expect([x.bookDay, x.planDay]).toEqual(["20261225", "20261217"]);
  });
  it("엑셀 분개장이 마지막 달을 바꿨으면 엑셀을 올린 날이 장부 받은 날, 앞 달만 바꿨으면 확장 자료 받은 날", () => {
    const ext = { label: "", parts: { a: { at: "2026-12-10T01:00:00Z", rows: [j("1"), { ...j("2"), da_date: "20261209" }] } } };
    const xl = (d: string) => ({ label: "", parts: { x: { at: "2026-12-20T01:00:00Z", rows: [{ 전표일자: d, 전표번호: "9", Code: "11100", 차변: "5", 대변: "0" }] } } });
    expect(inputsFromCaptures({ wehago_journal: ext, upload_journal: xl("2026-12-18") }).bookDay).toBe("20261220");
    expect(inputsFromCaptures({ wehago_journal: ext, upload_journal: xl("2026-11-18") }).bookDay).toBe("20261210");
    // 지난달만 담은 엑셀을 두 달 뒤에 올려도 그 사이(12월)를 받은 것이 되지 않는다: 엑셀이 담은 마지막 달이 끝난 다음 날까지만.
    const old = { label: "", parts: { a: { at: "2026-11-28T01:00:00Z", rows: [j("1"), { ...j("2"), da_date: "20261231" }] } } };
    const late = (d: string) => ({ label: "", parts: { x: { at: "2027-01-02T01:00:00Z", rows: [{ 전표일자: d, 전표번호: "9", Code: "11100", 차변: "5", 대변: "0" }] } } });
    expect(inputsFromCaptures({ wehago_journal: old, upload_journal: late("2026-11-18") }).bookDay).toBe("20261201");
    expect(inputsFromCaptures({ wehago_journal: old, upload_journal: late("2026-12-18") }).bookDay).toBe("20270101");
  });
  it("초기이월은 bsflist_01 조각만, 여럿이면 가장 늦게 받은 것", () => {
    expect(inp.opening).toEqual({ part: "bsflist_01&gisu=5", rows: [{ cd_acctit: "11100", mn_amt: 2 }, { cd_acctit: "25100", mn_amt: 3 }] });
  });
  it("시산표는 기준일이 가장 늦은 조각, 기준일은 YYYYMMDD 로", () => {
    expect(inp.trial).toEqual({
      part: "end_date=20261127", asOf: "20261127", asOfFrom: "조회 조건(end_date)", day: "20261130",
      rows: [{ cd_acctit: "11100", llp: 2, rrp: 0 }, { cd_acctit: "1", llp: 2, rrp: 0 }],
    });
  });
  it("받은 줄 수와 화면 전체 건수(조각마다 다 있을 때만 더함)", () => {
    expect(inp.counts).toEqual([
      { source: "wehago_journal", label: "위하고 분개장", received: 3, reported: null },
      { source: "wehago_trial_balance", label: "위하고 합계잔액시산표", received: 3, reported: 4 },
      { source: "wehago_opening", label: "위하고 거래처별초기이월", received: 4, reported: null },
    ]);
  });
  it("자료가 없으면 비우고 null", () => {
    const e = inputsFromCaptures({});
    expect(e).toEqual({ journalRows: [], opening: null, trial: null, counts: [], bookDay: null, planDay: null, prevJournalRows: null, prevTrial: null, cardRows: null, fixedAssets: null, planRows: [], loanRows: [], openingAllRows: [], openingTrades: null, prevOpening: null, tradeChain: { start: new Map(), unknown: "all" }, projectRows: [], paymentRows: [], payDateFixes: [], listGaps: [], overlap: [], oldProjectRows: null });
  });
  it("고정자산관리대장은 가장 늦게 받은 조각과 받은 해", () => {
    const e = inputsFromCaptures({ wehago_fixed_assets: { label: "f", parts: { 전체: { at: "2026-12-01T01:00:00Z", rows: [{ cd_fixast: "1" }], info: { 기준연도: "2026" } } } } });
    expect(e.fixedAssets).toEqual({ rows: [{ cd_fixast: "1" }], year: 2026 });
  });
  it("bsflist_01 이 없으면 초기이월 null, 기준일이 없거나 이상하면 asOf null", () => {
    const e = inputsFromCaptures({
      wehago_opening: { label: "o", parts: { bsflist: { at: "a", rows: [] } } },
      wehago_trial_balance: { label: "t", parts: { 전체: { at: "a", rows: [], info: { 기준일: "모름" } } } },
    });
    expect(e.opening).toBeNull();
    expect(e.trial).toMatchObject({ part: "전체", asOf: null, asOfFrom: "" });
  });
  it("내년 프로젝트 목록도 함께 읽는다(같은 pro_num 은 한 번만, 번호 빠짐 점검은 목록마다 따로)", () => {
    const part = (rows: Record<string, string>[]) => ({ label: "p", parts: { "page=1": { at: "2026-12-16T00:00:00Z", rows } } });
    const e = inputsFromCaptures({
      intranet_projects: part([{ 번호: "2", 행사명: "[26002]나", pro_num: "12" }, { 번호: "1", 행사명: "[26001]가", pro_num: "11" }]),
      intranet_projects_next: part([{ 번호: "1", 행사명: "[27001]내년", pro_num: "21" }, { 번호: "2", 행사명: "[26002]나", pro_num: "12" }]),
    });
    expect(e.projectRows!.map((r) => r.pro_num)).toEqual(["12", "11", "21"]);
    expect(e.listGaps!.map((g) => [g.label, g.max, g.missing])).toEqual([["p", 2, []], ["p", 2, []]]);
    expect(e.nextListSame).toBeUndefined();
    // 내년 목록이 올해 목록과 같으면(2026-12-01 실제) 못 받은 것으로 알린다.
    const same = inputsFromCaptures({
      intranet_projects: part([{ 번호: "2", 행사명: "[26002]나", pro_num: "12" }, { 번호: "1", 행사명: "[26001]가", pro_num: "11" }]),
      intranet_projects_next: part([{ 번호: "2", 행사명: "[26002]나", pro_num: "12" }, { 번호: "1", 행사명: "[26001]가", pro_num: "11" }]),
    });
    expect(same.nextListSame).toBe(2);
    expect(same.projectRows!.map((r) => r.pro_num)).toEqual(["12", "11"]);
  });
});

describe("올해 ± 1년 인트라넷 목록(확장 0.11.19, 사용자 2026-12-17)", () => {
  const P = (key: string, at: string, rows: Record<string, string>[]) => ({ label: "지급", parts: { [key]: { at, rows } } });
  const nos = (e: ReturnType<typeof inputsFromCaptures>) => e.paymentRows!.map((r) => `${r.번호}/${r.quo_num}`);
  it("2026년 12월: 기본 목록 요청은 번호 그대로, 내년 요청은 「2027-번호」로 보인다(구분은 quo_num)", () => {
    const e = inputsFromCaptures({
      intranet_payments: P("page=1", "2026-12-17T01:45:00Z", [{ 번호: "2", quo_num: "100" }, { 번호: "1", quo_num: "101" }]),
      intranet_payments_next: P("page=1&gyear=2027", "2026-12-17T01:46:00Z", [{ 번호: "1", quo_num: "200" }]),
      intranet_payments_prev: { label: "지급(작년)", parts: { 없음: { at: "2026-12-17T01:46:00Z", rows: [], info: { 없음: "새 인트라넷 첫 해 전" } } } },
    }, emptyFixes());
    expect(nos(e)).toEqual(["2/100", "1/101", "2027-1/200"]);
  });
  it("2027년 1월: 기본 목록이 2027로 바뀌면 2026 요청은 작년 목록에서 「2026-번호」로 이어지고, 12월에 받은 2027 목록은 새로 받은 기본 목록이 대신한다", () => {
    const e = inputsFromCaptures({
      intranet_payments: P("page=1", "2027-01-05T01:00:00Z", [{ 번호: "2", quo_num: "201" }, { 번호: "1", quo_num: "200" }]),
      intranet_payments_prev: P("page=1&gyear=2026", "2027-01-05T01:01:00Z", [{ 번호: "2", quo_num: "100" }, { 번호: "1", quo_num: "101" }]),
      // 12월에 받아 둔 내년 목록(2027)이 아직 남아 있어도 같은 요청은 한 번만
      intranet_payments_next: P("page=1&gyear=2027", "2026-12-30T01:00:00Z", [{ 번호: "1", quo_num: "200" }]),
    }, emptyFixes());
    expect(nos(e)).toEqual(["2/201", "1/200", "2026-2/100", "2026-1/101"]);
  });
  it("여러 해 뒤(2029·2030)에도: 받은 때의 서울 해가 기본 목록의 해", () => {
    const e = inputsFromCaptures({
      intranet_payments: P("page=1", "2029-12-31T16:00:00Z", [{ 번호: "1", quo_num: "900" }]),   // 서울은 2030-01-01
      intranet_payments_prev: P("page=1&gyear=2029", "2029-12-31T16:01:00Z", [{ 번호: "1", quo_num: "800" }]),
      intranet_payments_next: P("page=1&gyear=2031", "2029-12-31T16:02:00Z", [{ 번호: "1", quo_num: "990" }]),
    }, emptyFixes());
    expect(nos(e)).toEqual(["1/900", "2031-1/990", "2029-1/800"]);
  });
  it("작년 프로젝트 목록도 함께(같은 pro_num 은 올해 것 우선)", () => {
    const part = (rows: Record<string, string>[]) => ({ label: "p", parts: { "page=1": { at: "2027-01-05T00:00:00Z", rows } } });
    const e = inputsFromCaptures({
      intranet_projects: part([{ 번호: "1", 행사명: "[27001]가", pro_num: "21" }]),
      intranet_projects_prev: part([{ 번호: "2", 행사명: "[26002]나", pro_num: "12" }, { 번호: "1", 행사명: "[27001]가", pro_num: "21" }]),
    }, emptyFixes());
    expect(e.projectRows!.map((r) => r.pro_num)).toEqual(["21", "12"]);
  });
});

describe("거래처별초기이월 계정별 거래처 값(확장 0.9.7)", () => {
  it("계정코드 → 줄, 진단 조각은 빼고, 같은 계정은 늦게 받은 것", () => {
    const e = inputsFromCaptures({ wehago_opening_trade: { label: "t", parts: {
      "10800": { at: "2026-12-01T01:00:00Z", rows: [{ cd_trade: "1" }], info: { 계정코드: "10800" } },
      진단: { at: "2026-12-01T01:00:00Z", rows: [], info: { 까닭: "x" } },
    } } });
    expect([...(e.openingTrades ?? new Map())]).toEqual([["10800", [{ cd_trade: "1" }]]]);
  });
});

describe("모은 자료 읽기 한 번만(2026-12-04 되풀이 계산 고침)", () => {
  const at = "2026-11-30T00:00:00Z";
  const raw = (): Captures => ({ wehago_journal: { label: "분개장", parts: { a: { at, rows: [{ da_date: "20261110", no_acct: "1", cd_acctit: "10300", mn_bungae1: 1, mn_bungae2: 0 }] } } } } as Captures);
  it("같은 자료·같은 내용의 직접 정한 값이면 앞서 읽은 것을 그대로 쓴다(자금계획 방향을 붙인 자료로 불러도)", () => {
    const c = raw();
    const a = inputsFromCaptures(c, emptyFixes());
    expect(inputsFromCaptures(c, emptyFixes())).toBe(a);
    expect(inputsFromCaptures(withPlanDirection(c), emptyFixes())).toBe(a);
    expect(a).toEqual(inputsFromCaptures(raw(), emptyFixes()));
  });
  it("직접 정한 값이 다르면 다시 읽는다", () => {
    const c = raw();
    const a = inputsFromCaptures(c, emptyFixes());
    const f = emptyFixes(); f.payDates["pay:1"] = { date: "20261201", at };
    expect(inputsFromCaptures(c, f)).not.toBe(a);
    const g = emptyFixes(); g.projects["1"] = { proNum: "2", at };
    expect(inputsFromCaptures(c, g)).not.toBe(a);
  });
  it("자료 줄에 쓰지 않는 값(확인함 등)만 다르면 다시 읽지 않는다", () => {
    const c = raw(), a = inputsFromCaptures(c, null);
    const f = emptyFixes(); f.seen["x"] = { at };
    expect(inputsFromCaptures(c, f)).toBe(a);
  });
  it("정합성 점검도 같은 읽은 자료·같은 날이면 한 번만", () => {
    const inp = inputsFromCaptures(raw(), null);
    const r = runIntegrity(inp, "20261130");
    expect(runIntegrity(inp, "20261130")).toBe(r);
    expect(runIntegrity(inp, "20261201")).not.toBe(r);
  });
});

describe("신용카드 목록은 카드사 목록(ty_trade 15)일 때만 쓴다(2026-12-08)", () => {
  const row = (sq: string, trade: unknown) => ({ da_sbook: "20261102", sq_sbook: sq, cd_ctrade: "0000000139", ty_jungstat: 1, mn_total: 1000, ...(trade === undefined ? {} : { ty_trade: trade }) });
  const of = (rows: Record<string, unknown>[]): Captures => ({ wehago_card: { label: "위하고 신용카드(카드사 매입)", parts: { "dt_from=20260101&dt_to=20261231": { at: "2026-12-08T01:00:00Z", rows } } } });
  it("카드사 목록이면 그대로", () => {
    const e = inputsFromCaptures(of([row("1", 15), row("2", "15")]));
    expect(e.cardRows).toHaveLength(2);
    expect(e.cardNotCompany).toBeFalsy();
  });
  it("조회 조건 값이 없는 옛 자료도 그대로", () => {
    expect(inputsFromCaptures(of([row("1", undefined)])).cardRows).toHaveLength(1);
  });
  it("다른 조건 목록이 섞여 있으면 쓰지 않고 표시를 남긴다", () => {
    const e = inputsFromCaptures(of([row("1", 6), row("2", 15)]));
    expect(e.cardRows).toBeNull();
    expect(e.cardNotCompany).toBe(true);
  });
  it("못 받은 까닭만 남은 「진단」 조각뿐이면 카드 자료가 없는 것으로 본다(확장 0.11.9)", () => {
    const c: Captures = { wehago_card: { label: "위하고 신용카드(카드사 매입)", parts: { 진단: { at: "2026-12-09T01:00:00Z", rows: [], info: { 오류: "x" } } } } };
    expect(inputsFromCaptures(c).cardRows).toBeNull();
  });
  it("「진단」 조각이 함께 있어도 받은 목록은 그대로", () => {
    const c = of([row("1", 15)]);
    c.wehago_card!.parts.진단 = { at: "2026-12-09T01:00:00Z", rows: [], info: { 오류: "x" } };
    expect(inputsFromCaptures(c).cardRows).toHaveLength(1);
  });
});

describe("엑셀로 올린 카드 자료(확장 0.11.2)는 카드사 목록과 함께 쓴다", () => {
  const row = (sq: string, trade: unknown, amt = 1000, day = "20261102") => ({ da_sbook: day, sq_sbook: sq, cd_ctrade: "0000000963", nm_trade: "가맹점", ty_jungstat: 1, mn_total: amt, ty_trade: trade });
  const of = (main: Record<string, unknown>[], excel: Record<string, unknown>[], info: Record<string, string | number> = { 자료: "엑셀" }): Captures => ({ wehago_card: { label: "위하고 신용카드(카드사 매입)", parts: {
    "dt_from=20260101&dt_to=20261231": { at: "2026-12-08T01:00:00Z", rows: main, info: { 자료: "카드사" } },
    "dt_from=20260101&dt_to=20261231&자료=엑셀": { at: "2026-12-08T01:00:10Z", rows: excel, info },
  } } });
  it("엑셀 조각의 줄은 조회 조건 값이 달라도 쓴다", () => {
    const e = inputsFromCaptures(of([row("1", 15)], [row("9", 7, 2000)]));
    expect(e.cardRows).toHaveLength(2);
    expect(e.cardNotCompany).toBeFalsy();
  });
  it("카드사 목록에 이미 있는 사용(카드·사용일·가맹점·금액이 같음)은 엑셀 쪽을 뺀다. 같은 것이 엑셀에 더 많으면 남는 만큼만", () => {
    const e = inputsFromCaptures(of([row("1", 15)], [row("9", 7), row("10", 7), row("11", 7, 3000)]));
    expect(e.cardRows!.map((r) => r.sq_sbook)).toEqual(["1", "10", "11"]);
  });
  it("엑셀 표시가 없는 조각에 다른 조건 줄이 있으면 통째로 쓰지 않는다", () => {
    const e = inputsFromCaptures(of([row("1", 15)], [row("9", 6)], {}));
    expect(e.cardRows).toBeNull();
    expect(e.cardNotCompany).toBe(true);
  });
  it("엑셀 조각에 카드사 값(15)이나 잘못 받았던 값(6)의 줄이 있으면 통째로 쓰지 않는다", () => {
    expect(inputsFromCaptures(of([row("1", 15)], [row("9", 6)])).cardNotCompany).toBe(true);
    expect(inputsFromCaptures(of([row("1", 15)], [row("9", 15)])).cardRows).toBeNull();
  });
});

describe("같은 견적 번호 지급요청 두 줄(사용자 카드 2026-12-23)", () => {
  const P = (rows: Record<string, string>[]) => ({ intranet_payments: { label: "지급", parts: { "page=1&gyear=2026": { at: "2026-12-17T01:45:00Z", rows } } } });
  const r = (번호: string, o: Record<string, string> = {}) => ({ 번호, quo_num: "5108", pro_num: "7", 파트너: "가", 금액: "100", 지급요청일: "2026-12-18", ...o });
  it("내용이 같으면 번호가 늦은 한 건만 계산에 넘긴다", () => {
    const e = inputsFromCaptures(P([r("3"), r("2", { 관리팀승인: "반려" }), { 번호: "1", quo_num: "9" }]), emptyFixes());
    expect(e.paymentRows!.map((x) => x.번호)).toEqual(["3", "1"]);
    expect(e.payQuoConflicts).toBeUndefined();
  });
  it("내용이 다르면 두 건으로 넘기고 「확인 필요」 목록에 올린다", () => {
    const e = inputsFromCaptures(P([r("3"), r("2", { 지급요청일: "2026-12-25" })]), emptyFixes());
    expect(e.paymentRows!.map((x) => x.번호)).toEqual(["3", "2"]);
    expect(e.payQuoConflicts).toEqual([{ quo: "5108", nos: ["3", "2"], diff: ["지급요청일"] }]);
  });
});

describe("차입금 조각 합치기: 차입금 하나 = 거래처·차입 번호·차입일(전수 조사 A2, 2026-12-23)", () => {
  const loan = (bal: number) => ({ cd_trade: "9001", no_loan: "001", da_floan: "20250301", key_loan: 1, mn_janac: bal, nm_trade: "가은행" });
  it("기수가 바뀌어 두 조각에 같은 차입금이 있으면 늦게 받은 조각의 줄 하나만(잔액이 달라도 두 번 세지 않음)", () => {
    const c = { wehago_loans: { label: "위하고 차입금현황", parts: { "gisu=2": { at: "2026-12-01T00:00:00Z", rows: [loan(500)] }, "gisu=3": { at: "2027-01-05T00:00:00Z", rows: [loan(400)] } } } } as unknown as Captures;
    expect(inputsFromCaptures(c).loanRows!.map((r) => r.mn_janac)).toEqual([400]);
  });
  it("차입금현황은 그때 찍은 목록이라 가장 늦게 받은 조각 하나만: 옛 조각에만 있는(이미 갚은) 차입금은 세지 않는다", () => {
    const c = { wehago_loans: { label: "위하고 차입금현황", parts: { "gisu=2": { at: "2026-12-01T00:00:00Z", rows: [loan(500), { ...loan(90), no_loan: "009" }] }, "gisu=3": { at: "2027-01-05T00:00:00Z", rows: [loan(400)] } } } } as unknown as Captures;
    expect(inputsFromCaptures(c).loanRows!.map((r) => r.mn_janac)).toEqual([400]);
  });
  it("한 조각 안의 다른 차입금은 글자가 같아도 그대로 둔다", () => {
    const c = { wehago_loans: { label: "위하고 차입금현황", parts: { "gisu=2": { at: "2026-12-01T00:00:00Z", rows: [loan(500), { ...loan(500), no_loan: "002" }] } } } } as unknown as Captures;
    expect(inputsFromCaptures(c).loanRows).toHaveLength(2);
  });
});
