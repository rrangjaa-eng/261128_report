// 「오늘·한 주」 화면 그리기(2026-12-25 승인 설계). 테스트용 가상 자료.
import { describe, expect, it } from "vitest";
import { askHtml, askRows, logList, todoHtml, weekHtml, type RowCtx } from "./dayPart";
import type { Draft } from "./drafts";
import { emptyWorklog, type Entry, type Todo, type Worklog } from "./model";

const T = "2099-01-07", at = (d: string, h = "01") => `${d}T${h}:00:00Z`;
const E = (o: Partial<Entry> & { id: string }): Entry => ({ date: T, area: "자금·지급", text: o.id, qty: [], caseId: null, createdAt: at(T), updatedAt: at(T), ...o });
const D = (o: Partial<Todo> & { id: string }): Todo => ({ title: o.id, createdAt: at(T), updatedAt: at(T), ...o });
const W = (o: Partial<Worklog>): Worklog => ({ ...emptyWorklog(), ...o });
const C = (wl: Worklog, o: Partial<RowCtx> = {}): RowCtx => ({ wl, today: T, openId: null, projects: [], warn: () => "", proof: () => "", ...o });
const draft = (o: Partial<Draft>): Draft => ({ id: "초안|전표|2099-01-07", kind: "전표", date: T, area: "회계·증빙", n: 2, text: "전표 2건 입력", basis: "위하고 분개장", off: false, same: [], ...o } as Draft);

describe("일지 한 줄", () => {
  it("한 일·결과·이름표와 「고치기」 하나만 보인다", () => {
    const wl = W({ entries: [E({ id: "a", text: "거래처 이체 <3건>", detail: { result: "모두 이체됨", role: "직접 처리", trigger: "대표 지시" } })] });
    const h = logList(wl.entries, C(wl), "time");
    expect(h).toContain("거래처 이체 &lt;3건&gt;");
    expect(h).toContain("모두 이체됨");
    expect(h).toContain("처리 · 대표 지시");
    expect(h.match(/<button/g)).toHaveLength(1);
    expect(h).toContain('data-open="a"');
    expect(h).not.toMatch(/완료 처리|성과/);
  });
  it("모르는 이름표는 지어내지 않고 뺀다", () => {
    const wl = W({ entries: [E({ id: "a", text: "그 건" })] });
    expect(logList(wl.entries, C(wl), "time")).not.toMatch(/undefined|null|대표 지시|자체 수행/);
  });
  it("장부와 어긋난 경고는 접은 줄에서도 보인다", () => {
    const wl = W({ entries: [E({ id: "a" })] });
    expect(logList(wl.entries, C(wl, { warn: () => "<b>장부 바뀜</b>" }), "time")).toContain("<b>장부 바뀜</b>");
  });
  it("펼치면 칸 셋과 이름표 고르기, 나머지는 큰 창으로", () => {
    const wl = W({ entries: [E({ id: "a", text: "자금 보고", detail: { role: "검토" } })] });
    const h = logList(wl.entries, C(wl, { openId: "a" }), "time");
    expect(h).toContain('id="wl-line-form"');
    for (const n of ["text", "result", "project"]) expect(h).toContain(`name="${n}"`);
    expect(h).toMatch(/data-lrole="검토" aria-pressed="true"/);
    expect(h).toContain('data-edit="a"');
    expect(h).toContain('data-tfix="a"');
  });
  it("이어진 일지는 원래 건 아래, 원래 건이 목록 밖이면 머리줄로", () => {
    const root = E({ id: "r", text: "원래 일", date: "2099-01-05", caseId: "c1" }), next = E({ id: "n", text: "이은 일", caseId: "c1" });
    const wl = W({ cases: [{ id: "c1", title: "사안", area: "자금·지급", createdAt: at(T), updatedAt: at(T) }], entries: [root, next] });
    const h = logList([next], C(wl), "date");
    expect(h).toContain("wl-root");
    expect(h.indexOf("원래 일")).toBeLessThan(h.indexOf("이은 일"));
  });
});

describe("확인할 줄", () => {
  it("끝낸 할 일과 자동 초안을 한 꼴로, 뺀 초안은 따로", () => {
    const wl = W({ todos: [D({ id: "t1", title: "증빙 요청", doneOn: T, doneAt: at(T, "03"), log: "ask" })] });
    const rows = askRows(wl, [draft({}), draft({ id: "초안|전표|2099-01-06", off: true })], []);
    expect(rows.map((r) => [r.id, r.off])).toEqual([["todo:t1", false], ["초안|전표|2099-01-07", false], ["초안|전표|2099-01-06", true]]);
    const h = askHtml(rows, null);
    expect(h.match(/data-ask="ok"/g)).toHaveLength(2);
    expect(h).toContain("뺀 줄 1건");
    expect(h).toContain('data-evback="초안|전표|2099-01-06"');
  });
  it("없으면 아무것도 안 그린다", () => expect(askHtml([], null)).toBe(""));
});

describe("오늘 할 일", () => {
  it("줄마다 「끝남」 하나로 끝나고, 오늘 끝낸 것은 되돌릴 수 있다", () => {
    const wl = W({ todos: [D({ id: "a", title: "회신 확인", due: "2099-01-05" }), D({ id: "b", title: "끝낸 일", doneOn: T, doneAt: at(T, "02") })] });
    const h = todoHtml(wl, T);
    expect(h).toContain('id="wl-todo-add"');
    expect(h).toMatch(/is-over[\s\S]*data-done="a"[^>]*>끝남/);
    expect(h).toContain('data-undo="b"');
  });
});

describe("한 주", () => {
  const wl = W({ entries: [E({ id: "월", date: "2099-01-05" }), ...Array.from({ length: 10 }, (_, i) => E({ id: `수${i}`, createdAt: at(T, String(i + 10)) }))] });
  it("월~금 다섯 칸, 주말은 기록이 있을 때만", () => {
    expect(weekHtml(C(wl), "2099-01-05", []).match(/class="wl-day[ "]/g)).toHaveLength(5);
    const sat = W({ entries: [E({ id: "토", date: "2099-01-10" })] });
    expect(weekHtml(C(sat), "2099-01-05", []).match(/class="wl-day[ "]/g)).toHaveLength(6);
  });
  it("많은 날은 여덟 줄까지 보이고 나머지는 그날 목록으로", () => {
    const h = weekHtml(C(wl), "2099-01-05", []);
    expect(h).toContain("외 2건");
    expect(h).toContain('data-goday="2099-01-07"');
  });
  it("넣지 않은 확인할 줄 수를 그날 칸에 보인다", () => {
    expect(weekHtml(C(wl), "2099-01-05", askRows(wl, [draft({})], []))).toContain("확인할 줄 1");
  });
});
