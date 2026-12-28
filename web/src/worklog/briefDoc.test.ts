// 주요 과제로 묶은 초안이 있는 월간·연간 업무 보고(사용자 카드 2026-12-28 「A 글로 읽는 안」). 가상 자료.
import { afterEach, describe, expect, it } from "vitest";
import { editLine, newReport, regenerate } from "./draft";
import type { Digest } from "./digest";
import { COLLOQUIAL, takeDigest } from "./digest";
import { setLedger } from "./ledger";
import { emptyWorklog, type Entry, type Report, type Worklog } from "./model";
import { buildHtml, reportHtml, reportPaper } from "./paper";

const FIXED = import.meta.glob(["./briefDoc.ts", "./digestPart.ts", "./uiParts.ts"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const t = "2099-03-05T01:00:00Z", NOW = "2099-12-28T01:00:00Z", TODAY = "2099-12-28";
const en = (id: string, date: string, text: string, x: Partial<Entry> = {}): Entry => ({ id, date, area: "기타", kind: "정기", text, qty: [], createdAt: t, updatedAt: t, ...x });
const wl: Worklog = { ...emptyWorklog(), entries: [
  en("a", "2099-01-05", "바람개비 지원금 신청"), en("b", "2099-02-05", "바람개비 지원금 증빙 제출"), en("c", "2099-04-05", "바람개비 지원금 현장 점검", { kind: "이슈" }),
  en("d", "2099-03-02", "구름은행 대출 연장"), en("e", "2099-03-20", "결재 순서 안내", { kind: "개선" }), en("f", "2099-12-01", "명함 신청"),
] };
const year: Digest = { kind: "year", start: "2099-01-01", at: NOW, sum: ["지원금을 처음부터 끝까지 맡았다."],
  topics: [{ name: "바람개비 지원금", title: "바람개비 지원금을 신청부터 점검까지 맡음", what: "신청하고 증빙을 냈다.", mean: "인건비를 덜었다.", ids: ["a", "b", "c", "없는번호"], books: ["바람개비지원금"] }, { name: "대출", ids: ["d"] }],
  areas: { 기타: "지원금과 대출" }, steps: [{ id: "e", text: "결재 순서를 하나로 정함" }], open: [{ id: "d", what: "대출 연장", left: "은행 회신" }] };
const non = (date: string, remark: string, amount: number, dept = "관리팀") => ({ date, deptCode: "10", deptName: dept, account: "930", accountName: "잡이익", amount, remark });
const book = () => setLedger({ vouchers: [], noInsert: 0, excluded: 0, asOf: TODAY, nonOp: [non("2099-02-10", "바람개비지원금_가나다", 3000), non("2099-05-10", "바람개비지원금", 2000), non("2098-05-10", "바람개비지원금", 700)] } as never);
const rep = (k: "month" | "year" = "year", d = "2099-03-05") => newReport(wl, k, d, "r", NOW);
const pages = (h: string) => h.split('class="wl-pg"').slice(1);
const text = (h: string) => h.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");
afterEach(() => setLedger(null));

describe("초안이 있는 연간 업무 보고", () => {
  const doc = (r: Report, draft = true) => buildHtml(r, wl, TODAY, draft), mine = (ok: boolean, r = rep(), off = false) => takeDigest(r, year, NOW, ok, off);
  it("세 쪽: 요약·영업외 수익·주요 업무 / 월별·분야별 / 과제별 추진 현황·절차 개선·남은 일", () => {
    book(); const p = pages(doc(mine(true))), s = p.map(text);
    expect(p).toHaveLength(3);
    expect(s[0]).toContain("바람개비 지원금을 신청부터 점검까지 맡음"); expect(s[0]).toContain("1~2·4월 · 기록 3건 · 장부 수익 5,000원"); expect(s[0]).toContain("인건비를 덜었다.");
    expect(s[1]).toContain("|월별 기록|"); expect(s[1]).toContain("지원금과 대출");
    expect(s[2]).toContain("바람개비 지원금 현장 점검(4.\u00a05.)"); expect(s[2]).toMatch(/3월\|결재 순서를 하나로 정함/); expect(s[2]).toMatch(/대출 연장\|3\. 2\.\|은행 회신/);
  });
  it("장부 적요에서 사람 이름은 싣지 않고, 합계는 이 해의 전표만", () => {
    book(); const s = text(pages(doc(mine(true)))[0]!);
    expect(s).toContain("관리팀에서 확보한 영업외 수익"); expect(s).toMatch(/바람개비지원금\|2\|5,000\|/); expect(s).not.toContain("가나다");
  });
  it("부서 칸이 빈 전표뿐이면 부서 이름 없이 「영업외 수익」으로 적는다", () => {
    setLedger({ vouchers: [], noInsert: 0, excluded: 0, asOf: TODAY, nonOp: [{ ...non("2099-02-10", "바람개비지원금", 3000, "부서 없음"), deptCode: "" }] } as never);
    const s = text(pages(doc(mine(true)))[0]!); expect(s).toContain("|영업외 수익|"); expect(s).toContain("영업외 수익은 장부 기준"); expect(s).not.toContain("부서 없음");
  });
  it("확인하지 않은 초안은 화면에서만 노랗게 보이고 확정본에는 들어가지 않는다", () => {
    expect(doc(mine(false))).toContain('class="wl-ai"');
    const fixed = doc(mine(false), false); expect(fixed).not.toMatch(/wl-ai|인건비를 덜었다|결재 순서를 하나로/); expect(text(fixed)).toContain("업무 처리 현황");
    const ok = doc(mine(true), false); expect(ok).toContain("인건비를 덜었다"); expect(ok).not.toContain("wl-ai");
    expect(doc(mine(true, rep(), true))).not.toContain("인건비를 덜었다");
  });
  it("저장된 요약 글의 모양이 깨졌으면 초안이 없는 보고서로 그린다", () => {
    for (const bad of [{}, { topics: null, sum: 1 }, { ...year, start: "2099-02-01" }, "글"]) expect(text(doc({ ...rep(), digest: bad } as never)), JSON.stringify(bad).slice(0, 30)).toContain("업무 처리 현황");
    expect(doc({ ...rep(), digest: { ...year, steps: null, areas: null, touched: NOW, ok: NOW } } as never)).toContain("인건비를 덜었다");
  });
  it("주제·절차 개선·남은 일은 서로 상관없이 실린다: 어느 칸이 비어도 다른 칸에 적은 글은 보고서와 확정본에 남는다", () => {
    const none = { topics: [], steps: [], open: [] }, mark = { topics: "바람개비를 맡음", steps: "결재 순서를 하나로 정함", open: "은행 회신" } as const, keys = Object.keys(mark) as (keyof typeof mark)[];
    const full = { ...year, topics: [{ ...year.topics[0]!, name: "바람개비를 맡음" }] };
    for (let m = 1; m < 8; m++) {
      const on = keys.filter((_, i) => m & (1 << i)), d = { ...full, ...none, ...Object.fromEntries(on.map((k) => [k, full[k]])) } as Digest;
      for (const draft of [true, false]) { const last = text(pages(doc(takeDigest(rep(), d, NOW, true), draft))[2]!); for (const k of keys) expect(last.includes(mark[k]), `${on} 중 ${k} ${draft}`).toBe(on.includes(k)); expect(last.includes("|업무 처리 현황|"), `${on}`).toBe(!on.includes("topics")); expect(last).toContain("|미완료 업무|"); }
    }
  });
  it("주제 14개를 가장 긴 글로 채워도 절차 개선과 남은 일의 자리는 남기고, 못 실은 주제는 몇 개인지 적는다", () => {
    const long = (n: number) => "가".repeat(n - 1), es = Array.from({ length: 56 }, (_, i) => en(`m${i}`, `2099-${String(1 + (i % 12)).padStart(2, "0")}-05`, `${i} ${long(80)}`)), many: Worklog = { ...emptyWorklog(), entries: es };
    const topics = Array.from({ length: 14 }, (_, i) => ({ name: `${long(23)}${String.fromCharCode(65 + i)}`, ids: es.filter((_e, j) => j % 14 === i).map((e) => e.id) }));
    const d = { kind: "year", start: "2099-01-01", at: NOW, sum: [], topics, areas: {}, steps: es.slice(0, 16).map((e) => ({ id: e.id, text: long(60) })), open: es.slice(0, 10).map((e) => ({ id: e.id, what: long(50), left: long(60) })) } as unknown as Digest;
    const p3 = (x: Digest) => pages(buildHtml(takeDigest(newReport(many, "year", "2099-03-05", "r", NOW), x, NOW, true, false), many, TODAY, false))[2]!;
    const h = p3(d), rows = (h.match(/<table[^>]*wl-topics[\s\S]*?<\/table>/)?.[0].match(/<tr/g) ?? []).length - 2, off = +(/외 (\d+)개 과제/.exec(h)?.[1] ?? 0);
    expect(off).toBeGreaterThan(0); expect(rows + off).toBe(14); expect(h).toContain("절차 개선"); expect(h).toContain("wl-open");
    expect(p3({ ...d, topics: topics.slice(0, 5) } as Digest)).not.toContain("개 과제");   // 들어가면 모두
  });
  it("보고서에서 뺀 업무의 일지는 건수에서도 주요 과제에서도 빠진다", () => {
    const r = rep(), k = r.items.find((x) => x.refs.includes("c") && !x.refs.includes("d"))!, s = text(pages(doc(editLine(mine(true, r), k.key, "", NOW, true)))[0]!);
    expect(s).toContain("업무 |5건|을 처리했습니다"); expect(s).toContain("1~2월 · 기록 2건");
  });
  it("글은 글자 그대로만 싣고 문서 안에 style 을 넣지 않는다", () => {
    const h = doc(takeDigest(rep(), { ...year, sum: ["<b>굵게</b>"] }, NOW, true)); expect(h).toContain("&lt;b&gt;굵게"); expect(h).not.toContain("style=");
  });
});
it("문서와 고치는 칸의 정해진 글에 보고서에 쓰지 않는 말투가 없다(사용자 2026-12-28 「큰일이었다, 큰일 이런게 업무적 용어는 아니고」)", () => {
  for (const [f, src] of Object.entries(FIXED)) expect(src.replace(/\/\*[\s\S]*?\*\/|(?<!:)\/\/.*$/gm, "").match(COLLOQUIAL)?.[0], f).toBeUndefined();
});
it("문서의 정해진 문장은 실장이 대표에게 보고하는 말투다(사용자 2026-12-28 「경영관리업무를 맡은 실장이 대표에게 보고하는 말투로 바꿔」)", () => {
  const said = FIXED["./briefDoc.ts"]!.replace(/\/\*[\s\S]*?\*\/|(?<!:)\/\/.*$/gm, "").match(/[가-힣]다(?=[.<"`$}])/g) ?? [];
  expect(said.length).toBeGreaterThan(4); expect(said.filter((x) => x !== "니다")).toEqual([]);
});

describe("월간 업무 보고", () => {
  it("영업외 수익을 지난달과 나란히, 지난달에만 있던 항목도 싣는다", () => {
    setLedger({ vouchers: [], noInsert: 0, excluded: 0, asOf: TODAY, nonOp: [non("2099-03-10", "바람개비지원금", 3000), non("2099-02-10", "구름이자", 700)] } as never);
    const s = text(reportHtml(rep("month"), wl, TODAY)); expect(s).toMatch(/바람개비지원금\|1\|3,000\|—\|/); expect(s).toMatch(/구름이자\|—\|—\|700\|/);
  });
  it("작성 부서의 수익이 이번 달에 없어 다른 부서를 실을 때도 지난달은 그 부서의 것", () => {
    setLedger({ vouchers: [], noInsert: 0, excluded: 0, asOf: TODAY, nonOp: [non("2099-03-10", "바람개비지원금", 3000), non("2099-02-10", "바람개비지원금", 700), non("2099-02-11", "구름이자", 50, "가나팀")] } as never);
    const s = text(reportHtml(rep("month"), { ...wl, paper: { from: { dept: "가나팀", name: "", title: "", at: NOW } } }, TODAY)); expect(s).toMatch(/바람개비지원금\|1\|3,000\|700\|/);
  });
  it("개선으로 적은 일지는 초안이 없어도 「절차 신설·변경」에 날짜와 함께", () => { expect(text(reportHtml(rep("month"), wl, TODAY))).toMatch(/절차 신설·변경\|3\. 20\.\|결재 순서 안내/); });
});

describe("주요 과제가 1쪽에 있어도 직접 고른 업무는 1쪽에 실린다(사용자 카드 2026-12-28 「체크하면 1쪽에 먼저」)", () => {
  const word = "가나다라 마바사아 자차카타 파하거너 더러머버 ".repeat(5).trim();
  const lots: Worklog = { ...wl, entries: Array.from({ length: 60 }, (_, i) => en(`n${i}`, `2099-03-${String(1 + (i % 28)).padStart(2, "0")}`, `업무 ${String.fromCharCode(0xac00 + i * 28)}`)) };
  const dg = (kind: "month" | "year", start: string): Digest => ({ kind, start, at: NOW, sum: [], areas: {}, steps: [], open: [], topics: Array.from({ length: 8 }, (_, i) => ({ name: `주제 ${i}`, title: `주요 과제 ${i}`, what: word.slice(0, 200), mean: word.slice(0, 100), ids: [`n${i}`] })) });
  const first = (r: Report) => text(pages(buildHtml(r, lots, TODAY, true))[0]!), big = (s: string) => (s.match(/주요 과제 \d/g) ?? []).length;
  const make = (k: "month" | "year", x: Partial<Report> = {}) => { const r = regenerate({ ...newReport(lots, k, "2099-03-05", "r", NOW), ...x }, lots, NOW).report; return takeDigest(r, dg(k, r.start), NOW, true); };
  it.each([["year", { picks: ["e:n50"] }], ["month", { dutyPicks: { 총무: ["n50"] } }]] as const)("%s", (k, x) => {
    const name = lots.entries[50]!.text, was = first(make(k)), now = first(make(k, x as never));
    expect(big(was)).toBeGreaterThan(3); expect(was).not.toContain(`|${name}|`);
    expect(now).toContain("그 밖의 업무"); expect(now).toContain(`|${name}|`); expect(big(now)).toBeGreaterThanOrEqual(big(was) - 1);
  });
  it("연간에 아주 많이 골라도 주요 과제는 절반까지만 밀린다. 주요 과제에 묶인 업무는 되풀이해 싣지 않는다", () => {
    const now = first(make("year", { picks: lots.entries.map((e) => `e:${e.id}`) })), was = first(make("year"));
    expect(big(now)).toBeGreaterThanOrEqual(Math.floor(big(was) / 2) - 1); expect(big(now)).toBeGreaterThan(1); expect(now).not.toContain(`|${lots.entries[0]!.text}|`);
  });
  const edit = (r: Report, id: string, long: string) => { const k = r.items.find((x) => /^[ws]:/.test(x.key) && x.refs.includes(id))!; return editLine(r, k.key, `${k.text} — 조치: ${long}`, NOW); };
  it.each([["year", { picks: ["e:n50"] }], ["month", { dutyPicks: { 총무: ["n50"] } }]] as const)("%s: 직접 고친 긴 줄이 있어도 체크한 업무가 먼저이고, 고친 줄 때문에 쪽이 넘치지 않는다", (k, x) => {
    const long = `고친글 ${word.repeat(12)}`, now = first(edit(make(k, x as never), "n40", long));
    expect(now).toContain(`|${lots.entries[50]!.text}|`); expect(now).not.toContain("고친글"); expect(big(now)).toBeGreaterThan(1);
    expect(first(edit(make(k), "n40", long))).not.toContain("고친글");
    const s = first(edit(make(k, x as never), "n40", "짧게 고친글")); expect(s).toContain("짧게 고친글"); expect(s).toContain(`|${lots.entries[50]!.text}|`);   // 짧으면 함께
    expect(first(edit(make(k, x as never), "n50", word))).toContain(lots.entries[50]!.text);   // 체크한 업무를 길게 고쳐도 실린다
  });
  it.each(["year", "month"] as const)("%s: 직접 고친 줄은 시스템 차례로 아무리 뒤여도 실린다", (k) => {
    const last = make(k).items.filter((x) => /^[ws]:/.test(x.key)).at(-1)!; expect(first(edit(make(k), last.refs[0]!, "짧게 고친글"))).toContain("짧게 고친글");
  });
  // 주요 과제 위의 장부 수익 줄 수를 바꾸면 남는 높이가 조금씩 달라진다.
  const rowsOf = (n: number) => setLedger({ vouchers: [], noInsert: 0, excluded: 0, asOf: TODAY, nonOp: Array.from({ length: n }, (_, i) => non("2099-03-10", `항목${"가나다라마"[i]}`, 1000)) } as never);
  const sized = (r: Report, n: number, count: number) => ({ ...r, digest: { ...r.digest!, topics: Array.from({ length: count }, (_, i) => ({ name: `주제 ${i}`, title: `주요 과제 ${i}`, what: word.slice(0, 40 + n), mean: word.slice(0, i % 2 ? 0 : n), ids: [`n${i}`] })) } }) as Report;
  it.each(([["year", { picks: ["e:n50"] }], ["month", { dutyPicks: { 총무: ["n50"] } }]] as const).flatMap(([k, x]) => [4, 6, 8].map((c) => [k, c, x] as const)))("%s 주요 과제 %d개: 주요 과제의 길이와 개수가 어떻든 체크한 업무는 1쪽에 실린다(주요 과제만 밀어내고 자기는 빠지지 않는다)", (k, c, x) => {
    const miss: string[] = [], r = make(k, x as never);   // 보고서는 한 번만 만든다(주요 과제와 수익 줄만 달라진다)
    for (let n = 0; n <= 120; n += 6) for (const m of [0, 1, 2, 3, 4, 5]) { rowsOf(m); if (!first(sized(r, n, c)).includes(`|${lots.entries[50]!.text}|`)) miss.push(`${n}자 ${c}개 수익 ${m}줄`); }
    expect(miss).toEqual([]);
  });
  it.each(["year", "month"] as const)("%s: 주요 과제에 묶인 업무를 체크하면 그 주요 과제를 먼저 싣는다. 고르는 칸이 읽는 것(first.big)은 실제로 실린 주요 과제뿐이다", (k) => {
    const r = make(k, (k === "year" ? { picks: ["e:n7"] } : { dutyPicks: { 총무: ["n7"] } }) as never), was = make(k), names = (r: Report) => [...new Set(reportPaper(r, lots, TODAY).first!.big.values())].map((x) => x.replace("주제", "주요 과제")), shown = (r: Report) => [...new Set(first(r).match(/주요 과제 \d/g))];
    expect(first(was)).not.toContain("주요 과제 7"); expect(names(was)).toEqual(shown(was)); expect(first(r)).toContain("주요 과제 7"); expect(names(r)).toEqual(shown(r));
  });
  it("체크한 업무가 여러 주요 과제에 나뉘어 있으면, 자리가 없어 밀린 주요 과제의 체크한 업무는 한 줄로라도 실린다", () => {
    const s = first(make("year", { picks: Array.from({ length: 8 }, (_, i) => `e:n${i}`) }));
    expect(big(s)).toBeLessThan(8); for (let i = 0; i < 8; i++) expect(s.includes(`주요 과제 ${i}`) || s.includes(`|${lots.entries[i]!.text}|`), `${i}`).toBe(true);
  });
  it("이번 달 영업외 수익이 없어도 지난달에 있었으면 표에 지난달 금액을 견준다", () => {
    const at = (...xs: ReturnType<typeof non>[]) => { setLedger({ vouchers: [], noInsert: 0, excluded: 0, asOf: TODAY, nonOp: xs } as never); return text(buildHtml(rep("month"), wl, TODAY, true)); };
    const s = at(non("2099-02-10", "바람개비지원금", 700)); expect(s).toMatch(/\|바람개비지원금\|+—\|+—\|+700\|/); expect(s).toContain("이번 달에 없습니다");
    expect(at(non("2099-01-10", "바람개비지원금", 700))).not.toContain("영업외 수익");
  });
  it.each(["year", "month"] as const)("%s: 영업외 수익 항목이 아무리 많아도 큰 것부터 정한 높이만 싣고, 나머지는 한 줄로 더해 합계가 맞는다", (k) => {
    const name = (i: number) => `항목${String.fromCharCode(0xac00 + i * 28)}`, set = (n: number, long = "") => setLedger({ vouchers: [], noInsert: 0, excluded: 0, asOf: TODAY, nonOp: [...Array.from({ length: n }, (_, i) => non("2099-03-10", name(i) + long, 1000 + i)), non("2099-02-10", `끊긴큰수익${long}`, 9e6), ...Array.from({ length: n }, (_, i) => non("2099-02-10", `지난${name(i)}${long}`, 10))] } as never);
    const table = (s: string) => /<table class="[^"]*wl-gain.*?<\/table>/s.exec(s)![0], show = (r = make(k)) => buildHtml(r, lots, TODAY, true), num = (x = "") => (x === "—" || !x ? 0 : +x.replace(/,/g, ""));
    set(3); expect(table(show())).not.toContain("그 밖의");
    for (const [n, long] of [[40, ""], [150, ""], [60, " 가나다라 마바사아 자차카타 파하거너 더러머버"]] as const) {
      set(n, long); const h = show(), t = table(h), cells = [...t.matchAll(/<tr>(.*?)<\/tr>/gs)].map((m) => [...m[1]!.matchAll(/<td[^>]*>(.*?)<\/td>/gs)].map((c) => c[1]!)).filter((c) => c.length), rows = cells.slice(0, -1), sum = cells.at(-1)!;
      expect(rows.length).toBeLessThanOrEqual(11); expect(rows.at(-1)![0]).toMatch(/^그 밖의 [\d,]+개 항목$/); expect(t).toContain("끊긴큰수익"); expect(t).toContain(name(n - 1));
      for (const c of k === "year" ? [1, 2] : [1, 2, 3]) expect(rows.reduce((a, r) => a + num(r[c]), 0), `${n} ${c}`).toBe(num(sum[c]));
      expect(big(text(pages(h)[0]!))).toBeGreaterThan(1);
    }
  });
  it("주요 과제 옆 장부 수익은 수익 표와 같은 부서의 금액만 센다(다른 부서의 같은 적요를 더하지 않는다)", () => {
    setLedger({ vouchers: [], noInsert: 0, excluded: 0, asOf: TODAY, nonOp: [non("2099-03-10", "바람개비지원금", 3000), non("2099-03-11", "바람개비지원금", 2000, "가나팀")] } as never);
    const r = make("year"), s = first({ ...r, digest: { ...r.digest!, topics: r.digest!.topics.map((t, i) => (i ? t : { ...t, books: ["바람개비지원금"] })) } } as Report);
    expect(s).toContain("|3,000|"); expect(s).toContain("장부 수익 3,000원"); expect(s).not.toContain("5,000");
  });
  it("올해 업무가 모두 주요 과제에 묶여도 앞에서 이어진 진행 업무는 실리고, 묶인 업무를 처리 내역으로 되풀이하지 않는다", () => {
    const next = { next: { what: "회신 받기", who: "", due: "" } }, few: Worklog = { ...wl, todos: [{ id: "tp", title: "다음 조치", fromEntry: "p", createdAt: t, updatedAt: t }], entries: [en("p", "2098-12-10", "구름다리 보수 협의", { detail: next } as never), en("q", "2099-02-03", "바람개비 신청"), en("z", "2099-02-04", "명함 신청")] };
    const base = newReport(few, "year", "2099-03-05", "r", NOW), topics = [{ name: "바람개비", title: "바람개비를 맡음", what: "신청했다.", ids: ["q", "z"] }];
    const show = (r: Report) => text(pages(buildHtml(takeDigest(r, { ...dg("year", "2099-01-01"), topics }, NOW, true), few, TODAY, true))[0]!);
    expect(show(regenerate({ ...base, pickOff: ["e:z"] }, few, NOW).report)).toContain("구름다리 보수 협의"); expect(show(base)).not.toContain("|명함 신청|");
  });
});
