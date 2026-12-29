// 거래처 계좌 저장. 고친 판 전체가 아니라 「고치는 일」을 받아 보내는 때의 최신 판에 적용한다.
import { describe, expect, it, vi } from "vitest";
import { makeAccountStore } from "./accountStore";
import { addAccount, editAccount, emptyAccounts, live, removeAccount, setMain, type AccountsFile } from "./book";

const T = (n: number) => `2026-12-0${n}T00:00:00.000Z`;
/** 두 계좌가 있는 가짜 서버. beforePut 은 저장 요청이 닿기 직전에 부른다. */
function server(beforePut: (n: number) => Promise<void> | void = () => {}) {
  let f = addAccount(emptyAccounts(), { code: "104", name: "가상", bank: "국민", number: "111", holder: "가" }, T(1)).file;
  f = addAccount(f, { code: "104", name: "가상", bank: "신한", number: "222", holder: "나" }, T(1)).file;
  const st = { data: f, gen: 5, puts: 0 };
  const fetchFn = (async (_u: string, o?: RequestInit) => {
    if (!o?.method) return new Response(JSON.stringify({ data: st.data, generation: String(st.gen) }), { status: 200 });
    await beforePut(++st.puts);
    if ((o.headers as Record<string, string>)["x-store-generation"] !== String(st.gen)) return new Response(JSON.stringify({ data: st.data, generation: String(st.gen) }), { status: 409 });
    st.data = JSON.parse(String(o.body)) as AccountsFile; st.gen++;
    return new Response(JSON.stringify({ generation: String(st.gen) }), { status: 200 });
  }) as unknown as typeof fetch;
  return { st, fetchFn };
}

describe("거래처 계좌 저장: 연달아·다른 기기에서 고침(2026-12-25)", () => {
  it("앞 저장이 끝나기 전에 또 고쳐도 둘 다 남는다", async () => {
    const { st, fetchFn } = server();
    const s = makeAccountStore(fetchFn);
    const [a, b] = live(await s.load());
    await Promise.all([s.save((f) => setMain(f, b!.id, T(2))), s.save((f) => editAccount(f, a!, { holder: "고침" }, T(3)))]);
    const now = live(st.data);
    expect(now.find((x) => x.id === b!.id)!.main).toBe(true);
    expect(now.find((x) => x.id === a!.id)).toMatchObject({ holder: "고침", main: false });
    expect(s.current()).toEqual(st.data);
  });
  it("그 사이 다른 기기가 고쳤으면(409) 그 최신 판에 다시 적용한다", async () => {
    const { st, fetchFn } = server((n) => { if (n === 1) { st.data = addAccount(st.data, { code: "300", name: "다른 기기", bank: "우리", number: "3", holder: "" }, T(4)).file; st.gen++; } });
    const s = makeAccountStore(fetchFn);
    const [a] = live(await s.load());
    const r = await s.save((f) => editAccount(f, a!, { holder: "고침" }, T(2)));
    expect(r.merged).toBe(true);
    expect(live(st.data).map((x) => x.name)).toEqual(["가상", "가상", "다른 기기"]);
    expect(live(st.data)[0]!.holder).toBe("고침");
  });
  it("그 사이 다른 기기가 은행·계좌번호를 바꿨으면, 옛 은행에 새 번호를 섞지 않는다", async () => {
    const other = () => { st.data = editAccount(st.data, live(st.data)[0]!, { bank: "신한", number: "999" }, T(4)); st.gen++; };
    const { st, fetchFn } = server((n) => { if (n === 1 || n === 3) other(); });
    const s = makeAccountStore(fetchFn);
    const [a] = live(await s.load());
    await s.save((f) => editAccount(f, a!, { bank: "국민", number: "", holder: "고침" }, T(5)));   // 예금주만 고침(은행 칸은 처음 보인 그대로)
    expect(live(st.data)[0]).toMatchObject({ bank: "신한", number: "999", holder: "고침" });
    await expect(s.save((f) => editAccount(f, a!, { bank: "우리", number: "", holder: "고침" }, T(6)))).rejects.toThrow(/다른 기기에서 바뀐/);
    expect(live(st.data)[0]).toMatchObject({ bank: "신한", number: "999" });
  });
  it("다른 기기가 지운 계좌를 고치면 저장했다고 하지 않는다", async () => {
    const { st, fetchFn } = server((n) => { if (n === 1) { st.data = removeAccount(st.data, live(st.data)[0]!.id, T(4)); st.gen++; } });
    const s = makeAccountStore(fetchFn);
    const [a] = live(await s.load());
    await expect(s.save((f) => editAccount(f, a!, { holder: "고침" }, T(5)))).rejects.toThrow(/지워진 계좌/);
    expect(live(st.data).some((x) => x.id === a!.id)).toBe(false);
  });
  it("앞 저장이 실패하면 앞 고침은 빠지고 뒤 고침만 저장된다", async () => {
    const { st, fetchFn } = server((n) => { if (n === 1) throw new Error("끊김"); });
    const s = makeAccountStore(fetchFn);
    const [a, b] = live(await s.load());
    const first = s.save((f) => setMain(f, b!.id, T(2))), second = s.save((f) => editAccount(f, a!, { holder: "고침" }, T(3)));
    await expect(first).rejects.toThrow("끊김"); await second;
    expect(live(st.data).map((x) => [x.holder, !!x.main])).toEqual([["고침", true], ["나", false]]);
  });
});

// 코덱스 검토 화면 틀 H08(2026-12-16): 읽기 전용 보기(확장 없는 기기)에서는 거래처 계좌를 서버에 저장하지 않는다.
describe("거래처 계좌 저장: 읽기 전용 보기", () => {
  it("읽기 전용이면 서버에 보내지 않고 실패로 알린다", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ generation: 1 }), { status: 200 }));
    const s = makeAccountStore(f as unknown as typeof fetch, () => true);
    await expect(s.save((x) => x)).rejects.toThrow(/읽기 전용/);
    expect(f).not.toHaveBeenCalled();
  });
  it("읽기 전용이 아니면 그대로 보낸다", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ generation: 2 }), { status: 200 }));
    const s = makeAccountStore(f as unknown as typeof fetch, () => false);
    await s.save((x) => x);
    expect(f).toHaveBeenCalledTimes(1);
  });
});

it("답이 도중에 끊긴 계좌 목록은 빈 목록으로 읽지 않는다", async () => {
  const cut = (async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError("끊김"); } })) as unknown as typeof fetch;
  await expect(makeAccountStore(cut).load()).rejects.toThrow();
});
it("받기와 저장에 시간 제한을 둔다", async () => {
  const seen: unknown[] = [], real = globalThis.fetch;
  globalThis.fetch = (async (_: string, i: RequestInit) => { seen.push(i.signal); return new Response(JSON.stringify({ data: null, generation: "1" }), { status: 200 }); }) as unknown as typeof fetch;
  try { const s = makeAccountStore(); await s.load(); await s.save((c) => c); } finally { globalThis.fetch = real; }
  expect(seen.every((x) => x instanceof AbortSignal)).toBe(true);
  expect(seen).toHaveLength(2);
});
