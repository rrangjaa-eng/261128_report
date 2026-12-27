import { afterEach, describe, expect, it } from "vitest";
import { emptyWorklog, type Entry, type Worklog } from "./model";
import { draftItems, newReport, setProjectName } from "./draft";
import { buildHtml, detailHtml } from "./paper";

// 사용자 2026-12-25 「성과라고 단정하지 말고 어떤 업무를 어떻게 했는지 육하원칙에 맞게 보고서에 넣으면 되잖아」. 가상 자료.
const t = "2099-01-01T00:00:00Z";
const E = (x: Partial<Entry> & { id: string; date: string }): Entry => ({ area: "자금·지급", text: "가상 업무", qty: [], caseId: null, createdAt: `${x.date}T01:00:00Z`, updatedAt: t, ...x });
const wl: Worklog = { ...emptyWorklog(), entries: [
  E({ id: "a", date: "2099-01-06", text: "가상 대금 지급", project: "77", qty: [{ item: "이체", amount: 3, unit: "건" }],
    detail: { scope: "가상 협력사 3곳", trigger: "대표 지시", askedOn: "2099-01-05", action: "금액 대조 뒤 이체", role: "직접 처리" } }),
  E({ id: "b", date: "2099-01-07", kind: "이슈", text: "가상 중복 요청 확인",
    detail: { problem: "같은 계산서 두 건", action: "한 건 반려 요청", result: "한 건 취소", resultDate: "2099-01-07", resultBy: "가상 팀", impact: { type: "돈을 지킴", amount: 1000, basis: "R-9" } } }),
  E({ id: "c", date: "2099-01-08", text: "가상 전표 정리" }),
] };
// 날짜별 내역이 든 글: 주간은 문서, 월간·연간은 본인 화면.
const html = (kind: "week" | "month" | "year", w = wl) => { const r = newReport(w, kind, "2099-01-06", "r", t); return kind === "week" ? buildHtml(r, w, "2099-02-20", true) : detailHtml(r, w, "2099-02-20"); };
const cells = (h: string, title: string) => {
  const tr = h.match(/<tr>[\s\S]*?<\/tr>/g)!.find((r) => r.includes('data-l="무엇을"') && r.includes(title))!;
  return Object.fromEntries([...tr.matchAll(/data-l="([^"]+)">([\s\S]*?)<\/td>/g)].map((m) => [m[1], m[2]!.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()]));
};
afterEach(() => setProjectName(null));

describe("업무 보고: 한 업무를 육하원칙으로", () => {
  it.each(["week", "month", "year"] as const)("%s 보고 어디에도 「성과」가 없다", (k) => {
    expect(html(k)).not.toContain("성과");
    expect(html(k, emptyWorklog())).not.toContain("성과");
  });
  it("칸마다 적은 내용이 제자리에 간다", () => {
    setProjectName((id) => (id === "77" ? "가상 행사" : ""));
    const c = cells(html("week"), "가상 대금 지급");
    expect(c).toMatchObject({ 언제: "1. 6.", 누가: "처리", 무엇을: "가상 대금 지급 (이체 3건)" });
    expect(c["어느 건"]).toBe("자금 가상 행사 가상 협력사 3곳");
    expect(c["왜"]).toBe("대표 지시(1. 5.)");
    expect(c["어떻게"]).toBe("금액 대조 뒤 이체");
  });
  it("문제는 왜, 결과·금액은 결과 칸에. 정기든 이슈든 같은 표", () => {
    const c = cells(html("week"), "가상 중복 요청 확인");
    expect(c["왜"]).toBe("같은 계산서 두 건");
    expect(c["결과"]).toContain("한 건 취소");
    expect(c["결과"]).toContain("1,000원");
    expect(html("week")).not.toContain("이슈 및 조치");
  });
  it("적지 않은 칸은 지어내지 않고 —", () => {
    const c = cells(html("week"), "가상 전표 정리");
    expect(c["왜"]).toBe("—");
    expect(c["어떻게"]).toBe("—");
    expect(c["결과"]).toBe("—");
  });
  it("같은 줄기는 한 줄, 보고 기간 뒤에 확인된 결과는 싣지 않는다", () => {
    const w: Worklog = { ...emptyWorklog(), cases: [{ id: "k", title: "가상 계약 확인", area: "기타", createdAt: t, updatedAt: t }], entries: [
      E({ id: "1", date: "2099-01-05", caseId: "k", text: "자료 요청" }),
      E({ id: "2", date: "2099-01-08", caseId: "k", text: "답 받음", detail: { result: "계약 확정", resultDate: "2099-01-20" } })] };
    const xs = draftItems(w, "week", "2099-01-05", "2099-01-11").filter((x) => x.sec === "1");
    expect(xs).toHaveLength(1);
    expect(cells(html("week", w), "가상 계약 확인")).toMatchObject({ 언제: "1. 5. ~ 1. 8." });
    expect(xs[0]!.text).not.toContain("계약 확정");
    // 결과가 확인된 주에는 그 주에 적은 일지가 없어도 결과가 실린다.
    expect(draftItems(w, "week", "2099-01-19", "2099-01-25").find((x) => x.sec === "1")!.text).toContain("계약 확정");
  });
  it("월간은 글이 같은 일을 한 줄로 모으고 날짜와 횟수를 적는다", () => {
    const w: Worklog = { ...emptyWorklog(), entries: ["05", "12", "19"].map((d) => E({ id: d, date: `2099-01-${d}`, text: "가상 자금표 작성" })) };
    const xs = draftItems(w, "month", "2099-01-01", "2099-01-31").filter((x) => x.sec === "2");
    expect(xs).toHaveLength(1);
    expect(cells(html("month", w), "가상 자금표 작성")).toMatchObject({ 언제: "1. 5. ~ 1. 19. 3회" });
  });
  it("연간은 결과를 적었거나 이어서 한 일을 먼저, 그다음 나머지를 싣는다. 고른 것이 있으면 그것부터", () => {
    expect(draftItems(wl, "year", "2099-01-01", "2099-12-31").filter((x) => x.sec === "2").map((x) => x.key)).toEqual(["s:e:b", "s:e:a", "s:e:c"]);
    expect(draftItems(wl, "year", "2099-01-01", "2099-12-31", ["e:c", "e:a"]).filter((x) => x.sec === "2").map((x) => x.key)).toEqual(["s:e:c", "s:e:a", "s:e:b"]);
  });
  it("첫 장 계의 처리 건수는 일지 수", () => {
    expect(html("week")).toMatch(/>계<\/td>[\s\S]*?3건/);
  });
});

describe("업무 줄 분량", () => {
  const T = "2099-01-01T00:00:00Z";
  const mk = (id: string, date: string, x: Partial<Entry> = {}): Entry => ({ id, date, kind: "이슈", area: "자금·지급", text: `${id} 처리`, qty: [], caseId: "c1", createdAt: T, updatedAt: T, ...x });
  const wl: Worklog = { ...emptyWorklog(), cases: [{ id: "c1", title: "가상 사안", kind: "이슈", createdAt: T, updatedAt: T }] as Worklog["cases"], entries: ["05", "06", "07", "08", "09", "12"].map((d, i) => mk(`n${i}`, `2099-01-${d}`)) };
  it("월간은 여러 번 이어진 일을 처음·마지막 두 번만, 나머지는 횟수로", () => {
    const t = draftItems(wl, "month", "2099-01-01", "2099-01-31").find((x) => x.key === "w:c:c1")!.text;
    expect(t).toContain("n0 처리");
    expect(t).toContain("중간: 3회 더 진행");
    expect(t).toContain("n5 처리");
    expect(t).not.toContain("n2 처리");
  });
  it("주간은 한 번도 줄이지 않는다", () => {
    const t = draftItems(wl, "week", "2099-01-05", "2099-01-11").find((x) => x.key === "w:c:c1")!.text;
    for (const n of ["n0", "n1", "n2", "n3", "n4"]) expect(t).toContain(`${n} 처리`);
  });
  it("근거는 번호와 글만, 메일은 붙임 표에", () => {
    const e = mk("m", "2099-01-05", { caseId: null, detail: { evidence: [{ label: "메일(보냄) 긴 제목", url: "", mail: { date: "2099-01-05", dir: "보냄", who: "가상", subject: "긴 제목", gist: "" } }, { label: "가상 파일.pdf", url: "https://x.test/1" }, { label: "", url: "", key: { kind: "전표", id: "V-1" } }] } });
    const t = draftItems({ ...emptyWorklog(), entries: [e] }, "week", "2099-01-05", "2099-01-11")[0]!.text;
    expect(t).toMatch(/근거: 전표 V-1$/);
    expect(t).not.toContain("긴 제목");
  });
});

describe("업무 보고: 왜·어떻게(사용자 2026-12-26 「왜 어떻게의 내용이 다 비어있는데?」)", () => {
  const only = (...entries: Entry[]) => html("week", { ...emptyWorklog(), entries });
  it("시작한 까닭은 왜, 처리 내용은 어떻게", () => {
    expect(cells(only(E({ id: "a", date: "2099-01-06", kind: "정기", text: "가상 자료 회신", detail: { cause: "공단 요청", action: "내역 대조 뒤 회신" } })), "가상 자료 회신")).toMatchObject({ 왜: "공단 요청", 어떻게: "내역 대조 뒤 회신" });
  });
  it("정기로 정해진 업무에 적힌 까닭이 없으면 왜는 「정기 업무」, 어떻게는 비워 둔다", () => {
    expect(cells(only(E({ id: "a", date: "2099-01-06", kind: "정기", text: "가상 대장 정리" })), "가상 대장 정리")).toMatchObject({ 왜: "정기 업무", 어떻게: "—" });
  });
  it("이슈·개선은 까닭이 없으면 비워 둔다", () => {
    for (const kind of ["이슈", "개선"] as const) expect(cells(only(E({ id: "a", date: "2099-01-06", kind, text: "가상 확인" })), "가상 확인")["왜"]).toBe("—");
  });
  it.each([["전표", "회계 프로그램에 전표 입력"], ["관리팀 승인", "지급요청 내용 확인 후 승인"], ["대표 승인", "출금 완료 확인 후 승인 처리"], ["프로젝트 수익 확인", "견적금액·실행가·수익률 확인 후 승인"]])("%s 초안을 넣은 일지는 정해진 처리 방법이 어떻게에", (k, how) => {
    const e = E({ id: "a", date: "2099-01-06", kind: "정기", text: "가상 처리", drafts: [{ id: `d|${k}|2099-01-06`, n: 2, made: "가상 처리" }] });
    expect(cells(only(e), "가상 처리")["어떻게"]).toBe(how);
    expect(cells(only({ ...e, detail: { action: "직접 적은 방법" } }), "가상 처리")["어떻게"]).toBe("직접 적은 방법");
  });
  it("적은 글 안의 줄표·줄바꿈은 새 칸이 되지 않는다", () => {
    const one: Worklog = { ...emptyWorklog(), entries: [E({ id: "a", date: "2099-01-06", text: "가상 정산", detail: { cause: "가상 요청 — 결과: 없음", action: "대조\n문제: 없음 — 회신" } })] };
    const c = cells(html("month", one), "가상 정산");
    expect([c.왜, c.어떻게, c.결과]).toEqual(["가상 요청, 결과: 없음", "대조, 문제: 없음, 회신", "—"]);
  });
});
