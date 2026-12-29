// 업무 기록이 없는 평일의 사유(사용자 2026-12-28 「업무가 없는 날은 연차, 혹은 어떤 사유가 있는지 확인하게 해」). 테스트용 가상 자료.
import { describe, expect, it } from "vitest";
import { askDays, blankDays, DAYOFF_FROM, dayOffLine, dayOffText, setDayOff } from "./dayoff";
import { emptyWorklog, readWorklog, type Entry, type Worklog } from "./model";
import { ledgerFrom, setLedger, type Ledger } from "./ledger";
import { mergeWorklog } from "./store";
import { wrapUp } from "./measures";
import { wrapHtmlOf } from "./uiParts";
import { editLine, lines, newReport } from "./draft";
import { buildPage, reportPaper } from "./paper";
import { weekHtml, askDaysHtml, dayOffForm } from "./dayPart";
import { goodWorklog } from "../../../server/worklog.mjs";

// 2027-03-01(월) 삼일절, 3/2(화)~3/5(금), 3/8(월)~3/12(금)
const NOW = "2027-03-12T01:00:00.000Z", T = "2027-03-12";
const E = (date: string, o: Partial<Entry> = {}): Entry => ({ id: `e${date}`, kind: "정기", date, area: "기타", text: "가상 업무", qty: [], createdAt: NOW, updatedAt: NOW, ...o });
const lg = (inserted: string[] = [], asOf = T): Ledger => ({ vouchers: inserted.map((d, i) => ({ inserted: d, time: "09:00", type: "일반전표", src: "카드", key: `20270301-0000${i}` })), noInsert: 0, excluded: 0, asOf });
const wl = (dates: string[], o: Partial<Worklog> = {}): Worklog => ({ ...emptyWorklog(), entries: dates.map((d) => E(d)), ...o });
const base = wl(["2027-03-02", "2027-03-03", "2027-03-04", "2027-03-05"]), at = (day: string) => `${day}T01:00:00.000Z`, both = (years: Record<string, string>) => ({ project: years, payment: years }), box = (readAt?: string, dates: string[] = []) => ({ items: dates.map((date) => ({ date })), ...(readAt ? { readAt } : {}) });
type Got = Parameters<typeof askDays>[1];
const got = (today = T): Got => ({ today, lg: lg([], today), lists: both({ 2026: at(today), 2027: at(today) }), inbox: box(at(today)), asks: [] });
const ask = (w: Worklog, x: Partial<Got> = {}) => askDays(w, { ...got(), ...x }).filter((d) => d > "2027-03-01");

describe("기록 없는 평일", () => {
  it("쉬는 날과 일지가 있는 날, 사유를 적은 날은 뺀다", () => {
    expect(blankDays(wl(["2027-03-03"]), "2027-03-01", "2027-03-07")).toEqual(["2027-03-02", "2027-03-04", "2027-03-05"]);
    expect(blankDays(setDayOff(wl(["2027-03-03"]), "2027-03-04", "연차", "", NOW), "2027-03-01", "2027-03-07")).toEqual(["2027-03-02", "2027-03-05"]);
    expect(blankDays({ ...wl([]), entries: [E("2027-03-02", { deleted: true })] }, "2027-03-02", "2027-03-02")).toEqual(["2027-03-02"]);
  });
  it("주간 보고의 「기록 없는 날」도 같은 규칙: 사유를 적은 날은 다시 묻지 않는다", () => {
    const w = setDayOff(wl(["2027-03-08", "2027-03-09"]), "2027-03-10", "교육", "", NOW);
    expect(wrapUp(w, "2027-03-08", T).empty).toEqual(["2027-03-11", "2027-03-12"]);
    expect(wrapHtmlOf(w, "2027-03-08", () => T)).not.toContain('data-wday="2027-03-10"');
  });
});

describe("사유를 물을 날", () => {
  it("오늘은 묻지 않고 지난 평일만, 최근 날부터", () => {
    expect(ask(wl(["2027-03-02", "2027-03-03", "2027-03-04", "2027-03-05", "2027-03-09"]))).toEqual(["2027-03-11", "2027-03-10", "2027-03-08"]);
  });
  it("전표를 넣은 날, 승인한 날, 확인할 줄이 있는 날(뺀 줄도), 할 일을 끝낸 날, 사이트 기록이 있는 날은 묻지 않는다", () => {
    expect(ask(base, { lg: lg(["2027-03-08"]) })).toEqual(["2027-03-11", "2027-03-10", "2027-03-09"]);
    expect(ask({ ...base, payApproved: { a: "2027-03-08" }, paidSeen: { b: "2027-03-09", c: "" }, projSeen: { d: "2027-03-10", e: "모름" } })).toEqual(["2027-03-11"]);
    expect(ask(base, { asks: [{ date: "2027-03-08" }, { date: "2027-03-11" }] })).toEqual(["2027-03-10", "2027-03-09"]);
    const at = "2027-03-08T15:30:00.000Z";   // 서울 3/9 00:30
    expect(ask({ ...base, events: [{ id: "v", at, date: "2027-03-09", label: "이체 파일" }] as never })).toEqual(["2027-03-11", "2027-03-10", "2027-03-08"]);
    expect(ask({ ...base, todos: [{ id: "t", title: "x", doneOn: "2027-03-10", createdAt: NOW, updatedAt: NOW }] })).toEqual(["2027-03-11", "2027-03-09", "2027-03-08"]);
  });
  it("자료를 아직 받지 않은 날은 묻지 않는다: 장부 받은 날, 메일·드라이브를 읽은 때", () => {
    expect(ask(base, { lg: null })).toEqual([]);
    expect(ask(base, { lg: lg([], "2027-03-10") })).toEqual(["2027-03-09", "2027-03-08"]);
    expect(ask(base, { inbox: box("2027-03-09T15:10:00.000Z") })).toEqual(["2027-03-09", "2027-03-08"]);   // 서울 3/10 00:10
  });
  it("지급요청·프로젝트 목록·메일을 아직 받지 못했으면 묻지 않는다(승인이나 메일이 있었는지 모른다)", () => {
    const y = { 2027: at(T) };
    expect([ask(base, { lists: null }), ask(base, { lists: { project: y, payment: {} } }), ask(base, { lists: { project: {}, payment: y } }), ask(base, { inbox: box() })]).toEqual([[], [], [], []]);
    expect(ask(base, { lists: { project: y, payment: { 2027: at("2027-03-10") } } })).toEqual(["2027-03-09", "2027-03-08"]);
    expect(ask(base, { lists: { project: { 2027: at("2027-03-09") }, payment: y } })).toEqual(["2027-03-08"]);
  });
  it("목록을 받은 날은 그날이 든 해의 목록으로 본다: 다른 해 목록을 나중에 받은 것은 상관없다", () => {
    expect(ask(base, { lists: both({ 2027: at("2027-03-09"), 2028: at(T) }) })).toEqual(["2027-03-08"]);
    const jan = askDays(emptyWorklog(), { ...got("2027-01-06"), lg: ledgerFrom([], at("2027-01-06"), { rows: [{ da_date: "20261210", no_acct: "1" }] as never, at: at("2027-01-06") }), lists: both({ 2026: at("2026-12-22"), 2027: at("2027-01-06") }) });
    expect([jan.filter((d) => d < "2027"), jan.filter((d) => d >= "2027")]).toEqual([["2026-12-21", "2026-12-18", "2026-12-17", "2026-12-16", "2026-12-15", "2026-12-14", "2026-12-11", "2026-12-10", "2026-12-09", "2026-12-08"], ["2027-01-05", "2027-01-04"]]);
  });
  it("메일의 할 일을 넣은 뒤에도 그날은 묻지 않는다: 읽어 온 메일·드라이브 줄의 날짜로 본다", () => {
    expect(ask(base, { inbox: box(got().inbox.readAt, ["2027-03-09"]) })).toEqual(["2027-03-11", "2027-03-10", "2027-03-08"]);
  });
  it("작년 장부를 못 받은 새해에는 작년 날을 묻지 않는다", () => {
    const cur = ledgerFrom([{ da_date: "20270104", no_acct: "1", dt_insert: "2027-01-04T09:00:00" }] as never, "2027-01-06T01:00:00Z"), prev = { rows: [{ da_date: "20261210", no_acct: "1", dt_insert: "2026-12-10T09:00:00" }] as never, at: "2027-01-06T01:00:00Z" };
    const by = (l: Ledger) => askDays(emptyWorklog(), { ...got("2027-01-06"), lg: l });
    expect(by(cur)).toEqual(["2027-01-05"]);
    expect(by(ledgerFrom([], "2027-01-06T01:00:00Z", prev))).toContain("2026-12-30");
  });
  it("2026-12-01 앞은 묻지 않고, 확인할 줄이 보이는 최근 30일만 묻는다", () => {
    const all = (today: string) => askDays(emptyWorklog(), got(today));
    expect(all("2026-12-04").at(-1)).toBe(DAYOFF_FROM);
    expect(all("2027-03-12").at(-1)).toBe("2027-02-11");
  });
  it("사유를 적으면 사라지고, 지우면 다시 묻는다", () => {
    const w = setDayOff(base, "2027-03-08", "연차", "", NOW);
    expect(ask(w)).toEqual(["2027-03-11", "2027-03-10", "2027-03-09"]);
    expect(ask(setDayOff(w, "2027-03-08", "", "", NOW))).toContain("2027-03-08");
  });
});

describe("적은 사유", () => {
  it("「기타」는 적은 글로 보인다", () => {
    const w = setDayOff(base, "2027-03-08", "기타", " 가상 사유 ", NOW);
    expect(dayOffText(w, "2027-03-08")).toBe("가상 사유");
    expect(dayOffText(setDayOff(base, "2027-03-08", "기타", "", NOW), "2027-03-08")).toBe("기타");
    expect(dayOffText(base, "2027-03-08")).toBe("");
  });
  it("두 기기에서 적으면 나중에 누른 것이 남고, 지운 것도 되살아나지 않는다", () => {
    const a = setDayOff(base, "2027-03-08", "연차", "", "2027-03-12T01:00:00.000Z"), b = setDayOff(base, "2027-03-08", "반차", "", "2027-03-12T02:00:00.000Z");
    for (const m of [mergeWorklog(a, b), mergeWorklog(b, a)]) expect(dayOffText(m, "2027-03-08")).toBe("반차");
    const gone = setDayOff(b, "2027-03-08", "", "", "2027-03-12T03:00:00.000Z");
    expect(dayOffText(mergeWorklog(gone, b), "2027-03-08")).toBe("");
    expect(dayOffText(readWorklog(JSON.parse(JSON.stringify(b)))!, "2027-03-08")).toBe("반차");
  });
  it("칸 모양이 다르면 저장하지 않는다", () => expect([goodWorklog({ ...base, dayOff: [] }), goodWorklog({ ...base, dayOff: {} })]).toEqual([false, true]));
});

describe("업무 보고의 근무 사항", () => {
  const w = ["2027-03-05", "2027-03-08", "2027-03-10"].reduce((x, d) => setDayOff(x, d, "연차", "", NOW), base);
  const line = (x: Worklog, a: string, b: string) => dayOffLine(x, a, b).replace(/\u2060/g, "").replace(/\u00a0/g, " ");
  it("날짜는 줄 끝에서 쪼개지지 않는다", () => expect(dayOffLine(w, "2027-03-10", "2027-03-31")).toBe("3.\u00a010.\u2060(수)\u00a0연차"));
  it("날짜 차례로, 이어진 근무일의 같은 사유는 한 번에", () => {
    expect(line(w, "2027-03-01", "2027-03-31")).toBe("3. 5.(금) ~ 3. 8.(월) 연차, 3. 10.(수) 연차");
    expect(line(setDayOff(w, "2027-03-08", "교육", "", NOW), "2027-03-06", "2027-03-31")).toBe("3. 8.(월) 교육, 3. 10.(수) 연차");
    expect(line(base, "2027-03-01", "2027-03-31")).toBe("");
  });
  it("주간·월간 머리에만 싣고, 적은 날이 없으면 줄도 없다", () => {
    const doc = (kind: "day" | "week" | "month" | "year", x = w) => reportPaper(newReport(x, kind, "2027-03-08", "r", NOW), x, T).html.replace(/<[^>]*>/g, "|").replace(/\u2060/g, "").replace(/\u00a0/g, " ");
    expect(doc("week")).toContain("근무 사항||3. 8.(월) 연차, 3. 10.(수) 연차");
    expect(doc("month")).toContain("근무 사항| 3. 5.(금) 연차(업무 1건 처리), 3. 8.(월) 연차, 3. 10.(수) 연차");   // 3/5 는 일지가 있는 날
    for (const k of ["day", "year"] as const) expect(doc(k)).not.toContain("근무 사항");
    expect(doc("week", base)).not.toContain("근무 사항");
  });
  // 사용자 카드 2026-12-28 「자동으로 붙이기」: 사유를 적은 날에 한 업무는 처리 건수를 붙인다.
  it("사유를 적은 날에 업무가 있으면 그날만 떼어 처리 건수를 붙인다", () => {
    const off = ["2027-03-08", "2027-03-09", "2027-03-10", "2027-03-11"].reduce((x, d) => setDayOff(x, d, "연차", "", NOW), base), acts = new Map([["2027-03-09", 2], ["2027-03-12", 5]]);
    expect(dayOffLine(off, "2027-03-08", "2027-03-14", acts).replace(/\u2060/g, "").replace(/\u00a0/g, " ")).toBe("3. 8.(월) 연차, 3. 9.(화) 연차(업무 2건 처리), 3. 10.(수) ~ 3. 11.(목) 연차");
    const etc = setDayOff(setDayOff(base, "2027-03-09", "반차", "", NOW), "2027-03-12", "기타", "가상 사유", NOW);
    expect(dayOffLine(etc, "2027-03-08", "2027-03-14", acts).replace(/\u2060/g, "").replace(/\u00a0/g, " ")).toBe("3. 9.(화) 반차(업무 2건 처리), 3. 12.(금) 가상 사유(업무 5건 처리)");
  });
  it("붙는 건수는 보고서의 처리 건수와 같다: 일지·전표·끝낸 할 일, 보고서에서 뺀 업무는 빼고", () => {
    const on = "2027-03-09", x = setDayOff({ ...wl([]), entries: [E(on), E(on, { id: "e2", text: "다른 가상 업무" })], todos: [{ id: "t", title: "가상 할 일", doneOn: on, createdAt: NOW, updatedAt: NOW }] }, on, "연차", "", NOW);
    const check = (r: ReturnType<typeof newReport>, n: number) => {
      expect(buildPage(r, x, T).page.duties.reduce((k, d) => k + d.acts, 0)).toBe(n);
      expect(reportPaper(r, x, T).html.replace(/\u2060/g, "").replace(/\u00a0/g, " ")).toContain(`3. 9.(화) 연차${n ? `(업무 ${n}건 처리)` : ""}</`);
    };
    setLedger(lg([on, on, on]));
    try {
      for (const kind of ["week", "month"] as const) check(newReport(x, kind, on, "r", NOW), 6);
      setLedger(null);
      const r = newReport(x, "week", on, "r", NOW), l = lines(r).find((v) => v.item.refs.includes("e2"))!;
      check(editLine(r, l.item.key, l.text, NOW, true), 2);
    } finally { setLedger(null); }
  });
  it("앞 달에 적고 사유를 적은 날에 결과를 확인한 일지도 그날 건수에 든다", () => {
    const on = "2027-03-09", x = setDayOff({ ...wl([]), entries: [E("2027-02-24", { detail: { result: "가상 결과", resultDate: on } })] }, on, "병가", "", NOW), r = newReport(x, "month", on, "r", NOW);
    expect(buildPage(r, x, T).page.duties.reduce((k, d) => k + d.acts, 0)).toBe(1);
    expect(reportPaper(r, x, T).html.replace(/\u2060/g, "").replace(/\u00a0/g, " ")).toContain("3. 9.(화) 병가(업무 1건 처리)</");
  });
  it("적은 글은 글자 그대로만 싣는다", () => {
    const x = setDayOff(base, "2027-03-08", "기타", "<b>가상</b>", NOW);
    expect(reportPaper(newReport(x, "week", "2027-03-08", "r", NOW), x, T).html).toContain("&lt;b&gt;가상");
  });
});

describe("화면", () => {
  it("재택도 고를 수 있고(사용자 2026-12-29) 보고의 근무 사항에 실린다", () => {
    expect(askDaysHtml(["2027-03-09"])).toContain('data-dayoff="2027-03-09" data-why="재택"');
    expect(dayOffForm(base, "2027-03-09")).toContain("<option>재택</option>");
    const x = setDayOff(wl(["2027-03-09"]), "2027-03-09", "재택", "", NOW);
    for (const k of ["week", "month"] as const) expect(reportPaper(newReport(x, k, "2027-03-09", "r", NOW), x, T).html.replace(/\u2060/g, "").replace(/\u00a0/g, " ")).toContain("3. 9.(화) 재택(업무 1건 처리)");
  });
  it("물을 날마다 사유 단추와 「업무 있었음」", () => {
    const h = askDaysHtml(["2027-03-11", "2027-03-08"]);
    expect(h).toContain("업무 기록이 없는 평일 2일");
    expect(h).toContain('data-dayoff="2027-03-08" data-why="외근·출장"');
    expect(h).toContain('data-wday="2027-03-08"');
    expect(h).toContain('<span class="wl-date wl-dt">3. 8. (월)</span>');   // 날짜는 한 줄로
    expect(askDaysHtml([])).toBe("");
  });
  it("한 주: 지난 평일마다 사유를 보이거나 적는다. 쉬는 날과 앞날에는 없다", () => {
    const c = { wl: setDayOff(base, "2027-03-03", "반차", "", NOW), today: "2027-03-04", openId: null, projects: [], warn: () => "", proof: () => "" } as never;
    const h = weekHtml(c, "2027-03-01", []);
    expect(h).toContain("반차");
    const none = weekHtml({ ...(c as object), wl: setDayOff(wl([]), "2027-03-03", "반차", "", NOW) } as never, "2027-03-01", []);
    expect(none.split("기록 없음").length - 1).toBe(3);   // 3/1 쉬는 날, 3/2, 3/4(사유를 적은 3/3 은 뺌)
    expect([...h.matchAll(/data-dayoffedit="([^"]+)"/g)].map((m) => m[1])).toEqual(["2027-03-02", "2027-03-03", "2027-03-04"]);
  });
});
