import { describe, expect, it } from "vitest";
import { emptyWorklog, type Worklog } from "./model";
import { confirm, newReport } from "./draft";
import { buildHtml, reportHtml } from "./paper";

const t = "2099-01-05T01:00:00Z"; // 테스트용 가상 자료
const wl: Worklog = { ...emptyWorklog(), entries: [
  { id: "e1", kind: "이슈", date: "2099-01-05", area: "자금·지급", text: "중복 지급 요청 발견", qty: [], caseId: null, createdAt: t, updatedAt: t,
    detail: { result: "지급 전 취소", resultDate: "2099-01-05", evidence: [{ label: "메일", url: "https://mail.example/secret" }] } },
  { id: "e2", date: "2099-01-06", area: "회계·증빙", text: "전표 검토", qty: [{ item: "전표", amount: 100, unit: "건" }], caseId: null, createdAt: t, updatedAt: t },
] };
describe("업무 보고 문서(테스트 자료)", () => {
  it("처리한 업무가 요지 첫 줄, 초안 표시, 증빙 주소는 안 나감", () => {
    const r = newReport(wl, "week", "2099-01-05", "r1", t);
    const h = reportHtml(r, wl, "2099-01-07");
    expect(h).toContain("초안");
    expect(h).toContain("처리한 업무");
    expect(h.indexOf("처리한 업무")).toBeLessThan(h.indexOf("정기 업무 기한 준수"));
    expect(h.indexOf("정기 업무 기한 준수")).toBeLessThan(h.indexOf("대표님이 정하실 것"));
    expect(h).not.toMatch(/지킨 것|대표께 필요한 것|받아 온 돈|돈을 지킴/);
    expect(h).toContain("전표 100건");
    expect(h).not.toContain("mail.example");
  });
  it("제목: 주간·월간·연간 모두 업무 보고", () => {
    const h = (k: "week" | "month" | "year") => reportHtml(newReport(wl, k, "2099-01-05", "rt" + k, t), wl, "2099-01-07");
    expect(h("week")).toContain("업무 보고(주간)");
    expect(h("month")).toContain("업무 보고(월간)");
    expect(h("year")).toContain("업무 보고(연간)");
  });
  it("확정본은 얼린 문서 그대로", () => {
    const r = newReport(wl, "month", "2099-01-05", "r2", t);
    const c = confirm(r, buildHtml(r, wl, "2099-02-01", false), t);
    const changed = { ...wl, entries: [...wl.entries, { ...wl.entries[1]!, id: "e3" }] };
    expect(reportHtml(c, changed, "2099-02-02")).toBe(c.confirmed!.html);
    expect(c.confirmed!.html).not.toContain("wl-draft");
  });
  it("빈 기간도 보고서가 된다", () => {
    const r = newReport(wl, "week", "2099-03-02", "r3", t);
    expect(reportHtml(r, wl, "2099-03-03")).toContain("이 기간 기록 없음");
  });
  it("양식 B(기본): 업무 내역 뒤에 붙임, A는 붙임 없이 이어서", () => {
    const wl2: Worklog = { ...wl, entries: [...wl.entries, { ...wl.entries[1]!, id: "o", kind: "이슈", text: "아직 진행 중인 일" }] };
    const r = newReport(wl2, "week", "2099-01-05", "r3", t);
    const b = buildHtml(r, wl2, "2099-01-07", true), a = buildHtml(r, wl2, "2099-01-07", true, { layout: "A" });
    expect(b).toContain('<h2 class="wl-attach">붙임</h2>');
    expect(b.indexOf("주간 업무 내역")).toBeLessThan(b.indexOf("wl-attach"));
    expect(a).not.toContain("wl-attach");
  });
  it("자료 늦음·미리 처리 표시(탓하는 말 없음)", () => {
    const w: Worklog = { ...emptyWorklog(), routines: [{ id: "rc", title: "카드 전표 입력", area: "회계·증빙", every: "month", day: 15, source: "기획팀", turnDays: 2, createdAt: t, updatedAt: t }],
      todos: [{ id: "td", title: "카드 전표 입력", due: "2099-01-15", area: "회계·증빙", kind: "정기", fromRoutine: "rc|2099-01-15", gotOn: "2099-01-20", doneOn: "2099-01-21", parts: [{ date: "2099-01-08", entryId: "p1" }], createdAt: t, updatedAt: t }],
      entries: [{ id: "p1", kind: "정기", date: "2099-01-08", area: "회계·증빙", text: "카드 전표 입력 일부 처리", qty: [], caseId: null, createdAt: t, updatedAt: t }] };
    const h = buildHtml(newReport(w, "month", "2099-01-05", "r9", t), w, "2099-02-01", true);
    expect(h).toContain("준수(자료 늦음)");
    expect(h).toContain("자료 받은 날");
    expect(h).toContain("일부 1회(1. 8.), 자료 받기 전 1회");
    expect(h).not.toContain("기한 1일 전 완료");   // 자료 늦은 회차는 늘어난 기한 기준이라 「먼저 완료」로 쓰지 않음
    expect(h).not.toMatch(/기획팀(이|의) (늦|지연)|탓/);
  });
});

// 연도 넘어갈 때 점검 #11: 1월에 쓰는 작년 연간·12월 보고는 「올해」「이번 달」 대신 그 기간 이름.
describe("기간 이름은 오늘이 든 기간만 「올해·이번 달」", () => {
  for (const y of [2027, 2028, 2030]) {
    const at = `${y - 1}-12-10T01:00:00Z`;
    const w: Worklog = { ...emptyWorklog(), entries: [{ id: "x1", date: `${y - 1}-12-10`, area: "회계·증빙", text: "전표 검토", qty: [{ item: "전표", amount: 3, unit: "건" }], caseId: null, createdAt: at, updatedAt: at }] };
    it(`${y}년 1월에 쓰는 ${y - 1}년 연간 보고`, () => {
      const h = reportHtml(newReport(w, "year", `${y - 1}-12-10`, "ry", at), w, `${y}-01-10`);
      expect(h).toContain(`<th class="n">${y - 1}년</th>`);
      expect(h).not.toContain("올해");
    });
    it(`${y}년 1월에 쓰는 ${y - 1}년 12월 보고`, () => {
      const h = reportHtml(newReport(w, "month", `${y - 1}-12-10`, "rm", at), w, `${y}-01-05`);
      expect(h).toContain(`<th class="n">${y - 1}년 12월</th>`);
      expect(h).not.toContain("이번 달");
    });
    it(`${y - 1}년 12월 안에 쓰면 그대로 「올해·이번 달」`, () => {
      expect(reportHtml(newReport(w, "year", `${y - 1}-12-10`, "ry2", at), w, `${y - 1}-12-20`)).toContain('<th class="n">올해</th>');
      expect(reportHtml(newReport(w, "month", `${y - 1}-12-10`, "rm2", at), w, `${y - 1}-12-20`)).toContain('<th class="n">이번 달</th>');
    });
  }
});

it.each(["month", "year"] as const)("처리량과 재작업은 같은 앞 기간과 비교한다 (%s)", (kind) => {
  const entry = (id: string, date: string, amount: number) => ({
    ...wl.entries[1]!, id, date, qty: [{ item: "전표", unit: "건", amount }], redo: { cause: "다른 담당자·부서" as const },
  });
  const data = { ...wl, entries: [
    entry("a", "2098-11-15", 20), entry("b", "2098-12-15", 3), entry("c", "2099-01-15", 9),
  ] };
  const html = buildHtml(newReport(data, kind, "2099-01-01", "r", t), data, "2099-01-31", true);
  const text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  expect(text).toContain(kind === "month" ? "전표 9건 3건" : "전표 9건 23건");
  expect(text).toContain(kind === "month" ? "다른 담당자·부서 1건 1건" : "다른 담당자·부서 1건 2건");
});
