import { describe, expect, it } from "vitest";
import { minutesOf, timeHtml } from "./timePart";
import { emptyWorklog, type Entry, type Worklog } from "./model";

const en = (id: string, date: string, hm: string, text: string): Entry => { const at = new Date(`${date}T${hm}:00+09:00`).toISOString(); return { id, date, area: "기타", text, qty: [], caseId: null, createdAt: at, updatedAt: at }; };
const wl: Worklog = { ...emptyWorklog(), entries: [en("p1", "2099-01-06", "10:00", "급여대장 작성"), en("p2", "2099-01-06", "10:50", "채용공고 검토"),
  en("a", "2099-01-13", "10:00", "급여대장 작성"), en("b", "2099-01-13", "10:30", "채용공고 <검토>")] };
const txt = (h: string) => h.replace(/<option[^>]*>[^<]*<\/option>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("업무 시간 화면(사용자 2026-12-25 「주간, 월간에서 업무 시간에 대해 확인」)", () => {
  const h = timeHtml(wl, null, "week", "2099-01-12", "2099-01-18", null);
  it("종류별 건수·시간을 지난주와 나란히", () => { expect(txt(h)).toMatch(/채용 1건 30분 50분/); expect(h).toContain("지난주"); expect(timeHtml(wl, null, "month", "2099-01-01", "2099-01-31", null)).toContain("지난달"); });
  it("고른 종류(없으면 맨 위)의 일지를 옆에, 줄마다 고치기", () => { expect(h).toContain("채용공고 &lt;검토&gt;"); expect(h).toContain('data-tfix="b"'); expect(h).not.toContain('data-tfix="a"');
    expect(timeHtml(wl, null, "week", "2099-01-12", "2099-01-18", "급여·4대보험·퇴직연금")).toContain('data-tfix="a"'); });
  it("시각으로 모르는 것은 0분이 아니라 모름으로", () => { expect(txt(timeHtml(wl, null, "week", "2099-01-12", "2099-01-18", "급여·4대보험·퇴직연금"))).toMatch(/급여·4대보험·퇴직연금 1건 —/); });
  it("오래 걸린 할 일도 그 종류의 시간으로 보이고, 따로 떼어 둔 시간 줄은 없다(사용자 2026-12-25)", () => {
    const far: Worklog = { ...wl, entries: [...wl.entries, en("c", "2099-01-13", "15:00", "명함 신청")], todos: [{ id: "t", title: "명함", entryId: "c", doneOn: "2099-01-13", createdAt: "2099-01-12T00:00:00Z", updatedAt: "2099-01-12T00:00:00Z" }] };
    const x = txt(timeHtml(far, null, "week", "2099-01-12", "2099-01-18", null));
    expect(x).toMatch(/입퇴사 서류·증명서 1건 4시간 30분/); expect(x).toMatch(/합계 3건 5시간/); expect(x).not.toMatch(/나누지 않은|1시간 넘게/); });
  it("인쇄에는 안 나온다", () => { expect(h).toMatch(/^<section class="[^"]*no-print/); });
  it("기록 없으면 없다고", () => { expect(timeHtml(emptyWorklog(), null, "week", "2099-01-12", "2099-01-18", null)).toContain("이 기간 기록이 없습니다"); });
  it("고친 시간 읽기: 시간·분, 둘 다 비우면 자동", () => { expect(minutesOf("1", "30")).toBe(90); expect(minutesOf("", "20")).toBe(20); expect(minutesOf("", "")).toBeNull(); expect(minutesOf("0", "")).toBe(0); expect(minutesOf("30", "")).toBe(24 * 60); });
});
