import { describe, it, expect } from "vitest";
import { fixPaymentDate, fixPaymentDates } from "./paydate";

const row = (번호: string, 지급요청일: string, 등록일: string) => ({ 번호, 지급요청일, 등록일 });

describe("지급 요청 날짜: 잘못 적힌 연도를 등록일로 바로잡기", () => {
  it("연도가 등록일과 2년 이상 다르면 월·일은 그대로, 연도만 등록일에 가장 가까운 해로", () => {
    const a = fixPaymentDate(row("471", "2060.09.18", "2026-09-17 01:14:58"));
    expect(a.row.지급요청일).toBe("2026.09.18");
    expect(a.fixes[0]).toMatchObject({ no: "471", raw: "2060.09.18", fixed: "2026.09.18", reg: "2026.09.17" });
    expect(fixPaymentDate(row("86", "2002.06.05", "2026-05-06 11:27:22")).row.지급요청일).toBe("2026.06.05");
  });
  it("등록일보다 183일 앞서면 그대로 두고 184일부터 확인한다", () => {
    expect(fixPaymentDate(row("1", "2025.12.31", "2026-07-02")).fixes).toEqual([]);
    expect(fixPaymentDate(row("2", "2025.12.31", "2026-07-03")).fixes[0]?.why).toContain("184일");
  });
  it("해가 바뀌는 때: 12월에 등록한 1월 지급은 다음 해", () => {
    expect(fixPaymentDate(row("1", "2060.01.10", "2026-12-20 10:00:00")).row.지급요청일).toBe("2027.01.10");
  });
  it("멀쩡한 날짜와 빈 값은 그대로, 기록도 없음", () => {
    for (const r of [row("2", "2026.09.18", "2026-09-17 01:00:00"), row("3", "", "2026-09-17 01:00:00"), row("4", "2027.01.05", "2026-12-28 09:00:00")]) {
      const f = fixPaymentDate(r);
      expect(f.row).toBe(r);
      expect(f.fixes).toEqual([]);
    }
  });
  it("자료로 정할 수 없는 것은 고치지 않고 확인 필요로만 남긴다", () => {
    const bad = fixPaymentDate(row("157", "2006.03.0d", "2026-05-28 17:18:20"));
    expect(bad.row.지급요청일).toBe("2006.03.0d");
    expect(bad.fixes[0]).toMatchObject({ fixed: null, why: "날짜로 읽을 수 없는 값" });
    const year = fixPaymentDate(row("91", "2025.05.29", "2026-05-06 14:57:49"));
    expect(year.row.지급요청일).toBe("2025.05.29");
    expect(year.fixes[0].fixed).toBeNull();
    const leap = fixPaymentDate(row("5", "2060.02.29", "2026-02-20 10:00:00"));
    expect(leap.fixes[0].fixed).toBeNull();
  });
  it("등록일이 없으면 건드리지 않는다", () => {
    expect(fixPaymentDate(row("6", "2060.09.18", "")).fixes).toEqual([]);
  });
  it("여러 줄: 고친 줄만 바뀌고 기록이 모인다", () => {
    const r = fixPaymentDates([row("469", "2060.09.18", "2026-09-17 01:03:34"), row("470", "2026.09.18", "2026-09-17 01:08:22")]);
    expect(r.rows.map((x) => x.지급요청일)).toEqual(["2026.09.18", "2026.09.18"]);
    expect(r.fixes.map((x) => x.no)).toEqual(["469"]);
  });
});
