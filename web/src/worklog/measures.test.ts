import { aggregate } from "./aggregate";
// 채택 제안(가-1~8, 나-1~3) 시험. 테스트용 가상 자료만.
import { describe, expect, it } from "vitest";
import { emptyWorklog, entryProblems, type Entry, type Worklog } from "./model";
import { partTodo } from "./todos";
import { doneAndLogged } from "./testkit";
import { advanceRoutine, aheadRows, decisionRows, kindMonths, moneyIn, keptRows, monthMetrics, occurrence, syncRoutineTodos, triggerCounts, wrapUp, writtenLater, yearGrid } from "./measures";
import { draftItems, lint, newReport, setFacts, editLine } from "./draft";
import { buildHtml } from "./paper";

const t = "2099-01-01T00:00:00Z";
let n = 0;
const mk = () => `t${++n}`;
const E = (o: Partial<Entry> & { id: string; date: string }): Entry => ({ area: "자금·지급", text: o.id, qty: [], caseId: null, createdAt: t, updatedAt: t, ...o });

describe("반복 업무 틀·지킨 것(나-1·가-6)", () => {
  const base: Worklog = { ...emptyWorklog(), routines: [{ id: "r1", title: "주간 자금계획", area: "자금·지급", every: "week", day: 4, createdAt: t, updatedAt: t }, { id: "r2", title: "월 마감", area: "회계·증빙", every: "month", day: 31, createdAt: t, updatedAt: t }] };
  it("이번 주·이번 달 할 날을 한 번만 할 일로", () => {
    expect(occurrence(base.routines![0]!, "2099-01-06")).toBe("2099-01-08");   // 2099-01-05 월요일 → 목
    expect(occurrence(base.routines![1]!, "2099-02-10")).toBe("2099-02-28");
    const a = syncRoutineTodos(base, "2099-01-06", t, mk);
    // 만든 날(1. 1.)부터 오늘까지 빠진 회차도 채운다(검토 나-5).
    expect(a.todos.map((x) => [x.title, x.due])).toEqual([["주간 자금계획", "2099-01-01"], ["주간 자금계획", "2099-01-08"], ["월 마감", "2099-01-31"]]);
    expect(syncRoutineTodos(a, "2099-01-07", t, mk)).toBe(a);
  });
  it("기한 안에 하면 지킴, 지나도 안 했으면 못 지킴, 기한 전은 셈에서 뺌", () => {
    let w = syncRoutineTodos(base, "2099-01-06", t, mk);
    const id = w.todos.find((x) => x.due === "2099-01-08")!.id;
    w = doneAndLogged(w, id, { date: "2099-01-09", area: "자금·지급", now: t, entryId: "e1" });
    expect(keptRows(w, "2099-01-05", "2099-01-11", "2099-01-12").map((r) => [r.task, r.kept])).toEqual([["주간 자금계획", false]]);
    expect(keptRows(w, "2099-01-01", "2099-01-31", "2099-01-12").find((r) => r.task === "월 마감")!.kept).toBeNull();
    // 1. 31.은 토요일 → 2. 2.(월)까지 기한이라 2. 1.에는 아직 셈에서 뺀다.
    expect(yearGrid(w, "2099", "2099-02-01").map((g) => [g.task, g.months[0]])).toEqual([["주간 자금계획", "○"]]);
    expect(yearGrid(w, "2099", "2099-02-03").map((g) => [g.task, g.months[0]])).toEqual([["주간 자금계획", "○"], ["월 마감", "○"]]);
  });
});

describe("계기·결정·지표(가-4·5·7)", () => {
  const wl: Worklog = { ...emptyWorklog(), entries: [
    E({ id: "a", kind: "이슈", date: "2099-01-10", detail: { trigger: "대표 지시", result: "정리", resultDate: "2099-01-12", impact: { type: "돈을 지킴", amount: 1000 } } }),
    E({ id: "b", kind: "개선", date: "2099-01-11", detail: { trigger: "대표 지시", action: "비교표 작성", decision: { by: "대표이사", what: "절차 바꿈", outcome: "승인", date: "2099-01-20" } } }),
    E({ id: "c", date: "2099-01-15", redo: { cause: "다른 담당자·부서" } }),
  ], months: { "2099-01": { closeDays: 5, updatedAt: t } } };
  it("대표 지시 2건 중 1건 결과 확인", () => expect(triggerCounts(wl, aggregate(wl, "month", "2099-01-01", "2099-01-31"))).toEqual([{ trigger: "대표 지시", total: 2, done: 1, routine: 0 }]));
  it("결정 표는 대표 결정과 내가 준비한 자료를 나눈다", () =>
    expect(decisionRows(aggregate(wl, "month", "2099-01-01", "2099-01-31"))).toEqual([{ id: "b", date: "2099-01-20", what: "대표이사 「절차 바꿈」 승인", about: "b", mine: "01. 11. 비교표 작성".replace("01. 11.", "1. 11.") }]));
  it("매달 같은 기준 지표", () => expect(monthMetrics(wl, "2099-01-01", 3, "2099-02-01")).toEqual([{ month: "2099-01", closeDays: 5, redo: 1, corrected: 1, kept: 0, keptTotal: 0, dataLate: 0, lead: null }]));
});

describe("보고서(가-1·2·3)", () => {
  it("요약에 지급 전에 바로잡은 금액, 업무 줄에 예정돼 있던 사실", () => {
    setFacts((k, id) => (k === "지급요청" && id === "R-9" ? "지급요청 R-9: 1. 15. 지급 예정 1,000원" : null));
    const wl: Worklog = { ...emptyWorklog(), entries: [E({ id: "a", kind: "이슈", text: "중복 요청", date: "2099-01-12", detail: { result: "취소", resultDate: "2099-01-12", impact: { type: "돈을 지킴", amount: 1000, basis: "R-9" }, evidence: [{ label: "요청", url: "", key: { kind: "지급요청", id: "R-9" } }] } })] };
    const items = draftItems(wl, "week", "2099-01-12", "2099-01-18");
    expect(items.find((x) => x.key === "w:e:a")!.text).toContain("예정돼 있던 사실: 지급요청 R-9: 1. 15. 지급 예정 1,000원");
    const h = buildHtml(newReport(wl, "week", "2099-01-12", "r", t), wl, "2099-01-16", true);
    expect(h).toMatch(/오지급 방지<\/td><td class="a" data-l="내용">지급 전에 바로잡은 금액<\/td><td class="n[^"]*" data-l="건수·금액">1,000/);
    expect(h).toContain("오지급 방지 1,000원(R-9)");
    expect(h).toContain("대표님이 정하실 것");
    setFacts(null);
  });
  it("결과를 안 적은 일도 그대로 실리고 「없음」이라 쓰지 않는다", () => {
    const wl: Worklog = { ...emptyWorklog(), entries: [E({ id: "x", date: "2099-01-12" })] };
    expect(buildHtml(newReport(wl, "week", "2099-01-12", "r", t), wl, "2099-01-16", true)).toContain(`<td data-l="무엇을">x</td>`);
  });
});

describe("금요일 마무리·나중에 적음(나-2·3)", () => {
  it("기록 없는 평일, 결과 안 적은 이슈, 기한 지난 할 일", () => {
    const wl: Worklog = { ...emptyWorklog(), entries: [E({ id: "a", kind: "이슈", date: "2099-01-05" })], todos: [{ id: "t", title: "x", due: "2099-01-06", createdAt: t, updatedAt: t }] };
    const w = wrapUp(wl, "2099-01-05", "2099-01-09");
    expect(w.empty).toEqual(["2099-01-06", "2099-01-07", "2099-01-08", "2099-01-09"]);
    expect(w.noResult.length).toBe(1);
    expect(w.overdue.length).toBe(1);
  });
  it("적은 날이 뒤면 나중에 적음", () => {
    expect(writtenLater({ date: "2099-01-05", createdAt: "2099-01-07T01:00:00Z" })).toBe(true);
    expect(writtenLater({ date: "2099-01-05", createdAt: "2099-01-04T16:00:00Z" })).toBe(false);   // 서울 1/5 01시
  });
});

describe("받아 온 돈·줄어든 세금·비용(사용자 질문 2026-11-30)", () => {
  const cs = [{ id: "g", title: "청년 고용 지원금", area: "자금·지급" as const, createdAt: t, updatedAt: t }];
  const w: Worklog = { ...emptyWorklog(), cases: cs, entries: [
    E({ id: "a", date: "2099-01-10", kind: "개선", caseId: "g", text: "지원금 신청" }),
    E({ id: "b", date: "2099-02-03", kind: "개선", caseId: "g", text: "선정 통보", detail: { result: "선정", resultDate: "2099-02-03", impact: { type: "돈을 받아 옴", amount: 9_000_000, status: "결정", basis: "선정 통보서" } } }),
    E({ id: "c", date: "2099-03-05", kind: "개선", caseId: "g", text: "1차 입금", detail: { result: "1차 입금", resultDate: "2099-03-05", impact: { type: "돈을 받아 옴", amount: 3_000_000, status: "확정" }, evidence: [{ label: "", url: "", key: { kind: "전표", id: "V-1" } }] } }),
    E({ id: "d", date: "2099-04-05", kind: "개선", caseId: "g", text: "2차 입금", detail: { result: "2차 입금", resultDate: "2099-04-05", impact: { type: "돈을 받아 옴", amount: 3_000_000, status: "확정" }, evidence: [{ label: "", url: "", key: { kind: "전표", id: "V-2" } }] } }),
  ] };
  it("신청은 성과 아님, 선정 달엔 결정 금액만(합계 0), 입금 달엔 그 달 들어온 금액만", () => {
    expect(moneyIn(w, "2099-01-01", "2099-01-31")).toEqual({ rows: [], decided: [] });
    const feb = moneyIn(w, "2099-02-01", "2099-02-28");
    expect(feb.rows).toEqual([]);
    expect(feb.decided).toEqual([{ title: "청년 고용 지원금", type: "돈을 받아 옴", amount: 9_000_000 }]);
    const mar = moneyIn(w, "2099-03-01", "2099-03-31");
    expect(mar.rows.map((x) => [x.amount, x.basis])).toEqual([[3_000_000, "전표 V-1"]]);
    expect(mar.decided).toEqual([{ title: "청년 고용 지원금", type: "돈을 받아 옴", amount: 6_000_000, rest: true }]);   // 일부 확정 뒤 남은 금액(검토 나-11)
    expect(moneyIn(w, "2099-01-01", "2099-12-31").rows.reduce((a, x) => a + x.amount, 0)).toBe(6_000_000);
  });
  it("성과는 선정한 달에 한 번, 입금 달 보고서엔 확정 금액 표", () => {
    const feb = buildHtml({ ...newReport(w, "month", "2099-02-01", "r1", t) }, w, "2099-03-01", true);
    expect(feb).toContain("지원금 등 수령");
    expect(feb).toContain("결정 9,000,000원");   // 선정 달: 성과 꼬리표에 결정 금액, 확정 금액 표는 없음
    expect(feb).not.toContain("확정 금액은 입금 전표");
    const mar = buildHtml({ ...newReport(w, "month", "2099-03-01", "r2", t) }, w, "2099-04-01", true);
    expect(mar).toContain("지원금 등 수령 확정 — 청년 고용 지원금 3,000,000원".split(" — ")[0]);
    expect(mar).toContain("지원금 수령·세액·비용 감면(확정) — 지원금 등 수령 확정 3,000,000원");
    expect(mar).not.toContain("9,000,000원(");
  });
  it("확정은 근거 번호가 있어야, 금액엔 상태가 있어야", () => {
    expect(entryProblems({ date: "2099-01-01", area: "기타", text: "x", qty: [], detail: { impact: { type: "세금·비용을 줄임", amount: 1, basis: "신고서", status: "확정" } } })).toContain("확정 금액은 근거 번호(입금 전표·세금 신고 등)를 함께 넣으세요.");
    expect(entryProblems({ date: "2099-01-01", area: "기타", text: "x", qty: [], detail: { impact: { type: "돈을 받아 옴", amount: 1, basis: "통보서" } } })).toContain("금액이 결정인지 확정인지 선택하세요.");
  });
  it("「절감」은 줄어든 세금·비용의 확정 금액에서만 점검을 통과", () => {
    const mk2 = (status: "결정" | "확정") => ({ ...emptyWorklog(), entries: [E({ id: "z", date: "2099-05-02", kind: "개선", text: "연구소 인증", detail: { result: "인증 취득", resultDate: "2099-05-02", impact: { type: "세금·비용을 줄임", amount: 5_000_000, status, basis: "신고서" }, evidence: [{ label: "", url: "", key: { kind: "세금 신고", id: "2099-1기" } }] } })] }) as Worklog;
    for (const [st, flagged] of [["확정", false], ["결정", true]] as const) {
      const ww = mk2(st);
      let r = newReport(ww, "month", "2099-05-01", "r", t);
      const k = r.items.find((x) => x.key.startsWith("w:"))!.key;
      r = editLine(r, k, r.items.find((x) => x.key === k)!.text + " 세액 절감", t);
      expect(lint(r, ww).some((x) => x.key === k && /절감/.test(x.why))).toBe(flagged);
    }
  });
});

describe("지시 없이 스스로 한 일(사용자 2026-11-30)", () => {
  const w: Worklog = { ...emptyWorklog(), entries: [
    E({ id: "p1", date: "2099-01-05", kind: "정기", text: "인증 만료 전 갱신 신청", detail: { trigger: "스스로", toldOn: "2099-01-06", askedOn: "2099-01-09" } }),
    E({ id: "p2", date: "2099-01-07", kind: "개선", text: "예금 만기 운용안", detail: { trigger: "스스로" } }),
    E({ id: "p3", date: "2099-01-07", kind: "정기", text: "주간 보고" }),
  ] };
  it("처리한 날·대표께 알린 날·지금 상태, 뒤에 물으면 날짜를 나란히", () => {
    const rows = aheadRows(w, "2099-01-05", "2099-01-11");
    expect(rows.map((x) => [x.what, x.told, x.asked, x.state])).toEqual([
      ["인증 만료 전 갱신 신청", "2099-01-06", "2099-01-09", "완료"],
      ["예금 만기 운용안", null, null, "진행 중"]]);
    const html = buildHtml(newReport(w, "week", "2099-01-05", "r", t), w, "2099-01-11", true);
    expect(html).toMatch(/<td data-l="무엇을">예금 만기 운용안<\/td><td data-l="왜"><div>자체 수행<\/div>/);
    expect(html).toContain("<b>대표 보고</b> 1. 6.");
    expect(html).toContain("1. 5. 처리, 1. 9. 대표 문의 때 이미 완료");
    expect(html).not.toMatch(/지시했어야|먼저 챙김/);
  });
  it("정기 업무의 계기는 건수로만", () => {
    expect(triggerCounts(w, aggregate(w, "month", "2099-01-01", "2099-01-31")).find((x) => x.trigger === "스스로")).toEqual({ trigger: "스스로", total: 1, done: 0, routine: 1 });
  });
});

describe("자료 늦음·미리 처리(사용자 2026-11-30, 테스트 자료)", () => {
  const base = (): Worklog => ({ ...emptyWorklog(), routines: [{ id: "rc", title: "카드 전표 입력", area: "회계·증빙", every: "month", day: 15, source: "기획팀", turnDays: 2, ledger: "card", createdAt: t, updatedAt: t }] });
  it("자료가 기한 뒤에 오면 받은 날+처리 날수까지 준수, 넘기면 지연", () => {
    let w = syncRoutineTodos(base(), "2099-03-10", t, mk);
    const id = w.todos.find((x) => x.due === "2099-03-15")!.id;
    w = { ...w, todos: w.todos.map((x) => (x.id === id ? { ...x, gotOn: "2099-03-18", doneOn: "2099-03-20" } : x)) };
    const r = keptRows(w, "2099-03-01", "2099-03-31", "2099-04-01")[0]!;
    expect([r.kept, r.late, r.dueEff]).toEqual([true, true, "2099-03-20"]);
    w = { ...w, todos: w.todos.map((x) => (x.id === id ? { ...x, doneOn: "2099-03-23" } : x)) };
    expect(keptRows(w, "2099-03-01", "2099-03-31", "2099-04-01")[0]!.kept).toBe(false);
  });
  it("기한 지나도 자료 받은 날이 없으면 자료 대기(준수율에서 뺌)", () => {
    const w = syncRoutineTodos(base(), "2099-03-10", t, mk);
    const r = keptRows(w, "2099-03-01", "2099-03-31", "2099-03-20")[0]!;
    expect([r.kept, r.waiting]).toEqual([null, true]);
  });
  it("일부 처리는 회차에 붙고 일지 1건, 지운 일지는 빠짐 · 다음 회차 미리 올리기", () => {
    let w = syncRoutineTodos(base(), "2099-03-10", t, mk);
    const id = w.todos.find((x) => x.due === "2099-03-15")!.id;
    w = partTodo(w, id, { date: "2099-03-05", area: "회계·증빙", now: t, entryId: "p1" });
    w = partTodo(w, id, { date: "2099-03-12", area: "회계·증빙", note: "1~10일분", now: t, entryId: "p2" });
    expect(w.entries.map((e) => e.text)).toEqual(["카드 전표 입력 일부 처리", "카드 전표 입력 일부 처리: 1~10일분"]);
    w = { ...w, todos: w.todos.map((x) => (x.id === id ? { ...x, gotOn: "2099-03-10" } : x)) };
    expect(keptRows(w, "2099-03-01", "2099-03-31", "2099-03-11")[0]).toMatchObject({ parts: ["2099-03-05", "2099-03-12"], partsBeforeGot: 1 });
    w = { ...w, entries: w.entries.map((e) => (e.id === "p1" ? { ...e, deleted: true as const } : e)) };
    expect(keptRows(w, "2099-03-01", "2099-03-31", "2099-03-11")[0]!.parts).toEqual(["2099-03-12"]);
    const a = advanceRoutine(w, "rc", "2099-03-10", t, mk);
    expect(a.due).toBe("2099-04-15");
    expect(advanceRoutine(a.wl, "rc", "2099-03-10", t, mk).wl.todos.length).toBe(a.wl.todos.length);
    expect(syncRoutineTodos(a.wl, "2099-04-02", t, mk).todos.length).toBe(a.wl.todos.length);
  });
});

describe("할 일 처리 소요일(사용자 2026-11-30, 테스트 자료)", () => {
  it("직접 등록은 등록 시각→완료를 누른 시각, 정기는 자료 받은 날→완료, 자료 없는 정기는 안 잼", async () => {
    const { todoLead, leadSummary, leadText } = await import("./measures");
    const w: Worklog = { ...emptyWorklog(), routines: [{ id: "ra", title: "A", area: "회계·증빙", every: "month", day: 5, source: "기획팀", turnDays: 2, createdAt: t, updatedAt: t },
      { id: "rb", title: "B", area: "회계·증빙", every: "month", day: 5, createdAt: t, updatedAt: t }],
      todos: [{ id: "x1", title: "직접", createdAt: "2099-03-02T01:00:00Z", updatedAt: t, doneOn: "2099-03-02", doneAt: "2099-03-02T06:00:00Z" },
        { id: "x2", title: "A", fromRoutine: "ra|2099-03-05", due: "2099-03-05", gotOn: "2099-03-06", doneOn: "2099-03-08", doneAt: "2099-03-08T03:00:00Z", createdAt: t, updatedAt: t },
        { id: "x3", title: "B", fromRoutine: "rb|2099-03-05", due: "2099-03-05", doneOn: "2099-03-05", doneAt: "2099-03-05T03:00:00Z", createdAt: t, updatedAt: t }] };
    expect(w.todos.map((x) => todoLead(w, x))).toEqual([5, 60, null]);   // 3/6 0시(서울)=3/5 15시Z → 3/8 3시Z
    expect([leadText(5), leadText(60)]).toEqual(["5시간", "2.5일"]);
    expect(leadSummary(w, "2099-03-01", "2099-03-31")).toEqual({ n: 2, median: 33 });   // 두 가운데 평균 32.5 → 반올림 33(중앙값 한 정의, 사용자 카드 2026-12-17)
  });
  it("완료를 누르면 누른 시각이 남고, 풀면 지워짐", () => {
    const w: Worklog = { ...emptyWorklog(), todos: [{ id: "y", title: "직접", createdAt: t, updatedAt: t }] };
    const c = doneAndLogged(w, "y", { date: "2099-01-01", area: "기타", now: "2099-01-01T05:00:00Z", entryId: "ey" });
    expect(c.todos[0]!.doneAt).toBe("2099-01-01T05:00:00Z");
  });
});

describe("업무 구분별 달 흐름(경영 살핌 운영 효율 마)", () => {
  const wl: Worklog = { ...emptyWorklog(),
    cases: [{ id: "c1", title: "사안", area: "자금·지급", kind: "개선", createdAt: t, updatedAt: t }],
    entries: [
      E({ id: "a", date: "2099-01-05" }),                                  // 정기(구분 없음)
      E({ id: "b", date: "2099-01-06", kind: "이슈" }),
      E({ id: "c", date: "2099-01-07", caseId: "c1" }),                     // 사안 구분 = 개선
      E({ id: "d", date: "2099-01-08", redo: { cause: "다른 담당자·부서" } }),   // 정기 + 재작업
      E({ id: "x", date: "2099-01-09", kind: "이슈", deleted: true }),      // 지운 것은 셈에서 뺌
      E({ id: "f", date: "2099-03-02", kind: "이슈" }),
    ],
    todos: [{ id: "t1", title: "할 일", kind: "이슈", createdAt: "2099-01-05T00:00:00Z", doneOn: "2099-01-07", doneAt: "2099-01-07T00:00:00Z", updatedAt: t }],
  };
  it("달마다 구분별 일지 수·재작업·할 일 처리 소요일, 기록 없는 달은 0", () => {
    const ms = kindMonths(wl, "2099", 1, 3);
    expect(ms.map((m) => [m.month, m.kinds, m.total, m.redo])).toEqual([
      ["2099-01", { 정기: 2, 이슈: 1, 개선: 1 }, 4, 1],
      ["2099-02", { 정기: 0, 이슈: 0, 개선: 0 }, 0, 0],
      ["2099-03", { 정기: 0, 이슈: 1, 개선: 0 }, 1, 0],
    ]);
    expect(ms[0]!.lead).toEqual({ n: 1, median: 48 });
    expect(ms[1]!.lead).toBeNull();
  });
});
