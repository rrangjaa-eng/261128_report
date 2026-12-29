import { describe, expect, it } from "vitest";
import { MANUAL_OUT_KEY, manualOutEvents, pastManualOut, readManualOut, saveManualOut } from "./manualout";
import { memoryBackend } from "../localstore";

describe("직접 넣은 예정 출금", () => {
  it("날짜·내용·0보다 큰 금액이 있는 줄만 읽고 날짜순", () => {
    const xs = readManualOut([
      { id: "b", date: "2026-12-20", label: "계약금", amount: 3000 },
      { id: "a", date: "20261210", label: "보증금", amount: 1000 },
      { id: "c", date: "2026-12-11", label: "", amount: 10 },
      { id: "d", date: "2026-12-11", label: "x", amount: 0 },
      null, "x",
    ]);
    expect(xs.map((x) => x.id)).toEqual(["a", "b"]);
    expect(xs[0].date).toBe("20261210");
    expect(readManualOut({})).toEqual([]);
  });
  it("기준일 뒤 날짜만 예상 출금(넣은 금액 그대로)", () => {
    const ev = manualOutEvents(readManualOut([{ id: "a", date: "20261204", label: "지난 것", amount: 5 }, { id: "b", date: "20261205", label: "다음 것", amount: 7 }]), "20261204");
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ id: "manual:b", date: "20261205", direction: "out", amount: 7, source: "manual", cat: "직접 넣은 예정 출금" });
  });
  it("통장 간 이체는 보낸·받는 통장을 함께 읽고(다르고 둘 다 있을 때만), 예상 출금에는 넣지 않는다", () => {
    const xs = readManualOut([
      { id: "t", date: "20261218", label: "통장 간 이체", amount: 9, from: { key: "1", name: "가은행" }, to: { key: "2", name: "나은행" } },
      { id: "u", date: "20261218", label: "같은 통장", amount: 9, from: { key: "1", name: "가은행" }, to: { key: "1", name: "가은행" } },
    ]);
    expect(xs[0]).toMatchObject({ id: "t", from: { key: "1", name: "가은행" }, to: { key: "2", name: "나은행" } });
    expect(xs[1]!.from).toBeUndefined();   // 같은 통장이면 이체로 보지 않음(일반 출금)
    expect(manualOutEvents([xs[0]!], "20261217")).toEqual([]);
    expect(manualOutEvents([xs[1]!], "20261217")).toHaveLength(1);
  });
});

describe("예정 출금은 넣거나 지운 한 줄만 저장한다(사용자 2026-12-28 「둘 다 고치기」)", () => {
  const X = (id: string, amount: number) => ({ id, date: "20261220", label: "계약금", amount });
  it("화면을 연 뒤 다른 탭에서 넣은 줄을 지우지 않고, 다른 탭에서 지운 줄을 되살리지 않는다", async () => {
    const b = memoryBackend(); await b.set(MANUAL_OUT_KEY, [X("a", 1), X("other", 2)]);
    expect(await saveManualOut(b, { add: X("b", 3) })).toEqual([X("a", 1), X("b", 3), X("other", 2)]);
    expect(await saveManualOut(b, { del: "a" })).toEqual([X("b", 3), X("other", 2)]);
    expect(await b.get(MANUAL_OUT_KEY)).toEqual([X("b", 3), X("other", 2)]);
  });
});

describe("날짜가 지난 직접 입력 출금(2026-12-29 문제 분석 4-6)", () => {
  it("전망에서 빠진 줄만: 이체와 이번 지급일 줄은 아님", () => {
    const b = (k: string) => ({ key: k, name: k });
    const xs = [{ id: "old", date: "20261210", label: "계약금", amount: 1 }, { id: "day", date: "20261218", label: "오늘", amount: 1 }, { id: "next", date: "20261220", label: "뒤", amount: 1 },
      { id: "move", date: "20261210", label: "이체", amount: 1, from: b("1"), to: b("2") }];
    expect(pastManualOut(xs, "20261218", "20261218").map((x) => x.id)).toEqual(["old"]);
    expect(pastManualOut(xs, "20261224", "20261218").map((x) => x.id)).toEqual(["old", "day"]);
  });
});
