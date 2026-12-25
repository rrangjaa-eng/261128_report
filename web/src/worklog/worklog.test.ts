// 사용자가 준 검증 사례 7가지(2026-11-30). 테스트용 자료만 쓴다(실제 일지 아님).
import { describe, expect, it } from "vitest";
import { emptyWorklog, entryProblems, type Case, type Entry, type Worklog } from "./model";
import { aggregate, periodOf } from "./aggregate";
import { ongoingAt } from "./matter";
import { confirm, copyReport, draftItems, editLine, lines, lint, newReport, orphanEdits, priorityCheck, regenerate } from "./draft";

const T = "2026-11-30T00:00:00Z";
let seq = 0;
const entry = (p: Partial<Entry> & Pick<Entry, "date" | "text">): Entry =>
  ({ id: `e${++seq}`, area: "자금·지급", qty: [], caseId: null, createdAt: T + seq, updatedAt: T, ...p });
const kase = (id: string, title: string, p: Partial<Case> = {}): Case => ({ id, title, area: "회계·증빙", createdAt: T, updatedAt: T, ...p });
const wl = (entries: Entry[], cases: Case[] = []): Worklog => ({ ...emptyWorklog(), entries, cases });
const agg = (w: Worklog, kind: "week" | "month" | "year", d: string) => { const p = periodOf(kind, d); return aggregate(w, kind, p.start, p.end); };

describe("1. 한 줄 정기 업무", () => {
  it("날짜·분야·한 일만으로 저장되고 주간 초안에 나온다", () => {
    const e = entry({ date: "2026-11-30", text: "법인카드 사용 내역 정리" });
    expect(entryProblems(e)).toEqual([]);
    const items = draftItems(wl([e]), "week", "2026-11-30", "2026-12-06");
    expect(items.find((x) => x.key === `w:e:${e.id}`)?.text).toContain("법인카드 사용 내역 정리");
    expect(items.every((x) => x.sec === "1")).toBe(true);
  });
  it("한 일이 비면 저장 안 됨", () => {
    expect(entryProblems({ date: "2026-11-30", area: "기타", text: " ", qty: [] })).toContain("오늘 한 일을 입력하세요.");
  });
});

describe("2. 전표 100건을 한 줄로", () => {
  it("업무 기록 1건, 처리량 전표 100건", () => {
    const p = agg(wl([entry({ date: "2026-12-01", area: "회계·증빙", text: "11월 비용 전표 입력", qty: [{ item: "전표", amount: 100, unit: "건" }] })]), "week", "2026-12-01");
    expect(p.entries.length).toBe(1);
    expect(p.qty).toEqual([expect.objectContaining({ item: "전표", unit: "건", amount: 100 })]);
  });
  it("단위가 다르면 더하지 않는다", () => {
    const p = agg(wl([
      entry({ date: "2026-12-01", text: "a", qty: [{ item: "지급", amount: 30, unit: "건" }] }),
      entry({ date: "2026-12-02", text: "b", qty: [{ item: "지급", amount: 4200000, unit: "원" }, { item: "지급", amount: 2, unit: "건" }] })]), "week", "2026-12-01");
    expect(p.qty.map((q) => `${q.item}${q.amount}${q.unit}`).sort()).toEqual(["지급32건", "지급4200000원"]);
  });
});

const dupCase = () => {
  const c = kase("c1", "거래처 A 중복 청구");
  const es = [
    entry({ date: "2026-11-30", area: "회계·증빙", text: "중복 청구 발견", caseId: "c1", detail: { problem: "같은 세금계산서로 지급요청 2건", action: "지급 보류 요청", role: "직접 처리" } }),
    entry({ date: "2026-12-02", area: "회계·증빙", text: "지급 요청 정정", caseId: "c1", detail: { result: "중복 청구 420만 원을 지급 전에 발견해 정정", resultDate: "2026-12-02", metrics: [{ name: "중복 청구", before: null, after: null, value: 4200000, unit: "원" }] } }),
    entry({ date: "2026-12-04", area: "내부통제·개선", text: "재발 방지 절차 추가", caseId: "c1", detail: { action: "지급 전 계산서 번호 중복 확인 절차 제안", role: "제안", result: "절차 추가", resultDate: "2026-12-04" } }),
  ];
  return wl(es, [c]);
};

describe("3. 한 이슈를 세 날짜에", () => {
  it("활동 3건, 성과 사례 1건", () => {
    const p = agg(dupCase(), "month", "2026-12-01");
    expect(p.entries.length).toBe(2);   // 11/30 은 11월
    const y = agg(dupCase(), "year", "2026-12-01");
    expect(y.entries.length).toBe(3);
    expect(y.achievements.length).toBe(1);
  });
  it("문장은 입력 그대로, 수익·절감으로 바꾸지 않는다", () => {
    const text = draftItems(dupCase(), "year", "2026-01-01", "2026-12-31").map((x) => x.text).join("\n");
    expect(text).toContain("중복 청구 420만 원을 지급 전에 발견해 정정");
    expect(text).not.toMatch(/절감|창출|수익|%/);
    expect(text).toContain("역할: 처리, 제안");
    expect(text).toContain("지급 전 계산서 번호 중복 확인 절차 제안(제안)");
  });
});

describe("4. 기간에 걸친 사안", () => {
  const w = () => wl([
    entry({ date: "2026-12-29", text: "미지급금 대사 차이 발견", caseId: "c2", detail: { problem: "카드사 청구와 장부 1건 차이" } }),
    entry({ date: "2027-01-05", text: "차이 정정", caseId: "c2", detail: { result: "정정 전표 입력, 잔액 일치", resultDate: "2027-01-05" } }),
  ], [kase("c2", "카드 미지급금 차이")]);
  it("12월은 발견·진행, 1월은 확인된 결과", () => {
    const dec = agg(w(), "month", "2026-12-15"), jan = agg(w(), "month", "2027-01-15");
    expect(dec.achievements.length).toBe(0);
    expect(dec.progressed.map((u) => u.key)).toEqual(["c:c2"]);
    expect(ongoingAt(w(), dec.end).map((c) => c.key)).toEqual(["c:c2"]);
    expect(jan.achievements.map((u) => u.key)).toEqual(["c:c2"]);
    expect(agg(w(), "year", "2026-06-01").achievements.length).toBe(0);
    expect(agg(w(), "year", "2027-06-01").achievements.length).toBe(1);
  });
  it("확정한 12월 보고 문구는 나중에 바뀌지 않는다", () => {
    const w0 = w();
    let r = newReport(w0, "month", "2026-12-15", "r1", T);
    r = confirm(r, "<p>12월</p>", T);
    const frozen = JSON.stringify(r.confirmed);
    w0.entries[0]!.text = "고친 글";
    expect(() => regenerate(r, w0, T)).toThrow();
    expect(JSON.stringify(r.confirmed)).toBe(frozen);
  });
});

describe("5. 중복 합산 없음", () => {
  it("한 사안이 여러 주에 나와도 월·연간 성과는 1", () => {
    const w = dupCase();
    const weeks = ["2026-11-30", "2026-12-07"].map((d) => agg(w, "week", d));
    expect(weeks[0]!.achievements.length).toBe(1);   // 12/2 확인(주 11/30~12/6)
    expect(weeks[1]!.achievements.length).toBe(0);
    expect(agg(w, "month", "2026-12-01").achievements.length).toBe(1);
    expect(agg(w, "year", "2026-12-01").achievements.length).toBe(1);
  });
});

describe("6. 수치 없는 의사결정 지원", () => {
  it("내 역할과 경영진 결정이 따로 나온다", () => {
    const w = wl([
      entry({ date: "2026-12-01", area: "경영 보고·분석", text: "협력사 지급 일정 변경안 작성", caseId: "c3", detail: { action: "월말 일괄 지급을 15일·말일 두 번으로 나누는 안 제안", role: "제안", decisionNeeded: "변경안 승인 여부" } }),
      entry({ date: "2026-12-03", area: "경영 보고·분석", text: "대표 보고", caseId: "c3", detail: { decision: { by: "대표이사", what: "지급 일정 변경안", outcome: "승인", date: "2026-12-03" }, result: "1월 지급부터 적용하기로 결정", resultDate: "2026-12-03" } }),
    ], [kase("c3", "협력사 지급 일정 변경", { area: "경영 보고·분석" })]);
    const t = draftItems(w, "month", "2026-12-01", "2026-12-31").map((x) => x.text).join("\n");
    expect(t).toContain("(역할: 제안)".replace("(역할: 제안)", "결과: 1월 지급부터 적용하기로 결정"));
    expect(t).toContain("대표 결정: 대표이사 「지급 일정 변경안」 승인 (12. 3.)");
    expect(t).not.toMatch(/전→후:/);
    const y = draftItems(w, "year", "2026-01-01", "2026-12-31").map((x) => x.text).join("\n");
    expect(y).toContain("역할: 제안 — 12. 1. 시작: 월말 일괄 지급을 15일·말일 두 번으로 나누는 안 제안");
    // 결정 전 주간에는 결정 대기
    const wk = agg(w, "week", "2026-11-30");
    expect(wk.achievements.length).toBe(1);
    const before = aggregate(w, "week", "2026-12-01", "2026-12-02");
    expect(ongoingAt(w, before.end).map((c) => c.key)).toEqual(["c:c3"]);
    expect(draftItems(w, "week", "2026-12-01", "2026-12-02").some((x) => /결재 요청/.test(x.text))).toBe(false);
  });
});

describe("7. 빈 기간 · 다시 만들기 · 확정 보존", () => {
  it("빈 기간에는 줄이 없다", () => {
    expect(draftItems(dupCase(), "week", "2026-06-01", "2026-06-07")).toEqual([]);
    const p = agg(dupCase(), "month", "2026-06-10");
    expect([p.entries.length, p.achievements.length, p.qty.length]).toEqual([0, 0, 0]);
  });
  it("고친 문장은 다시 만들어도 남고, 원본이 바뀌면 표시된다", () => {
    const w = dupCase();
    let r = newReport(w, "week", "2026-12-02", "r2", T);
    const key = r.items.find((x) => x.key.startsWith("w:"))!.key;
    r = editLine(r, key, "거래처 A 중복 청구 420만 원 지급 전 정정", T);
    w.entries[1]!.detail!.result = "중복 청구 420만 원 정정 완료";
    const { report, prevKeys } = regenerate(r, w, T);
    const l = lines(report, prevKeys).find((x) => x.item.key === key)!;
    expect(l.text).toBe("거래처 A 중복 청구 420만 원 지급 전 정정");
    expect(l.state).toBe("원본 바뀜");
    // 근거 일지를 지우면 고친 문장은 따로 남는다
    for (const e of w.entries) e.deleted = true;
    const r3 = regenerate(report, w, T).report;
    expect(orphanEdits(r3).map((x) => x.key)).toEqual([key]);
  });
  it("확정본은 사본으로만 고친다", () => {
    const w = dupCase();
    const r = confirm(newReport(w, "week", "2026-12-02", "r4", T), "<p>x</p>", T);
    expect(() => editLine(r, r.items[0]!.key, "x", T)).toThrow();
    w.reports.push(r);
    const c = copyReport(r, w, "r5", T);
    expect([c.version, c.copiedFrom, c.confirmed]).toEqual([2, "r4", undefined]);
    expect(r.confirmed!.html).toBe("<p>x</p>");
  });
});

describe("제안 5·6", () => {
  it("지난주 후속 관리 사안이 이번 주에 어떻게 됐는지", () => {
    const w = dupCase();
    const p = aggregate(w, "week", "2026-12-07", "2026-12-13");
    const prev = aggregate(w, "week", "2026-11-30", "2026-12-06");
    expect(ongoingAt(w, prev.end)).toHaveLength(0);
    const w2 = wl([entry({ date: "2026-11-24", text: "예산 초과 프로젝트 확인", caseId: "c9" })], [kase("c9", "예산 초과")]);
    expect(priorityCheck(w2, aggregate(w2, "week", "2026-11-30", "2026-12-06"))).toEqual([{ key: "c:c9", title: "예산 초과", result: "기록 없음" }]);
    expect(p.kind).toBe("week");
  });
  it("과장 문구를 알려 준다", () => {
    const w = dupCase();
    let r = newReport(w, "week", "2026-12-02", "r6", T);
    const key = r.items.find((x) => x.key.startsWith("w:"))!.key;
    r = editLine(r, key, "연간 5,040만 원 절감", T);
    expect(lint(r, w).map((x) => x.why)[0]).toContain("절감");
  });
});

describe("할 일", () => {
  it("체크하면 일지 1건, 결과를 적으면 성과 사례, 안 적으면 기록만", async () => {
    const { doneAndLogged } = await import("./testkit");
    const { reopenTodo, todoList, syncNextTodos } = await import("./todos");
    let w: Worklog = { ...emptyWorklog(), todos: [
      { id: "t1", title: "12월 법인카드 정산", due: "2026-12-01", createdAt: T, updatedAt: T },
      { id: "t2", kind: "개선", title: "지급 승인 절차 개선안", createdAt: T, updatedAt: T }] };
    expect(todoList(w, "2026-12-02").overdue.map((t) => t.id)).toEqual(["t1"]);
    w = doneAndLogged(w, "t1", { date: "2026-12-02", area: "회계·증빙", now: T, entryId: "x1" });
    w = doneAndLogged(w, "t2", { date: "2026-12-03", area: "내부통제·개선", result: "대표 결재 단계 1개 줄임", now: T, entryId: "x2" });
    const p = aggregate(w, "week", "2026-11-30", "2026-12-06");
    expect([p.entries.length, p.achievements.length]).toEqual([2, 1]);
    expect(p.achievements[0]!.confirmedOn).toBe("2026-12-03");
    // 체크를 풀면: 결과를 적은 일지는 남고(검토 2026-12-25), 결과 없이 넣은 일지는 함께 거둔다
    w = reopenTodo(reopenTodo(w, "t2", T), "t1", T);
    const q = aggregate(w, "week", "2026-11-30", "2026-12-06");
    expect(q.entries.map((e) => e.id)).toEqual(["x2"]);
    // 다음 조치는 할 일로 한 번만
    w.entries.push(entry({ date: "2026-12-04", text: "x", detail: { next: { what: "거래처 확인", who: "구매팀", due: "2026-12-10" } } }));
    let k = 0; const id = () => `n${++k}`;
    w = syncNextTodos(syncNextTodos(w, T, id), T, id);
    expect(w.todos.filter((t) => t.fromEntry).map((t) => [t.title, t.due])).toEqual([["거래처 확인 (구매팀)", "2026-12-10"]]);
  });
});

describe("처음 구분: 정기 / 개선·이슈", () => {
  it("정기 업무는 결과를 적어도 성과로 세지 않고, 개선·이슈는 결과가 있어야 센다", () => {
    const w = wl([
      entry({ date: "2026-12-01", text: "월 마감", detail: { result: "3영업일에 마감", resultDate: "2026-12-01" } }),
      entry({ date: "2026-12-01", kind: "개선", text: "마감 체크리스트 도입" }),
      entry({ date: "2026-12-02", kind: "개선", text: "증빙 누락 점검표", detail: { result: "누락 0건", resultDate: "2026-12-02" } })]);
    const p = agg(w, "month", "2026-12-01");
    expect(p.achievements.map((u) => u.title)).toEqual(["증빙 누락 점검표"]);
    expect(ongoingAt(w, p.end)).toEqual([]);   // 이어지는 것이 없는 일지는 결과를 비워도 처리한 일(사용자 2026-12-25)
    expect(draftItems(w, "month", "2026-12-01", "2026-12-31").find((x) => x.text.includes("] 월 마감"))!.text).toContain("결과: 3영업일에 마감");
  });
});

describe("다시 작업", () => {
  it("원인별로 따로 세고, 사람 이름(메모)은 문장에 넣지 않는다", () => {
    const w = wl([
      entry({ date: "2026-12-01", area: "회계·증빙", text: "11월 비용 전표 입력", qty: [{ item: "전표", amount: 100, unit: "건" }] }),
      entry({ date: "2026-12-02", area: "회계·증빙", text: "계정 잘못 입력된 전표 수정", qty: [{ item: "전표", amount: 12, unit: "건" }], redo: { cause: "다른 담당자·부서", dept: "구매팀", memo: "김OO" } })]);
    const p = agg(w, "month", "2026-12-01");
    expect(p.qty.find((q) => q.item === "전표")!.amount).toBe(112);
    expect(p.redo).toEqual([{ cause: "다른 담당자·부서", entries: 1, qty: [{ item: "전표", unit: "건", amount: 12 }], depts: ["구매팀"] }]);
    const t = draftItems(w, "month", "2026-12-01", "2026-12-31").map((x) => x.text).join("\n");
    expect(t).toContain("재작업(원인: 다른 담당자·부서 · 구매팀) 기록 1건, 전표 12건");
    expect(t).not.toContain("김OO");
  });
});

describe("점검표 근거: 같은 제목 사안·사이트 기록", () => {
  it("제목이 같아도 사안은 따로 센다(저절로 합치지 않음)", () => {
    const w = wl([
      entry({ date: "2026-12-01", kind: "이슈", text: "a", caseId: "c1", detail: { result: "고침", resultDate: "2026-12-01" } }),
      entry({ date: "2026-12-02", kind: "이슈", text: "b", caseId: "c2", detail: { result: "고침", resultDate: "2026-12-02" } })],
      [kase("c1", "중복 지급요청"), kase("c2", "중복 지급요청")]);
    expect(agg(w, "week", "2026-12-01").achievements.length).toBe(2);
  });
  it("사이트 기록은 처리량에만 저절로 든다(출처 표시, 성과·일지 건수에는 안 듦, 검토 라-2)", async () => {
    const { addEvents, transferEvent } = await import("./events");
    const w = addEvents(wl([]), [transferEvent({ madeAt: "2026-12-01T01:00:00Z", payDate: "20261204", file: "x.xlsx", items: [{ sig: "s", amount: 10 }] })], T);
    const p = agg(w, "week", "2026-12-01");
    expect(p.entries.length + p.achievements.length + p.progressed.length).toBe(0);
    expect(p.qty.every((q) => q.site)).toBe(true);
    expect(p.qty.length).toBeGreaterThan(0);
  });
});
