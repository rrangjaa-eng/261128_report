import { afterEach, expect, it, vi } from "vitest";
import { memoryBackend } from "../localstore";
import { makePayoutChecks } from "../payouts/checks";
import { readWorkbook } from "../upload/xlsx";
import { payoutsOn } from "./build";
import { addLog, readLog, repeats } from "./history";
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
async function screen(amounts: number[], broken = false) {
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
  const ui = mountTransfer(el as unknown as HTMLElement, { backend, checks, today: () => date, accounts: {
    load: async () => ({ version: 1, accounts: [{ id: "a", code: "101", name: "가상", bank: "신한", number: "0".repeat(12), holder: "", main: true, updatedAt: at }] }),
    current: () => ({ version: 1, accounts: [] }),
    save: async () => { throw Error("계좌 저장 안 함"); },
  } });
  const parts = partsFor(amounts);
  ui.show({ wehago_plan_detail: { label: "가상", parts } });
  await vi.waitFor(() => expect(el.innerHTML).toContain('id="pay-make"'));
  return { el, backend, other, checks, blobs, picks: payoutsOn(parts, date).picks,
    recover: () => { broken = false; },
    make: () => events.get("click")!({ target: { closest: () => ({ id: "pay-make" }) } }),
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
