import { describe, expect, it } from "vitest";
import { emptyWorklog, forReport, type Worklog } from "./model";
import { aggregate } from "./aggregate";
import { candidates, collectEvent, transferEvent } from "./events";
import { newReport } from "./draft";
import { buildHtml } from "./paper";
import { dayFlow } from "./flow";

// 테스트용 가상 자료(사용자 2026-12-01: 일지 내용이 보고에 안 나옴 · 프로그램 작업은 보고에서 뺌)
const t = "2099-01-01T00:00:00Z";
const coll = collectEvent({ at: "2099-01-06T01:00:00Z", sources: 3 });
const tr = transferEvent({ madeAt: "2099-01-06T02:00:00Z", payDate: "20990109", file: "a", items: [{ sig: "x", amount: 1000 }] });
const wl: Worklog = { ...emptyWorklog(), events: [coll, tr],
  entries: [
    { id: "e1", kind: "정기", date: "2099-01-06", area: "자금·출납", text: "출금", qty: [{ item: "출금", amount: 1, unit: "건" }], caseId: null, createdAt: "2099-01-06T03:00:00Z", updatedAt: t,
      detail: { scope: "협력사 대금 3건", action: "금액 대조 후 이체", role: "직접 처리", trigger: "대표 지시", toldOn: "2099-01-06", evidence: [{ label: "지급요청서 12", url: "" }] } },
    { id: "e2", kind: "정기", date: "2099-01-06", area: "회계·마감", text: coll.label, qty: [coll.qty!], caseId: null, fromEvent: coll.id, createdAt: "2099-01-06T04:00:00Z", updatedAt: t,
      detail: { evidence: [{ label: `사이트 기록: ${coll.label}`, url: "" }] } },
  ] };

describe("주간 보고·하루 흐름에 일지 내용", () => {
  it("주간 업무 내역에 처리 내용 칸(적힌 칸만, 입력 그대로)", () => {
    const r = newReport(wl, "week", "2099-01-05", "r1", t);
    const h = buildHtml(r, wl, "2099-01-11", true);
    expect(h).toContain("<th>처리 내용</th>");
    expect(h).not.toContain("이슈 및 조치");   // 정기 업무 조치는 처리 내용에만
    for (const s of ["<b>범위</b> 협력사 대금 3건", "<b>조치</b> 금액 대조 후 이체(역할: 직접 처리)", "<b>계기</b> 대표 지시", "<b>대표 보고</b> 1. 6.", "<b>근거</b> 지급요청서 12"]) expect(h).toContain(s);
  });
  it("하루 흐름 일지 줄 아래 같은 내용", () => {
    const f = dayFlow(wl, null, "2099-01-06");
    expect(f.items.find((x) => x.kind === "일지")!.sub).toContain("범위: 협력사 대금 3건");
  });
});

describe("프로그램 작업은 보고에서 뺌", () => {
  it("자료 수집 기록과 그 기록에서 만든 일지는 보고·처리량·하루 흐름·후보에 없다, 이체 처리는 남는다", () => {
    expect(forReport(wl).entries.map((e) => e.id)).toEqual(["e1"]);
    const p = aggregate(wl, "week", "2099-01-05", "2099-01-11");
    expect(p.entries.map((e) => e.id)).toEqual(["e1"]);
    expect(p.qty.map((q) => q.item)).not.toContain("자료 수집");
    const h = buildHtml(newReport(wl, "week", "2099-01-05", "r2", t), wl, "2099-01-11", true);
    expect(h).not.toContain("자료 수집");
    expect(h).not.toContain("사이트");
    const f = dayFlow(wl, null, "2099-01-06");
    expect(f.items.map((x) => x.text).join()).not.toContain("자료 수집");
    expect(f.items.some((x) => x.kind === "처리" && x.text.startsWith("대량이체"))).toBe(true);
    expect(candidates({ ...wl, entries: [] }, "2099-01-06").map((e) => e.type)).toEqual(["이체 파일"]);
  });
});

describe("업무 실적 및 성과 보고: 부서별 영업외 수익(장부)", () => {
  it("월간 보고에 경영관리 영업외 수익(부서 코드로), 장부가 없으면 절 없음", async () => {
    const { setLedger, nonOpFrom } = await import("./ledger");
    const { line } = await import("../calc/testdata");
    const MG = { deptCode: "0004", deptName: "경영관리" };
    const r = newReport(wl, "month", "2099-01-05", "r9", t);
    setLedger(null);
    expect(buildHtml(r, wl, "2099-01-31", true)).not.toContain("영업외 수익(장부, 부서별)");
    setLedger({ vouchers: [], noInsert: 0, excluded: 0, asOf: null, nonOp: nonOpFrom([{ ...line("20990115", "1", "92200", 0, 3_000_000), ...MG }]) });
    const h = buildHtml(r, wl, "2099-01-31", true).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    setLedger(null);
    expect(h).toContain("영업외 수익(장부, 부서별)");
    expect(h).toMatch(/경영관리 \S+ 3,000,000원/);
  });
});
