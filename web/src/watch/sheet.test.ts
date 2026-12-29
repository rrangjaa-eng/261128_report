import { describe, expect, it } from "vitest";
import { readWatchNotes, type Watch, type WatchDetail, type WatchRow } from "../calc/watch";
import { labelOf, routeOf } from "../shell";
import { diffText, flagCount, renderWatch, rowIdOf, unitText, watchPanel, type WatchCtx } from "./sheet";

const row = (o: Partial<WatchRow>): WatchRow => ({ key: "k", group: "비용", label: "항목", now: 1, prev: 1, unit: "원", flag: null, say: "", why: "", ...o });
const D: WatchDetail = { cols: [{ label: "계정", unit: null }, { label: "올해", unit: "원" }, { label: "몫", unit: "%", part: "달마다" }], how: [["차이", "올해에서 작년을 뺍니다."]],
  rows: [{ key: "831", cells: ["지급수수료", 1_234_567, 0.123], flag: "주의" }, { key: "812", cells: ["여비", null, null], flag: null }] };
const E = readWatchNotes(null);
const ctx = (rows: WatchRow[], o: Partial<WatchCtx> = {}, detail: Watch["detail"] = () => D): WatchCtx =>
  ({ w: { rows, detail }, notes: E, year: "2026", to: 11, last: 11, saved: null, won: false, ...o });
const paneOf = (h: string, k: string) => h.split(/(?=<div data-span-pane=")/).filter((x) => x.startsWith(`<div data-span-pane="${k}"`)).join("");
const lineOf = (h: string, x: string) => new RegExp(`<tr class="csh-x[^>]*data-x="${x}"[\\s\\S]*?</tr>`).exec(h)?.[0] ?? "";

describe("경영 살핌 메뉴 자리", () => {
  it("손익·세금 메뉴의 부분, 주소 #watch·#watch/<항목>", () => {
    expect(routeOf("#watch")).toEqual({ page: "watch", pane: null });
    expect(routeOf("#watch/cost-save").page).toBe("watch");
    expect(labelOf("#watch/cost-save")).toBe("경영 살핌");
  });
});

describe("칸 글자", () => {
  it("단위별 꼴은 money.ts: 원은 원 단위, %는 비율 값, 그 밖은 단위를 붙인다", () => {
    expect(unitText(1_234_567, "원")).toBe("1,234,567");
    expect(unitText(0.123, "%")).toBe("12.3%");
    expect(unitText(4, "달")).toBe("4달");
    expect(unitText(null, "원")).toBe("—");
  });
  it("달라진 폭: 원은 비율, %는 %p, 개수는 단위대로. 견줄 값이 없으면 비운다", () => {
    expect(diffText(row({ now: 120, prev: 100 }))).toBe("+20.0%");
    expect(diffText(row({ now: 90, prev: 100 }))).toBe("−10.0%");
    expect(diffText(row({ unit: "%", now: 0.335, prev: 0.384 }))).toBe("−4.9%p");
    expect(diffText(row({ unit: "달", now: 4, prev: 2 }))).toBe("+2달");
    expect(diffText(row({ unit: "곳", now: 3, prev: 3 }))).toBe("0곳");
    for (const r of [row({ prev: null }), row({ now: null }), row({ prev: 0 }), row({ prev: -5 })]) expect(diffText(r)).toBe("");
  });
  it("보이는 두 숫자의 차이와 맞는다(반올림한 뒤 뺀다)", () => {
    expect(diffText(row({ unit: "일", now: 58.4, prev: 62.6 }))).toBe("−5일");
    expect(diffText(row({ unit: "%", now: 0.1004, prev: 0.0996 }))).toBe("0.0%p");
  });
});

describe("표 한 장", () => {
  const rows = [row({ key: "a", group: "매출과 입금", label: "크게 바뀜", now: 200, prev: 100 }), row({ key: "b", label: "비슷함", now: 101, prev: 100 }),
    row({ key: "c", label: "작년 없음", prev: null }), row({ key: "d", label: "주의 줄", now: 100, prev: 100, flag: "주의", say: "늘어난 계정이 2개 있습니다.", why: "가 <계정>입니다." })];
  const h = renderWatch(ctx(rows));
  it("보기 셋: 달라진 것(처음)·모두·직접 적는 값", () => {
    expect([...h.matchAll(/data-span="(\w+)"[^>]*>([^<]+)</g)].map((m) => [m[1], m[2]])).toEqual([["chg", "달라진 것"], ["all", "4개 모두"], ["in", "직접 적는 값"]]);
  });
  it("「달라진 것」에는 주의이거나 크게 달라진 줄만, 나머지는 몇 개인지 표 끝에", () => {
    const p = paneOf(h, "chg");
    expect([...p.matchAll(/data-x="c-(\w+)"/g)].map((m) => m[1])).toEqual(["a", "d"]);
    expect(p).toMatch(/작년과 비슷한 것[\s\S]*?1개/);
    expect(p).toMatch(/작년 값이 없어 견줄 수 없는 것[\s\S]*?1개/);
    expect(p).toContain('data-span-go="all">4개 모두</button>');   // 글이 아니라 눌러 그 표로(2026-12-29 E-43)
    expect([...paneOf(h, "all").matchAll(/data-x="a-(\w+)"/g)].map((m) => m[1])).toEqual(["a", "b", "c", "d"]);
  });
  it("확인할 것이 있는 줄만 노랗고, 확인할 것은 굵게 까닭은 이어서", () => {
    expect(lineOf(h, "a-d")).toMatch(/class="csh-x kid nd"/);
    expect(lineOf(h, "a-d")).toContain("<b>늘어난 계정이 2개 있습니다.</b> 가 &lt;계정&gt;입니다.");
    expect(lineOf(h, "a-a")).not.toMatch(/ nd"/);
    expect(h).toContain("확인할 것 1가지가 남았습니다. 노란 줄입니다.");
    expect(flagCount(rows)).toBe(1);
  });
  it("재작년 값이 있으면 작년 바로 뒤에 재작년 칸, 없으면 칸도 부제의 재작년도 없다. 달라진 폭은 작년과만", () => {
    const x = renderWatch(ctx([row({ key: "a", now: 200, prev: 100, prev2: 400 }), row({ key: "b", now: 5, prev: null, prev2: null })]));
    expect([...x.matchAll(/<th[^>]*>([^<]+)</g)].slice(0, 6).map((m) => m[1]!.trim())).toEqual(["항목", "지금", "작년 같은 기간", "재작년 같은 기간", "작년 대비", "확인할 것과 까닭"]);
    expect(lineOf(x, "a-a")).toMatch(/data-l="작년">100<[\s\S]*data-l="재작년">400<[\s\S]*data-l="작년 대비">\+100\.0%/);
    expect(x).toContain("작년·재작년 같은 달과 견줍니다."); expect(h).not.toContain("재작년");
  });
  it("묶음 줄로 나누고, 예전 이름으로도 찾아진다", () => {
    const x = renderWatch(ctx([row({ key: "labor", group: "사람", label: "인건비" })]));
    expect(lineOf(x, "a-labor")).toMatch(/data-by-g="\d\|사람"/);
    expect(lineOf(x, "a-labor")).toMatch(/인건비 추세/);
  });
  it("달라진 것이 하나도 없으면 빈 표 대신 한 줄", () => {
    const p = paneOf(renderWatch(ctx([row({})])), "chg");
    expect(p).toContain("눈에 띄게 달라진 것이 없습니다.");
    expect(p).toContain("작년과 비슷한 것");
  });
  it("자료가 없으면 표 대신 한 줄 안내", () => {
    expect(renderWatch({ ...ctx([]), w: null })).toContain("위하고 분개장");
  });
  it("기준 달: 1월부터 마감한 달까지 고르고, 바꾸면 달과 상관없는 항목을 알린다", () => {
    expect([...paneOf(h, "chg").matchAll(/<option value="(\d+)"/g)].map((m) => +m[1])).toEqual([11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
    expect(paneOf(h, "chg")).toContain('<option value="11" selected>11월 마감까지</option>');
    expect(h).not.toContain("고른 달과 상관없이");
    expect(renderWatch(ctx(rows, { to: 9 }))).toContain("고른 달과 상관없이");
    expect(new Set([...h.matchAll(/<form id="(wf-\w+)"/g)].map((m) => m[1])).size).toBe(2);
  });
  it("줄 이름 → 항목 key", () => {
    expect(rowIdOf("c-cost-save")).toBe("cost-save");
    expect(rowIdOf("a-dc")).toBe("dc");
    expect(rowIdOf("n-leave")).toBeNull();
  });
});

describe("펼친 줄", () => {
  const why: WatchDetail = { ...D, pickWhy: { hint: "줄을 누르면 왜 늘었는지 봅니다.", title: "왜 늘었나" } };
  it("줄을 고르기 전에는 안내, 고르면 그 줄의 까닭 표를 거래처·팀별로", () => {
    const a = watchPanel(ctx([row({})], {}, () => why), "a-k", null)!;
    expect(a).toContain("줄을 누르면 왜 늘었는지 봅니다.");
    expect(a).toMatch(/<tr[^>]*data-pick="831"[^>]*tabindex="0"/);
    const seen: unknown[] = [];
    const b = watchPanel(ctx([row({})], {}, (k, p) => { seen.push([k, p]); return { ...why, why: [{ by: "거래처", cols: D.cols, rows: D.rows }, { by: "팀", cols: D.cols, rows: [] }] }; }), "a-k", "831")!;
    expect(seen).toEqual([["k", "831"]]);
    expect(b).toContain("지급수수료, 왜 늘었나");
    expect(b).toContain('data-by="거래처"');
    expect(b).toMatch(/data-by="팀"[^>]*><p class="meta">나눠 볼 줄이 없습니다/);
    expect(b).toMatch(/class="pick is-sel nd" data-pick="831"/);
  });
  it("까닭 표가 없는 항목은 줄을 고를 수 없다", () => {
    const h = watchPanel(ctx([row({})]), "c-k", null)!;
    expect(h).not.toContain("data-pick");
    expect(h).toContain("1,234,567");
    expect(h).toContain("12.3%");
  });
  it("「주의」 줄은 노란 줄, 설명은 표 위에 한 번만", () => {
    const h = watchPanel(ctx([row({})], {}, () => ({ ...D, alert: { note: "노란 줄은 <늘어난> 것입니다." } })), "a-k", null)!;
    expect(h.split("노란 줄은 &lt;늘어난&gt; 것입니다.")).toHaveLength(2);
    expect(h.indexOf("노란 줄은")).toBeLessThan(h.indexOf("<table"));
    expect(h).toMatch(/<tr data-ft-row class="nd">\s*<td class="c-name" title="지급수수료"><span class="tag">주의/);
    expect(h).not.toContain("data-won");
  });
  describe("까닭 표(alert.table)", () => {
    const A: WatchDetail = { ...D, rows: [D.rows[1]!], alert: { note: "두 해를 견줍니다.", table: { title: "매출보다 빨리 늘어난 계정", rest: "모든 계정", cols: [{ label: "계정", unit: null }, { label: "늘어난 금액", unit: "원" }, { label: "가장 많이 늘어난 거래처", unit: null }],
      rows: [{ key: "831", cells: [{ t: "지급수수료", sub: "3월 한 달에만" }, 123_456_789, { t: "가 <상사>", up: 23_456_789 }], flag: "주의" }] } } };
    const h = (won: boolean) => watchPanel(ctx([row({})], { won }, () => A), "a-k", null)!;
    it("금액은 만 원 단위, 단추를 누르면 원 단위. 줄이면 원 단위는 칸에 올려 본다", () => {
      expect(h(false)).toContain('title="123,456,789원">1억 2,346만</td>');
      expect(h(false)).toContain("<small>+2,346만</small>");
      expect(h(false)).toMatch(/<button[^>]*data-won[^>]*>원 단위로 보기</);
      expect(h(true)).toContain(">123,456,789</td>");
      expect(h(true)).toContain("<small>+23,456,789</small>");
      expect(h(true)).toMatch(/<button[^>]*data-won[^>]*>만 원 단위로 보기</);
    });
    it("표 제목, 이름 아래 작은 글자, 그 아래 원래 표 제목 순서", () => {
      const at = ["두 해를 견줍니다.", "매출보다 빨리 늘어난 계정", "<small>3월 한 달에만</small>", "가 &lt;상사&gt;", "모든 계정", "여비"].map((t) => h(false).indexOf(t));
      expect(at.every((x) => x >= 0)).toBe(true);
      expect([...at].sort((a, b) => a - b)).toEqual(at);
    });
  });
  it("먼저 알아야 할 것은 표 위, 덧붙는 표는 표 아래, 계산 방법은 끝", () => {
    const h = watchPanel(ctx([row({})], {}, () => ({ ...D, caution: "작년은 3달뿐입니다.", extra: [{ title: "넣은 조건", cols: D.cols, rows: [] }] })), "a-k", null)!;
    const at = ["작년은 3달뿐입니다.", "<table", "넣은 조건", "넣은 것이 없습니다.", "계산 방법", "올해에서 작년을 뺍니다."].map((t) => h.indexOf(t));
    expect(at.every((x) => x >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });
  it("칸마다 이름(data-l)과 칸 묶음(data-part), 항목·고른 줄마다 다른 쪽 기억(data-pk)", () => {
    const h = watchPanel(ctx([row({})]), "a-k", null)!;
    expect(h).toMatch(/<td class="n" data-l="올해" data-part="">1,234,567/);
    expect(h).toMatch(/<th class="n" data-part="달마다">몫/);
    const pk = (p: string | null) => /data-pk="([^"]+)"[\s\S]*data-pk="([^"]+)"/.exec(watchPanel(ctx([row({})], {}, () => ({ ...why, why: [{ by: "팀", cols: D.cols, rows: D.rows }] })), "a-k", p)!)?.slice(1) ?? [];
    expect(pk("831")[0]).toBe(pk("812")[0]);
    expect(pk("831")[1]).not.toBe(pk("812")[1]);
  });
  it("직접 적는 값이 필요한 항목에는 그 줄로 가는 단추(입력 칸은 한 곳뿐)", () => {
    const h = watchPanel(ctx([row({})], {}, () => ({ ...D, notes: [{ kind: "giftAcct" }, { kind: "giftStock" }] })), "a-k", null)!;
    expect([...h.matchAll(/data-wnote="(\w+)"/g)].map((m) => m[1])).toEqual(["giftAcct", "giftStock"]);
    expect(h).not.toContain("data-wn-form");
  });
  it("직접 적는 값 줄과 모르는 줄은 미리 그려 둔 것 그대로(null)", () => {
    expect(watchPanel(ctx([row({})]), "n-leave", null)).toBeNull();
    expect(watchPanel(ctx([row({})]), "a-none", null)).toBeNull();
  });
});

describe("직접 적는 값", () => {
  const gift = (k: string): WatchDetail | null => (k === "gift" ? { ...D, notes: [{ kind: "giftAcct", options: [{ value: "84801", label: "상품권" }] }, { kind: "giftStock" }] } : D);
  const rows = [row({ key: "subsidy", label: "정부지원금" }), row({ key: "leave", label: "남은 연차 수당(어림)" }), row({ key: "gift", label: "경품·상품권 비용" })];
  const h = (o: Partial<WatchCtx> = {}) => paneOf(renderWatch(ctx(rows, o, gift)), "in");
  it("네 가지가 한 번씩, 몇 건 적었는지와 어디에 쓰는지", () => {
    const p = h({ notes: { ...E, leave: [{ dept: "가", days: 2, asOf: "" }, { dept: "나", days: 1, asOf: "" }] } });
    expect([...p.matchAll(/data-wn-kind="(\w+)"/g)].map((m) => m[1])).toEqual(["subsidy", "leave", "giftAcct", "giftStock"]);
    expect(lineOf(p, "n-leave")).toContain("2건");
    expect(lineOf(p, "n-leave")).toContain("남은 연차 수당(어림)");
    expect(lineOf(p, "n-subsidy")).toContain("없음");
    expect(p).toContain('<option value="84801">상품권</option>');
  });
  it("막 저장한 종류에만 알림", () => {
    const p = h({ saved: { kind: "leave", msg: "저장했습니다." } });
    const leave = p.slice(p.indexOf('data-wn-kind="leave"'), p.indexOf('data-wn-kind="giftAcct"'));
    expect(leave).toContain("저장했습니다.");
    expect(p.replace(leave, "")).not.toContain("저장했습니다.");
  });
  it("못 읽었으면 「읽지 못함」이고 입력 칸을 내지 않는다", () => {
    const p = h({ notes: null });
    expect(lineOf(p, "n-leave")).toContain("읽지 못함");
    expect(p).not.toContain("data-wn-form");
  });
});
