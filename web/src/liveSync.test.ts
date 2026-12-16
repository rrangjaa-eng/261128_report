import { describe, it, expect, vi } from "vitest";
import { makeLiveSync } from "./liveSync";

// 제안서 2차 5-2 1번(2026-12-11): 확장 자료가 바뀌면(다른 탭 수집·평소 조회, 수집 중에는 끝난 뒤 한 번) 열린 화면이 저절로 다시 계산된다.
describe("확장 자료 바뀜 따라가기", () => {
  it("번호가 바뀐 때만 다시 계산하고, 첫 번호는 기준으로만 둔다", async () => {
    let rev = 1;
    const onChange = vi.fn(async () => {});
    const s = makeLiveSync({ askRev: async () => rev, onChange, visible: () => true });
    await s.prime();
    await s.check();
    expect(onChange).not.toHaveBeenCalled();
    rev = 2;
    await s.check();
    await s.check();
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it("옛 확장(번호 없음)이면 아무것도 하지 않는다", async () => {
    const onChange = vi.fn(async () => {});
    const s = makeLiveSync({ askRev: async () => null, onChange, visible: () => true });
    await s.prime();
    await s.check();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("화면이 숨어 있으면 묻지 않는다", async () => {
    const askRev = vi.fn(async () => 5);
    const s = makeLiveSync({ askRev, onChange: async () => {}, visible: () => false });
    await s.check();
    expect(askRev).not.toHaveBeenCalled();
  });

  it("다시 계산하는 동안 온 확인은 겹치지 않고, 끝난 뒤 바뀐 것을 다시 본다", async () => {
    let rev = 1, release!: () => void;
    const onChange = vi.fn(() => (onChange.mock.calls.length === 1 ? new Promise<void>((r) => { release = r; }) : Promise.resolve()));
    const s = makeLiveSync({ askRev: async () => rev, onChange, visible: () => true });
    await s.prime();
    rev = 2;
    const first = s.check();
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(1));
    rev = 3;
    await s.check();   // 겹침: 건너뜀
    expect(onChange).toHaveBeenCalledTimes(1);
    release(); await first;
    await s.check();
    expect(onChange).toHaveBeenCalledTimes(2);
  });
  it("수집 중에는 미뤘다가 끝난 뒤 한 번만 다시 계산한다", async () => {
    let rev = 1, running = true;
    const onChange = vi.fn(async () => {});
    const s = makeLiveSync({ askRev: async () => rev, onChange, visible: () => true, hold: async () => running });
    await s.prime();
    rev = 2; await s.check();
    rev = 3; await s.check();
    expect(onChange).not.toHaveBeenCalled();
    running = false;
    await s.check(); await s.check();
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});

// 코덱스 검토 화면 틀 H06(2026-12-16): 자료 반영이 실패하면 번호를 확정하지 않아 다음 확인에서 다시 받는다.
describe("자료 반영 실패 뒤 다시 받기", () => {
  it.each([2027, 2030])("반영이 실패하면(false·오류) 같은 번호라도 다음에 다시 반영한다(%i)", async () => {
    let rev = 10;
    const results: (boolean | Error)[] = [false, new Error("받기 실패"), true];
    const onChange = vi.fn(async () => { const r = results.shift(); if (r instanceof Error) throw r; return r; });
    const s = makeLiveSync({ askRev: async () => rev, onChange, visible: () => true });
    await s.prime();
    rev = 11;
    await s.check();
    await s.check().catch(() => undefined);
    await s.check();
    await s.check();
    expect(onChange).toHaveBeenCalledTimes(3);
  });
});
