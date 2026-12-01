import { describe, expect, it } from "vitest";
import manifestRaw from "../../extension/manifest.json?raw";
import { EXPECTED_EXT_VERSION, isOlder } from "./extversion";

describe("isOlder", () => {
  it("숫자 단위로 비교한다", () => {
    expect(isOlder("0.9.9", "0.9.11")).toBe(true);
    expect(isOlder("0.9.11", "0.9.9")).toBe(false);
    expect(isOlder("0.9.11", "0.9.11")).toBe(false);
    expect(isOlder("0.10.0", "0.9.11")).toBe(false);
    expect(isOlder("0.9", "0.9.1")).toBe(true);
    expect(isOlder("1.0.0", "0.9.11")).toBe(false);
  });
  it("version 이 아예 없는 옛 확장은 낮음", () => {
    expect(isOlder(undefined, "0.9.11")).toBe(true);
    expect(isOlder(null, "0.9.11")).toBe(true);
    expect(isOlder("", "0.9.11")).toBe(true);
  });
  it("형식이 이상하면 낮다고 보지 않는다", () => {
    expect(isOlder("abc", "0.9.11")).toBe(false);
    expect(isOlder("0.9.x", "0.9.11")).toBe(false);
    expect(isOlder(12, "0.9.11")).toBe(false);
    expect(isOlder("0.9.1", "bad")).toBe(false);
  });
  it("기대 버전은 확장 manifest 의 version", () => {
    const m = JSON.parse(manifestRaw);
    expect(EXPECTED_EXT_VERSION).toBe(m.version);
  });
});
