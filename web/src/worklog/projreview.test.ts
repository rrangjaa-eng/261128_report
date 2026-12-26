// 프로젝트 수익 확인(사용자 2026-12-26): 인트라넷 프로젝트 목록의 관리팀 승인 = 본인이 그 프로젝트의 인트라넷 수익을 확인한 일. 테스트용 가상 자료.
import { describe, expect, it } from "vitest";
import { addDraft, attachDraft, draftsOf } from "./drafts";
import { emptyWorklog, type Entry, type Worklog } from "./model";
import { keepKnownDays, projReviewsFrom, recordProjReviews, seenProjects } from "./projreview";
import { rolePage } from "./rolepage";
import { mergeWorklog } from "./store";
import { DUTY_OF } from "./duty";
import { guessType } from "./worktype";

const D = "2027-01-05", T = "2027-01-06", NOW = "2027-01-06T01:00:00.000Z";
const row = (pro: string, mgmt: string) => ({ 번호: `1${pro}`, pro_num: pro, 행사명: `가상행사${pro}`, 팀: "가상팀", 견적금액: "1,000", 실행가: "800", 수익률: "20.00%", 관리팀: mgmt });
const from = (...r: ReturnType<typeof row>[]) => projReviewsFrom(r as never);
const before = from(row("1", "승인완료"), row("2", "미승인"), row("3", "미승인"));
const after = from(row("1", "승인완료"), row("2", "승인완료"), row("3", "승인완료"), row("4", "미승인"));
const projReviewDates = (...a: Parameters<typeof seenProjects>) => seenProjects(...a).map(([, d]) => d).sort();
const start = recordProjReviews(emptyWorklog(), before, "2027-01-04"), wl = recordProjReviews(start, after, D);

describe("승인을 처음 확인한 날", () => {
  it("미승인으로 본 적이 있는 프로젝트만 날을 안다. 처음 볼 때 이미 승인이면 날 모름", () => {
    expect(start.projSeen).toEqual({ "1": "모름", "2": "미승인", "3": "미승인" });
    expect(wl.projSeen).toEqual({ "1": "모름", "2": D, "3": D, "4": "미승인" });
    expect(recordProjReviews(wl, after, T)).toBe(wl);
    expect(projReviewDates(after, wl.projSeen)).toEqual([D, D]);
  });
  it("지금 승인이 풀렸거나 목록에서 없어진 프로젝트는 세지 않는다", () => {
    expect(projReviewDates(from(row("2", "미승인"), row("3", "승인완료")), wl.projSeen)).toEqual([D]);
  });
  it("합칠 때 먼저 확인한 날이 이기고, 아는 날이 「모름」·「미승인」을 이긴다", () => {
    const a = { ...emptyWorklog(), projSeen: { "1": "모름", "2": "미승인", "3": T, "4": "모름" } }, b = { ...emptyWorklog(), projSeen: { "1": D, "2": T, "3": D, "4": "미승인" } };
    const want = { "1": D, "2": T, "3": D, "4": "모름" };
    expect(mergeWorklog(a, b).projSeen).toEqual(want);
    expect(mergeWorklog(b, a).projSeen).toEqual(want);
  });
  it("프로젝트마다 그 해 목록을 받은 날(서울)로 남긴다. 다른 해 목록을 오늘 받았어도 옮겨 적지 않는다", () => {
    const y = (pro: string, year: string) => ({ ...row(pro, "승인완료"), 목록연도: year });
    const p = projReviewsFrom([y("2", "2026"), y("3", "2027")] as never, { "2026": "2027-01-04T16:00:00.000Z", "2027": "2027-01-06T01:00:00.000Z" });
    expect(recordProjReviews(start, p).projSeen).toEqual({ "1": "모름", "2": D, "3": T });
  });
  it("지난 백업에서 찾은 날을 채운다. 이미 아는 이른 날은 그대로, 바뀔 것이 없으면 같은 객체", () => {
    const k = keepKnownDays(wl, { "1": "2027-01-03", "2": T });
    expect(k.projSeen).toEqual({ ...wl.projSeen, "1": "2027-01-03" });
    expect(keepKnownDays(k, { "1": "2027-01-03" })).toBe(k);
    expect(keepKnownDays(emptyWorklog(), {}).projSeen).toBeUndefined();
  });
});

describe("업무일지 초안", () => {
  const drafts = (w: Worklog) => draftsOf(w, null, null, T, after);
  it("확인한 날마다 한 줄, 근거는 프로젝트별 견적·실행가·수익률", () => {
    const [d, ...rest] = drafts(wl);
    expect(rest).toEqual([]);
    expect([d!.date, d!.n, d!.text]).toEqual([D, 2, "프로젝트별 인트라넷 수익 확인 2건"]);
    expect(d!.projs![0]).toEqual({ no: "12", name: "가상행사2", team: "가상팀", quote: "1,000", cost: "800", rate: "20.00%" });
  });
  it("넣으면 다시 올라오지 않고, 업무 종류는 「프로젝트 수익 확인」(회계·세무)", () => {
    const w = addDraft(wl, drafts(wl)[0]!, NOW);
    expect(drafts(w)).toEqual([]);
    expect(guessType(w.entries[0]!, w).type).toBe("프로젝트 수익 확인");
    expect(DUTY_OF["프로젝트 수익 확인"]).toBe("회계·세무");
  });
  it("같은 날 뒤에 확인된 프로젝트는 번호가 앞서도 그것만 근거로 올린다", () => {
    const late = recordProjReviews(recordProjReviews(emptyWorklog(), from(row("1", "미승인"), row("3", "미승인")), "2027-01-04"), from(row("1", "미승인"), row("3", "승인완료")), D);
    const w = addDraft(late, draftsOf(late, null, null, T, from(row("3", "승인완료")))[0]!, NOW), now = from(row("1", "승인완료"), row("3", "승인완료"));
    const [d] = draftsOf(recordProjReviews(w, now, D), null, null, T, now);
    expect([d!.n, d!.projs!.map((x) => x.name)]).toEqual([1, ["가상행사1"]]);
  });
  it("업무 보고: 넣기 전후로 처리 건수가 같고(확인한 프로젝트 수), 업무는 한 건", () => {
    const page = (w: Worklog) => rolePage(w, "2027-01-04", "2027-01-08", { today: "2027-01-09", extra: { "프로젝트 수익 확인": { [D]: ["2", "3"] } } });
    for (const w of [wl, addDraft(wl, drafts(wl)[0]!, NOW)]) {
      const p = page(w), a = p.duties.find((x) => x.duty === "회계·세무")!;
      expect([a.acts, a.done]).toEqual([2, 1]);
      expect(p.done.map((x) => x.how).join()).toContain("프로젝트 2건 인트라넷 수익 확인");
    }
  });
  it("같은 날 직접 쓴 수익 확인 일지에 근거로 붙일 수 있고 두 번 세지 않는다", () => {
    const e: Entry = { id: "e1", kind: "정기", date: D, area: "회계·증빙", text: "프로젝트 수익률 검토", qty: [], caseId: null, createdAt: NOW, updatedAt: NOW };
    const w = { ...wl, entries: [e] }, d = drafts(w)[0]!;
    expect(d.same.map((x) => x.id)).toEqual(["e1"]);
    const p = rolePage(attachDraft(w, d, "e1", NOW), "2027-01-04", "2027-01-08", { today: "2027-01-09", extra: { "프로젝트 수익 확인": { [D]: 2 } } });
    expect(p.duties.find((x) => x.duty === "회계·세무")!.acts).toBe(2);
  });
  it("같은 날 따로 넣은 두 일지 중 하나를 보고서에서 빼고 다른 프로젝트의 승인이 풀리면, 뺀 프로젝트가 되살아나지 않는다", () => {
    const e = (id: string, key: string): Entry => ({ id, kind: "정기", date: D, area: "회계·증빙", text: "프로젝트별 인트라넷 수익 확인 1건", qty: [], caseId: null, createdAt: NOW, updatedAt: NOW, drafts: [{ id: `초안|프로젝트 수익 확인|${D}`, n: 1, keys: [key] }] });
    const told = (left: string[]) => rolePage({ ...emptyWorklog(), entries: [e("a", "2"), e("b", "3")] }, "2027-01-04", "2027-01-08", { today: "2027-01-09", said: new Map([["a", null]]), extra: { "프로젝트 수익 확인": { [D]: left } } }).done.some((x) => x.how.includes("프로젝트 1건 인트라넷 수익 확인"));
    expect([told(["2", "3"]), told(["3"]), told(["2"])]).toEqual([true, true, false]);
  });
});
