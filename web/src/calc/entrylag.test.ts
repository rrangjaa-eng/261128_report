import { describe, it, expect } from "vitest";
import { entryLag, renderEntryLag, vouchersOf } from "./entrylag";
import type { RawRow } from "./journal";

// 가짜 자료: 2026-05~10월 달마다 비용 전표 10건. 전표일 10일, 입력은 달 끝 +3일(8건) 또는 +20일(2건).
const ymd = (y: number, m: number, d: number) => `${y}${String(m).padStart(2, "0")}${String(d).padStart(2, "0")}`;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10) + "T10:00:00.000";
function fake(): RawRow[] {
  const rows: RawRow[] = [];
  for (let m = 5; m <= 10; m++) {
    const end = Date.UTC(2026, m, 0);
    for (let i = 0; i < 10; i++) {
      const no = String(i + 1);
      const ins = end + (i < 8 ? 3 : 20) * 86400000;
      rows.push({ da_date: ymd(2026, m, 10), no_acct: no, cd_acctit: "81100", dt_insert: iso(ins) });
      rows.push({ da_date: ymd(2026, m, 10), no_acct: no, cd_acctit: "25300", dt_insert: iso(ins + 86400000) });   // 같은 전표의 늦은 줄
    }
  }
  return rows;
}

describe("entryLag", () => {
  it("전표 단위로 묶고 가장 이른 입력일을 쓴다", () => {
    const v = vouchersOf(fake());
    expect(v).toHaveLength(60);
    expect(v[0]).toMatchObject({ date: "2026-05-10", kind: "매입·비용 전표", insert: "2026-06-03" });
  });
  it("기준일은 계산 꼴(YYYYMMDD)로 받아도 같다(대표 보고가 YYYYMMDD 로 넘김, 연도 넘어갈 때 점검 다)", () => {
    const a = entryLag(fake(), "20261201"), b = entryLag(fake(), "2026-12-01");
    expect(a.months).toEqual(["2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10"]);
    expect(a).toEqual(b);
  });
  it("중앙값·90% 날·지금 들어온 비율·90% 예상일", () => {
    const r = entryLag(fake(), "2026-12-01");
    const c = r.kinds.find((k) => k.kind === "매입·비용 전표")!;
    expect(r.months).toEqual(["2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10"]);
    expect(c.n).toBe(60); expect(c.low).toBe(false);
    // 지연일: 전표일 10일 → 달 끝+3 → 예: 5월 10일→6월 3일 = 24일, 늦은 건 41일
    expect(c.median).toBeGreaterThan(20); expect(c.p90).toBeGreaterThan(c.median!);
    // 전월(11월): 11/30 +1일 시점에 과거엔 입력 0% (달 끝+3일에야 들어옴)
    expect(c.prev!.pctNow).toBe(0);
    expect(c.prev!.p90Date).toBe("2026-12-20");   // 달 끝 +20일에 100% (90번째 = 9번째 건 = +20일)
    expect(c.cur!.pctNow).toBe(0);
    expect(r.summary).toContain("11월 비용 전표는 보통 12월 20일쯤 90%가 들어옵니다");
    expect(r.summary).toContain("약 0% 들어온 상태");
  });
  it("종류별 30건 미만이면 판단하지 않는다", () => {
    const r = entryLag(fake(), "2026-12-01");
    const s = r.kinds.find((k) => k.kind === "매출 전표")!;
    expect(s.low).toBe(true); expect(s.prev).toBeNull();
    expect(renderEntryLag(r)).toContain("판단하기에 기록이 적음");
    expect(entryLag(fake().slice(0, 20), "2026-12-01").summary).toContain("기록이 적음");
  });
  it("입력 시각을 못 읽은 전표는 세지 않고 알린다", () => {
    const r = entryLag([{ da_date: "20260510", no_acct: "1", cd_acctit: "81100", dt_insert: "" }], "2026-12-01");
    expect(r.noInsert).toBe(1);
  });
  it("HTML에 계산 방법과 장부 불변 안내가 있다", () => {
    const h = renderEntryLag(entryLag(fake(), "2026-12-01"));
    expect(h).toContain('<details class="how"><summary>계산 방법</summary>');
    expect(h).toMatch(/<th>장부 숫자<\/th><td[^>]*>바꾸지 /);
    expect(h).toContain("12/20");
  });
});
