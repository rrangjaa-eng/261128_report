import { describe, it, expect } from "vitest";
import { dueChips, dueOf, nextRow } from "./uiParts";

const pressed = (html: string) => [...html.matchAll(/data-duechip="(\w+)" aria-pressed="true"/g)].map((m) => m[1]);

describe("다음 할 일 기한 단추", () => {
  it("새 줄은 「이번 주」가 눌린 채로 시작한다: 목요일에 「내일」과 날짜가 같아도(2026-12-17)", () => {
    expect(pressed(nextRow("2026-12-17", 0))).toEqual(["week"]);
    expect(pressed(nextRow("2027-01-04", 0))).toEqual(["week"]);
  });
  it("날짜가 빈 줄은 「기한 없음」이 눌린 채로(새 줄·저장된 기한 없는 할 일 고치기, 2026-12-24)", () => {
    expect(pressed(nextRow("2026-12-17", 1, undefined, false))).toEqual(["none"]);
    expect(pressed(nextRow("2026-12-17", 0, { what: "회신 받기", who: "", due: "" }, false))).toEqual(["none"]);
  });
  it("날짜가 정해진 할 일을 고칠 때는 아무 단추도 눌리지 않는다", () => {
    expect(pressed(nextRow("2026-12-17", 0, { what: "회신 받기", who: "", due: "2026-12-18" }, false))).toEqual([]);
  });
  it("「기한 없음」을 고르면 날짜가 빈다", () => {
    expect(dueOf("none", "2026-12-17")).toBe("");
  });
  it("일지 적기 줄과 「할 일 고치기」는 같은 단추 목록에서 고른 것만 보인다", () => {
    const names = (html: string) => [...html.matchAll(/data-duechip="(\w+)"[^>]*>([^<]+)</g)].map((m) => `${m[1]}:${m[2]}`);
    expect(names(nextRow("2026-12-17", 0))).toEqual(["1:내일", "week:이번 주", "next:다음 주", "none:기한 없음"]);
    expect(names(dueChips(["1", "next", "none"], ""))).toEqual(["1:내일", "next:다음 주", "none:기한 없음"]);
  });
});
