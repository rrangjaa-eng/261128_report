import { describe, it, expect } from "vitest";
import { withHistory, weekSnap, monthSnap, accuracyNote, reportBar, checkKind, printedNav, reportNav, printedList, type History, type ReportRow } from "./reportPage";
import { MATURE_DAYS } from "../calc/fclog";
import { isoAddDays } from "../calc/util";
import { makeSample } from "../mock/sample";
import { renderCeoWeek, renderCeoMonth, renderCeoYear, renderTeam } from "./docs";

describe("대표 보고: 지난 보고 숫자와 비교", () => {
  it("지금보다 앞선 것 중 가장 늦은 주·달을 붙인다(같은 주는 쓰지 않음)", () => {
    const m = makeSample();
    const st = { added: new Set<string>() };
    const now = weekSnap(m, st);
    const h: History = {
      weeks: { "2000-01-07": { ...now, payDate: "2000-01-07", payTotal: 1 }, "2000-01-14": { ...now, payDate: "2000-01-14", payTotal: 2 }, [now.payDate]: { ...now, payTotal: 99 } },
      months: { "1999-12": { ...monthSnap(m), month: "1999-12", profit: 5 } },
    };
    const r = withHistory({ ...m, prevMonth: null }, h);
    expect(r.lastWeek?.payTotal).toBe(2);
    expect(r.prevMonth?.profit).toBe(5);   // 자료로 계산한 지난달이 없을 때만 인쇄 기록을 쓴다
    expect(withHistory(m, { weeks: {}, months: {} }).lastWeek).toBeNull();
  });
});

describe("대표 보고: 목표·최소 보유현금이 없을 때 0%·0원을 보이지 않음", () => {
  it("목표 0이면 목표 이야기를 하지 않고, 최소 보유현금 0이면 '최소 보유현금 0원' 없음", () => {
    const m = makeSample();
    m.minCash = 0;
    m.teams = m.teams.map((t) => ({ ...t, targetYear: 0 }));
    const st = { added: new Set<string>() };
    const all = [renderCeoWeek(m, st), renderCeoMonth(m, st), renderCeoYear(m, st), renderTeam(m, m.teams[0]!.id)].join("");
    expect(all).not.toMatch(/최소 보유현금 0원/);
    expect(all).not.toMatch(/의 0%/);
    expect(all).not.toMatch(/목표 없음|목표를 넣지 않아|연 목표/);
  });
});

describe("대표 보고: 지난달은 자료 계산값이 기본", () => {
  it("계산한 지난달 숫자는 인쇄 기록으로 덮지 않고, 연체 매출채권만 그 달 기록에서 채운다", () => {
    const m = makeSample();
    m.prevMonth = { month: "2026-10", in: 1, out: 2, sales: 3, profit: 4, end: 5, overdue: null };
    const h: History = { weeks: {}, months: { "2026-10": { month: "2026-10", in: 9, out: 9, sales: 9, profit: 9, end: 9, overdue: 77 } } };
    const r = withHistory(m, h);
    expect(r.prevMonth).toEqual({ month: "2026-10", in: 1, out: 2, sales: 3, profit: 4, end: 5, overdue: 77 });
    expect(withHistory(m, { weeks: {}, months: {} }).prevMonth?.overdue).toBeNull();
  });
});

describe("낸 월간 보고와 달라진 숫자(2026-12-29 문제 분석 5-2)", () => {
  const E = 100_000_000;
  const now = () => { const m = makeSample(); m.prevMonth = { month: "2026-10", in: 3 * E, out: 2 * E, sales: 5 * E, profit: 0.97 * E, end: 8 * E, overdue: null }; return m; };
  const sent = (...ks: string[]) => ({ month: Object.fromEntries(ks.map((k) => [k, { html: "", at: "", asOf: "", confirmed: true }])) });
  const hist = (m: Parameters<typeof withHistory>[0], x: History, ...ks: string[]) => withHistory(m, x, undefined, sent(...ks));
  const h = (o: object, months: History["months"] = {}): History => ({ weeks: {}, months: { "2026-10": { ...now().prevMonth!, ...o }, ...months } });
  it("지난달 보고에 적은 숫자가 지금 장부와 다르면 그 칸과 두 금액을 남긴다", () => {
    expect(hist(now(), h({ profit: E }), "2026-10").drift).toEqual([{ month: "2026-10", items: [{ label: "영업이익", was: E, now: 0.97 * E }] }]);
  });
  it("보고서에 찍히는 금액이 그대로면(원 단위 차이) 달라졌다고 하지 않는다. 기록이 없는 달도 마찬가지", () => {
    expect(hist(now(), h({ profit: 0.97 * E + 3 }), "2026-10").drift).toBeUndefined();
    expect(hist(now(), { weeks: {}, months: {} }, "2026-10").drift).toBeUndefined();
  });
  it("인쇄만 해 보고 확정하지 않은 달은 견주지 않는다", () => {
    expect(withHistory(now(), h({ profit: E })).drift).toBeUndefined();
    expect(withHistory(now(), h({ profit: E }), undefined, { month: { "2026-10": { html: "", at: "", asOf: "" } } }).drift).toBeUndefined();
  });
  it("통장 잔액을 모르고 센 달은 잔액을 남기지 않아 0원에서 바뀐 것처럼 말하지 않는다", () => {
    const m = now(); m.fourWeeks.noBalance = true;
    expect(monthSnap(m).end).toBeNull();
    expect(hist(now(), h({ end: null }), "2026-10").drift).toBeUndefined();
  });
  it("이미 확정한 이번 보고 달도 견준다", () => {
    const m = now(), s = monthSnap(m);
    expect(hist(m, h({}, { [s.month]: { ...s, sales: s.sales + E } }), s.month).drift).toEqual([{ month: s.month, items: [{ label: "매출", was: s.sales + E, now: s.sales }] }]);
  });
});

describe("화면 예상 정확도: 예상과 실제(중복 계산 묶음 9, M15)", () => {
  /** 정확도 표 「1주 전」 줄의 [그때 예상, 실제]. */
  const weekRow = (html: string) => [...(/<tr><td>[^<]*1주 전[\s\S]*?<\/tr>/.exec(html)?.[0] ?? "").matchAll(/<td class="n">([^<]*)<\/td>/g)].map((x) => x[1]!).slice(0, 2);
  it("예상 기록이 없으면 인쇄 기록을 같은 채점 규칙(장부 7일 지난 날, 1주 전 예상)으로 견준다", () => {
    const m0 = makeSample();
    const on = isoAddDays(m0.asOf, -MATURE_DAYS);
    const m = { ...m0, fourWeeks: { ...m0.fourWeeks, cashAt: { [on]: 500 } } };
    const snap = weekSnap(m, { added: new Set<string>() });
    const h: History = { weeks: {
      a: { ...snap, payDate: "a", asOf: isoAddDays(on, -7), fc: { [on]: 450 } },
      b: { ...snap, payDate: "b", asOf: isoAddDays(m.asOf, -1), fc: { [m.asOf]: 999 } },   // 오늘 잔액 예상: 덜 들어온 날이라 채점 안 함
    }, months: {} };
    expect(weekRow(accuracyNote(m, {}, h))).toEqual(["450", "500"]);
    expect(accuracyNote(m, {}, { weeks: {}, months: {} })).toBe("");
  });
  it("지난 지급 주를 다시 센 인쇄 기록은 예상으로 채점하지 않는다", () => {
    const m0 = makeSample();
    const on = isoAddDays(m0.asOf, -MATURE_DAYS);
    const m = { ...m0, fourWeeks: { ...m0.fourWeeks, cashAt: { [on]: 500 } } };
    const snap = weekSnap(m, { added: new Set<string>() });
    const h: History = { weeks: { a: { ...snap, payDate: "a", asOf: isoAddDays(on, -7), fc: { [on]: 450 }, rebuilt: true } }, months: {} };
    expect(accuracyNote(m, {}, h)).toBe("");
  });
  it("같은 장부일이면 예상 기록이 인쇄 기록보다 먼저", () => {
    const m0 = makeSample();
    const on = isoAddDays(m0.asOf, -MATURE_DAYS);
    const m = { ...m0, fourWeeks: { ...m0.fourWeeks, cashAt: { [on]: 500 } } };
    const snap = weekSnap(m, { added: new Set<string>() });
    const made = isoAddDays(on, -7);
    const h: History = { weeks: { a: { ...snap, payDate: "a", asOf: made, fc: { [on]: 450 } } }, months: {} };
    const log = { [made]: { asOf: made, at: "", opening: 0, fc: { [on]: 480 } } };
    expect(weekRow(accuracyNote(m, log, h))[0]).toBe("480");
  });
});

describe("지난 보고 보기(사용자 2026-12-01)", () => {
  it("주소 끝의 기간: 월간 YYYY-MM, 주간 지급일, 연간 YYYY, /p 는 인쇄본", async () => {
    const { parsePeriod } = await import("./reportPage");
    expect(parsePeriod("month", "2026-10")).toEqual({ period: "2026-10", printed: false });
    expect(parsePeriod("month", "2026-10/p")).toEqual({ period: "2026-10", printed: true });
    expect(parsePeriod("week", "2026-12-04/p")).toEqual({ period: "2026-12-04", printed: true });
    expect(parsePeriod("year", "2026/p")).toEqual({ period: "2026", printed: true });
    expect(parsePeriod("month", "")).toBeNull();
    expect(parsePeriod("month", "2026-10-01")).toBeNull();
  });
  it("고르기 목록: 월간은 올해 1월~지금 달 모두(지난 달은 장부로 다시 셈) + 인쇄본, 주간·연간은 인쇄본만", async () => {
    const { periodOptions, addArchive } = await import("./reportPage");
    let a = addArchive({}, "month", "2026-10", { html: "<p>10월</p>", at: "2026-11-02T01:00:00Z", asOf: "2026-11-01" });
    a = addArchive(a, "week", "2026-11-27", { html: "<p>주</p>", at: "2026-11-24T01:00:00Z", asOf: "2026-11-24" });
    const mo = periodOptions("month", "2026-11", a);
    expect(mo.map((o) => o.value)).toEqual(["", "2026-10", "2026-10/p", "2026-09", "2026-08", "2026-07", "2026-06", "2026-05", "2026-04", "2026-03", "2026-02", "2026-01"]);
    expect(mo[0]!.label).toBe("11월(지금)");
    expect(mo[2]!.label).toBe("10월 인쇄본(11/2 인쇄)");
    // 주간: 바로 앞 지급 주를 그 전날 기준으로 다시 셀 수 있다(사용자 카드 2026-12-17 「지급 주 고르기」) + 인쇄본.
    expect(periodOptions("week", "2026-12-04", a)).toEqual([{ value: "", label: "이번 주(지금)" }, { value: "2026-11-27", label: "11/27 지급 주 · 11/26 기준 재계산" }, { value: "2026-11-27/p", label: "11/27 지급 주 인쇄본(11/24 인쇄)" }]);
    expect(periodOptions("week", "2026-12-24", {})).toEqual([{ value: "", label: "이번 주(지금)" }, { value: "2026-12-18", label: "12/18 지급 주 · 12/17 기준 재계산" }]);
    expect(periodOptions("week", "2027-01-08", {})[1]).toEqual({ value: "2026-12-31", label: "12/31 지급 주 · 12/30 기준 재계산" });
    const b = addArchive(a, "week", "2026-12-04", { html: "<p>주</p>", at: "2026-12-01T01:00:00Z", asOf: "2026-12-01" });
    expect(periodOptions("week", "2026-12-04", b).map((o) => o.value)).toEqual(["", "2026-12-04/p", "2026-11-27", "2026-11-27/p"]);   // 날짜순
    expect(periodOptions("year", "2026", a)).toHaveLength(1);
  });
  it("주소의 주간 기간은 바로 앞 지급 주일 때만 다시 셈(옛 주소·목록에 없는 날짜는 지금 보고, 검토 2026-12-17)", async () => {
    const { pickedWeek } = await import("./reportPage");
    expect(pickedWeek("2026-12-18", "2026-12-24")).toBe("2026-12-18");
    expect(pickedWeek("2026-12-11", "2026-12-24")).toBeUndefined();
    expect(pickedWeek("2026-12-17", "2026-12-24")).toBeUndefined();
    expect(pickedWeek("2026-12-31", "2027-01-08")).toBe("2026-12-31");
    expect(pickedWeek("2026-12-18", undefined)).toBeUndefined();
  });
  it("고른 지급 주 안내: 자금계획을 그 출금일이나 뒤에 받았으면 「이미 나간 줄이 빠졌을 수 있음」(사용자 카드 「지급 전 자료로 뽑기」)", async () => {
    const { weekNoteText } = await import("./reportPage");
    expect(weekNoteText("2026-12-18", "20261217")).toEqual({ late: false, text: "12/18 지급 주를 12/17 기준으로 다시 셌습니다. 자료는 지금 모은 것을 그대로 씁니다." });
    const late = weekNoteText("2026-12-18", "20261218");
    expect(late.late).toBe(true);
    expect(late.text).toContain("자금계획을 12/18에 받아 이미 나간 출금 줄이 빠졌을 수 있습니다");
    expect(weekNoteText("2029-01-05", "20290107").late).toBe(true);
    expect(weekNoteText("2029-01-05", null).late).toBe(false);
  });
  it("연간: 작년 분개장이 있으면 작년을 장부로 다시 세어 고를 수 있다(사용자 2026-12-04)", async () => {
    const { periodOptions } = await import("./reportPage");
    expect(periodOptions("year", "2027", {}, { prevYear: "2026" })).toEqual([{ value: "", label: "올해(지금)" }, { value: "2026", label: "2026년 · 장부로 재계산" }]);
    expect(periodOptions("year", "2027", {})).toEqual([{ value: "", label: "올해(지금)" }]);
    expect(periodOptions("year", "2027", {}, { prevYear: "2025" })).toEqual([{ value: "", label: "올해(지금)" }]);   // 작년 분개장이 그 해 것이 아니면 안 보임
  });
  // 연도 넘어갈 때 점검 #25: 월간 목록에 작년 1~12월도(작년 분개장이 바로 작년 것일 때).
  for (const y of [2027, 2028, 2030]) it(`월간: ${y}년 2월 목록에 ${y - 1}년 12월~1월도 장부로 다시 셈`, async () => {
    const { periodOptions, addArchive } = await import("./reportPage");
    const a = addArchive({}, "month", `${y - 1}-12`, { html: "<p>12월</p>", at: `${y}-01-05T01:00:00Z`, asOf: `${y - 1}-12-31` });
    const mo = periodOptions("month", `${y}-01`, a, { prevYear: String(y - 1) });
    expect(mo.map((o) => o.value)).toEqual(["", `${y - 1}-12`, `${y - 1}-12/p`, ...[11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((m) => `${y - 1}-${String(m).padStart(2, "0")}`)]);
    expect(mo[1]!.label).toBe(`${y - 1}년 12월 · 장부로 재계산`);
    expect(mo[2]!.label).toBe(`${y - 1}년 12월 인쇄본(1/5 인쇄)`);
    // 작년 분개장이 없으면 인쇄본만
    expect(periodOptions("month", `${y}-01`, a).map((o) => o.value)).toEqual(["", `${y - 1}-12/p`]);
  });
  it("인쇄본은 화면마다 최근 60개만(같은 기간은 새 것으로)", async () => {
    const { addArchive } = await import("./reportPage");
    let a = {};
    for (let i = 1; i <= 62; i++) a = addArchive(a, "week", `2026-${String(Math.ceil(i / 5)).padStart(2, "0")}-${String(i).padStart(2, "0")}`, { html: String(i), at: "2026-01-01T00:00:00Z", asOf: "2026-01-01" });
    const w = (a as { week: Record<string, { html: string }> }).week;
    expect(Object.keys(w)).toHaveLength(60);
    expect(Object.values(w).map((x) => x.html)).not.toContain("1");
    a = addArchive(a, "week", Object.keys(w)[0]!, { html: "new", at: "2026-01-02T00:00:00Z", asOf: "2026-01-02" });
    expect(Object.keys((a as typeof a & { week: object }).week)).toHaveLength(60);
  });
  it("지난 달 보고(model.past): 앞으로 6개월 자리에 안내, 달 목표는 쓰지 않음", async () => {
    const { PAST_NOTE } = await import("./docs");
    const m = makeSample();
    const past = { ...m, past: { latest: m.asOf }, sixMonths: [], nextYear: [], expectedAll: [] };
    const html = renderCeoMonth(past, { added: new Set() });
    expect(html).toContain(PAST_NOTE);
    for (const h of [renderCeoMonth(m, { added: new Set() }), renderCeoWeek(m, { added: new Set() })]) {
      expect(h).not.toContain("이달 목표");
    }
    expect(renderCeoMonth(m, { added: new Set() })).not.toContain(PAST_NOTE);
  });
});

describe("보고서 조작 줄(사이트 디자인 2026-12-01)", () => {
  const opts = [{ value: "", label: "11월(지금)" }, { value: "2026-10", label: "10월" }, { value: "2026-10/p", label: "10월 인쇄본" }, { value: "2026-09", label: "9월" }];
  it("← 보고서 목록 · 종류 · ◀ 기간 ▶ · 상태 · 수정 · PDF·인쇄", () => {
    const h = reportBar({ tab: "report", screen: "month", periodId: "report-period", options: opts, sel: "", state: "<b>지금 보고</b>", edit: false, printId: "report-print" });
    expect(h).toContain(`href="#reports/list"`);
    expect(h).toMatch(/href="#report\/month" aria-pressed="true">월간</);
    expect(h).toContain(`data-step="report-period|2026-10"`);            // ◀ = 더 지난 달
    expect(h).toMatch(/data-step="report-period\|" aria-label="다음 기간" disabled/);   // 지금이 가장 최근
    expect(h).toContain(`id="report-edit" aria-pressed="false">수정<`);
    expect(h).toContain(`id="report-print">PDF·인쇄<`);
  });
  it("종류 단추 한 줄: 대표 보고 넷·경영관리·업무, 고른 것 하나만 눌림, 아직 안 낸 보고는 상태를 옆에(승인 시안 2026-12-25)", () => {
    const rows: ReportRow[] = [
      { kind: "대표 주간 보고", period: "12/31 지급 주", status: "금요일 제출 · 제출 전", tone: "warn", open: "#report/week" },
      { kind: "대표 월간 보고", period: "11월", status: "제출함 12/2", tone: "ok", open: "#report/month" },
    ];
    const names = (h: string) => [...h.matchAll(/<a class="seg-btn" href="([^"]+)" aria-pressed="(true|false)"[^>]*>([^<]+)/g)].map((x) => `${x[3]} ${x[1]}${x[2] === "true" ? " *" : ""}`);
    const h = reportBar({ tab: "report", screen: "week", state: "", rows });
    expect(names(h)).toEqual(["주간 #report/week *", "월간 #report/month", "연간 #report/year", "팀장 #report/team", "경영관리 #mgmt/week", "업무 #log/report"]);
    expect(h).toContain('title="12/31 지급 주 · 금요일 제출 · 제출 전">주간<small>금요일 제출</small>');
    expect(h).toContain('title="11월 · 제출함 12/2">월간</a>');   // 낸 보고는 옆 글 없이
    expect(h).not.toContain("rv-kinds");
    const g = reportBar({ tab: "mgmt", screen: "month", state: "" });
    expect(names(g).filter((x) => x.endsWith("*"))).toEqual(["경영관리 #mgmt/month *"]);   // 보던 종류의 근거
    expect(g).toMatch(/rv-kinds[\s\S]*href="#mgmt\/month" aria-pressed="true">월간</);
  });
  it("◀▶는 인쇄본을 건너뛰고, 인쇄본을 보는 중이면 옆 칸으로", () => {
    const a = reportBar({ tab: "report", screen: "month", periodId: "p", options: opts, sel: "2026-10", state: "" });
    expect(a).toContain(`data-step="p|2026-09"`);
    const b = reportBar({ tab: "report", screen: "month", periodId: "p", options: opts, sel: "2026-10/p", state: "" });
    expect(b).toContain(`data-step="p|2026-09"`); expect(b).toContain(`data-step="p|2026-10"`);
  });
  it("수정·인쇄를 빼면 단추가 없다", () => {
    expect(reportBar({ tab: "report", screen: "week", state: "", edit: false, edits: 3 })).toContain("data-edits-open");
    expect(reportBar({ tab: "report", screen: "week", state: "", edit: false, edits: 0 })).not.toContain("data-edits-open");
    const h = reportBar({ tab: "mgmt", screen: "week", state: "x", edit: null, printId: null });
    expect(h).not.toContain("report-edit"); expect(h).not.toContain("PDF·인쇄"); expect(h).toContain("경영관리 보고");
  });
});

describe("문서: 대표 보고는 「1. 총괄 현황」, 팀장은 「보고 요약」, 맨 아래 「끝.」 없음(사용자 2026-12-01)", () => {
  it("주간·월간·연간·팀장", () => {
    const m = makeSample(), st = { added: new Set<string>() };
    const team = renderTeam(m, m.teams[0]!.id);
    expect(team).toContain("<h2>보고 요약</h2>");
    for (const h of [renderCeoWeek(m, st), renderCeoMonth(m, st), renderCeoYear(m, st), team]) {
      if (h !== team) { expect(h).toContain("<h2>1. 총괄 현황"); expect(h).not.toContain("보고 요약"); }
      expect(h).not.toContain("끝.");
    }
  });
});

describe("예상 기록으로 본 예상 정확도(제안 1·18)", () => {
  const m = makeSample();
  const st = { added: new Set<string>() };
  const ago = (n: number) => new Date(Date.parse(`${m.asOf}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
  const log = { [ago(7)]: { asOf: ago(7), at: "x", opening: 1, fc: { [m.asOf]: m.fourWeeks.opening - 1_000_000 }, plan: [] } };

  it("기록이 없으면 빈 칸, 있으면 1·2·4주 표와 원인을 화면에만 보인다", () => {
    expect(accuracyNote(m, {})).toBe("");   // 견줄 기록 전에는 안내 줄 없음(제안서 14번)
    const html = accuracyNote(m, log);
    expect(html).toContain("no-print");
    expect(html).toContain("1,000,000원 많음");
    expect(html).toContain("그때 남긴 예상 기록이 없습니다");   // 2주·4주 전
    expect(html).toContain("입금 일정이 뒤로 밀림");
  });

  it("언제부터 센 며칠 전인지와 기록 날짜를 적고, 가장 크게 틀린 예상을 거래처별로 풀어 보인다(문제 분석 4-7)", () => {
    const l2 = { ...log, [ago(13)]: { asOf: ago(13), at: "x", opening: 1, fc: { [m.asOf]: m.fourWeeks.opening + 9_000_000 }, plan: [{ key: "t:Z", date: ago(3), kind: "들어옴" as const, label: "가상회사", amount: 8_000_000 }] } };
    const t = accuracyNote({ ...m, fourWeeks: { ...m.fourWeeks, settled: [] } }, l2).replace(/<[^>]+>/g, " ").replace(/\s+/g, " "), d = (n: number) => `${+ago(n).slice(5, 7)}/${+ago(n).slice(8)}`;
    expect(t).toContain(`${d(0)}보다 1주 전(${d(7)} 기록)`);
    expect(t).toContain(`${d(0)}보다 2주 전(${d(13)} 기록, 13일 전)`);
    expect(t).toMatch(new RegExp(`${d(13)} 예상과 거래처별로 다른 것.*가상회사 입금 8,000,000 0 −8,000,000`));
  });

  it("대표 보고 네 가지에는 지난 예상과 실제의 오차를 적지 않는다(사용자 2026-12-30). 본인 화면의 정확도 표에만 있다", () => {
    const now = weekSnap(m, st), h: History = { weeks: { a: { ...now, payDate: ago(5), asOf: ago(7), fc: { [m.asOf]: m.fourWeeks.opening - 1_000_000 } } }, months: {} };
    const mh = withHistory(m, h);
    expect(accuracyNote(m, log, h)).toContain("예상 정확도");
    for (const doc of [renderCeoWeek(mh, st), renderCeoMonth(mh, st), renderCeoYear(mh, st), renderTeam(mh, m.teams[0]!.id)]) expect(doc).not.toMatch(/지난 예상과 실제|예상보다|오차/);
  });
});

describe("보고서 위 안내 두 줄 정리(2026-12-04 제안서 14번)", () => {
  it("「계산에 빠진 것」은 도구 줄 안 글자 단추로(따로 한 줄 없음)", () => {
    const h = reportBar({ tab: "report", screen: "week", state: "x", edit: false, miss: 2 });
    expect(h).toMatch(/<div class="rv-state no-print">[\s\S]*<button type="button" class="lnk rv-miss" data-proof="missing"><span class="rv-miss-p">계산에 <\/span>빠진 것 2가지<\/button>/);
    expect(reportBar({ tab: "report", screen: "week", state: "x", edit: false, miss: 0 })).not.toContain("rv-miss");
  });
  it("예상 정확도는 견줄 기록이 생기기 전에는 안내 줄을 내지 않는다", () => {
    const m = makeSample();
    expect(accuracyNote(m, {})).toBe("");
  });
});

describe("보고서 목록과 옆 칸", () => {
  const rows: ReportRow[] = [
    { kind: "대표 주간 보고", period: "12/18 지급 주", status: "금요일 제출 · 제출 전 · 고친 곳 3", tone: "warn", open: "#report/week", key: "2026-12-18", due: "2026-12-18" },
    { kind: "대표 월간 보고", period: "11월", status: "제출함 12/2", tone: "ok", open: "#report/month" },
    { kind: "대표 연간 보고", period: "2026년 누계", status: "만들지 못함 · 분개장 없음", tone: "bad", open: "#report/year" },
    { kind: "경영관리 보고", period: "대표 보고 근거", status: "근거 대조 5/6 맞음", tone: "warn", open: "#mgmt/week" },
    { kind: "업무 보고", period: "주간·월간·연간", status: "오늘 2건 적음", tone: "ok", open: "#log/report", log: true },
  ];
  it("낸 것: 인쇄본을 인쇄한 때 늦은 순으로, 화면·기간 이름과 인쇄본 주소", () => {
    const at = (d: string) => `${d}T03:00:00.000Z`;
    const x = { html: "", asOf: "" };
    const p = printedList({ week: { "2026-12-12": { ...x, at: at("2026-12-12") }, "2026-12-05": { ...x, at: at("2026-12-05") } }, month: { "2026-11": { ...x, at: at("2026-12-02") }, "2025-12": { ...x, at: at("2026-01-03") } }, year: { "2026": { ...x, at: at("2026-11-28") } } }, 4);
    expect(p.map((r) => [r.label, r.date, r.href])).toEqual([
      ["주간 · 12/12 지급 주", "12/12", "#report/week/2026-12-12/p"],
      ["주간 · 12/5 지급 주", "12/5", "#report/week/2026-12-05/p"],
      ["월간 · 11월", "12/2", "#report/month/2026-11/p"],
      ["연간 · 2026년", "11/28", "#report/year/2026/p"],
    ]);
    expect(printedList({ month: { "2025-12": { ...x, at: at("2026-01-03") } } })[0]!.label).toBe("월간 · 2025년 12월");
  });
  it("보고 옆 「낸 것」: 목록과 같은 줄, 지금 보는 제출본 표시, 없으면 없다고", () => {
    const p = printedList({ week: { "2026-12-12": { html: "", asOf: "", at: "2026-12-12T03:00:00.000Z" } } });
    const h = printedNav(p, "#report/week/2026-12-12/p");
    expect(h).toContain(">낸 것</h2>");
    expect(h).toMatch(/href="#report\/week\/2026-12-12\/p" aria-current="page"/);
    expect(printedNav(p, "#report/week")).not.toContain("aria-current");
    expect(printedNav([], "#report/week")).toContain("아직 제출을 확정한 보고가 없습니다");
  });
  it("확인표는 지금 낼 주간·월간 보고에만: 지난 기간·제출본·연간·팀장은 없음", () => {
    const now = { period: "", printed: null };
    expect(checkKind("week", now)).toBe("week");
    expect(checkKind("month", now)).toBe("month");
    expect(checkKind("year", now)).toBeNull();
    expect(checkKind("team", now)).toBeNull();
    expect(checkKind("week", { period: "2026-12-11", printed: null })).toBeNull();
    expect(checkKind("week", { period: "2026-12-18", printed: { doc: null } })).toBeNull();
  });
  const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const rowsOf = (h: string) => [...h.matchAll(/<tr role="row"[\s\S]*?<\/tr>/g)].map((x) => x[0]);
  it("휴대폰 첫 화면: 다음에 낼 보고와 확인할 것이 먼저, 그 아래 여섯 보고서, 맨 아래 낸 보고서", () => {
    const h = reportNav(rows, printedList({ week: { "2026-12-12": { html: "", asOf: "", at: "2026-12-12T03:00:00.000Z" } } }), { week: { n: 2, say: "확인할 것 2가지가 남았습니다." }, month: { n: 0, say: "" } });
    expect(h).toContain("<h2>다음은 주간 보고, 12월 18일 금요일까지</h2><p>확인할 것 2가지가 남았습니다.</p>");
    expect(h).toContain('<a class="btn pri" href="#report/week">주간 보고 열기</a>');
    expect(rowsOf(h).map(text)).toEqual([
      "주간 12/18 지급 주 12월 18일까지 확인할 것 2가지 고친 곳 3",
      "월간 11월 제출함 12/2",
      "연간 2026년 누계 만들지 못함 분개장 없음",
      "팀장 팀마다 한 부",
      "경영관리 대표 보고 근거 근거 대조 5/6 맞음",
      "업무 주간·월간·연간 일지 작성 오늘 2건 적음",
    ]);
    expect(rowsOf(h).map((r) => /class="nd"/.test(r))).toEqual([true, false, false, false, false, false]);
    expect([...h.matchAll(/<tr[\s\S]*?href="([^"]+)"/g)].map((x) => x[1])).toEqual(["#report/week", "#report/month", "#report/year", "#report/team", "#mgmt/week", "#log/report"]);
    expect(h).toContain("data-log-open");
    expect(h).toMatch(/낸 보고서<\/h2>[\s\S]*주간 · 12\/12 지급 주/);
  });
  it("확인할 것이 없으면 없다고, 아직 세지 않았으면 비운다. 주간을 냈으면 다음은 월간(낼 날 규칙이 없어 날짜를 적지 않음)", () => {
    const todo = rows.map((r) => (r.open === "#report/month" ? { ...r, status: "제출 전", tone: "warn" as const } : r.open === "#report/week" ? { ...r, status: "제출함 12/18", tone: "ok" as const } : r));
    const h = reportNav(todo, [], { month: { n: 0, say: "지금 낼 수 있습니다." } });
    expect(h).toContain("<h2>다음은 월간 보고</h2><p>지금 낼 수 있습니다.</p>");
    expect(text(rowsOf(h)[1]!)).toBe("월간 11월 제출 전 확인할 것이 없습니다.");
    expect(text(rowsOf(reportNav(todo, [], { month: { n: 0, say: "", failed: 3 } }))[1]!)).toBe("월간 11월 제출 전 맞지 않은 점검 3개");   // 항목 밖의 점검이 맞지 않으면 깨끗하다고 하지 않는다
    expect(text(rowsOf(reportNav(todo, [], {}))[1]!)).toBe("월간 11월 제출 전");
    expect(h).toContain("아직 제출을 확정한 보고가 없습니다");
    const all = todo.map((r) => (r.open === "#report/month" ? { ...r, status: "제출함 12/20", tone: "ok" as const } : r));
    expect(reportNav(all, [], {})).toContain("<h2>이번 주간·월간 보고를 모두 냈습니다</h2>");
  });
  it("만들 수 없거나 자료가 없으면 자료 수집으로", () => {
    const bad = rows.map((r) => (r.open.startsWith("#report/") ? { ...r, status: "만들지 못함 · 자금계획이 없습니다", tone: "bad" as const } : r));
    const h = reportNav(bad, [], {});
    expect(h).toContain("아직 만들 수 없습니다. 자금계획이 없습니다");
    expect(h).toContain('<a class="btn pri" href="#data/sources">자료 수집</a>');
    const none = reportNav([], [], {});
    expect(none).toContain("분개장을 수집하면 대표 보고를 만듭니다");
    expect(none).toContain('href="#report/team"');   // 자료가 없어도 팀장 보고 링크
  });
});

it("현재 대표 보고는 인쇄와 제출 확정을 분리한다", () => {
  const bar = (printId:string) => reportBar({tab:"report",screen:"week",state:"",printId});
  expect(bar("report-print")).toContain('id="report-confirm"');
  expect(bar("report-reprint")).not.toContain('id="report-confirm"');
});
describe("인쇄 뒤 「제출 확정」 알림(사용자 카드 2026-12-23)", () => {
  const doc = { html: "", at: "2026-12-18T00:00:00Z", asOf: "2026-12-17" };
  it("확정하지 않은 기간만 알리고, 주간·월간은 비교 기준이 빠진다고 말한다", async () => {
    const { confirmNote } = await import("./reportPage");
    expect(confirmNote("week", "2026-12-18", {})).toContain("다음 주 비교 기준");
    expect(confirmNote("month", "2026-11", {})).toContain("다음 달 비교 기준");
    expect(confirmNote("year", "2026", {})).toContain("제출본으로 남지 않습니다");
    expect(confirmNote("team", "@2026-12-17~1", {})).toContain("제출본으로 남지 않습니다");
  });
  it("예전 인쇄본만 있으면 알리고, 확정본이 있으면 알리지 않는다", async () => {
    const { confirmNote } = await import("./reportPage");
    expect(confirmNote("week", "2026-12-18", { week: { "2026-12-18": doc } })).not.toBe("");
    expect(confirmNote("week", "2026-12-18", { week: { "2026-12-18": { ...doc, confirmed: true } } })).toBe("");
    expect(confirmNote("week", "2026-12-25", { week: { "2026-12-18": { ...doc, confirmed: true } } })).not.toBe("");
  });
});
it("같은 기간을 다시 확정해도 앞선 제출본을 열 수 있다", async () => {
  const {addArchive,periodOptions} = await import("./reportPage");
  const a = addArchive({}, "month", "2026-10", {html:"old",at:"2026-10-23T09:00:00Z",asOf:"2026-10-22"});
  const b = addArchive(a,"month","2026-10",{html:"new",at:"2026-10-24T09:00:00Z",asOf:"2026-10-23",confirmed:true});
  expect(periodOptions("month","2026-10",b).map(o=>o.value)).toContain("2026-10/p/1");
  expect(b.month?.["2026-10"]?.previous?.[0].html).toBe("old");
});

it("제출 확정본만 제출 목록에 넣고 이전 인쇄본은 기간 칸에서 연다", async () => {
  const { confirmedList, periodOptions } = await import("./reportPage");
  const d = {html:"", at:"2026-01-02T00:00:00Z",asOf:"2026-01-01"};
  const a = { year: { "2025": d, "2026": { ...d, confirmed:true } }, team: {"@2026-01-01~1": {...d,confirmed:true,team:"가상팀"}} };
  expect(confirmedList(a).map(x=>x.href).sort()).toEqual(["#report/team/@2026-01-01~1/p", "#report/year/2026/p"]);
  expect(periodOptions("year","2026",a).map(x=>x.value)).toContain("2025/p");
});

it("장부가 앞 달로 돌아가도 뒤 달 제출본과 이전 판을 고를 수 있다", async () => {
  const { periodOptions } = await import("./reportPage");
  const doc = {html:"a",at:"2026-12-01T01:00:00Z",asOf:"2026-11-30",confirmed:true};
  const opts = periodOptions("month","2026-10",{month:{"2026-11":{...doc,previous:[doc]}}});
  expect(opts.filter(o=>o.value.startsWith("2026-11")).map(o=>o.value)).toEqual(["2026-11/p","2026-11/p/1"]);
});

it("다시 계산한 지급 주는 이 주에 뺀 계획·더한 요청만 보고와 제출 숫자에 반영한다", async () => {
  const { checkedReport } = await import("./reportPage");
  const m = makeSample();
  m.payouts = [100, 200].map((amount, i) => ({...m.payouts[0]!, id: String(i), amount, checked: true, pick: "key" + i, legacyPick: "ref:1"}));
  const st = { added: new Set(["q2"]) };
  const old = checkedReport(m, st, { "20261204": { off: ["key0"], add: ["q1"] }, "20261211": { off: [], add: ["q2"] } });
  expect(weekSnap(old.model, old.st).payTotal).toBe(200 + m.unplannedRequests[0]!.amount);
  expect(m.payouts.every(p => p.checked)).toBe(true);
  expect([...st.added]).toEqual(["q2"]);
  const legacy = checkedReport(m, st, { "20261204": { off: ["ref:1"], add: [] } });
  expect(weekSnap(legacy.model, legacy.st).payTotal).toBe(0);
  expect(weekSnap(checkedReport(m, st, {}).model, {added: new Set()}).payTotal).toBe(300);
});

it("팀 이름의 특수 문자와 밑줄 표기가 같은 제출본으로 섞이지 않는다", async () => {
  const { teamArchiveKey } = await import("./reportPage");
  expect(teamArchiveKey("2026-12-01","A/B")).not.toBe(teamArchiveKey("2026-12-01","A_2FB"));
});

describe("제출 확정 되돌리기(문제 분석 7-5)", () => {
  const old = { html: "old", at: "2026-10-23T09:00:00Z", asOf: "2026-10-22", confirmed: true }, mine = { html: "new", at: "2026-10-24T09:00:00Z", asOf: "2026-10-23", confirmed: true };
  it("방금 확정한 판만 빼고 앞 판으로 돌린다", async () => {
    const { addArchive, dropArchive } = await import("./reportPage");
    const a = addArchive(addArchive({}, "month", "2026-09", old), "month", "2026-10", old);
    expect(dropArchive(addArchive(a, "month", "2026-10", mine), "month", "2026-10", mine.at, "T")).toEqual({ ...a, off: { [mine.at]: "T" } });
    expect(dropArchive(addArchive(a, "month", "2026-11", mine), "month", "2026-11", mine.at, "T")).toEqual({ ...a, off: { [mine.at]: "T" } });
  });
  it("같은 날 확정한 앞 판이 남으면 업무 보고의 확정 기록을 빼지 않는다", async () => {
    const { addArchive, dropArchive, confirmedOn } = await import("./reportPage");
    const first = { ...mine, at: "2026-10-24T01:00:00Z" }, twice = addArchive(addArchive({}, "month", "2026-10", first), "month", "2026-10", mine);
    expect(confirmedOn(dropArchive(twice, "month", "2026-10", mine.at), "month", "2026-10", "2026-10-24")).toBe(true);
    expect(confirmedOn(dropArchive(addArchive({}, "month", "2026-10", mine), "month", "2026-10", mine.at), "month", "2026-10", "2026-10-24")).toBe(false);
  });
  it("그 뒤 다른 창이 다시 확정했으면 그대로 둔다", async () => {
    const { addArchive, dropArchive } = await import("./reportPage");
    const later = addArchive(addArchive({}, "month", "2026-10", mine), "month", "2026-10", { ...mine, at: "2026-10-24T09:01:00Z" });
    expect(dropArchive(later, "month", "2026-10", mine.at)).toBe(later);
  });
});
