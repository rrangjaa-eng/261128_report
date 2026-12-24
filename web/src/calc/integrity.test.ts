import { describe, it, expect } from "vitest";
import { runIntegrity } from "./integrity";
import type { CheckInputs } from "./fromCaptures";

const jr = (sq: string, date: string, no: string, acct: string, nm: string, dr: number, cr: number) =>
  ({ da_date: date, no_acct: no, sq_acttax2: sq, cd_acctit: acct, nm_acctit: nm, mn_bungae1: dr, mn_bungae2: cr });

// 손자료: 현금 초기 1,000(자산), 차입금 초기 400(부채), 자본금 초기 600(자본).
// 1/10 차입 100: 현금 100 / 차입금 100.
const journalRows = [
  jr("1", "20261126", "1", "10100", "현금", 100, 0), jr("2", "20261126", "1", "26000", "차입금", 0, 100),
  jr("2", "20261126", "1", "26000", "차입금", 0, 100), // 중복
  jr("3", "20261126", "2", "81100", "복리후생비", "x" as unknown as number, 0), // 못 읽음
];
const opening = { part: "bsflist_01", rows: [
  { cd_acctit: "10100", nm_acctit: "현금", mn_amt: 1000 }, { cd_acctit: "26000", nm_acctit: "차입금", mn_amt: 400 },
  { cd_acctit: "33100", nm_acctit: "자본금", mn_amt: 600 }, { cd_acctit: "01000", mn_amt: 5 },
] };
// 정답 시산표(가정 3이 맞을 때): 현금 1,100 차변, 차입금 500 대변, 자본금 600 대변.
const good = [{ cd_acctit: "10100", llp: 1100, rrp: 0 }, { cd_acctit: "26000", llp: 0, rrp: 500 }, { cd_acctit: "33100", llp: 0, rrp: 600 }];
const base: CheckInputs = {
  journalRows, opening, trial: { part: "p", rows: good, asOf: "20261127", asOfFrom: "조회 조건", day: null }, bookDay: null, planDay: null,
  counts: [{ source: "wehago_journal", label: "위하고 분개장", received: 4, reported: null }],
};

describe("runIntegrity", () => {
  it("점검 4가지와 중복·못 읽은 줄", () => {
    const r = runIntegrity(base, "20261130");
    expect(r.checks.map((c) => [c.id, c.status])).toEqual([
      ["trial-balance", "ok"], ["voucher-balanced", "ok"], ["count-match", "unknown"], ["freshness", "ok"],
    ]);
    expect(r.duplicates).toBe(1);
    expect(r.unreadable.map((u) => u.source)).toEqual(["분개장", "초기이월"]);
    expect(r.mismatches).toEqual([]);
    expect(r.meta).toEqual({ asOf: "20261127", asOfFrom: "조회 조건", openingPart: "bsflist_01", journalLines: 2 });
  });
  it("초기이월 부호가 반대인 시산표면 어긋난 계정 대부분이 '부호를 뒤집으면 맞음'", () => {
    // 위하고가 부채·자본 mn_amt 를 음수로 준다고 해 보자 → 우리 계산은 차입금 +400, 자본금 +600 으로 읽는다.
    const flipped = { part: "bsflist_01", rows: [
      { cd_acctit: "10100", nm_acctit: "현금", mn_amt: 1000 }, { cd_acctit: "26000", nm_acctit: "차입금", mn_amt: -400 },
      { cd_acctit: "33100", nm_acctit: "자본금", mn_amt: -600 },
    ] };
    const trial = [...good, { cd_acctit: "12000", nm_acctit: "외상매출금", llp: 7, rrp: 0 }];
    const r = runIntegrity({ ...base, opening: flipped, trial: { ...base.trial!, rows: trial } }, "20261130");
    expect(r.checks[0]!.status).toBe("fail");
    expect(r.mismatches).toEqual([
      { account: "33100", name: "자본금", kind: "자본", computed: 600, trial: -600, diff: 1200, flip: true },
      { account: "26000", name: "차입금", kind: "부채", computed: 300, trial: -500, diff: 800, flip: true },
      { account: "12000", name: "외상매출금", kind: "자산", computed: 0, trial: 7, diff: -7, flip: false },
    ]);
    expect(r.flip).toEqual({ matched: 2, of: 3, kinds: { 부채: 1, 자본: 1 } });
  });
  it("전체 건수를 몰라도 시산표가 모두 맞고 못 읽은 줄이 없으면 줄 수는 통과(시산표로 확인)", () => {
    const clean = journalRows.filter((r) => r.cd_acctit !== "81100");
    const op = { ...opening, rows: opening.rows.filter((r) => r.cd_acctit !== "01000") };
    const r = runIntegrity({ ...base, journalRows: clean, opening: op }, "20261130");
    const c = r.checks.find((x) => x.id === "count-match")!;
    expect(c.status).toBe("ok");
    expect(c.detail).toMatch(/시산표/);
  });
  it("시산표가 어긋나면 전체 건수를 모르는 줄 수는 그대로 확인 못 함", () => {
    const op = { ...opening, rows: opening.rows.filter((r) => r.cd_acctit !== "01000") };
    const clean = journalRows.filter((r) => r.cd_acctit !== "81100");
    const bad = [{ cd_acctit: "10100", llp: 1000, rrp: 0 }, ...good.slice(1)];
    const r = runIntegrity({ ...base, journalRows: clean, opening: op, trial: { ...base.trial!, rows: bad } }, "20261130");
    expect(r.checks.find((x) => x.id === "count-match")!.status).toBe("unknown");
  });
  it("기준일이 없으면 시산표 점검은 확인 못 함", () => {
    const r = runIntegrity({ ...base, trial: { ...base.trial!, asOf: null } }, "20261130");
    expect(r.checks[0]).toMatchObject({ status: "unknown", detail: expect.stringContaining("기준일") });
  });
  it("줄 수: 하나라도 모자라면 어긋남, 모두 맞으면 통과", () => {
    const c = (reported: number | null, received = 4) => ({ source: "s", label: "자료", received, reported });
    expect(runIntegrity({ ...base, counts: [c(4), c(5)] }, "20261130").checks[2]!.status).toBe("fail");
    expect(runIntegrity({ ...base, counts: [c(4), c(4)] }, "20261130").checks[2]!.status).toBe("ok");
    expect(runIntegrity({ ...base, counts: [] }, "20261130").checks[2]!.status).toBe("unknown");
  });
});
