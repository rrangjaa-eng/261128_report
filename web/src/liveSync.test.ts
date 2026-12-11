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
