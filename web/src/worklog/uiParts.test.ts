import { describe, it, expect } from "vitest";
import { nextRow } from "./uiParts";

const pressed = (html: string) => [...html.matchAll(/data-duechip="(\w+)" aria-pressed="true"/g)].map((m) => m[1]);

describe("다음 할 일 기한 단추", () => {
  it("새 줄은 「이번 주」가 눌린 채로 시작한다: 목요일에 「내일」과 날짜가 같아도(2026-12-17)", () => {
    expect(pressed(nextRow("2026-12-17", 0))).toEqual(["week"]);
    expect(pressed(nextRow("2027-01-04", 0))).toEqual(["week"]);
  });
  it("기본 기한이 없는 줄은 아무것도 눌리지 않는다", () => {
    expect(pressed(nextRow("2026-12-17", 1, undefined, false))).toEqual([]);
  });
});
