import { describe, expect, it } from "vitest";
import { notesFormHtml, notesFromFields } from "./notesForm";
import { readWatchNotes } from "../calc/watch";

describe("경영 살핌 정부지원금 조건 직접 넣는 칸", () => {
  it("입력 칸 값(달 2026-03·날 2027-02-28)을 저장 꼴(YYYYMM·YYYYMMDD)로, 꼴 검사는 readWatchNotes 한 곳", () => {
    const n = notesFromFields([
      { name: " 청년 일자리 ", start: "2026-03", until: "2027-02-28", terms: "6개월 고용 유지" },
      { name: "", start: "2026-01", until: "", terms: "이름 없는 줄은 버림" },
      { name: "두루누리", start: "", until: "2026-02-30", terms: "" },
    ]);
    expect(n).toEqual({ subsidy: [
      { name: "청년 일자리", start: "202603", until: "20270228", terms: "6개월 고용 유지" },
      { name: "두루누리", start: "", until: "", terms: "" },   // 달력에 없는 날은 빈 칸
    ] });
    expect(readWatchNotes(n)).toEqual(n);
  });

  it("넣은 값이 입력 칸에 그대로 돌아오고(달·날 꼴), 줄마다 지우기, 줄 더하기·저장 단추가 있다", () => {
    const h = notesFormHtml({ subsidy: [{ name: "청년 <일자리>", start: "202603", until: "20270228", terms: "유지" }] });
    expect(h).toContain('value="청년 &lt;일자리&gt;"');
    expect(h).toContain('type="month"');
    expect(h).toContain('value="2026-03"');
    expect(h).toContain('type="date"');
    expect(h).toContain('value="2027-02-28"');
    expect((h.split("<template")[0]!.match(/data-wn-row/g) ?? []).length).toBe(1);
    expect(h).toContain("data-wn-del");
    expect(h).toContain("data-wn-add");
    expect(h).toMatch(/<button[^>]*type="submit"[^>]*>저장/);
  });

  it("넣은 것이 없으면 빈 줄 하나를 펼쳐 두고, 있으면 접어 둔다", () => {
    const empty = notesFormHtml({ subsidy: [] });
    expect(empty).toMatch(/<details class="w-notes" open>/);
    expect((empty.split("<template")[0]!.match(/data-wn-row/g) ?? []).length).toBe(1);
    expect(notesFormHtml({ subsidy: [{ name: "a", start: "", until: "", terms: "" }] })).toMatch(/<details class="w-notes">/);
  });
});
