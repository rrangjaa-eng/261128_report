// 코덱스 검토 화면 틀 H08(2026-12-16): 읽기 전용 보기(확장 없는 기기)에서는 거래처 계좌를 서버에 저장하지 않는다.
import { describe, expect, it, vi } from "vitest";
import { makeAccountStore } from "./accountStore";
import { emptyAccounts } from "./book";

describe("거래처 계좌 저장: 읽기 전용 보기", () => {
  it("읽기 전용이면 서버에 보내지 않고 실패로 알린다", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ generation: 1 }), { status: 200 }));
    const s = makeAccountStore(f as unknown as typeof fetch, () => true);
    await expect(s.save(emptyAccounts())).rejects.toThrow(/읽기 전용/);
    expect(f).not.toHaveBeenCalled();
  });
  it("읽기 전용이 아니면 그대로 보낸다", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ generation: 2 }), { status: 200 }));
    const s = makeAccountStore(f as unknown as typeof fetch, () => false);
    await s.save(emptyAccounts());
    expect(f).toHaveBeenCalledTimes(1);
  });
});
