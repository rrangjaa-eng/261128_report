import { describe, expect, it } from "vitest";
import { dayTimes, hoursText, setMinutes, timeTable } from "./worktime";
import { emptyWorklog, type Entry, type Worklog } from "./model";
import type { Ledger } from "./ledger";

const D = "2099-01-05";
/** 서울 시각으로 적은 일지. */
const en = (id: string, hm: string, text: string, x: Partial<Entry> = {}): Entry => {
  const at = new Date(`${x.date ?? D}T${hm}:00+09:00`).toISOString();
  return { id, date: D, area: "기타", text, qty: [], caseId: null, createdAt: at, updatedAt: at, ...x };
};
const wlOf = (...entries: Entry[]): Worklog => ({ ...emptyWorklog(), entries });
const lgOf = (...time: string[]) => ({ vouchers: time.map((t, i) => ({ key: `20990105-0000${i}`, inserted: D, time: t })) }) as unknown as Ledger;
const row = (wl: Worklog, lg: Ledger | null, type: string) => timeTable(wl, lg, D, D).rows.find((r) => r.type === type);

describe("업무 시간 = 하루 흐름에 찍힌 시각(사용자 2026-12-25)", () => {
  it("앞 기록부터 이번 기록까지가 이번 업무의 시간", () => {
    const wl = wlOf(en("a", "10:00", "급여대장 작성"), en("b", "10:24", "채용공고 검토"), en("c", "10:30", "급여대장 전달"));
    expect(row(wl, null, "채용")).toMatchObject({ count: 1, min: 24 });
    expect(row(wl, null, "급여·4대보험·퇴직연금")).toMatchObject({ count: 2, min: 6 });
  });
  it("전표는 한 건씩 입력 시각으로, 일지와 섞여 있으면 시각 순서대로", () => {
    const r = timeTable(wlOf(en("a", "10:10", "채용공고 검토")), lgOf("10:00", "10:05", "10:18"), D, D);
    expect(r.rows.find((x) => x.type === "전표 입력·장부 정리")).toMatchObject({ vouchers: 3, count: 0, min: 13 });
    expect(r.rows.find((x) => x.type === "채용")!.min).toBe(5);
  });
  it("1시간 넘게 비면 어느 업무에도 넣지 않고 「기록 없는 시간」", () => {
    const r = timeTable(wlOf(en("a", "10:00", "급여대장 작성"), en("b", "11:00", "채용공고 검토"), en("c", "14:00", "면접 일정")), null, D, D);
    expect(r.rows.find((x) => x.type === "채용")!.min).toBe(60);
    expect(r.blank).toBe(120);
  });
  it("점심시간 12:30~13:30에 기록이 있으면 일한 시간으로 세고, 없을 때만 1시간을 뺀다(사용자 2026-12-25)", () => {
    const min = (a: string, b: string) => { const r = timeTable(wlOf(en("a", a, "급여대장 작성"), en("b", b, "채용공고 검토")), null, D, D); return [r.min, r.blank]; };
    expect(min("12:10", "13:50")).toEqual([40, 0]);
    expect(min("12:40", "13:10")).toEqual([30, 0]);
    expect(min("12:20", "12:45")).toEqual([25, 0]);
    expect(min("13:00", "13:50")).toEqual([50, 0]);
    expect(min("11:00", "14:00")).toEqual([0, 120]);
  });
  it("찍힌 시각이 일한 시각이 아닌 일지는 시간을 세지 않고 건수만: 다른 날 적음 · 파일로 넣음 · 초안 그대로 넣음", () => {
    const wl = wlOf(en("a", "10:00", "급여대장 작성"), en("imp26-1", "10:10", "채용공고 검토"), en("z", "10:20", "면접 일정", { drafts: [{ id: "초안|관리팀 승인|2099-01-05", n: 2, made: "x" }] }),
      { ...en("y", "10:25", "명함 신청"), date: "2099-01-04" }, en("b", "10:30", "급여대장 전달"));
    const r = timeTable(wl, null, "2099-01-04", D);
    expect(r.rows.find((x) => x.type === "급여·4대보험·퇴직연금")!.min).toBe(30);
    expect(r.rows.find((x) => x.type === "채용")).toMatchObject({ count: 1, min: 0, unknown: 1 });
    expect(r.unknown).toBe(4);   // 그날 첫 기록(a)도 앞 기록이 없어 모름
  });
  it("그날 첫 기록은 앞 기록이 없어 시간을 모른다", () => { expect(timeTable(wlOf(en("a", "10:00", "급여대장 작성")), null, D, D).rows[0]).toMatchObject({ min: 0, unknown: 1 }); });
  it("직접 고친 시간이 이긴다(시각이 없는 일지도), 비우면 자동으로", () => {
    const wl0 = wlOf(en("a", "10:00", "급여대장 작성"), en("b", "10:01", "채용공고 검토"));
    const wl = setMinutes(wl0, "b", 90, "2099-01-06T00:00:00Z");
    expect(row(wl, null, "채용")).toMatchObject({ min: 90, fixed: 1 });
    expect(wl.entries[1]!.updatedAt).toBe("2099-01-06T00:00:00Z");
    expect(row(setMinutes(wl, "b", null, "2099-01-07T00:00:00Z"), null, "채용")).toMatchObject({ min: 1, fixed: 0 });
    expect(setMinutes(wl0, "b", null, "2099-01-07T00:00:00Z")).toBe(wl0);
  });
  it("앞 기간과 견줄 수 있게 합계가 맞는다: 종류별 합 = 전체, 전체 + 빈 시간 = 첫 기록~마지막 기록(점심 뺌)", () => {
    const r = timeTable(wlOf(en("a", "09:30", "급여대장 작성"), en("b", "10:00", "채용공고 검토"), en("c", "14:00", "면접 일정")), lgOf("14:20"), D, D);
    expect(r.rows.reduce((n, x) => n + x.min, 0)).toBe(r.min);
    expect(r.min + r.blank).toBe(230);
  });
  it("일지마다 센 시간을 돌려준다", () => { expect(dayTimes(wlOf(en("a", "10:00", "가"), en("b", "10:24", "나")), null, D).byEntry.get("b")).toBe(24); });
  it("글자: 분은 분으로, 한 시간부터 시간·분", () => { expect([0, 45, 60, 303].map(hoursText)).toEqual(["0분", "45분", "1시간", "5시간 3분"]); });
});
