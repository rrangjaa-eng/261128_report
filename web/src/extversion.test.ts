import { describe, expect, it } from "vitest";
import manifestRaw from "../../extension/manifest.json?raw";
import { EXPECTED_EXT_VERSION, EXT_ZIP_URL, extZipName, isOlder } from "./extversion";
// @ts-expect-error 타입 선언 없는 .mjs 스크립트
import { zipFileName } from "../../scripts/zip-extension.mjs";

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

describe("확장 zip 이름", () => {
  it("화면과 zip 만드는 스크립트가 같은 이름을 쓴다", () => {
    expect(extZipName("0.9.11")).toBe(zipFileName("0.9.11"));
    expect(EXT_ZIP_URL).toBe(`/download/${zipFileName(EXPECTED_EXT_VERSION)}`);
  });
});

it("삭제 대기·인원 집계 수정 전 확장에 업데이트를 안내한다", () => {
  expect(isOlder("0.11.32", EXPECTED_EXT_VERSION)).toBe(true);
});
