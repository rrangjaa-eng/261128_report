// 2026-12-28 사용자 카드 「작년 장부로 만들기」: 위하고에서는 계정 금액만 받고 거래처별 값은 장부로 만든다. 해가 바뀌어도 끊기지 않아야 한다.
// 위하고 화면을 흉내 낸다: 해마다 전표로 장부 잔액을 굴리고, 확장이 하는 것과 같은 저장(yearSave)을 거친 자료를 yearView → 거래처별 나누기에 넣어 정답과 견준다.
import { describe, it, expect } from "vitest";
import { yearView } from "../../web/src/calc/yearview";
import { inputsFromCaptures } from "../../web/src/calc/fromCaptures";
import { bookOpeningByTrade } from "../../web/src/calc/openingtrade";
import { normalizeJournal as linesOf } from "../../web/src/calc/journal";
import type { Captures } from "../../web/src/localstore";
import { yearSave as saveYear } from "../src/auto-lib.js";
import { replacedSource } from "../src/lib.js";
import { mergeSource } from "../../server/source-merge.mjs";

const jr = (d: string, no: string, acct: string, dr: number, cr: number, trade = "", name = "") =>
  ({ da_date: d, no_acct: no, cd_acctit: acct, nm_acctit: acct, mn_bungae1: dr, mn_bungae2: cr, cd_trade: trade, nm_trade: name, sq_acttax2: `${d}-${no}-${acct}` });
const jkey = (y: number, g: number) => `start_date=${y}0101&end_date=${y}1231&gisu=${g}`;
const part = (at: string, rows: unknown[]) => ({ at, rows: rows as Record<string, unknown>[] });

describe("위하고 거래처별 값 없이 해마다 이어지는 거래처별 초기이월", () => {
  const rowsOfYear = (y: number) => [
    jr(`${y}0205`, "1", "10300", 400, 0, "98001", "은행"), jr(`${y}0205`, "1", "10800", 0, 400, "00011", "가"),       // 앞 해 매출 입금
    jr(`${y}0310`, "2", "10800", 1000 + y, 0, `0002${y % 10}`, "해마다 다른 곳"), jr(`${y}0310`, "2", "41100", 0, 1000 + y),
    jr(`${y}0910`, "3", "10800", 400, 0, "11", "가"), jr(`${y}0910`, "3", "41100", 0, 400),
    jr(`${y}1001`, "4", "51100", 300, 0), jr(`${y}1001`, "4", "25300", 0, 300, "00031", "나"),
    jr(`${y}1101`, "5", "25300", 250, 0, "00031", "나"), jr(`${y}1101`, "5", "10300", 0, 250, "98001", "은행"),
    jr(`${y}1231`, "6", "81800", 10, 0), jr(`${y}1231`, "6", "20900", 0, 10),                                         // 거래처코드 없는 계정
  ];
  const first = [jr("20250102", "0", "10300", 5000, 0, "98001", "은행"), jr("20250102", "0", "33100", 0, 5000, "00501", "주주"), jr("20250103", "0", "10800", 400, 0, "00011", "가"), jr("20250103", "0", "41100", 0, 400)];
  const LIAB = /^(20900|2[5-9]|3)/;
  /** y년 초 정답: 계정|거래처 → 정상 방향 금액(앞 0 뗀 코드). 20900 은 거래처 없음. */
  const truth = (y: number) => {
    const m = new Map<string, number>();
    for (let k = 2025; k < y; k++) for (const r of [...(k === 2025 ? first : []), ...rowsOfYear(k)]) {
      if (/^[458]/.test(r.cd_acctit)) continue;
      const key = `${r.cd_acctit}|${r.cd_trade.replace(/^0+/, "")}`;
      m.set(key, (m.get(key) ?? 0) + (r.mn_bungae1 - r.mn_bungae2) * (LIAB.test(r.cd_acctit) ? -1 : 1));
    }
    return new Map([...m].filter(([, v]) => v !== 0).sort());
  };
  const listOf = (y: number) => {
    const by = new Map<string, number>();
    for (const [k, v] of truth(y)) by.set(k.split("|")[0]!, (by.get(k.split("|")[0]!) ?? 0) + v);
    return [...by].map(([c, v]) => ({ cd_acctit: c, nm_acctit: c, mn_amt: v, gisu: String(y - 2024) }));
  };
  const journalOf = (y: number) => [...(y === 2025 ? first : []), ...rowsOfYear(y)];
  const put = (all: Captures, source: string, key: string, at: string, rows: unknown[]) => {
    const { save } = saveYear(all, source, { [key]: part(at, rows) }) as { save: Record<string, Captures[string]["parts"]> };
    for (const [s, parts] of Object.entries(save)) all[s] = { label: s, parts };
  };
  const got = (all: Captures, day: string) => {
    const { captures: v, book } = yearView(all, day), inp = inputsFromCaptures(v);
    const r = bookOpeningByTrade(inp, linesOf(inp.prevJournalRows ?? []).lines);
    return { book, kept: r.kept, prev: inp.prevOpening, map: new Map(r.rows.filter((x) => x.mn_amt && x.cd_acctit !== "37500").map((x) => [`${x.cd_acctit}|${String(x.cd_trade ?? "").replace(/^0+/, "")}`, x.mn_amt as number] as const).sort()) };
  };

  it.each([["12/24 위하고 값이 보관돼 있음", true], ["위하고 값이 하나도 없음", false]])("2026~2031년(%s): 1월 이월 전·이월 뒤·4월 모두 거래처마다 정답과 같다", (_, kept) => {
    const all: Captures = {};
    put(all, "wehago_journal_prev", jkey(2025, 1), "2026-02-01T00:00:00Z", journalOf(2025));
    put(all, "wehago_journal", jkey(2026, 2), "2026-12-30T00:00:00Z", journalOf(2026));
    put(all, "wehago_opening", "bsflist_01&gisu=2", "2026-12-24T00:00:00Z", listOf(2026));
    if (kept) all.wehago_opening_trade = { label: "t", parts: { "10800": part("2026-12-24T00:00:00Z", [...truth(2026)].filter(([k]) => k.startsWith("10800")).map(([k, v]) => ({ cd_trade: k.split("|")[1], nm_trade: "", mn_tr: v }))) } };
    expect(got(all, "20261230").map).toEqual(truth(2026));
    for (let y = 2027; y <= 2031; y++) {
      // 1월 첫 받기 전(작년 자료만 있음)에 새해 전표가 들어온 경우: 위하고 이월 전이라 사이트가 센다.
      put(all, "wehago_journal", jkey(y, y - 2024), `${y}-01-05T00:00:00Z`, [jr(`${y}0104`, "9", "81100", 1, 0), jr(`${y}0104`, "9", "10300", 0, 1, "98001", "은행")]);
      const jan = got(all, `${y}0106`);
      expect(jan.book).toMatchObject({ year: String(y), selfCarried: true });
      expect(jan.map, `${y} 이월 전(초기이월 받기 전)`).toEqual(truth(y));
      // 1월에 받은 새해 초기이월은 모두 0(이월 전), 그다음 이월된 것을 받는다.
      put(all, "wehago_opening", `bsflist_01&gisu=${y - 2024}`, `${y}-01-06T00:00:00Z`, listOf(y).map((r) => ({ ...r, mn_amt: 0 })));
      expect(got(all, `${y}0107`).map, `${y} 이월 전(0원 목록)`).toEqual(truth(y));
      put(all, "wehago_opening", `bsflist_01&gisu=${y - 2024}`, `${y}-04-02T00:00:00Z`, listOf(y));
      put(all, "wehago_journal", jkey(y, y - 2024), `${y}-12-30T00:00:00Z`, journalOf(y));
      const apr = got(all, `${y}1230`);
      expect(apr.book).toMatchObject({ year: String(y), selfCarried: false });
      expect(apr.map, `${y} 이월 뒤`).toEqual(truth(y));
      // 작년 초 거래처별 잔액(작년 미수·지급 시기 계산에 씀)도 이어진다.
      expect(apr.prev!.byTrade.get("10800")!.get("11")!.v, `${y - 1} 초`).toBe(truth(y - 1).get("10800|11"));
    }
  });

  /** 점검이 알리는 계정(자본은 손익 대체 전이라 점검이 보지 않음, prev.ts carryForwardMatch). */
  const alarms = (r: ReturnType<typeof got>) => r.kept.filter((k) => k.diff && !k.account.startsWith("3"));
  /** 2027년부터 해마다 새해 전표·새해 초기이월(listAt 이 null 이면 그해는 안 받음)·그해 장부를 차례로 받는다. */
  const run = (listAt: (y: number) => unknown[] | null, each: (y: number, all: Captures) => void) => {
    const all: Captures = {};
    put(all, "wehago_journal_prev", jkey(2025, 1), "2026-02-01T00:00:00Z", journalOf(2025));
    put(all, "wehago_journal", jkey(2026, 2), "2026-12-30T00:00:00Z", journalOf(2026));
    put(all, "wehago_opening", "bsflist_01&gisu=2", "2026-12-24T00:00:00Z", listOf(2026));
    for (let y = 2027; y <= 2031; y++) {
      put(all, "wehago_journal", jkey(y, y - 2024), `${y}-01-05T00:00:00Z`, [jr(`${y}0104`, "9", "81100", 1, 0), jr(`${y}0104`, "9", "10300", 0, 1, "98001", "은행")]);
      const list = listAt(y);
      if (list) put(all, "wehago_opening", `bsflist_01&gisu=${y - 2024}`, `${y}-01-06T00:00:00Z`, list);
      put(all, "wehago_journal", jkey(y, y - 2024), `${y}-12-30T00:00:00Z`, journalOf(y));
      each(y, all);
    }
  };
  it.each<[string, (y: number) => unknown[] | null]>([
    ["2027년에 이월 전 0원 목록만 받음", (y) => (y === 2027 ? listOf(y).map((r) => ({ ...r, mn_amt: 0 })) : listOf(y))],
    ["2027년에 한 번도 안 받음", (y) => (y === 2027 ? null : listOf(y))],
    ["2027·2028년 두 해를 안 받음", (y) => (y <= 2028 ? null : listOf(y))],
    ["2027년부터 네 해를 안 받고 2031년에 받음(마지막으로 받은 해의 분개장이 보관 기간을 지나 정리됨)", (y) => (y <= 2030 ? null : listOf(y))],
    ["2027년부터 계속 안 받음", () => null],
  ])("초기이월을 제때 못 받은 해가 있어도 그 뒤 해가 끊기지 않는다: %s", (_, listAt) => {
    run(listAt, (y, all) => {
      const r = got(all, `${y}1230`);
      expect(r.map, `${y}`).toEqual(truth(y));
      expect(alarms(r), `${y} 알림`).toEqual([]);
    });
  });
  it("한 해 초기이월이 장부와 달랐어도(그해는 알림) 다음 해 초기이월이 맞으면 다시 나눈다", () => {
    run((y) => listOf(y).map((r) => (y === 2027 && r.cd_acctit === "10800" ? { ...r, mn_amt: r.mn_amt + 5 } : r)), (y, all) => {
      const r = got(all, `${y}1230`);
      if (y === 2027) { expect(alarms(r).map((k) => k.account)).toEqual(["10800"]); return; }
      expect(r.map, `${y}`).toEqual(truth(y));
    });
  });
  it("장부와 다른 채로 이어지면 다음 해에도 계속 알린다(조용히 넘어가지 않음)", () => {
    run((y) => listOf(y).map((r) => (r.cd_acctit === "10800" ? { ...r, mn_amt: r.mn_amt + 5 } : r)), (y, all) => {
      expect(alarms(got(all, `${y}1230`)).map((k) => k.account), `${y}`).toEqual(["10800"]);
    });
  });
  it("거래처코드를 쓰지 않는 계정과 작년 초 잔액을 모르는 자료(처음 쓰는 해가 뒤늦음)는 합이 다르다고 알리지 않는다", () => {
    const all: Captures = {};
    put(all, "wehago_journal_prev", jkey(2027, 3), "2028-02-01T00:00:00Z", journalOf(2027));
    put(all, "wehago_journal", jkey(2028, 4), "2028-03-01T00:00:00Z", journalOf(2028));
    put(all, "wehago_opening", "bsflist_01&gisu=4", "2028-03-01T00:00:00Z", listOf(2028));
    const r = got(all, "20280301");
    expect(r.kept.length).toBeGreaterThan(0);
    expect(alarms(r)).toEqual([]);
  });
  it("작년 초기이월이 이월 전 0원 목록뿐이고 그 앞 자료가 없으면 작년 초 잔액을 모르는 것이다(0원으로 알고 어긋났다고 하지 않음)", () => {
    const all: Captures = {
      wehago_journal_prev: { label: "p", parts: { [jkey(2027, 3)]: part("2028-02-01T00:00:00Z", journalOf(2027)) } },
      wehago_journal: { label: "j", parts: { [jkey(2028, 4)]: part("2028-03-20T00:00:00Z", journalOf(2028)) } },
      wehago_opening_prev: { label: "op", parts: { "bsflist_01&gisu=3": part("2027-01-05T00:00:00Z", listOf(2027).map((r) => ({ ...r, mn_amt: 0 }))) } },
      wehago_opening: { label: "o", parts: { "bsflist_01&gisu=4": part("2028-03-20T00:00:00Z", listOf(2028)) } },
    };
    expect(alarms(got(all, "20280320"))).toEqual([]);
  });
  it("장부로는 다 갚아 0원인 거래처뿐인 계정도 다른 채로 이어지면 계속 알린다", () => {
    const paid = (y: number) => [...journalOf(y), jr(`${y}0601`, "7", "26000", 0, 50, "00041", "다"), jr(`${y}0602`, "7", "26000", 50, 0, "00041", "다")];
    const all: Captures = {};
    put(all, "wehago_journal_prev", jkey(2025, 1), "2026-02-01T00:00:00Z", paid(2025));
    put(all, "wehago_journal", jkey(2026, 2), "2026-12-30T00:00:00Z", paid(2026));
    put(all, "wehago_opening", "bsflist_01&gisu=2", "2026-12-24T00:00:00Z", listOf(2026));
    for (let y = 2027; y <= 2029; y++) {
      put(all, "wehago_journal", jkey(y, y - 2024), `${y}-12-29T00:00:00Z`, paid(y));
      put(all, "wehago_opening", `bsflist_01&gisu=${y - 2024}`, `${y}-12-30T00:00:00Z`, [...listOf(y), { cd_acctit: "26000", nm_acctit: "26000", mn_amt: 5, gisu: String(y - 2024) }]);
      expect(alarms(got(all, `${y}1230`)).map((k) => k.account), `${y}`).toEqual(["26000"]);
    }
  });
  it("장부에 줄이 하나도 없는 계정이 다른 채로 이어져도 계속 알린다", () => {
    run((y) => [...listOf(y), { cd_acctit: "26000", nm_acctit: "26000", mn_amt: 5, gisu: String(y - 2024) }], (y, all) => {
      expect(alarms(got(all, `${y}1230`)).map((k) => k.account), `${y}`).toEqual(["26000"]);
    });
  });
  it("위하고가 거래처 줄을 주지 않은 계정(거래처를 쓰지 않음)은 0원으로 알지 않는다", () => {
    const all: Captures = {
      wehago_journal_prev: { label: "p", parts: { [jkey(2026, 2)]: part("2027-02-01T00:00:00Z", journalOf(2026).filter((r) => r.cd_acctit !== "20900")) } },
      wehago_journal: { label: "j", parts: { [jkey(2027, 3)]: part("2027-12-30T00:00:00Z", journalOf(2027)) } },
      wehago_opening_prev: { label: "op", parts: { "bsflist_01&gisu=2": part("2026-12-24T00:00:00Z", listOf(2026)) } },
      wehago_opening_trade_prev: { label: "tp", parts: { "20900": part("2026-12-24T00:00:00Z", []) } },
      wehago_opening: { label: "o", parts: { "bsflist_01&gisu=3": part("2027-12-30T00:00:00Z", listOf(2027)) } },
    };
    expect(alarms(got(all, "20271230")).map((k) => k.account)).not.toContain("20900");
  });
  it("작년 자리에 거래처별 값이 없어도(엑셀·옛 백업) 재작년 장부로 채워 나눈다", () => {
    const p = (y: number) => ({ [jkey(y, y - 2024)]: part(`${y + 1}-02-01T00:00:00Z`, journalOf(y)) });
    const all: Captures = {
      wehago_journal_prev: { label: "p", parts: { ...p(2025), ...p(2026) } }, wehago_journal: { label: "j", parts: p(2027) },
      wehago_opening_prev: { label: "op", parts: { "bsflist_01&gisu=2": part("2026-12-24T00:00:00Z", listOf(2026)) } },
      wehago_opening: { label: "o", parts: { "bsflist_01&gisu=3": part("2027-12-30T00:00:00Z", listOf(2027)) } },
    };
    expect(got(all, "20271230").map).toEqual(truth(2027));
  });
  it("초기이월을 한 해에 한 번만 받아도, 작년 자리로 옮긴 것이 클라우드와 합칠 때 빠지지 않는다", () => {
    const pc: Record<string, any> = {};
    let cloud: Record<string, any> = {};
    /** 확장의 저장(replaceSources) → 클라우드와 합치기 → 합친 것을 확장에 다시 채우기. */
    const get = (source: string, key: string, at: string, rows: unknown[]) => {
      const { save } = saveYear(pc, source, { [key]: { rows } }) as { save: Record<string, any> };
      for (const [s, parts] of Object.entries(save)) pc[s] = replacedSource(pc[s], parts, at, s);
      const up = Object.fromEntries(Object.entries(pc).map(([s, v]) => [s, cloud[s] ? mergeSource(v, cloud[s]).source : v]));
      const down = Object.fromEntries(Object.entries(up).map(([s, v]) => [s, cloud[s] ? mergeSource(cloud[s], v).source : v]));   // 다른 PC(앞선 최신본을 가진)가 받는 쪽
      expect(Object.keys(down.wehago_opening_prev?.parts ?? {}), `${at} ${source} 다른 PC`).toEqual(Object.keys(up.wehago_opening_prev?.parts ?? {}));
      cloud = up;
      Object.assign(pc, structuredClone(up));
    };
    get("wehago_journal_prev", jkey(2025, 1), "2026-02-01T00:00:00Z", journalOf(2025));
    get("wehago_journal", jkey(2026, 2), "2026-12-30T00:00:00Z", journalOf(2026));
    get("wehago_opening", "bsflist_01&gisu=2", "2026-12-30T00:01:00Z", listOf(2026));
    for (let y = 2027; y <= 2030; y++) {
      get("wehago_opening", `bsflist_01&gisu=${y - 2024}`, `${y}-01-06T00:00:00Z`, listOf(y));
      get("wehago_journal", jkey(y, y - 2024), `${y}-12-30T00:00:00Z`, journalOf(y));
      expect(got(pc as Captures, `${y}1230`).map, `${y}`).toEqual(truth(y));
    }
  });
  describe("보관해 둔 사이트 계산 값은 그 근거인 분개장이 바뀌면 다시 센다(위하고에서 받은 값만 그대로 믿는다)", () => {
    /** 2025년 전표에서 미수 400 의 거래처를 11 → 77 로 고침(계정 합은 그대로). */
    const fixed = () => first.map((r) => (r.cd_acctit !== "10800" ? r : { ...r, cd_trade: "00077", nm_trade: "고침" }));
    /** 2027년까지 받은 자료: 2026년 초 거래처별 값(또는 못 받은 2026년 초기이월)이 작년 자리에 보관돼 있다. */
    const upTo2027 = (with2026: boolean) => {
      const all: Captures = {};
      put(all, "wehago_opening", "bsflist_01&gisu=1", "2025-12-30T00:00:00Z", listOf(2026).map((r) => ({ ...r, mn_amt: 0, gisu: "1" })));
      put(all, "wehago_journal", jkey(2025, 1), "2026-02-01T00:00:00Z", journalOf(2025));
      put(all, "wehago_journal", jkey(2026, 2), "2026-12-30T00:00:00Z", journalOf(2026));
      if (with2026) put(all, "wehago_opening", "bsflist_01&gisu=2", "2026-12-24T00:00:00Z", listOf(2026));
      put(all, "wehago_opening", "bsflist_01&gisu=3", "2027-01-06T00:00:00Z", listOf(2027));
      put(all, "wehago_journal", jkey(2027, 3), "2027-12-30T00:00:00Z", journalOf(2027));
      return all;
    };
    const correct = (all: Captures): Captures => ({ ...all, wehago_journal_prev: { label: "p", parts: { ...all.wehago_journal_prev!.parts, [jkey(2025, 1)]: part("2027-12-31T00:00:00Z", [...fixed(), ...rowsOfYear(2025)]) } } });
    it.each([["받은 2026년 초기이월", true], ["못 받아 장부로 만든 2026년 초기이월", false]])("%s: 2025년 전표의 거래처를 고치면 2027년 초 거래처별 값도 따라 바뀐다", (_, with2026) => {
      const all = upTo2027(with2026);
      expect(got(all, "20271230").map).toEqual(truth(2027));
      const m = got(correct(all), "20271230").map;
      expect(m.get("10800|77")).toBe(400);
      expect(m.get("10800|11") ?? 0).toBe(truth(2027).get("10800|11")! - 400);
    });
    it("작년 말 기준으로 보는 1월에도(보관한 값이 계산할 해의 것일 때) 다시 센다", () => {
      const all = upTo2027(true);
      all.wehago_journal!.parts[jkey(2027, 3)] = part("2027-01-06T00:00:00Z", []);
      const r = got(correct(all), "20270106");
      expect(r.book.year).toBe("2026");
      expect(r.map.get("10800|77")).toBe(400);
    });
    it("다시 셀 앞 해 자료가 없으면 보관한 값을 그대로 쓴다", () => {
      const all = upTo2027(true);
      delete all.wehago_journal_prev!.parts[jkey(2025, 1)];
      expect(got(all, "20271230").map).toEqual(truth(2027));
    });
    it("위하고에서 받아 둔 거래처 값은 그대로 쓴다", () => {
      const all = upTo2027(true), saved = all.wehago_opening_trade_prev!.parts["10800"]!;
      saved.info = { 계정코드: "10800" };
      expect(got(correct(all), "20271230").map).toEqual(truth(2027));
    });
  });
  it("전표가 한 줄도 없는 해가 끼어도(쉰 해) 거래처별 잔액이 그대로 이어진다", () => {
    const all: Captures = {};
    put(all, "wehago_journal_prev", jkey(2025, 1), "2026-02-01T00:00:00Z", journalOf(2025));
    put(all, "wehago_journal", jkey(2026, 2), "2026-12-30T00:00:00Z", []);
    put(all, "wehago_opening", "bsflist_01&gisu=2", "2026-12-24T00:00:00Z", listOf(2026));
    put(all, "wehago_opening", "bsflist_01&gisu=3", "2027-01-06T00:00:00Z", listOf(2026).map((r) => ({ ...r, gisu: "3" })));
    put(all, "wehago_journal", jkey(2027, 3), "2027-12-30T00:00:00Z", rowsOfYear(2027));
    // 2028년 초기이월을 받을 때 작년 자리에 보관하는 2027년 초 거래처별 값 = 2026년 초 그대로.
    put(all, "wehago_opening", "bsflist_01&gisu=4", "2028-01-06T00:00:00Z", listOf(2028));
    expect(new Map(all.wehago_opening_trade_prev!.parts["10800"]!.rows.map((r) => [`10800|${String(r.cd_trade).replace(/^0+/, "")}`, r.mn_tr]))).toEqual(new Map([...truth(2026)].filter(([k]) => k.startsWith("10800"))));
  });
  it.each([["못 읽는 행이 있음", { mn_bungae1: "깨짐" }], ["차변 합과 대변 합이 다름", { mn_bungae1: 0 }]])("점검에서 못 쓴다고 본 분개장(%s)으로는 거래처별 값을 만들지 않고, 다음 해에도 모르는 것으로 둔다", (_, broken) => {
    const all: Captures = {};
    put(all, "wehago_journal_prev", jkey(2025, 1), "2026-02-01T00:00:00Z", [...journalOf(2025), { ...jr("20251215", "8", "10800", 7, 0, "00088", "라"), ...broken }, jr("20251215", "8", "41100", 0, 7)]);
    put(all, "wehago_journal", jkey(2026, 2), "2026-12-30T00:00:00Z", journalOf(2026));
    put(all, "wehago_opening", "bsflist_01&gisu=2", "2026-12-24T00:00:00Z", listOf(2026));
    put(all, "wehago_opening", "bsflist_01&gisu=3", "2027-01-06T00:00:00Z", listOf(2027));
    expect(all.wehago_opening_trade_prev!.parts).toEqual({});
    put(all, "wehago_journal", jkey(2027, 3), "2027-12-30T00:00:00Z", journalOf(2027));
    const r = got(all, "20271230");
    expect([...r.map.keys()].filter((k) => k.startsWith("10800"))).toEqual(["10800|"]);
    expect(alarms(r)).toEqual([]);
  });
  it("앞 해 초 거래처별 값의 근거(재작년 분개장)를 늦게 고쳐 받으면, 그것으로 만든 값의 때도 늦어진다(클라우드의 옛 값에 밀리지 않게)", () => {
    const at = (when: string) => {
      const all: Captures = {};
      put(all, "wehago_journal_prev", jkey(2025, 1), "2026-02-01T00:00:00Z", journalOf(2025));
      put(all, "wehago_journal", jkey(2026, 2), "2026-12-30T00:00:00Z", journalOf(2026));
      put(all, "wehago_opening", "bsflist_01&gisu=2", "2026-12-24T00:00:00Z", listOf(2026));
      put(all, "wehago_opening", "bsflist_01&gisu=3", "2027-01-06T00:00:00Z", listOf(2027));
      put(all, "wehago_journal", jkey(2027, 3), "2027-12-30T00:00:00Z", journalOf(2027));
      all.wehago_journal_prev!.parts[jkey(2025, 1)]!.at = when;
      put(all, "wehago_opening", "bsflist_01&gisu=4", "2028-01-06T00:00:00Z", listOf(2028));
      return all.wehago_opening_trade_prev!.parts["10800"]!.at;
    };
    expect(at("2026-02-01T00:00:00Z")).toBe("2027-01-06T00:00:00Z");
    expect(at("2027-12-31T00:00:00Z")).toBe("2027-12-31T00:00:00Z");
  });
  it("백업에서 되돌린 자료로 만든 값은 되돌린 때를 따른다(클라우드의 옛 값에 밀리지 않게)", () => {
    const all: Captures = {};
    put(all, "wehago_journal_prev", jkey(2025, 1), "2026-02-01T00:00:00Z", journalOf(2025));
    put(all, "wehago_journal", jkey(2026, 2), "2026-12-30T00:00:00Z", journalOf(2026));
    put(all, "wehago_opening", "bsflist_01&gisu=2", "2026-12-24T00:00:00Z", listOf(2026));
    all.wehago_opening!.parts["bsflist_01&gisu=2"]!.put = "2027-06-01T00:00:00Z";
    put(all, "wehago_opening", "bsflist_01&gisu=3", "2027-07-01T00:00:00Z", listOf(2027));
    expect(all.wehago_opening_trade_prev!.parts["10800"]!.at).toBe("2027-06-01T00:00:00Z");
  });
});
