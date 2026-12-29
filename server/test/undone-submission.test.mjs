import { describe, expect, it } from "vitest";
import { dropUndone, keepSubmissions, restoredArchive } from "../submissions.mjs";

const doc = (at, more = {}) => ({ html: at, at, asOf: "2026-12-01", confirmed: true, ...more });
const A = "2026-12-28T01:00:00Z", B = "2026-12-29T01:00:00Z", C = "2026-12-29T01:00:05Z", D = "2026-12-29T02:00:00Z", E = "2026-12-29T03:00:00Z";

describe("되돌린 제출 확정은 다른 기기와 합쳐도 되살아나지 않는다(문제 분석 7-5)", () => {
  it("이 기기에서 되돌린 판을 클라우드가 아직 갖고 있어도 넣지 않는다", () => {
    const mine = { reportArchive: { week: {}, off: { [B]: C } } };
    const out = keepSubmissions(mine, { reportArchive: { week: { "2026-12-31": doc(B) } }, reportHistory: { weeks: { "2026-12-31": { total: 1 } } } });
    expect(out.reportArchive.week).toEqual({});
    expect(out.reportHistory).toBeUndefined();
  });
  it("다른 기기에서 되돌린 판은 여기서도 빠지고 앞 판이 남는다", () => {
    const mine = { reportArchive: { week: { "2026-12-31": doc(B, { previous: [doc(A)] }) } } };
    const out = keepSubmissions(mine, { reportArchive: { week: { "2026-12-31": doc(A) }, off: { [B]: C } } });
    expect(out.reportArchive).toEqual({ week: { "2026-12-31": doc(A) }, off: { [B]: C } });
  });
  it("되돌린 뒤 백업에서 되살린 확정본은 클라우드와 합쳐도 남고, 다시 되돌리면 빠진다", () => {
    const back = { reportArchive: restoredArchive({ week: { "2026-12-31": doc(B, { previous: [doc(A)] }) } }, D) }, cloud = { reportArchive: { week: { "2026-12-31": doc(A) }, off: { [B]: C } } };
    for (const out of [keepSubmissions(back, cloud), keepSubmissions(cloud, back)]) {
      expect(out.reportArchive.week["2026-12-31"]).toMatchObject({ at: B });
      expect(out.reportArchive.week["2026-12-31"].previous.map((x) => x.at)).toEqual([A]);
      expect(keepSubmissions(out, { reportArchive: { off: { [B]: E } } }).reportArchive.week["2026-12-31"].at).toBe(A);
    }
  });
  it("되돌린 확정의 비교용 숫자는 다른 기기에서 늦게 돌아와도 뺀다", () => {
    const cloud = { reportArchive: { week: {}, off: { [B]: C } } };
    const other = { reportArchive: { week: { "2026-12-31": doc(B), "2027-01-08": doc(D) } }, reportHistory: { weeks: { "2026-12-31": { total: 1, of: B }, "2027-01-08": { total: 2, of: D }, "2026-12-24": { total: 3 } } } };
    for (const out of [keepSubmissions(cloud, other), keepSubmissions(other, cloud)]) {
      expect(Object.keys(out.reportArchive.week)).toEqual(["2027-01-08"]);
      expect(out.reportHistory.weeks["2026-12-31"]).toBeUndefined();
      expect(out.reportHistory.weeks["2027-01-08"]).toEqual({ total: 2, of: D });
    }
  });
  it("앞 판이 남으면 비교용 숫자도 앞 판의 것이다. 어느 기기가 먼저 합쳐도 같다", () => {
    const undid = { reportArchive: { week: { "2026-12-31": doc(A) }, off: { [B]: C } }, reportHistory: { weeks: { "2026-12-31": { total: 1, of: A } } } };
    const stale = { reportArchive: { week: { "2026-12-31": doc(B, { previous: [doc(A)] }) } }, reportHistory: { weeks: { "2026-12-31": { total: 9, of: B } } } };
    for (const out of [keepSubmissions(undid, stale), keepSubmissions(stale, undid)]) {
      expect(out.reportArchive.week["2026-12-31"].at).toBe(A);
      expect(out.reportHistory.weeks["2026-12-31"]).toEqual({ total: 1, of: A });
    }
  });
  it("문서 없이 숫자만 있던 예전 기간은 그 기간의 확정을 되돌려도 숫자를 남긴다", () => {
    const undid = { reportArchive: { month: {}, off: { [B]: C } }, reportHistory: { months: { "2026-11": { total: 1 } } } };
    const stale = { reportArchive: { month: { "2026-11": doc(B) } }, reportHistory: { months: { "2026-11": { total: 9, of: B } } } };
    for (const out of [keepSubmissions(undid, stale), keepSubmissions(stale, undid)]) {
      expect(out.reportArchive.month).toEqual({});
      expect(out.reportHistory.months["2026-11"]).toEqual({ total: 1 });
    }
  });
  it("백업에서 되살린 확정은 그 숫자도 함께 돌아온다", () => {
    const back = { reportArchive: restoredArchive({ week: { "2026-12-31": doc(B, { previous: [doc(A)] }) } }, D), reportHistory: { weeks: { "2026-12-31": { total: 9, of: B } } } };
    const cloud = { reportArchive: { week: { "2026-12-31": doc(A) }, off: { [B]: C } }, reportHistory: { weeks: { "2026-12-31": { total: 1, of: A } } } };
    for (const out of [keepSubmissions(back, cloud), keepSubmissions(cloud, back)]) expect(out.reportHistory.weeks["2026-12-31"]).toEqual({ total: 9, of: B });
  });
  it("되돌린 것이 없으면 받은 것을 그대로 돌려준다", () => {
    const a = { week: { "2026-12-31": doc(A) } };
    expect(dropUndone(a)).toBe(a);
  });
});
