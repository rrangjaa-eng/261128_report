import { afterEach, describe, expect, it, vi } from "vitest";
import { failed, setFailSink } from "./failNote";
import { memoryBackend, updateStored, guardedStore } from "./localstore";

describe("실패 알림(점검 7단계: 오류를 조용히 버리지 않음)", () => {
  afterEach(() => { setFailSink(() => {}); vi.restoreAllMocks(); });

  it("무엇이 왜 실패했는지 한 줄로 알리고, 같은 알림은 잠깐 사이 한 번만", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const got: string[] = [];
    setFailSink((m) => got.push(m));
    failed("최소 보유현금을 저장하지 못했습니다")(new Error("저장 칸 꽉 참"));
    failed("최소 보유현금을 저장하지 못했습니다")(new Error("저장 칸 꽉 참"));
    failed("팀 목표를 저장하지 못했습니다")("거부됨");
    expect(got).toEqual(["최소 보유현금을 저장하지 못했습니다(저장 칸 꽉 참).", "팀 목표를 저장하지 못했습니다(거부됨)."]);
    expect(console.error).toHaveBeenCalledTimes(3);
  });

  it("이 브라우저 저장이 실패하면 알리고 오류를 넘긴다(예전: 조용히 버림)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const got: string[] = [];
    setFailSink((m) => got.push(m));
    const b = memoryBackend();
    b.set = async () => { throw new Error("QuotaExceededError"); };
    // 알리고 오류를 넘긴다: 부르는 쪽이 「저장됨」으로 여겨 저장 안 된 값을 화면에 그리지 않게(경영 살핌 리뷰 2026-12-17).
    await expect(updateStored(b, "k", (v) => (v as number) ?? 0, (c) => c + 1)).rejects.toThrow("QuotaExceededError");
    expect(got).toEqual(["이 브라우저에 저장하지 못했습니다(QuotaExceededError)."]);
  });
});

describe("다시 계산 중 한 화면이 실패하면 알린다", () => {
  afterEach(() => { setFailSink(() => {}); vi.restoreAllMocks(); });
  it("실패한 화면 이름으로 한 줄, 나머지 화면은 계속 그린다", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { makeRecalc, NEEDS } = await import("./recalc");
    const got: string[] = [];
    setFailSink((m) => got.push(m));
    const steps = Object.keys(NEEDS).map((name) => ({ name, run: () => { if (name === "결산") throw new Error("깨진 자료"); } }));
    const ran = await makeRecalc(steps, () => ({ all: {}, fixes: {} as never }))("data");
    expect(ran).not.toContain("결산");
    expect(ran).toContain("대표 보고");
    expect(got).toEqual(["「결산」 화면을 다시 계산하지 못했습니다(깨진 자료)."]);
  });
});

// 코덱스 검토 보고 H09(2026-12-16): 기록을 못 읽은 키는 그 화면을 다시 읽을 때까지 덮어쓰지 않는다.
describe("못 읽은 기록은 덮어쓰지 않음(guardedStore)", () => {
  afterEach(() => { setFailSink(() => {}); vi.restoreAllMocks(); });
  it.each(["2027", "2030"])("읽기 실패 뒤 쓰기는 막고, 다시 읽히면 쓴다(%s)", async (y) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const got: string[] = []; setFailSink((m) => got.push(m));
    const b = memoryBackend();
    await b.set("hist", { [y]: 1 });
    let broken = true;
    const g = guardedStore({ get: async (k) => { if (broken) throw new Error("x"); return b.get(k); }, set: b.set });
    expect(await g.get("hist", "보고 기록")).toBeNull();
    expect(g.ok("hist")).toBe(false);
    expect(await g.set("hist", {}, "보고 기록을 저장하지 못했습니다")).toBe(false);
    expect(await b.get("hist")).toEqual({ [y]: 1 });
    expect(got.length).toBe(2);
    broken = false;
    expect(await g.get("hist", "보고 기록")).toEqual({ [y]: 1 });
    expect(await g.set("hist", { [y]: 2 }, "x")).toBe(true);
    expect(await b.get("hist")).toEqual({ [y]: 2 });
  });
});
