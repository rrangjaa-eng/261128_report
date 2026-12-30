import { describe, it, expect } from "vitest";
import { COLLECT_GROUPS, collectPlan, dueSteps, bundleSteps, isOldData, lateText } from "./collectPlan";
import { ALL_SOURCES } from "./view";

// 서울 시각으로 만든 순간(UTC+9)
const kst = (s: string) => new Date(`${s}+09:00`);
const allAt = (iso: string) => Object.fromEntries(COLLECT_GROUPS.flatMap((g) => g.sources).map((s) => [s, iso]));
const row = (rows: ReturnType<typeof collectPlan>, key: string) => rows.find((r) => r.key === key)!;

describe("받을 때 추천(2026-12-08 시안)", () => {
  it("묶음 12줄, 확장 단계는 빠짐없이 한 번씩", () => {
    expect(COLLECT_GROUPS).toHaveLength(12);
    const steps = COLLECT_GROUPS.flatMap((g) => g.steps);
    expect(new Set(steps).size).toBe(steps.length);
    expect(steps.sort()).toEqual(["biz_income", "card", "close_bs", "close_surplus", "fixed_assets", "intranet_payment_details", "intranet_payments", "intranet_payments_next", "intranet_payments_prev", "intranet_projects", "intranet_projects_next", "intranet_projects_prev", "journal", "journal_prev", "loans", "opening", "other_income", "payroll", "plan", "staff", "trial_balance", "wht_filings"]);
  });
  it("묶음 자료를 모으면 확장이 받는 자료 전부(ALL_SOURCES)와 같다", () => {
    expect(COLLECT_GROUPS.flatMap((g) => [...g.sources, ...(g.moved ?? [])]).sort()).toEqual(Object.keys(ALL_SOURCES).sort());
  });
  it("한 번도 안 받은 자료는 늘 받을 때", () => {
    const r = collectPlan({}, kst("2026-12-08T10:00:00"));
    expect(r.every((x) => x.due && x.last === "")).toBe(true);
  });
  it("묶음 안에 하나라도 없으면 받을 때(자금계획 상세 없음)", () => {
    const last = allAt("2026-12-08T00:30:00Z");
    delete last.wehago_plan_detail;
    expect(row(collectPlan(last, kst("2026-12-08T10:00:00")), "plan").due).toBe(true);
  });
  it("매일: 서울 날짜로 오늘 안 받았으면 받을 때", () => {
    const now = kst("2026-12-08T09:00:00");
    expect(row(collectPlan(allAt("2026-12-07T23:30:00Z"), now), "journal").due).toBe(false);   // 서울 12/8 08:30
    const r = row(collectPlan(allAt("2026-12-07T14:00:00Z"), now), "journal");                    // 서울 12/7 23:00
    expect(r.due).toBe(true);
    expect(r.next).toBe("2026-12-08");
  });
  it("묶음의 마지막 수집은 가장 오래된 자료 기준", () => {
    const last = allAt("2026-12-08T00:30:00Z");
    last.wehago_trial_balance = "2026-12-06T00:30:00Z";
    expect(row(collectPlan(last, kst("2026-12-08T10:00:00")), "journal").last).toBe("2026-12-06T00:30:00Z");
  });
  it("매주: 7일 지나면", () => {
    const last = allAt("2026-12-03T00:05:00Z");
    expect(row(collectPlan(last, kst("2026-12-09T10:00:00")), "card")).toMatchObject({ due: false, next: "2026-12-10" });
    expect(row(collectPlan(last, kst("2026-12-10T09:06:00")), "card").due).toBe(true);
    // 「다음」이 오늘이면 받을 때(시각까지 기다리지 않음 — 「오늘」인데 최신으로 보이지 않게)
    expect(row(collectPlan(last, kst("2026-12-10T08:00:00")), "card").due).toBe(true);
  });
  it("작년 분개장 묶음: 시산표가 그대로라 보관한 분개장을 다시 쓴 날도 받은 것으로 본다", () => {
    const last = allAt("2027-01-10T00:00:00Z");
    last.wehago_trial_balance_prev = "2027-02-01T01:00:00Z";   // 2/1 받기 → 시산표만 새로, 분개장은 보관한 것 그대로
    expect(row(collectPlan(last, kst("2027-02-01T11:00:00")), "prev")).toMatchObject({ due: false, next: "2027-03-01", last: "2027-02-01T01:00:00Z" });
    // 작년 말 시산표가 아직 없어도(기준일이 12/31 아님) 분개장을 받았으면 그 때로 본다
    delete last.wehago_trial_balance_prev;
    expect(row(collectPlan(last, kst("2027-01-20T11:00:00")), "prev")).toMatchObject({ due: false, next: "2027-02-01" });
    // 분개장이 없으면 늘 받을 때
    const none = allAt("2027-02-01T01:00:00Z"); delete none.wehago_journal_prev;
    expect(row(collectPlan(none, kst("2027-02-01T11:00:00")), "prev").due).toBe(true);
  });
  it("매달: 이번 달(서울)에 안 받았으면, 다음은 다음 달 1일", () => {
    expect(row(collectPlan(allAt("2026-11-28T08:00:00Z"), kst("2026-12-08T10:00:00")), "loans").due).toBe(true);
    expect(row(collectPlan(allAt("2026-12-01T00:30:00Z"), kst("2026-12-08T10:00:00")), "hr")).toMatchObject({ due: false, next: "2027-01-01" });
  });
  it("해마다: 1~3월엔 달마다, 4월부터는 올해 4월 뒤 한 번", () => {
    expect(row(collectPlan(allAt("2027-01-20T00:00:00Z"), kst("2027-02-03T10:00:00")), "prev")).toMatchObject({ due: true });
    expect(row(collectPlan(allAt("2027-02-03T00:00:00Z"), kst("2027-02-20T10:00:00")), "prev")).toMatchObject({ due: false, next: "2027-03-01" });
    expect(row(collectPlan(allAt("2027-03-20T00:00:00Z"), kst("2027-04-02T10:00:00")), "opening").due).toBe(true);
    expect(row(collectPlan(allAt("2027-04-02T03:00:00Z"), kst("2027-09-01T10:00:00")), "opening")).toMatchObject({ due: false, next: "2028-01-01" });
    // 12월 8일, 11월 30일에 받은 작년 분개장: 4월 뒤에 받았으니 최신, 다음은 1월 1일
    expect(row(collectPlan(allAt("2026-11-30T07:37:00Z"), kst("2026-12-08T10:00:00")), "prev")).toMatchObject({ due: false, next: "2027-01-01" });
  });
  it("자동으로 하루 한 번만 받는 작년·내년 목록은 「마지막 받은 때」를 붙잡지 않는다(2026-12-30 사용자: 17시에 받았는데 두 줄만 17:00)", () => {
    const now = kst("2026-12-30T17:10:00"), old = "2026-12-30T06:40:00Z", at17 = "2026-12-30T08:00:00Z";
    const last = { ...allAt(at17), intranet_payments_prev: old, intranet_payments_next: old, intranet_projects_prev: old };
    for (const key of ["journal", "plan", "pay", "proj"]) expect(row(collectPlan(last, now), key)).toMatchObject({ last: at17, due: false, next: "2026-12-31" });
    expect(row(collectPlan(last, now), "pay").oldest).toBe(old);
  });
  it("작년·내년 목록을 오늘 받지 못했으면 올해 것을 받았어도 받을 때", () => {
    const last = { ...allAt("2026-12-30T08:00:00Z"), intranet_payments_next: "2026-12-29T08:00:00Z" };
    expect(row(collectPlan(last, kst("2026-12-30T17:10:00")), "pay")).toMatchObject({ last: "2026-12-30T08:00:00Z", due: true });
    expect(row(collectPlan({ ...last, intranet_payments_next: undefined }, kst("2026-12-30T17:10:00")), "pay")).toMatchObject({ due: true });
  });
  it("매시간 받는 자료끼리는 가장 오래된 때를 보인다(지급 요청 상세만 못 받음)", () => {
    const last = { ...allAt("2026-12-30T08:00:00Z"), intranet_payment_details: "2026-12-30T07:02:00Z" };
    expect(row(collectPlan(last, kst("2026-12-30T17:10:00")), "pay").last).toBe("2026-12-30T07:02:00Z");
  });
  it("dueSteps: 받을 때 된 묶음의 단계만, 순서대로", () => {
    const last = allAt("2026-12-08T00:30:00Z");
    last.wehago_loans = "2026-11-28T08:00:00Z";
    last.intranet_payment_details = "2026-12-07T09:00:00Z";
    expect(dueSteps(collectPlan(last, kst("2026-12-08T10:00:00")))).toEqual(["intranet_payments", "intranet_payments_prev", "intranet_payments_next", "intranet_payment_details", "loans"]);
  });
  it("묶음 받기(사용자 2026-12-08): 매일 ⊂ 매주 ⊂ 매달, 해마다 묶음은 어느 것에도 안 들어감", () => {
    const day = bundleSteps("day"), week = bundleSteps("week"), month = bundleSteps("month");
    expect(day).toEqual(["journal", "trial_balance", "plan", "intranet_payments", "intranet_payments_prev", "intranet_payments_next", "intranet_payment_details", "intranet_projects", "intranet_projects_prev"]);
    expect(week).toEqual([...day, "card", "intranet_projects_next"]);
    expect(month).toEqual([...week, "payroll", "staff", "biz_income", "other_income", "wht_filings", "loans", "fixed_assets", "close_bs", "close_surplus"]);
    for (const s of ["journal_prev", "opening"]) expect(month).not.toContain(s);
  });
});

describe("오래된 자료 = 서울 날짜가 바뀌면(사용자 카드 2026-12-17)", () => {
  it("같은 서울 날은 오래되지 않음, 자정을 넘기면 오래됨", () => {
    const now = Date.parse("2026-12-05T15:30:00Z");                 // 서울 12-06 00:30
    expect(isOldData("2026-12-05T14:59:00Z", now)).toBe(true);     // 서울 12-05 23:59
    expect(isOldData("2026-12-05T15:00:00Z", now)).toBe(false);    // 서울 12-06 00:00
    expect(isOldData("2026-12-04T16:00:00Z", Date.parse("2026-12-05T14:00:00Z"))).toBe(false);   // 22시간 지났어도 같은 서울 날(12-05)
    expect(isOldData("", now)).toBe(false);
  });
});

describe("받는 주기를 넘긴 자료 한 줄(사용자 카드 2026-12-29)", () => {
  const now = new Date("2026-12-29T03:00:00Z"), fresh = "2026-12-29T00:00:00Z";
  const all = (over: Record<string, string | undefined>) => ({ ...Object.fromEntries(COLLECT_GROUPS.flatMap((g) => g.sources).map((s) => [s, fresh])), ...over });
  it("매주·매달·해마다 받는 자료만, 그 보고가 쓰는 것만, 며칠 전에 받았는지", () => {
    expect(lateText("week", all({}), now)).toBe("");
    expect(lateText("week", all({ wehago_journal: "2026-12-01T00:00:00Z", wehago_card: "2026-12-08T00:00:00Z", wehago_loans: "2026-11-20T00:00:00Z", wehago_fixed_assets: "2026-01-01T00:00:00Z" }), now))
      .toBe("받는 주기를 넘긴 자료: 신용카드(카드사 매입) 21일 전 받음(매주), 차입금현황 39일 전 받음(매달)");
  });
  it("주기 안이면 말하지 않고, 다 받지 않은 자료는 그렇게 적는다", () => {
    expect(lateText("week", all({ wehago_card: "2026-12-23T00:00:00Z" }), now)).toBe("");
    expect(lateText("month", all({ intranet_projects_next: undefined }), now)).toBe("받는 주기를 넘긴 자료: 프로젝트 목록(내년) 아직 받지 않음(매주)");
    expect(lateText("week", all({ intranet_projects_next: undefined }), now)).toBe("");
  });
});
