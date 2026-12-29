import { describe, it, expect } from "vitest";
import { profile, kindOf, receivedAt, dataParts } from "./profile";

describe("받은 때(한 곳)", () => {
  it("가장 늦게 받은 자료 조각의 시각, 「진단」 조각(못 받은 까닭)은 받은 것이 아니므로 뺀다", () => {
    const src = { label: "x", parts: { "page=1": { at: "2026-12-01T00:00:00Z", rows: [] }, 진단: { at: "2026-12-09T00:00:00Z", rows: [] }, "page=2": { at: "2026-12-03T00:00:00Z", rows: [] } } };
    expect(receivedAt(src)).toBe("2026-12-03T00:00:00Z");
    expect(dataParts(src).map(([k]) => k)).toEqual(["page=1", "page=2"]);
    expect(receivedAt(undefined)).toBe("");
    expect(receivedAt({ parts: { 진단: { at: "2026-12-09T00:00:00Z", rows: [] } } })).toBe("");
  });
});

describe("카드의 받은 때", () => {
  const ck = (y: number) => `dt_from=${y}0101&dt_to=${y}1231`, p = (at: string) => ({ at, rows: [{ a: 1 }] });
  const at = (parts: Record<string, { at: string; rows: Record<string, unknown>[] }>) => profile({ wehago_card: { label: "카드", parts } })[0]!.updatedAt;
  it("작년 목록만 새로 받았으면 받은 것으로 치지 않는다", () => {
    expect(at({ [ck(2027)]: p("2027-01-04T00:00:00Z"), [ck(2026)]: p("2027-01-20T00:00:00Z") })).toBe("2027-01-04T00:00:00Z");
    expect(at({ [ck(2026)]: p("2027-01-20T00:00:00Z") })).toBe("2026-12-31T14:59:59Z");
    expect(at({ [ck(2026)]: p("2026-12-28T00:00:00Z"), [`${ck(2026)}&자료=엑셀`]: p("2026-12-29T00:00:00Z") })).toBe("2026-12-29T00:00:00Z");
    expect(at({ old: p("2026-12-28T00:00:00Z") })).toBe("2026-12-28T00:00:00Z");
  });
});

describe("칸 종류", () => {
  it("날짜·숫자·글자·빈칸을 가린다", () => {
    expect(kindOf(["20261130", "2026-11-01", "2026.10.05", ""])).toBe("날짜");
    expect(kindOf([1000, "1,200", "-3,000", ""])).toBe("숫자");
    expect(kindOf(["가", "나", "1"])).toBe("글자");
    expect(kindOf(["", null, undefined])).toBe("빈칸");
  });
});

describe("자료 살펴보기 요약", () => {
  const captures = {
    wehago_journal: {
      label: "위하고 분개장",
      parts: {
        "start_date=20260101&end_date=20260630": { at: "2026-11-30T01:00:00Z", rows: [
          { da_date: "20260105", mn_bungae1: 1000, nm_remark: "가" },
          { da_date: "20260620", mn_bungae1: 0, nm_remark: "" },
        ] },
        "start_date=20260701&end_date=20261130": { at: "2026-11-30T02:00:00Z", rows: [
          { da_date: "20261120", mn_bungae1: 500, nm_remark: "나", nm_project: "P1" },
        ] },
      },
    },
  };
  const [s] = profile(captures);

  it("줄 수·조회 묶음 수·마지막으로 모은 때", () => {
    expect(s.label).toBe("위하고 분개장");
    expect(s.rows).toBe(3);
    expect(s.parts).toBe(2);
    expect(s.updatedAt).toBe("2026-11-30T02:00:00Z");
  });
  it("마지막으로 모은 때는 「진단」 조각(못 받은 까닭)을 세지 않는다", () => {
    const [d] = profile({ x: { label: "x", parts: { a: { at: "2026-12-01T00:00:00Z", rows: [{ v: 1 }] }, 진단: { at: "2026-12-08T00:00:00Z", rows: [] } } } } as never);
    expect(d!.updatedAt).toBe("2026-12-01T00:00:00Z");
    const [only] = profile({ x: { label: "x", parts: { 진단: { at: "2026-12-08T00:00:00Z", rows: [] } } } } as never);
    expect(only!.updatedAt).toBe("");
  });
  it("날짜 범위는 날짜 칸의 처음과 끝", () => {
    expect(s.dateRange).toEqual({ column: "da_date", from: "2026-01-05", to: "2026-11-20" });
  });
  it("칸마다 채워진 비율과 종류(값은 담지 않음)", () => {
    expect(s.columns).toEqual([
      { name: "da_date", filled: 1, kind: "날짜" },
      { name: "mn_bungae1", filled: 1, kind: "숫자" },
      { name: "nm_remark", filled: 2 / 3, kind: "글자" },
      { name: "nm_project", filled: 1 / 3, kind: "글자" },
    ]);
    expect(JSON.stringify(s)).not.toContain("1000");
  });
  it("자료가 없으면 빈 목록", () => {
    expect(profile({})).toEqual([]);
  });
});

describe("날짜로 잘못 보지 않기", () => {
  it("8자리 금액·코드는 날짜가 아니라 숫자", () => {
    expect(kindOf([12000000, 35000000, 48000000])).toBe("숫자");
    expect(kindOf(["20261399", "20260001"])).not.toBe("날짜");
  });
});

it("줄 수와 받은 때만 볼 때는 값을 하나도 읽지 않는다(항목은 자료 화면을 볼 때 한 번만)", () => {
  let read = 0;
  const row = { get a() { read++; return "2026-12-01"; } };
  const [s] = profile({ x: { label: "x", parts: { p: { at: "2026-12-01T00:00:00Z", rows: [row] } } } } as never);
  expect([s!.rows, s!.updatedAt, read]).toEqual([1, "2026-12-01T00:00:00Z", 0]);
  expect(s!.columns[0]!.kind).toBe("날짜");
  const once = read;
  void s!.columns; expect(read).toBe(once);
});
