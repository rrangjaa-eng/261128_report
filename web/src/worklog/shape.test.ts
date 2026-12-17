import { describe, expect, it } from "vitest";
import { readWorklog, emptyWorklog } from "./model";
import { goodWorklog, WORKLOG_MAX } from "../../../server/worklog.mjs";
import { IMPORT_MAX } from "./importFile";

// 업무일지 모양 검사: 화면이 읽는 것과 서버가 저장하는 것이 같은 겉모양 규칙(중복 계산 묶음 11).
describe("업무일지 모양: 화면과 서버가 한 규칙", () => {
  const base = { ...emptyWorklog() };
  it.each([
    ["checks 가 목록", { ...base, checks: [] }],
    ["events 가 객체", { ...base, events: {} }],
    ["months 가 목록", { ...base, months: [] }],
    ["dismissed 가 글", { ...base, dismissed: "x" }],
  ])("서버가 저장하지 않는 모양은 화면도 읽지 않는다: %s", (_n, v) => {
    expect(goodWorklog(v)).toBe(false);
    expect(readWorklog(v)).toBe(null);
  });
  it("빈 일지는 둘 다 받는다", () => {
    expect(goodWorklog(base)).toBe(true);
    expect(readWorklog(base)).not.toBe(null);
  });
  it("가져오기 한도 = 서버 저장 한도(한 값)", () => expect(IMPORT_MAX).toBe(WORKLOG_MAX));
});
