import { afterEach, expect, it, vi } from "vitest";
import { memoryBackend } from "../localstore";
import { makePayoutChecks } from "../payouts/checks";
import { readWorkbook } from "../upload/xlsx";
import { payoutsOn } from "./build";
import { makeClaims, type Claims } from "./claims";
import { addLog, notMade, readLog, repeats, type LogEntry } from "./history";
import { makeSplitBook } from "./splits";
import { mountTransfer } from "./ui";

const date = "20261204", at = "2026-12-01T12:00:00.000Z";
const partsFor = (amounts: number[]) => ({
  "date=202612&cd_fitem=F1": { at, rows: amounts.map((amount) => ({
    da_fplan: "04", yn_inout: "지급", cd_fitem: "F1", cd_trade: "101", nm_trade: "가상",
    mn_fplan: String(amount), rmk_fplan: "매입 - 0000000101-2026110101-[지급예정일:2026.12.04]",
  })) },
});

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers(); });

// 실제 생성된 엑셀을 메모리에서만 읽는다. 브라우저의 다운로드와 계좌 서버는 가짜다.
type Acc = import("./book").AccountsFile;
const accounts = (number = "0".repeat(12)): Acc => ({ version: 1, accounts: [{ id: "a", code: "101", name: "가상", bank: "신한", number, holder: "", main: true, updatedAt: at }] });
/** cloud: 만들기 직전 클라우드 값을 합치는 흉내(false = 못 받음). book: 계좌 서버의 지금 목록. */
async function screen(amounts: number[], broken = false, o: { cloud?: (b: ReturnType<typeof memoryBackend>) => Promise<boolean>; book?: () => Acc; today?: () => string; push?: () => Promise<boolean>; readOnly?: () => boolean; load?: () => Promise<Acc>; claims?: Claims } = {}) {
  const backend = memoryBackend(), other = makePayoutChecks(backend);
  const checks = makePayoutChecks({ get: async k => {
    if (broken) throw new Error("읽기 실패");
    return backend.get(k);
  }, set: backend.set });
  await checks.load().catch(() => {});
  const events = new Map<string, (e: unknown) => Promise<void>>();
  const el = { innerHTML: "", addEventListener: (t: string, fn: (e: unknown) => Promise<void>) => events.set(t, fn),
    querySelectorAll: () => [], querySelector: () => null, closest: () => null };
  vi.stubGlobal("scrollY", 0);
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubGlobal("document", { body: { append() {} }, createElement: () => ({ click() {}, remove() {} }) });
  const blobs: Blob[] = [];
  vi.spyOn(URL, "createObjectURL").mockImplementation(blob => { blobs.push(blob as Blob); return "blob:test"; });
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  const ui = mountTransfer(el as unknown as HTMLElement, { backend, checks, today: o.today ?? (() => date), ...(o.push ? { push: o.push } : {}), ...(o.readOnly ? { readOnly: o.readOnly } : {}), ...(o.claims ? { claims: o.claims } : {}), latest: async () => { const ok = await (o.cloud?.(backend) ?? true); if (ok) { await checks.reload(); await ui.reloadLog(); await ui.reloadSplits(); } return ok; }, accounts: {
    load: o.load ?? (async () => o.book?.() ?? accounts()),
    current: () => ({ version: 1, accounts: [] }),
    save: async () => { throw Error("계좌 저장 안 함"); },
  } });
  const parts = partsFor(amounts);
  ui.show({ wehago_plan_detail: { label: "가상", parts } });
  await vi.waitFor(() => expect(el.innerHTML).toContain('id="pay-make"'));
  return { el, ui, parts, backend, other, checks, blobs, picks: payoutsOn(parts, date).picks,
    recover: () => { broken = false; },
    make: () => events.get("click")!({ target: { closest: () => ({ id: "pay-make" }) } }),
    pick: (v: string) => events.get("change")!({ target: { id: "pay-date", value: v, dataset: {}, hasAttribute: () => false } }),
    check: (id: string, checked: boolean) => events.get("change")!({ target: { checked, dataset: { pick: id }, hasAttribute: () => false } }),
  };
}

it.each([true, false])("처음 읽기 실패 여부 %s, 다른 탭에서 뺀 지급은 재확인 전 파일·기록 모두 보류", async broken => {
  const x = await screen([1000, 2000], broken);
  await x.other.set(date, "off", x.picks[0]!.key, false);
  x.recover();
  await x.make();
  expect(x.blobs).toHaveLength(0);
  expect(await readLog(x.backend)).toEqual([]);
  expect(x.el.innerHTML).toMatch(/제외.*가상.*1,000.*2,000/);
  await x.make();
  expect(x.blobs).toHaveLength(1);
  const book = await readWorkbook(await x.blobs[0]!.arrayBuffer(), "test.xlsx");
  expect(book[0]!.slice(1).map(r => r[3])).toEqual(["2000"]);
  expect((await readLog(x.backend))[0]!.items.map(x => x.amount)).toEqual([2000]);
});

it("같은 원전표에서 하나만 뺀 체크는 저장 후 자료 순서가 바뀌어도 유지", async () => {
  const x = await screen([1000, 2000]);
  await x.check(x.picks[0].id, false);
  const store = makePayoutChecks(x.backend);
  await store.load();
  const picks = payoutsOn(partsFor([2000, 1000]), date).picks;
  expect(picks.filter(p => store.off(date).has(p.key)).map(p => p.amount)).toEqual([1000]);
});

it("같은 전표의 예전 제외 기록도 유지하고 다시 켠 지급만 반영", async () => {
  const x = await screen([1000, 2000]);
  await x.other.set(date, "off", "ref:0000000101-2026110101", false);
  await x.make();
  expect(x.blobs).toHaveLength(0);
  await x.check(x.picks[0].id, true);
  await x.make();
  expect((await readLog(x.backend))[0]?.items.map(p => p.amount)).toEqual([1000]);
});

it("구분할 수 없는 같은 원전표·항목·금액은 확인 전 보류", async () => {
  const x = await screen([1000, 1000]);
  await x.make();
  expect(x.blobs).toHaveLength(0);
  expect(x.el.innerHTML).toContain("구분");
  expect(x.el.innerHTML).toContain("1,000원 × 2건");
  await x.make();
  expect((await readLog(x.backend))[0]?.items).toHaveLength(2);
});

it("같은 시각 다른 탭에서 뺀 두 건과 만든 두 파일을 모두 보존", async () => {
  const backend = memoryBackend(), a = makePayoutChecks(backend), b = makePayoutChecks(backend);
  await Promise.all([a.load(), b.load()]);
  const picks = payoutsOn(partsFor([1000, 2000]), date).picks;
  await Promise.all(["X", "Y"].map((key, i) => (i ? a : b).set(date, "off", key, false)));
  await a.reload();
  expect.soft([...a.off(date)].sort()).toEqual(["X", "Y"]);
  await Promise.all(picks.map(p => addLog(backend, { file: p.sig, madeAt: at, payDate: date, items: [p] })));
  const log = await readLog(backend);
  expect(log).toHaveLength(2);
  expect(repeats(log, [{ picks, bank: "", bankName: "", number: "", holder: "", amount: 3000, tradeCode: "101", tradeName: "가상", key: "101" }], at)).toHaveLength(2);
});

it("제외한 지급이 재수집 후 같은 전표의 다른 금액만 남은 경우 확인 전 보류", async () => {
  const x = await screen([1300]);
  const previous = payoutsOn(partsFor([1000]), date).picks[0]!;
  await x.other.set(date, "off", previous.key, false);
  await x.make();
  expect(x.blobs).toHaveLength(0);
  expect(x.el.innerHTML).toContain("이전 제외");
});

it("재확인하는 사이에 선택이 또 바뀌면 다시 보류", async () => {
  const x = await screen([1000, 2000]);
  await x.other.set(date, "off", x.picks[0].key, false);
  await x.make();
  await x.other.set(date, "off", x.picks[0].key, true);
  await x.make();
  expect(x.blobs).toHaveLength(0);
  expect(x.el.innerHTML).toMatch(/추가.*가상.*1,000.*3,000/);
});

// 다른 PC가 만든 기록·계좌(2026-12-29 문제 분석 2-1·2-2): 만들기 직전에 클라우드의 지금 값으로 다시 확인한다.
it("다른 PC에서 이미 만든 파일에 있는 지급이면 알리고 보류, 다시 누르면 만든다", async () => {
  const made = payoutsOn(partsFor([1000]), date).picks.map(p => ({ sig: p.sig, tradeName: p.tradeName, amount: p.amount }));
  const x = await screen([1000, 2000], false, { cloud: async b => { await addLog(b, { file: "다른PC.xlsx", madeAt: "2026-12-03T01:00:00.000Z", payDate: date, items: made }); return true; } });
  await x.make();
  expect(x.blobs).toHaveLength(0);
  expect(x.el.innerHTML).toMatch(/이미 만든 파일에 있음.*가상.*1,000원/);
  await x.make();
  expect(x.blobs).toHaveLength(1);
});
it("다른 PC에서 계좌를 고쳤으면 알리고 보류, 다시 누르면 고친 계좌로 만든다", async () => {
  let book = accounts();
  const x = await screen([1000], false, { book: () => book });
  book = accounts("1".repeat(8) + "2345");
  await x.make();
  expect(x.blobs).toHaveLength(0);
  expect(x.el.innerHTML).toMatch(/계좌가 바뀜.*가상.*끝 2345/);
  await x.make();
  const rows = await readWorkbook(await x.blobs[0]!.arrayBuffer(), "test.xlsx");
  expect(rows[0]![1]![1]).toBe("1".repeat(8) + "2345");
});
it("클라우드 기록을 받지 못하면 알리고 보류, 그래도 만들겠다고 다시 누르면 만든다", async () => {
  const x = await screen([1000], false, { cloud: async () => false });
  await x.make();
  expect(x.blobs).toHaveLength(0);
  expect(x.el.innerHTML).toContain("다른 PC에서 만든 기록을 받지 못했습니다");
  await x.make();
  expect(x.blobs).toHaveLength(1);
});
it("계좌를 다시 받지 못하면 옛 계좌로 만들지 않는다", async () => {
  let fail = false;
  const x = await screen([1000], false, { book: () => { if (fail) throw new Error("끊김"); return accounts(); } });
  fail = true;
  await x.make(); await x.make();
  expect(x.blobs).toHaveLength(0);
  expect(x.el.innerHTML).toContain("거래처 계좌를 다시 받지 못해 파일을 만들지 않았습니다");
});
it("바뀐 것이 없으면 한 번에 만든다", async () => {
  const x = await screen([1000]);
  await x.make();
  expect(x.blobs).toHaveLength(1);
});

it("직접 고르지 않은 지급일은 날이 바뀌면 다음 출금일로, 고른 지급일은 그대로 둔다", async () => {
  let day = date;
  const x = await screen([1000], false, { today: () => day });
  day = "20261207";
  x.ui.show({ wehago_plan_detail: { label: "가상", parts: x.parts } });
  expect(x.el.innerHTML).toContain('id="pay-date" value="2026-12-11"');
  await x.pick("2026-12-04");
  day = "20261214";
  x.ui.show({ wehago_plan_detail: { label: "가상", parts: x.parts } });
  expect(x.el.innerHTML).toContain('id="pay-date" value="2026-12-04"');
});

it("만든 파일에 없는 지급 수: 나중에 더해졌거나 금액이 바뀐 것만, 계좌가 없어 못 넣는 것과 안 낼 것은 뺀다", async () => {
  const x = await screen([1000, 2000]);
  await x.check(x.picks[0].id, false);
  await x.make();
  expect(x.ui.left(date)).toBe(0);
  await x.check(x.picks[0].id, true);
  expect(x.ui.left(date)).toBe(1);
  x.ui.show({ wehago_plan_detail: { label: "가상", parts: partsFor([1000, 2500]) } });
  expect(x.ui.left(date)).toBe(2);
});
it("지난 이체 파일을 펼치면 거래처와 금액이 보인다", async () => {
  const x = await screen([1000]);
  await x.make();
  expect(x.el.innerHTML).toMatch(/<details[^>]*>\s*<summary>[^<]*1건[\s\S]*가상<\/td><td class="n">1,000/);
});

// 네 영역 검토(2026-12-29)에서 나온 것: 알리지 않은 변경으로 파일이 만들어지는 길.
const items = (amount: number) => payoutsOn(partsFor([amount]), date).picks.map(p => ({ sig: p.sig, tradeName: p.tradeName, amount: p.amount }));
const entry = (file: string, amount: number, madeAt = new Date().toISOString()) => ({ file, madeAt, payDate: date, items: items(amount) });
it("다른 금액으로 이미 표시된 전표를 다른 PC가 지금 금액으로 만들었으면 보류한다", async () => {
  const x = await screen([2000], false, { cloud: async b => { await addLog(b, entry("다른PC.xlsx", 2000, "2026-12-03T01:00:00.000Z")); return true; } });
  await addLog(x.backend, entry("앞.xlsx", 1000, "2026-12-02T01:00:00.000Z"));
  await x.ui.reloadLog();
  expect(x.el.innerHTML).toContain("같은 전표가 1,000원으로 있습니다");
  await x.make();
  expect(x.blobs).toHaveLength(0);
  expect(x.el.innerHTML).toMatch(/이미 만든 파일에 있음.*2,000원/);
});
it("계좌 받기에 실패해도 그 전에 받은 다른 PC 기록은 그때 알린다", async () => {
  let fail = false;
  const x = await screen([1000], false, { cloud: async b => { await addLog(b, entry("다른PC.xlsx", 1000)); return true; }, book: () => { if (fail) throw new Error("끊김"); return accounts(); } });
  fail = true;
  await x.make();
  expect(x.el.innerHTML).toMatch(/계좌를 다시 받지 못해.*이미 만든 파일에 있음.*1,000원/);
});
it("나누기와 계좌가 함께 바뀌면 계좌가 바뀐 것도 알린다", async () => {
  let book = accounts();
  const x = await screen([1000], false, { book: () => book, cloud: async b => { await makeSplitBook(b, () => date).put(date, "101", [{ id: "a", amount: 400 }, { id: "a", amount: 600 }]); return true; } });
  book = accounts("1".repeat(8) + "2345");
  await x.make();
  expect(x.blobs).toHaveLength(0);
  expect(x.el.innerHTML).toMatch(/나눠 보내기 설정을 다시 불러왔습니다/);
  expect(x.el.innerHTML).toMatch(/계좌가 바뀜.*가상.*끝 2345/);
  expect(x.el.innerHTML).not.toContain("..");
});
it("방금 만든 파일과 같은 지급이면 바로 또 만들지 않고 한 번 확인받는다", async () => {
  const x = await screen([1000]);
  await x.make(); await x.make();
  expect(x.blobs).toHaveLength(1);
  expect(x.el.innerHTML).toMatch(/이미 만든 파일에 있음.*1,000원/);
  await x.make();
  expect(x.blobs).toHaveLength(2);
});
it("만들고 나면 기록을 바로 클라우드에 올리고, 못 올리면 알린다", async () => {
  let n = 0;
  const x = await screen([1000], false, { push: async () => { n++; return false; } });
  await x.make();
  expect(n).toBe(1);
  await vi.waitFor(() => expect(x.el.innerHTML).toContain("클라우드에 올리지 못했습니다"));
});
/** 파일 이름에 초까지 들어가므로 두 파일을 다른 시각에 만든다. */
const clockAt = (hms: string) => { vi.useRealTimers(); vi.useFakeTimers({ toFake: ["setTimeout", "Date"], now: new Date(`2026-12-04T${hms}Z`) }); };
it("먼저 만든 파일이 늦게 올라가도, 나중 파일을 못 올렸다는 알림은 남는다", async () => {
  const done: ((ok: boolean) => void)[] = [];
  const x = await screen([1000], false, { push: () => new Promise<boolean>((r) => { done.push(r); }) });
  const names = async () => (await readLog(x.backend)).map((e) => e.file);
  clockAt("01:00:01"); await x.make();
  clockAt("01:00:09"); await x.make(); await x.make();
  const [a, b] = (await names()).sort();
  expect(a).not.toBe(b);
  const warned = () => /role="alert">.*클라우드에 올리지 못했습니다/.exec(x.el.innerHTML)?.[0] ?? "";
  done[1]!(false);
  await vi.waitFor(() => expect(warned()).toContain(b!));
  done[0]!(true);
  for (let i = 0; i < 5; i++) await Promise.resolve();
  expect(warned()).toContain(b!);
  expect(warned()).not.toContain(a!);
  x.ui.pushed((await readLog(x.backend)).filter((e) => e.file === a));
  expect(warned()).toContain(b!);
  x.ui.pushed(await readLog(x.backend));
  expect(warned()).toBe("");
});
it("두 파일을 모두 못 올렸으면 둘 다 알리고, 올라간 것부터 뺀다", async () => {
  const x = await screen([1000], false, { push: async () => false });
  clockAt("01:00:01"); await x.make();
  clockAt("01:00:09"); await x.make(); await x.make();
  const log = await readLog(x.backend), [a, b] = log.map((e) => e.file).sort();
  await vi.waitFor(() => expect(x.el.innerHTML).toContain(`${a}, ${b} 파일을 만든 기록`));
  x.ui.pushed(log.filter((e) => e.file === b));
  expect(x.el.innerHTML).toContain(`${a} 파일을 만든 기록`);
});
it("읽기 전용 보기에서는 기록이 남지 않으므로 만들지 않는다", async () => {
  const x = await screen([1000], false, { readOnly: () => true });
  await x.make();
  expect(x.blobs).toHaveLength(0);
  expect(x.el.innerHTML).toContain("읽기 전용 보기");
});
it("확인하는 동안에는 단추가 꺼지고, 끝나면 다시 켜진다", async () => {
  let go = (_: boolean) => {};
  const x = await screen([1000], false, { cloud: () => new Promise<boolean>(r => { go = r; }) });
  const run = x.make();
  expect(x.el.innerHTML).toMatch(/id="pay-make" disabled/);
  await vi.waitFor(() => go(false));
  await run;
  expect(x.el.innerHTML).not.toMatch(/id="pay-make" disabled/);
});
it("나눈 합계가 어긋나거나 기본 계좌가 없어 못 넣은 지급도 남은 지급으로 센다", async () => {
  const book: Acc = { version: 1, accounts: [...accounts().accounts.map(a => ({ ...a, main: false })), { ...accounts("3".repeat(12)).accounts[0]!, id: "b", main: false }] };
  const x = await screen([1000], false, { book: () => book });
  expect(x.ui.left(date)).toBe(1);
});

// 고친 뒤 다시 검토(2026-12-29)에서 나온 것.
it("기본 계좌가 없어 막혀 있던 거래처를 다른 PC가 넣을 수 있게 했으면 알리고 보류한다", async () => {
  const two = (main: string): Acc => ({ version: 1, accounts: ["a", "b"].map((id, i) => ({ ...accounts(`${i}`.repeat(8) + "2345").accounts[0]!, id, main: id === main })) });
  let book = two("");
  const x = await screen([1000], false, { book: () => book });
  book = two("b");
  await x.make();
  expect(x.blobs).toHaveLength(0);
  expect(x.el.innerHTML).toMatch(/이제 파일에 넣음 · 가상 .*끝 2345/);
  await x.make();
  expect(x.blobs).toHaveLength(1);
});
it("만든 기록을 저장하지 못하면 파일도 만들지 않는다(다시 누를 때 또 만들어지지 않게)", async () => {
  const x = await screen([1000]);
  const set = x.backend.set;
  x.backend.set = async (k, v) => { if (k === "transferLog") throw new Error("저장 공간 없음"); return set(k, v); };
  await x.make();
  expect(x.blobs).toHaveLength(0);
  expect(x.el.innerHTML).toContain("이체 파일 기록을 저장하지 못해 파일을 만들지 않았습니다");
  x.backend.set = set;
  await x.make();
  expect(x.blobs).toHaveLength(1);
});
it("계좌를 다시 받는 사이 다른 탭이 만든 기록도 확인한다", async () => {
  let add: (() => Promise<void>) | null = null;
  const x = await screen([1000], false, { load: async () => { const f = add; add = null; await f?.(); return accounts(); } });
  add = () => addLog(x.backend, entry("다른탭.xlsx", 1000));
  await x.make();
  expect(x.blobs).toHaveLength(0);
  expect(x.el.innerHTML).toMatch(/이미 만든 파일에 있음.*1,000원/);
});
it("구분되지 않는 같은 지급 두 건 가운데 한 건만 만들었으면 한 건이 남는다", async () => {
  const x = await screen([1000, 1000]);
  await x.check(x.picks[0].id, false);
  await x.make(); await x.make();
  expect(x.blobs).toHaveLength(1);
  await x.check(x.picks[0].id, true);
  expect(x.ui.left(date)).toBe(1);
  await x.make(); await x.make();
  expect(x.blobs).toHaveLength(2);
  expect(x.ui.left(date)).toBe(0);
});
// 고친 부분만 다시 검토(2026-12-29)에서 나온 것.
it("다른 PC가 나누기를 정해 막혀 있던 거래처가 들어가도 이름과 계좌를 알린다", async () => {
  const two: Acc = { version: 1, accounts: ["a", "b"].map((id, i) => ({ ...accounts(`${i}`.repeat(8) + "2345").accounts[0]!, id, main: false })) };
  const x = await screen([1000], false, { book: () => two, cloud: async b => { await makeSplitBook(b, () => date).put(date, "101", [{ id: "a", amount: 400 }, { id: "b", amount: 600 }]); return true; } });
  await x.make();
  expect(x.blobs).toHaveLength(0);
  expect(x.el.innerHTML).toMatch(/이제 파일에 넣음 · 가상 .*끝 2345/);
});
it("한 건이던 지급이 둘로 늘었을 때 첫 줄을 다시 만들면 둘째 줄이 남는다", async () => {
  const one = await screen([1000]);
  await one.make();
  const log = [{ madeAt: new Date().toISOString(), payDate: date, file: "a.xlsx", items: [one.picks[0], (await screen([1000, 1000])).picks[0]].map(p => ({ sig: p.sig, tradeName: "가상", amount: 1000 })) }];
  expect(log[0]!.items[0]!.sig).not.toBe(log[0]!.items[1]!.sig);
  expect(notMade(log, (await screen([1000, 1000])).picks, new Date().toISOString(), date)).toBe(1);
});
it("들어 있던 거래처가 다른 PC의 나누기로 막히면 빠지는 거래처를 알린다", async () => {
  const x = await screen([1000], false, { cloud: async b => { await makeSplitBook(b, () => date).put(date, "101", [{ id: "a", amount: 100 }, { id: "b", amount: 200 }]); return true; } });
  await x.make();
  expect(x.blobs).toHaveLength(0);
  expect(x.el.innerHTML).toMatch(/파일에서 빠짐 · 가상/);
});
it("자금항목이나 지급일만 다른 같은 금액의 지급은 기록 한 건으로 함께 만든 것이 되지 않는다", () => {
  const row = (item: string, day = "04") => ({ da_fplan: day, yn_inout: "지급", cd_fitem: item, cd_trade: "101", nm_trade: "가상", mn_fplan: "1000", rmk_fplan: "매입 - 0000000101-2026110101-[지급예정일:2026.12.04]" });
  const picks = (...rows: ReturnType<typeof row>[]) => payoutsOn({ "date=202612": { at, rows } }, date).picks;
  const now = new Date().toISOString(), one = picks(row("F1")), both = picks(row("F1"), row("F2"));
  const made = (p: typeof one, payDate = date) => ({ madeAt: now, payDate, file: `${payDate}${p.length}.xlsx`, items: p.map(x => ({ sig: x.sig, tradeName: "가상", amount: 1000 })) });
  expect(notMade([made(one)], both, now, date)).toBe(1);
  expect(notMade([made(both)], both, now, date)).toBe(0);
  expect(notMade([made(one), made([both[0]!])], both, now, date)).toBe(1);   // F1 을 두 번 만들었다
  expect(notMade([made(one, "20261127")], one, now, date)).toBe(1);   // 다른 지급일의 파일
  expect(repeats([made(one, "20261127")], [{ picks: one }], now)).toHaveLength(1);   // 날짜만 옮긴 것일 수 있어 만들 때 알린다
});
it("올리지 못했다는 알림은 그 기록이 올라갔을 때만 지우고, 이미 올라갔으면 띄우지 않는다", async () => {
  let done = (_: boolean) => {};
  const x = await screen([1000], false, { push: () => new Promise<boolean>(r => { done = r; }) });
  await x.make();
  const log = await readLog(x.backend);
  x.ui.pushed([]);
  done(false);
  await vi.waitFor(() => expect(x.el.innerHTML).toContain("클라우드에 올리지 못했습니다"));
  x.ui.pushed([]);
  expect(x.el.innerHTML).toContain("클라우드에 올리지 못했습니다");
  x.ui.pushed(log);
  expect(x.el.innerHTML).not.toContain("클라우드에 올리지 못했습니다");
  const y = await screen([1000], false, { push: () => new Promise<boolean>(r => { done = r; }) });
  await y.make();
  y.ui.pushed(await readLog(y.backend));
  done(false); for (let i = 0; i < 20; i++) await Promise.resolve();
  expect(y.el.innerHTML).not.toContain("클라우드에 올리지 못했습니다");
});
it("올리지 못했다는 알림은 다른 것을 눌러도 남고, 클라우드에 올라가면 사라진다", async () => {
  const x = await screen([1000], false, { push: async () => false });
  await x.make();
  await vi.waitFor(() => expect(x.el.innerHTML).toContain("클라우드에 올리지 못했습니다"));
  await x.pick("2026-12-11");
  expect(x.el.innerHTML).toContain("클라우드에 올리지 못했습니다");
  x.ui.pushed(await readLog(x.backend));
  expect(x.el.innerHTML).not.toContain("클라우드에 올리지 못했습니다");
});
// 같은 거래처·금액 두 건의 남은 수(문제 분석 2, 3차). 낸 지급은 자금계획에서 없어지고 남은 줄이 다시 첫째가 된다.
it("같은 지급 두 건 가운데 한 건을 만들어 낸 뒤 자료를 다시 받으면, 아직 만들지 않은 한 건이 남는다", async () => {
  const x = await screen([1000, 1000]);
  await x.check(x.picks[1].id, false);
  await x.make(); await x.make();
  expect(x.blobs).toHaveLength(1);
  await x.check(x.picks[1].id, true);
  expect(x.ui.left(date)).toBe(1);
  x.ui.show({ wehago_plan_detail: { label: "가상", parts: partsFor([1000]) } });   // 첫 건이 출금돼 목록에서 없어짐
  expect(x.ui.left(date)).toBe(1);
  await x.make(); await x.make();
  expect(x.blobs).toHaveLength(2);
  expect(x.ui.left(date)).toBe(0);
});
it("같은 지급 두 건을 모두 만들었으면 한 건이 출금돼 없어져도 남은 것이 없다", async () => {
  const x = await screen([1000, 1000]);
  await x.make(); await x.make();
  expect(x.blobs).toHaveLength(1);
  x.ui.show({ wehago_plan_detail: { label: "가상", parts: partsFor([1000]) } });
  expect(x.ui.left(date)).toBe(0);
});
it("이미 만든 첫 건을 제외해도 만들지 않은 둘째 건은 남고, 만들지 않은 것을 제외하면 남지 않는다", async () => {
  const x = await screen([1000, 1000]);
  await x.check(x.picks[1].id, false);
  await x.make(); await x.make();
  expect(x.ui.left(date)).toBe(0);
  await x.check(x.picks[1].id, true);
  await x.check(x.picks[0].id, false);
  expect(x.ui.left(date)).toBe(1);
});
// 두 PC가 거의 동시에 만들기(문제 분석 2, 3차): 서버에서 먼저 잡은 쪽만 파일을 만든다.
const other = (amount = 1000, madeAt = new Date().toISOString()) => ({ madeAt, payDate: date, file: "다른PC.xlsx", items: [{ sig: payoutsOn(partsFor([1000]), date).picks[0]!.sig.replace("@1000", `@${amount}`), tradeName: "가상", amount }] });
/** 서버의 한 파일을 판 번호로 지키는 흉내. onPut: 쓰기 직전에 끼어드는 다른 PC. */
function server(o: { onPut?: (put: (e: LogEntry) => void) => void; lostReply?: () => boolean; down?: () => boolean } = {}) {
  let log: LogEntry[] = [], gen = 0;
  const reply = (status: number, j: object) => new Response(JSON.stringify(j), { status });
  const fetchFn = (async (_: string, init?: RequestInit) => {
    if (o.down?.()) throw new Error("끊김");
    if (init?.method !== "PUT") return reply(200, { data: gen ? { version: 1, log } : null, generation: String(gen) });
    o.onPut?.(e => { log = [...log, e]; gen++; });
    if ((init.headers as Record<string, string>)["x-store-generation"] !== String(gen)) return reply(409, { data: { version: 1, log }, generation: String(gen) });
    log = JSON.parse(String(init.body)).log; gen++;
    if (o.lostReply?.()) throw new Error("끊김");
    return reply(200, { generation: String(gen) });
  }) as typeof fetch;
  return { fetchFn, log: () => log };
}
it("다른 PC가 같은 지급을 한발 먼저 만들었으면 파일을 만들지 않고 알린다", async () => {
  let first = true;
  const s = server({ onPut: put => { if (first) { first = false; put(other()); } } });
  const x = await screen([1000], false, { claims: makeClaims(s.fetchFn) });
  await x.make();
  expect(x.blobs).toHaveLength(0);
  expect(x.el.innerHTML).toMatch(/이미 만든 파일에 있음.*1,000원/);
  expect(s.log().map(e => e.file)).toEqual(["다른PC.xlsx"]);
  await x.make();   // 확인하고 다시 누르면 만든다
  expect(x.blobs).toHaveLength(1);
  expect(s.log()).toHaveLength(2);
});
it("한발 먼저 만든 것이 다른 지급이면 그대로 이어서 만든다", async () => {
  let first = true;
  const s = server({ onPut: put => { if (first) { first = false; put({ ...other(), items: [{ sig: "ref:999-1@5", tradeName: "다른 곳", amount: 5 }] }); } } });
  const x = await screen([1000], false, { claims: makeClaims(s.fetchFn) });
  await x.make();
  expect(x.blobs).toHaveLength(1);
  expect(s.log()).toHaveLength(2);
});
it("답이 끊겨 만들지 못한 파일은 만든 것으로 남기지 않는다", async () => {
  let lost = true;
  const s = server({ lostReply: () => { const was = lost; lost = false; return was; } });
  const x = await screen([1000], false, { claims: makeClaims(s.fetchFn) });
  await x.make();
  expect(x.blobs).toHaveLength(0);
  expect(x.el.innerHTML).toContain("파일을 만들지 않았습니다");
  await vi.waitFor(() => expect(s.log()).toHaveLength(0));
  await x.make();
  expect(x.blobs).toHaveLength(1);
  expect(await readLog(x.backend)).toHaveLength(1);
});
it("만든 기록을 받지 못하면 한 번 보류하고, 다시 누르면 만든다", async () => {
  const x = await screen([1000], false, { claims: makeClaims(server({ down: () => true }).fetchFn) });
  await x.make();
  expect(x.blobs).toHaveLength(0);
  expect(x.el.innerHTML).toContain("다른 PC에서 만든 기록을 받지 못했습니다");
  await x.make();
  expect(x.blobs).toHaveLength(1);
});
it("다른 PC가 만든 기록은 전체 올리기보다 먼저 알 수 있다", async () => {
  const s = server(), put = makeClaims(s.fetchFn), theirs = other(); await put.load(); await put.take(theirs); await put.made([theirs]);
  const x = await screen([1000], false, { claims: makeClaims(s.fetchFn) });
  await x.make();
  expect(x.blobs).toHaveLength(0);
  expect(x.el.innerHTML).toMatch(/이미 만든 파일에 있음/);
});
it("거두지 못한 「만드는 중」 기록은 만든 것으로 세지 않고, 만들 때 한 번 확인만 받는다", async () => {
  let puts = 0, dead = false;
  const s = server({ lostReply: () => ++puts === 1 && (dead = true), down: () => dead });
  const a = await screen([1000], false, { claims: makeClaims(s.fetchFn) });
  await a.make();
  expect(a.blobs).toHaveLength(0);
  expect(s.log()).toHaveLength(1);   // 답도 거두기도 끊겨 서버에 남았다
  dead = false;
  const b = await screen([1000], false, { claims: makeClaims(s.fetchFn) });
  await b.make();
  expect(b.blobs).toHaveLength(0);
  expect(b.el.innerHTML).toMatch(/만들고 있거나 만들다 만 파일에 있음.*1,000원/);
  expect(b.ui.left(date)).toBe(1);
  expect(await readLog(b.backend)).toHaveLength(0);
  await b.make();
  expect(b.blobs).toHaveLength(1);
  expect(b.ui.left(date)).toBe(0);
});
it("파일을 내려받으면 서버의 「만드는 중」을 만든 것으로 바꾼다", async () => {
  const s = server(), x = await screen([1000], false, { claims: makeClaims(s.fetchFn) });
  await x.make();
  expect(x.blobs).toHaveLength(1);
  await vi.waitFor(() => { expect(s.log()).toHaveLength(1); expect(s.log()[0]!.making).toBeUndefined(); });
});
it("서버를 못 본 채 만든 파일도 이어지면 서버 기록에 들어가 다른 PC가 안다", async () => {
  let dead = true;
  const s = server({ down: () => dead }), claims = makeClaims(s.fetchFn);
  const a = await screen([1000], false, { claims });
  await a.make(); await a.make();
  expect(a.blobs).toHaveLength(1);
  await vi.waitFor(() => expect(claims.behind()).toBe(true));
  dead = false;
  await claims.settle();
  expect(claims.behind()).toBe(false);
  const b = await screen([1000], false, { claims: makeClaims(s.fetchFn) });
  await b.make();
  expect(b.blobs).toHaveLength(0);
  expect(b.el.innerHTML).toMatch(/이미 만든 파일에 있음/);
});
it("기록을 못 받아 확인을 받은 뒤 연결이 돌아왔고 바뀐 것이 없으면 다시 막지 않는다", async () => {
  let dead = true;
  const s = server({ down: () => dead }), x = await screen([1000], false, { claims: makeClaims(s.fetchFn) });
  await x.make();
  expect(x.blobs).toHaveLength(0);
  dead = false;
  await x.make();
  expect(x.blobs).toHaveLength(1);
});
it("건수(of)를 남기지 않던 예전 기록도 두 건 가운데 둘째를 만든 뒤 한 건이 남으면 남은 것으로 센다", async () => {
  const two = payoutsOn(partsFor([1000, 1000]), date).picks, one = payoutsOn(partsFor([1000]), date).picks, now = new Date().toISOString();
  const log = [{ madeAt: now, payDate: date, file: "옛.xlsx", items: [{ sig: two[1]!.sig, tradeName: "가상", amount: 1000 }] }];
  expect(notMade(log, two, now, date)).toBe(1);
  expect(notMade(log, one, now, date)).toBe(1);
});
it("건수(of)가 없는 예전 기록의 차례는 「적어도 그만큼」으로만 본다: 셋 가운데 뒤엣것을 먼저 만들어도, 다시 만들어도 만든 것이 풀리지 않는다", async () => {
  const three = payoutsOn(partsFor([1000, 1000, 1000]), date).picks, now = new Date().toISOString();
  const made = (...nth: number[]) => nth.map((n, i) => ({ madeAt: now, payDate: date, file: `${i}.xlsx`, items: [{ sig: three[n - 1]!.sig, tradeName: "가상", amount: 1000 }] }));
  expect(notMade(made(1, 2, 3, 2), three, now, date)).toBe(0);
  expect(notMade(made(3, 2), three, now, date)).toBe(1);
  expect(notMade(made(2, 3), three, now, date)).toBe(1);
});
