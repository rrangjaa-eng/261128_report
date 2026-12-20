import { describe, it, expect } from "vitest";
import { seoulStamp, seoulIso, seoulYmd } from "../seoul.mjs";
import { historyName, editsName } from "../cloudsave.mjs";
import { worklogHistoryName } from "../worklog.mjs";
import { accountsHistoryName } from "../accounts.mjs";

// 서울 1월 1일 0시 30분 = UTC 12월 31일 15시 30분.
const NY = new Date("2026-12-31T15:30:00.123Z");
describe("서버 서울 날짜 한 곳", () => {
  it("서울 날짜·시각", () => {
    expect(seoulStamp(NY).slice(0, 23)).toBe("2027-01-01T00:30:00.123");
    expect(seoulIso(NY)).toBe("2027-01-01");
    expect(seoulYmd(NY)).toBe("20270101");
  });
  it("기록 파일 이름이 모두 서울 날짜", () => {
    expect(historyName(NY)).toBe("history/2027-01-01T00-30-00_123.json.gz");
    expect(editsName(NY)).toBe("history/2027-01-01-edits.json.gz");
    expect(worklogHistoryName(NY)).toBe("worklog/history/2027-01-01T00-30-00-123.json");
    expect(accountsHistoryName(NY)).toBe("accounts/history/2027-01-01T00-30-00-123.json");
  });
});
