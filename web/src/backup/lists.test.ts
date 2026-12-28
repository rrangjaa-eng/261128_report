// 직접 넣은 목록은 줄마다 합친다(사용자 카드 2026-12-28 「둘 다 고치기」): 통째로 견주면 두 PC에서 하나씩 넣었을 때 늦게 저장한 쪽만 남았다.
import { describe, expect, it } from "vitest";
import { flatCells, mergeStamped, withIds } from "../../../server/value-sync.mjs";
import { memoryBackend, type Backend } from "../localstore";
import { mergeSaved } from "./saved";
import { SAVED_AT_KEY, readSavedAt, trackedBackend, type SavedAt } from "./savedAt";
import { SETTINGS_KEYS, readSettings, type SettingKey } from "./settings";

const T = (n: number) => `2026-12-0${n}T09:00:00.000Z`;
type Row = Record<string, unknown>;
type Snap = { settings: Record<string, unknown>; savedAt: SavedAt };
const NONE = { madeAt: null, checkFixes: {}, settings: {}, reportEdits: {} };
/** PC 한 대: 저장(때, 값) → 올릴 자료. */
function pc() {
  const raw: Backend = memoryBackend(); let now = T(1);
  const b = trackedBackend(raw, () => new Date(now));
  return {
    raw, save: async (n: number, key: string, v: unknown) => { now = T(n); await b.set(key, v); },
    out: async (): Promise<Snap> => ({ settings: await readSettings(raw), savedAt: readSavedAt(await raw.get(SAVED_AT_KEY)) }),
    pull: async (s: Snap, restore = false) => mergeSaved(raw, { ...NONE, ...s }, restore ? { restore, now: new Date(T(9)) } : {}),
  };
}
const pay = (id: string, amount = 1) => ({ id, date: "20261224", label: id, amount });
const sub = (name: string, terms = "") => ({ name, start: "202601", until: "", terms });
const CASES: { name: string; key: SettingKey; wrap: (xs: Row[]) => unknown; list: (v: unknown) => Row[]; row: (n: string, m?: number) => Row }[] = [
  { name: "직접 입력한 예정 출금", key: "manualOut", wrap: xs => xs, list: v => (v ?? []) as Row[], row: (n, m) => pay(n, m) },
  { name: "경영 살핌 지원금 조건", key: "watchNotes", wrap: subsidy => ({ subsidy, leave: [], giftAcct: [], giftStock: [] }), list: v => ((v as { subsidy?: Row[] })?.subsidy ?? []), row: (n, m) => sub(n, m ? String(m) : "") },
  { name: "대표 보고 직접 넣은 기한", key: "reportExtras", wrap: dates => ({ on: {}, dates }), list: v => ((v as { dates?: Row[] })?.dates ?? []), row: (n, m) => ({ id: n, date: "2026-12-24", what: n, todo: m ? String(m) : "" }) },
];
const names = (xs: Row[]) => xs.map(x => String(x.name ?? x.id)).sort();

describe.each(CASES)("두 PC에서 넣은 $name", ({ key, wrap, list, row }) => {
  const start = async () => {
    const a = pc(), b = pc();
    await a.save(1, key, wrap([row("처음")]));
    await b.pull(await a.out());
    return { a, b };
  };
  it("각각 하나씩 넣으면 서버와 두 PC에 모두 남는다", async () => {
    const { a, b } = await start();
    await a.save(2, key, wrap([row("처음"), row("가")]));
    await b.save(3, key, wrap([row("처음"), row("나")]));
    const sa = await a.out(), sb = await b.out(), all = ["가", "나", "처음"];
    const ab = mergeStamped(sa, sb), ba = mergeStamped(sb, sa);
    for (const m of [ab, ba]) expect(names(list(m.settings[key]))).toEqual(all);
    await a.pull(ab); await b.pull(ab);
    expect(names(list(await a.raw.get(key)))).toEqual(all);
    expect(await b.raw.get(key)).toEqual(await a.raw.get(key));   // 차례까지 같아야 여는 PC마다 다시 올리지 않는다
    expect((await a.pull(ab)).settings).toEqual([]);
  });
  it("한쪽에서 지운 줄은 다른 쪽에서 줄을 더해도 되살아나지 않는다(마지막 줄까지 지워도)", async () => {
    const { a, b } = await start();
    await a.save(2, key, wrap([]));
    await b.save(3, key, wrap([row("처음"), row("나")]));
    const sa = await a.out(), sb = await b.out();
    for (const m of [mergeStamped(sa, sb), mergeStamped(sb, sa)]) expect(names(list(m.settings[key]))).toEqual(["나"]);
  });
  it("예전 기록은 목록에만 시각이 있다: 그때 없던 줄은 그때 지운 것으로 보고, 그 뒤에 넣은 줄은 남긴다", async () => {
    const at = key === "manualOut" ? "s:manualOut" : key === "watchNotes" ? "s:watchNotes/subsidy" : "s:reportExtras/dates";
    const old: Snap = { settings: { [key]: wrap([row("처음"), row("지운 것")]) }, savedAt: { [at]: { at: T(1) } } };
    const next: Snap = { settings: { [key]: wrap([row("처음")]) }, savedAt: { [at]: { at: T(2) } } };
    for (const m of [mergeStamped(old, next), mergeStamped(next, old)]) expect(names(list(m.settings[key]))).toEqual(["처음"]);
    const a = pc(); await a.pull(next);
    await a.save(3, key, wrap([row("처음"), row("새것")]));
    const m = mergeStamped(old, await a.out());
    expect(names(list(m.settings[key]))).toEqual(["새것", "처음"]);
    expect(names(list(mergeStamped(old, m).settings[key]))).toEqual(["새것", "처음"]);
  });
  // 배포 전부터 열려 있던 탭은 목록을 통째로 쓰고 목록 시각만 적는다. 줄의 옛 시각만 보면 그 탭에서 지우거나 고친 것이 되돌아간다(코드 검토 2026-12-28).
  it("예전 코드가 목록을 통째로 더 늦게 적었으면 줄의 옛 시각보다 그 시각이 이긴다", async () => {
    const at = key === "manualOut" ? "s:manualOut" : key === "watchNotes" ? "s:watchNotes/subsidy" : "s:reportExtras/dates";
    const a = pc(); await a.save(1, key, wrap([row("처음"), row("지울 것")]));
    const s = await a.out(), first = withIds(list(s.settings[key]))[0]!, fixed = { ...first, ...row(String(first.name ?? first.id), 7), id: first.id };
    const late: Snap = { settings: { [key]: wrap([fixed]) }, savedAt: { ...s.savedAt, [at]: { at: T(3) } } };
    for (const m of [mergeStamped(s, late), mergeStamped(late, s)]) expect(list(m.settings[key])).toEqual([fixed]);
    await a.pull(late);
    expect(list(await a.raw.get(key))).toEqual([fixed]);
    await a.save(4, key, wrap([fixed, row("새것")]));   // 그 뒤에 넣은 줄은 남는다
    expect(names(list(mergeStamped(late, await a.out()).settings[key]))).toEqual(["새것", "처음"]);
  });
  it("지난 기록 되살리기는 빠진 줄만 채우고 지금 있는 줄은 그대로 둔다", async () => {
    const { a } = await start(), point = { settings: { [key]: wrap([row("처음", 7), row("빠진 것")]) }, savedAt: {} };
    await a.save(2, key, wrap([{ ...withIds(list(await a.raw.get(key)))[0]!, ...(key === "watchNotes" ? { terms: "지금" } : key === "manualOut" ? { amount: 99 } : { todo: "지금" }) }]));
    if (key === "watchNotes") point.settings[key] = wrap([row("처음"), row("빠진 것")]);
    await a.pull(point, true);
    const got = list(await a.raw.get(key));
    expect(names(got)).toEqual(["빠진 것", "처음"]);
    expect(JSON.stringify(got.find(x => names([x])[0] === "처음"))).toMatch(/지금|99/);
  });
});

it("보고마다 바꾼 항목 차례는 보고별로 합친다", () => {
  const s = (screen: string, n: number): Snap => ({ settings: { reportExtras: { on: {}, dates: [], order: { [screen]: ["card"] } } }, savedAt: { [`s:reportExtras/order/${screen}`]: { at: T(n) } } });
  expect((mergeStamped(s("week", 1), s("month", 2)).settings.reportExtras as { order: unknown }).order).toEqual({ week: ["card"], month: ["card"] });
});

describe("이름 없는 줄의 이름", () => {
  it("같은 내용이면 어느 PC에서나 같은 이름, 고쳐도 처음 이름 그대로, 똑같은 줄 둘은 따로", () => {
    const [x] = withIds([sub("가")]);
    expect(withIds([sub("가")])[0]!.id).toBe(x!.id);
    expect(withIds([{ ...x, terms: "고침" }])[0]!.id).toBe(x!.id);
    const ids = withIds([sub("가"), sub("가"), { ...sub("나"), id: x!.id }]).map(r => r.id);
    expect(new Set(ids).size).toBe(3);
    expect(ids[2]).toBe(x!.id);
  });
});

// 새 설정이 목록 꼴인데 통째로 한쪽을 고르면 위 사고가 되풀이된다. 열쇠를 더하면 견본을 넣어야 하고(형 검사), 견본의 줄은 모두 칸으로 나뉘어야 한다.
const PLAIN_ROWS: Partial<Record<SettingKey, string>> = {
  "closing-estlog": "달마다 합치는 규칙이 따로 있다(mergeEstLog)",
  payoutChecks: "지급마다 합치는 규칙이 따로 있다(mergePayouts)",
  reportArchive: "제출본 규칙이 따로 있다(submissions.mjs)",
  reportHistory: "제출본 규칙이 따로 있다(submissions.mjs)",
  transferSplits: "지급 하나를 나눈 몫들은 합계가 맞아야 해 한 번에 정한 한 값",
  "closing-budget": "한 해 예산은 한 번에 확정한 한 값",
  forecastLog: "하루에 한 번 남긴 그날의 한 값",
};
const SAMPLE: Record<SettingKey, unknown> = {
  minCash: 1, teamTargets: { 2026: { d1: 10 } }, loanDue: { a: "20261231" }, loanDueState: { a: "예정" },
  manualOut: [pay("a")], "closing-answers": { q: "예", byYear: { 2026: { p: 1 } } }, "closing-rules": { 2026: { r: 1 } },
  "closing-articles": { a: { text: "x" } }, "closing-lawwatch": { a: { at: T(1) } }, "closing-estlog": [{ year: 2026, month: "11" }],
  "closing-budget": { 2027: { months: [{ month: 1 }] } }, reportHistory: { w: [{ at: T(1) }] }, forecastLog: { "2026-12-01": { plan: [{ amount: 1 }] } },
  reportExtras: { on: { "card:week": true }, dates: [{ id: "d", date: "2026-12-24", what: "가", todo: "" }], order: { week: ["card"] } },
  reportArchive: { w: [{ at: T(1) }] }, watchNotes: { subsidy: [sub("가")], leave: [{ dept: "가", days: 1, asOf: "" }], giftAcct: [{ code: "84801" }], giftStock: [{ asOf: "20261201", amount: 1, memo: "" }] },
  payoutChecks: { 20261204: { off: ["a"], add: [] } }, transferSplits: { 20261204: { k: [{ id: "a", amount: 1 }] } },
};
it("줄이 든 목록을 통째로 견주는 설정이 없다", () => {
  const rows = (v: unknown): boolean => Array.isArray(v) ? v.some(x => !!x && typeof x === "object") : !!v && typeof v === "object" && Object.values(v).some(rows);
  const whole = (Object.keys(SETTINGS_KEYS) as SettingKey[]).filter(k => !PLAIN_ROWS[k]).filter(k => { const f = flatCells(k, SAMPLE[k]); return rows(SAMPLE[k]) && (!Object.keys(f).length || Object.values(f).some(rows)); });
  expect(whole).toEqual([]);
});

it("모두 지운 빈 목록의 시각도 합친 뒤에 남아, 오래된 PC의 줄이 되살아나지 않는다", () => {
  const at = "2026-12-20T00:00:00.000Z", before = "2026-12-10T00:00:00.000Z";
  for (const [key, path, empty, old] of [
    ["watchNotes", "s:watchNotes/subsidy", { subsidy: [] }, { subsidy: [{ id: "1", name: "가상" }] }],
    ["manualOut", "s:manualOut", [], [{ id: "1", date: "20261231", label: "가상", amount: 1 }]],
  ] as const) {
    const latest = { settings: { [key]: empty }, savedAt: { [path]: { at } } };
    const next = mergeStamped({ settings: {}, savedAt: {} }, latest);   // 이 설정을 모르는 새 PC가 올림
    expect(next.savedAt).toMatchObject({ [path]: { at } });
    const stale = mergeStamped({ settings: { [key]: old }, savedAt: { [path]: { at: before } } }, next);
    expect(JSON.stringify(stale.settings)).not.toContain("가상");
  }
});
