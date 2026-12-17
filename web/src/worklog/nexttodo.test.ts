import { describe, it, expect } from "vitest";
import { nextTodoKey, todoFromNext, unclaimedNexts } from "./todos";
import type { Entry, Worklog } from "./model";

const e = (id: string, nexts: string[], deleted = false): Entry => ({
  id, kind: "요청", date: "2026-12-01", area: "회계", text: "x", qty: [], caseId: null, createdAt: "t", updatedAt: "t",
  detail: { next: { what: nexts[0] ?? "", who: "", due: "" }, nextMore: nexts.slice(1).map((w) => ({ what: w, who: "갑", due: "2026-12-05" })) }, ...(deleted ? { deleted: true } : {}),
} as unknown as Entry);

describe("다음 할 일 → 할 일 한 곳", () => {
  it("열쇠는 일지#줄 번호", () => expect(nextTodoKey("a", 0)).toBe("a#0"));
  it("할 일이 맡지 않은 줄만, 지운 일지는 뺌", () => {
    const wl = { version: 1, entries: [e("a", ["하나", "둘"]), e("b", ["셋"], true)], cases: [], todos: [{ id: "t", title: "하나", fromEntry: "a", createdAt: "t", updatedAt: "t" }] } as unknown as Worklog;
    expect(unclaimedNexts(wl).map((x) => nextTodoKey(x.e.id, x.nx.idx))).toEqual(["a#1"]);
  });
  it("할 일 모양: 담당은 괄호, 줄 번호 0은 fromIdx 없음", () => {
    const a = e("a", ["하나", "둘"]);
    const [n0, n1] = unclaimedNexts({ version: 1, entries: [a], cases: [], todos: [] } as unknown as Worklog).map((x) => x.nx);
    expect(todoFromNext(a, n0!, "i", "now")).not.toHaveProperty("fromIdx");
    expect(todoFromNext(a, n1!, "j", "now")).toMatchObject({ id: "j", title: "둘 (갑)", due: "2026-12-05", fromEntry: "a", fromIdx: 1 });
  });
});

import { keepEarlier } from "./payreview";
describe("지급요청 확인한 날: 먼저 확인한 날이 이김(한 곳)", () => {
  it("없으면 넣고, 있으면 더 이른 날", () => {
    const o: Record<string, string> = { a: "2026-12-05" };
    keepEarlier(o, "a", "2026-12-07"); keepEarlier(o, "a", "2026-12-03"); keepEarlier(o, "b", "2026-12-09");
    expect(o).toEqual({ a: "2026-12-03", b: "2026-12-09" });
  });
});

import { linkUrl } from "./tidy";
describe("근거 주소 꼴(한 곳)", () => {
  it("주소·# 은 그대로, 나머지는 https:// 붙임", () => {
    expect(linkUrl("https://a.b/c")).toBe("https://a.b/c");
    expect(linkUrl("#log")).toBe("#log");
    expect(linkUrl("drive.google.com/x")).toBe("https://drive.google.com/x");
  });
});

import { routineIdOf, sourceRoutineOf, waitsForSource } from "./measures";
describe("반복 업무 틀·자료 대기(한 곳)", () => {
  const wl = { version: 1, entries: [], cases: [], todos: [], routines: [{ id: "r1", title: "카드", source: " 카드사 " }, { id: "r2", title: "급여", source: "" }] } as unknown as Worklog;
  it("열쇠 「틀|날」의 틀, 자료 받을 곳 있는 틀만", () => {
    expect(routineIdOf({ fromRoutine: "r1|2026-12-10" })).toBe("r1");
    expect(routineIdOf({})).toBeNull();
    expect(sourceRoutineOf(wl, { fromRoutine: "r1|2026-12-10" })?.id).toBe("r1");
    expect(sourceRoutineOf(wl, { fromRoutine: "r2|2026-12-10" })).toBeUndefined();
  });
  it("자료 대기 = 자료 받을 곳 있음·기한 지남·받은 날·완료 없음", () => {
    const t = { fromRoutine: "r1|2026-12-10", due: "2026-12-10" };
    expect(waitsForSource(wl, t, "2026-12-11")).toBe(true);
    expect(waitsForSource(wl, t, "2026-12-10")).toBe(false);
    expect(waitsForSource(wl, { ...t, gotOn: "2026-12-09" }, "2026-12-11")).toBe(false);
    expect(waitsForSource(wl, { ...t, doneOn: "2026-12-11" }, "2026-12-11")).toBe(false);
    expect(waitsForSource(wl, { ...t, fromRoutine: "r2|2026-12-10" }, "2026-12-11")).toBe(false);
  });
});

import { evidenceLinks } from "./uiParts";
describe("근거 링크 그리기(한 곳)", () => {
  it("사이트 안(#)은 같은 창, 밖 주소는 새 창, 주소 없으면 글만", () => {
    expect(evidenceLinks([{ label: "기록", url: "#log" }, { label: "문서", url: "https://a.b" }, { label: "메모", url: "" }] as never))
      .toBe('<a href="#log" target="_self" rel="noopener">기록</a>, <a href="https://a.b" target="_blank" rel="noopener">문서</a>, 메모');
  });
});

describe("점검 열쇠 → 분야(area.ts 한 곳)", () => {
  it("지급·증빙·기타", async () => {
    const { checkArea } = await import("./area");
    expect(checkArea("notplan:1")).toBe("자금·지급");
    expect(checkArea("dup:1")).toBe("회계·증빙");
    expect(checkArea("other")).toBe("기타");
  });
});
