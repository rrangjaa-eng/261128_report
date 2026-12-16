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
    let t = 0;
    const s = makeLiveSync({ askRev: async () => rev, onChange, visible: () => true, now: () => t });
    await s.prime();
    rev = 11;
    await s.check();
    t += 60000; await s.check();
    t += 60000; await s.check();
    t += 60000; await s.check();
    expect(onChange).toHaveBeenCalledTimes(3);
  });

  // 코덱스 검토 다 묶음 리뷰(2026-12-16): 다시 계산이 실패하면(읽기 실패 등) 3초마다 다시 그리지 않고 기다리는 시간을 늘린다(최대 60초). 성공하면 처음으로.
  it.each([2027, 2030])("반영이 실패하면 다시 해 보기까지 기다리는 시간을 늘리고 성공하면 되돌린다(%i년)", async (y) => {
    let t = Date.UTC(y, 0, 1), rev = 1, fail = true;
    const onChange = vi.fn(async () => { if (fail) throw new Error("읽기 실패"); return true; });
    const s = makeLiveSync({ askRev: async () => rev, onChange, visible: () => true, now: () => t });
    await s.prime();
    rev = 2;
    await s.check();                     // 1번째 실패 → 6초 기다림
    expect(onChange).toHaveBeenCalledTimes(1);
    t += 3000; await s.check();          // 3초 뒤: 아직
    expect(onChange).toHaveBeenCalledTimes(1);
    t += 3000; await s.check();          // 6초 뒤: 다시(2번째 실패 → 12초)
    expect(onChange).toHaveBeenCalledTimes(2);
    t += 6000; await s.check();
    expect(onChange).toHaveBeenCalledTimes(2);
    t += 6000; await s.check();          // 12초 뒤: 다시(3번째 실패)
    expect(onChange).toHaveBeenCalledTimes(3);
    for (let k = 0; k < 10; k++) { t += 60000; await s.check(); }   // 아무리 늘어도 60초를 넘지 않는다
    expect(onChange).toHaveBeenCalledTimes(13);
    fail = false;
    t += 60000; await s.check();         // 성공 → 기다림 없앰
    expect(onChange).toHaveBeenCalledTimes(14);
    rev = 3; t += 1; await s.check();    // 바로 다음 바뀜도 곧장 반영
    expect(onChange).toHaveBeenCalledTimes(15);
  });
  it("false 를 돌려준 실패도 기다림을 늘린다", async () => {
    let t = 0, rev = 1;
    const onChange = vi.fn(async () => false);
    const s = makeLiveSync({ askRev: async () => rev, onChange, visible: () => true, now: () => t });
    await s.prime(); rev = 2;
    await s.check(); t += 3000; await s.check();
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});
