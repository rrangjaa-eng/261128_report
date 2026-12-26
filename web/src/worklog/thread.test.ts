import { describe, expect, it } from "vitest";
import { emptyWorklog, type Entry, type Worklog } from "./model";
import { completeTodoWith, syncNextTodos } from "./todos";
import { nestByThread, rootOfThread, threadKeys } from "./thread";
import { draftItems, newReport } from "./draft";
import { buildHtml } from "./paper";
import { dayFlow } from "./flow";
import { fixEvidence, joinCase, moveResult, tidyList } from "./tidy";

// 테스트용 가상 자료(사용자 2026-12-01: 할 일 등록·완료가 떨어져 보이고, 완료가 결과와 안 이어짐)
const t = "2099-01-01T00:00:00Z";
const en = (id: string, date: string, text: string, at: string, d?: Entry["detail"], caseId: string | null = null): Entry =>
  ({ id, kind: "정기", date, area: "세무·신고", text, qty: [], caseId, createdAt: at, updatedAt: at, ...(d ? { detail: d } : {}) });
// 사안 없이 「다음 할 일」로만 이어진 일: 요청 → (할 일) → 받음
const w0: Worklog = { ...emptyWorklog(), entries: [
  en("a", "2099-01-05", "가상 서류 회신 요청", "2099-01-05T01:00:00Z", { next: { what: "가상 서류 받기", who: "", due: "2099-01-08" } }),
  en("x", "2099-01-06", "다른 일", "2099-01-06T01:00:00Z"),
] };
const w1 = syncNextTodos(w0, "2099-01-05T01:00:00Z", () => "t1");
const w2: Worklog = completeTodoWith({ ...w1, entries: [...w1.entries, en("b", "2099-01-07", "가상 서류 받아 확인", "2099-01-07T02:00:00Z", { result: "서류 이상 없음", resultDate: "2099-01-07", resultBy: "본인" })] },
  "t1", "b", { date: "2099-01-07", now: "2099-01-07T02:00:00Z" });

describe("한 가지 일 = 한 줄기", () => {
  it("다음 할 일로 생긴 할 일을 끝낸 일지는 사안 없이도 같은 줄기", () => {
    const k = threadKeys(w2);
    expect(k.get("b")).toBe(k.get("a"));
    expect(k.get("x")).not.toBe(k.get("a"));
    expect(rootOfThread(w2, w2.entries.find((e) => e.id === "b")!)!.id).toBe("a");
    expect(nestByThread(w2, [...w2.entries].reverse()).map((e) => e.id)).toEqual(["a", "b", "x"]);
  });
  it("주간 보고: 등록 → 완료: 결과(확인자)가 한 줄", () => {
    const tx = draftItems(w2, "week", "2099-01-05", "2099-01-11").filter((i) => i.sec === "1").map((i) => i.text);
    expect(tx).toHaveLength(2);
    const g = tx.find((s) => s.includes("가상 서류 회신 요청"))!;
    expect(g).toMatch(/^1\. 5\. ~ 1\. 7\. \[세무·신고\] 가상 서류 회신 요청 — 역할: 조율, 확인 — 사유: 정기 업무 — 1\. 5\. 시작 — /);
    expect(g).toContain("1. 7. 완료: 가상 서류 받아 확인 — 결과: 서류 이상 없음 (1. 7. 본인 확인)");
    expect(g).not.toContain("남은 일");
  });
  it("안 끝났으면 남은 일로", () => {
    const g = draftItems(w1, "week", "2099-01-05", "2099-01-11").find((i) => i.text.includes("가상 서류 회신 요청"))!.text;
    expect(g).toContain("남은 일: 가상 서류 받기(1. 8.까지)");
  });
  it("하루 흐름: 할 일 완료는 그 일지 줄 하나(따로 완료 줄 없음)", () => {
    const f = dayFlow(w2, null, "2099-01-07");
    expect(f.items.map((x) => [x.kind, x.text])).toEqual([["할 일 완료", "가상 서류 받아 확인"]]);
    expect(f.items[0]!.sub).toContain("끝낸 할 일: 가상 서류 받기 (1. 5. 등록)");
  });
});

describe("메일 근거는 대표가 읽게 붙임 표로", () => {
  it("날짜·상대·제목·요지만 싣고 메일 주소는 싣지 않는다", () => {
    const w: Worklog = { ...emptyWorklog(), entries: [en("m", "2099-01-06", "가상 서류 요청", "2099-01-06T01:00:00Z", { evidence: [{ label: "메일", url: "https://mail.example/abc", mail: { date: "2099-01-06", dir: "보냄", who: "가상팀 담당", subject: "서류 요청", gist: "1/8까지 회신 요청" } }] })] };
    const h = buildHtml(newReport(w, "week", "2099-01-06", "r", t), w, "2099-01-11", true);
    expect(h).toContain("근거 메일");
    expect(h).toContain("1/8까지 회신 요청");
    expect(h).not.toContain("mail.example");
  });
});

describe("한 번 정리", () => {
  it("근거 칸 바꿔 넣은 것", () => {
    expect(fixEvidence({ label: "https://a.example/x", url: "" })).toEqual({ label: "링크", url: "https://a.example/x" });
    expect(fixEvidence({ label: "링크", url: "유선상 지시" })).toEqual({ label: "유선상 지시", url: "" });
    expect(fixEvidence({ label: "링크", url: "a.example/x?y=1" })).toEqual({ label: "링크", url: "https://a.example/x?y=1" });
    expect(fixEvidence({ label: "링크", url: "https://a.example" })).toBeNull();
  });
  it("지운 일지에만 있는 결과를 찾아 옮긴다", () => {
    const w: Worklog = { ...emptyWorklog(), cases: [{ id: "c", title: "가상 사안", area: "자금·지급", createdAt: t, updatedAt: t }],
      entries: [{ ...en("d", "2099-01-06", "가상 요청", t, { result: "재상신 완료" }, "c"), deleted: true }, en("k", "2099-01-06", "가상 확인", t, undefined, "c")] };
    const x = tidyList(w).find((i) => i.kind === "잃은 결과")!;
    expect(x.entries.map((e) => e.id)).toEqual(["k"]);
    expect(moveResult(w, "d", "k", t).entries.find((e) => e.id === "k")!.detail!.result).toBe("재상신 완료");
  });
  it("같은 날 같은 글 두 번 · 따로 떨어진 일(사안은 본인이 고름)", () => {
    const w: Worklog = { ...emptyWorklog(), cases: [{ id: "c", title: "가상 사안", area: "세무·신고", createdAt: t, updatedAt: t }],
      entries: [en("p", "2099-01-06", "가상 구매 요청", t), en("q", "2099-01-06", "가상 구매요청", t), en("s", "2099-01-06", "가상 계산", t)],
      todos: [{ id: "tt", title: "가상 계산", doneOn: "2099-01-06", entryId: "s", createdAt: t, updatedAt: t }] };
    const xs = tidyList(w);
    expect(xs.find((i) => i.kind === "같은 날 같은 일")!.entries.map((e) => e.id)).toEqual(["p", "q"]);
    expect(xs.find((i) => i.kind === "따로 떨어진 일")!.todoId).toBe("tt");
    const j = joinCase(w, "tt", "c", t);
    expect(j.entries.find((e) => e.id === "s")!.caseId).toBe("c");
    expect(tidyList({ ...w, dismissed: xs.map((i) => `tidy:${i.id}`) })).toEqual([]);
  });
});
