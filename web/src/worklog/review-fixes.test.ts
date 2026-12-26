// 검토 스레드(2026-11-30)가 찾은 오류의 재발 막기. 모두 테스트용 가상 자료.
import { describe, expect, it } from "vitest";
import { emptyWorklog, type Entry, type Routine, type Worklog } from "./model";
import { confirm, copyReport, editLine, freshReport, lines, newReport, orphanEdits, regenerate } from "./draft";
import { buildHtml } from "./paper";
import { aggregate, latestNext, pendingDecision, units } from "./aggregate";
import { decisionRows, keptRows, occurrence, routineLabel, syncRoutineTodos } from "./measures";

const t = "2099-01-02T01:00:00Z";
const E = (o: Partial<Entry> & { id: string; date: string }): Entry => ({ area: "회계·증빙", text: o.id, qty: [], caseId: null, createdAt: t, updatedAt: t, ...o });
const ach = (id: string, date: string, title = id) => E({ id, date, kind: "개선", text: title, detail: { result: "적용", resultDate: date, action: "조치함" } });

describe("검토 오류 고침(테스트 자료)", () => {
  it("1. 초안 뒤 일지가 바뀌면 열 때 저절로 새로 만든다. 고친 문장은 남고, 확정본은 그대로(사용자 2026-12-26 「왜 어떻게의 내용이 다 비어있는데?」)", () => {
    const wl: Worklog = { ...emptyWorklog(), entries: [ach("a1", "2099-01-05")] };
    const r = newReport(wl, "month", "2099-01-05", "r1", t);
    expect(freshReport(r, wl, "2099-01-03T00:00:00Z")).toBe(r);
    const wl2 = { ...wl, entries: [...wl.entries, ach("a2", "2099-01-06")] };
    const k = r.items.find((x) => x.key.startsWith("w:"))!.key, now = "2099-01-07T00:00:00Z", x = freshReport(editLine(r, k, "고친 문장", t), wl2, now);
    expect(x.items).toEqual(newReport(wl2, "month", "2099-01-05", "r1", now).items);
    expect([x.generatedAt, x.edits[k]!.text]).toEqual([now, "고친 문장"]);
    const done = confirm(r, "<p></p>", t);
    expect(freshReport(done, wl2, now)).toBe(done);
    // 예전 양식으로 만든 빈 초안(줄이 하나도 없음)도 채워진다.
    expect(freshReport({ ...r, items: [] }, wl, now).items).toEqual(r.items);
  });
  it("2. 뺀 줄은 업무 표에 안 나온다", () => {
    const wl: Worklog = { ...emptyWorklog(), entries: [ach("a1", "2099-01-05", "첫째"), ach("a2", "2099-01-06", "둘째"), ach("a3", "2099-01-07", "셋째")] };
    let r = newReport(wl, "month", "2099-01-05", "r2", t);
    const k = r.items.find((x) => x.key.startsWith("w:") && x.text.includes("셋째"))!.key;
    r = editLine(r, k, "", t, true);
    const h = buildHtml(r, wl, "2099-02-01", true);
    expect(h).not.toContain(`<td data-l="무엇을">셋째`);
    expect(h.match(/data-l="무엇을"/g)).toHaveLength(2);
  });
  it("3. 같은 일지에 필요한 결정과 받은 결정을 함께 적으면 결재 대기가 아니다", () => {
    const wl: Worklog = { ...emptyWorklog(), entries: [E({ id: "d1", date: "2099-01-05", kind: "개선", detail: { decisionNeeded: "절차 승인", decision: { by: "대표", what: "절차", outcome: "승인", date: "2099-01-05" } } })] };
    expect(pendingDecision(units(wl)[0]!, "2099-01-31")).toBeNull();
  });
  it("4. 연간 업무: 결과 칸에 금액, 고른 순서 유지", () => {
    const wl: Worklog = { ...emptyWorklog(), entries: [
      E({ id: "y1", date: "2099-03-01", kind: "개선", text: "정확성 건", detail: { result: "맞춤", resultDate: "2099-03-01", impact: { type: "정확하게 맞춤" } } }),
      E({ id: "y2", date: "2099-04-01", kind: "개선", text: "감면 건", detail: { result: "환급", resultDate: "2099-04-01", impact: { type: "세금·비용을 줄임", amount: 1000, status: "확정", basis: "통지서" } } }),
    ] };
    const r = { ...newReport(wl, "year", "2099-06-01", "r4", t), picks: ["e:y1", "e:y2"] };
    const h = buildHtml(regenerate(r, wl, t).report, wl, "2099-12-31", true);
    const tbl = h.slice(h.indexOf("연간 업무 내역"));
    expect(tbl).toContain("세액·비용 감면");
    expect(tbl).toContain("1,000원");
    expect(tbl.indexOf("정확성 건")).toBeLessThan(tbl.indexOf("감면 건"));
  });
  it("5. 표가 모르는 「이름: 값」 조각도 인쇄에 남는다", () => {
    const wl: Worklog = { ...emptyWorklog(), entries: [E({ id: "w1", date: "2099-01-05", text: "전표 검토" })] };
    let r = newReport(wl, "week", "2099-01-05", "r5", t);
    r = editLine(r, r.items[0]!.key, `${r.items[0]!.text} — 사유: 거래처 요청 — 비고: 다음 달 재확인`, t);
    expect(buildHtml(r, wl, "2099-01-11", true)).toMatch(/data-l="왜"><div>거래처 요청<\/div>[\s\S]*<b>비고<\/b> 다음 달 재확인/);
  });
  it("6. 지난 기간 마지막 날(평일)이 기한인 회차는 안 했으면 지연", () => {
    const rt: Routine = { id: "rm", title: "월말 마감", area: "회계·증빙", every: "month", day: 31, createdAt: t, updatedAt: t };
    const wl: Worklog = { ...emptyWorklog(), routines: [rt], todos: [{ id: "x", title: "월말 마감", due: "2099-03-31", area: "회계·증빙", kind: "정기", fromRoutine: "rm|2099-03-31", createdAt: t, updatedAt: t }] };
    const h = buildHtml(newReport(wl, "month", "2099-03-05", "r6", t), wl, "2099-04-10", true);
    expect(h).toMatch(/<td class="c"[^>]*>0\/1회/);
    expect(keptRows(wl, "2099-03-01", "2099-03-31", "2099-03-31")[0]!.kept).toBeNull();   // 그날 당일은 아직 기한 전
  });
  it("7. 월간 대표 결정 줄을 빼면 표에서도 빠진다", () => {
    const wl: Worklog = { ...emptyWorklog(), entries: [E({ id: "d2", date: "2099-01-05", kind: "개선", text: "결정 건", detail: { decision: { by: "대표", what: "규정", outcome: "승인", date: "2099-01-05" } } })] };
    let r = newReport(wl, "month", "2099-01-05", "r7", t);
    expect(buildHtml(r, wl, "2099-02-01", true)).toContain("「규정」");
    r = editLine(r, "r:d2", "", t, true);
    expect(buildHtml(r, wl, "2099-02-01", true)).not.toContain("「규정」");
  });
  it("10. 할 일로 끝낸 다음 조치는 더 안 나온다", () => {
    const wl: Worklog = { ...emptyWorklog(), entries: [E({ id: "n1", date: "2099-01-05", kind: "이슈", detail: { problem: "문제", next: { what: "확인", who: "", due: "2099-01-07" } } })],
      todos: [{ id: "tn", title: "확인", due: "2099-01-07", area: "회계·증빙", fromEntry: "n1", doneOn: "2099-01-06", createdAt: t, updatedAt: t }] };
    const u = units(wl)[0]!;
    expect(latestNext(u, "2099-01-05")?.what).toBe("확인");
    expect(latestNext(u, "2099-01-10")).toBeNull();
  });
  it("11. 결과 확인 뒤 후속 기록만 있는 달도 「기록 없음」이 아니다", () => {
    const wl: Worklog = { ...emptyWorklog(), cases: [{ id: "c1", title: "사안", area: "회계·증빙", kind: "개선", createdAt: t, updatedAt: t }],
      entries: [E({ id: "f1", date: "2099-01-05", kind: "개선", caseId: "c1", detail: { result: "됨", resultDate: "2099-01-05" } }), E({ id: "f2", date: "2099-02-03", kind: "개선", caseId: "c1", text: "후속 점검" })] };
    expect(buildHtml(newReport(wl, "month", "2099-02-05", "r11", t), wl, "2099-03-01", true)).not.toContain("이 기간에 적은 업무일지가 없습니다");
  });
  it("12. 결정일보다 뒤 날짜 일지에 적은 결정도 보고 자료 칸에 조치가 나온다", () => {
    const wl: Worklog = { ...emptyWorklog(), entries: [E({ id: "g1", date: "2099-01-09", kind: "개선", detail: { action: "비교표 작성", decision: { by: "대표", what: "변경", outcome: "승인", date: "2099-01-08" } } })] };
    expect(decisionRows(aggregate(wl, "month", "2099-01-01", "2099-01-31"))[0]!.mine).toBe("비교표 작성");
  });
  it("반복 업무 분기·매년(부가세·법인세)", () => {
    const vat: Routine = { id: "v", title: "부가세 신고", area: "회계·증빙", every: "quarter", month: 1, day: 25, createdAt: "2099-01-01T00:00:00Z", updatedAt: t };
    const corp: Routine = { id: "c", title: "법인세 신고", area: "회계·증빙", every: "year", month: 3, day: 31, createdAt: "2099-01-01T00:00:00Z", updatedAt: t };
    expect([occurrence(vat, "2099-01-03"), occurrence(vat, "2099-05-10"), occurrence(vat, "2099-12-31")]).toEqual(["2099-01-25", "2099-04-25", "2099-10-25"]);
    expect(occurrence(corp, "2099-01-03")).toBe("2099-03-31");
    expect([routineLabel(vat), routineLabel(corp)]).toEqual(["분기마다 첫째 달 25일", "매년 3월 31일"]);
    const wl = syncRoutineTodos({ ...emptyWorklog(), routines: [vat, corp] }, "2099-01-03", t, (() => { let i = 0; return () => `k${++i}`; })());
    expect(wl.todos.map((x) => x.due).sort()).toEqual(["2099-01-25", "2099-03-31"]);
  });
});

describe("한 줄로 모은 같은 일: 고치거나 뺀 것이 일지를 더하거나 지워도 남는다", () => {
  const T0 = "2099-01-10T00:00:00Z", e = (id: string, date: string, text = "가상 정기 확인"): Entry => ({ id, kind: "정기", date, area: "자금·지급", text, qty: [], caseId: null, createdAt: `${date}T01:00:00Z`, updatedAt: T0 });
  const of = (...es: Entry[]): Worklog => ({ ...emptyWorklog(), entries: es });
  const base = of(e("b", "2099-01-06"), e("c", "2099-01-07")), r = newReport(base, "month", "2099-01-06", "r", T0), key = r.items.find((x) => x.key.startsWith("w:"))!.key;
  const work = (x: ReturnType<typeof freshReport>) => lines(x).filter((l) => l.item.key.startsWith("w:"));
  const more = of(e("a", "2099-01-05"), ...base.entries), less = of(base.entries[1]!);
  it.each([["앞 날짜 일지를 더함", more], ["첫 일지를 지움", less]] as const)("%s", (_n, wl) => {
    const hid = freshReport(editLine(r, key, r.items.find((x) => x.key === key)!.text, T0, true), wl, T0);
    expect(work(hid).map((l) => l.hidden)).toEqual([true]);
    const fixed = editLine(r, key, "고친 문장", T0);
    for (const x of [freshReport(fixed, wl, T0), copyReport(fixed, { ...wl, reports: [fixed] }, "r2", T0)]) {
      expect(work(x).map((l) => l.text)).toEqual(["고친 문장"]);
      expect(orphanEdits(x)).toEqual([]);
    }
  });
  it("빼지 않은 줄과 하나로 모이면 빼지 않는다", () => {
    const two = of(e("b", "2099-01-06", "가상 다른 일"), e("c", "2099-01-07")), r2 = newReport(two, "month", "2099-01-06", "r", T0), k = r2.items.find((x) => x.refs[0] === "c" && x.key.startsWith("w:"))!.key;
    const x = freshReport(editLine(r2, k, "뺀 줄", T0, true), base, T0);
    expect(work(x).map((l) => l.hidden)).toEqual([false]);
  });
});
