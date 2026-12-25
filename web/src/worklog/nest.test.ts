import { describe, expect, it } from "vitest";
import { emptyWorklog, type Entry, type Worklog } from "./model";
import { nestByCase, rootOf } from "./aggregate";
import { draftItems } from "./draft";
import { buildHtml } from "./paper";
import { newReport } from "./draft";
import { dayFlow } from "./flow";

// 테스트용 가상 자료(사용자 2026-12-01: 이어서 한 일지는 원래 건 아래로)
const t = "2099-01-01T00:00:00Z";
const en = (id: string, date: string, text: string, caseId: string | null, hh = "03"): Entry =>
  ({ id, kind: "이슈", date, area: "회계·증빙", text, qty: [], caseId, createdAt: `${date}T${hh}:00:00Z`, updatedAt: t, detail: { action: `${text} 조치` } });
const wl: Worklog = { ...emptyWorklog(),
  cases: [{ id: "c1", title: "가상 거래처 대금 차이", area: "회계·증빙", createdAt: t, updatedAt: t }],
  entries: [
    en("a", "2099-01-02", "가상 대금 차이 발견", "c1"),          // 원래 건(지난주)
    en("x", "2099-01-06", "다른 일", null, "01"),
    en("b", "2099-01-06", "가상 거래처에 확인 요청", "c1", "02"),
    en("c", "2099-01-08", "가상 거래처 답 받아 정리", "c1"),
  ] };

describe("이어서 기록한 일지는 원래 건 아래", () => {
  it("원래 건 = 같은 사안의 가장 먼저 적은 일지", () => {
    const by = (id: string) => wl.entries.find((e) => e.id === id)!;
    expect(rootOf(wl, by("a"))).toBeNull();
    expect(rootOf(wl, by("c"))!.id).toBe("a");
    expect(rootOf(wl, by("x"))).toBeNull();
  });
  it("같은 사안은 처음 나온 자리에 날짜순으로 모은다", () => {
    const desc = [...wl.entries].reverse();   // 기록 화면은 최근 것부터
    expect(nestByCase(desc).map((e) => e.id)).toEqual(["a", "b", "c", "x"]);
  });
  it("주간: 같은 사안은 한 줄, 처리 내용에 이전 → 진행 경과(사용자 2026-12-01)", () => {
    const tx = draftItems(wl, "week", "2099-01-05", "2099-01-11").filter((i) => i.sec === "1").map((i) => i.text);
    expect(tx).toHaveLength(2);
    expect(tx[0]).toContain("다른 일");
    expect(tx[1]).toMatch(/^1\. 6\. ~ 1\. 8\. \[회계·증빙\] 가상 거래처 대금 차이 — 이전: 1\. 2\. 가상 대금 차이 발견 — 1\. 6\. 진행: 가상 거래처에 확인 요청/);
    expect(tx[1]).toContain("1. 8. 진행: 가상 거래처 답 받아 정리");
    const h = buildHtml(newReport(wl, "week", "2099-01-05", "r1", t), wl, "2099-01-11", true);
    expect(h).toContain("<b>이전</b> 1. 2. 가상 대금 차이 발견");
    expect(h).toContain("<b>1. 8. 진행</b> 가상 거래처 답 받아 정리");
  });
  it("원래 건도 기간 안이면 「시작」으로 같은 줄에", () => {
    const tx = draftItems(wl, "week", "2099-01-01", "2099-01-11").filter((i) => i.sec === "1").map((i) => i.text);
    const g = tx.find((s) => s.includes("1. 2. 시작: 가상 대금 차이 발견"))!;
    expect(g).toContain("1. 6. 진행: 가상 거래처에 확인 요청");
    expect(tx.join("\n")).not.toContain("이전:");
  });
  it("하루 흐름: 이어서 한 일지에 원래 건 줄", () => {
    const f = dayFlow(wl, null, "2099-01-06");
    expect(f.items.find((x) => x.text.startsWith("가상 거래처에 확인 요청"))!.sub![0]).toBe("원래 건: 1. 2. 가상 대금 차이 발견");
    expect(f.items.find((x) => x.text.startsWith("다른 일"))!.sub!.join()).not.toContain("원래 건");
  });
});
