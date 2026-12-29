import { describe, expect, it } from "vitest";
import { dropUndone, keepSubmissions } from "../submissions.mjs";

const doc = (at, more = {}) => ({ html: at, at, asOf: "2026-12-01", confirmed: true, ...more });
const A = "2026-12-28T01:00:00Z", B = "2026-12-29T01:00:00Z";

describe("되돌린 제출 확정은 다른 기기와 합쳐도 되살아나지 않는다(문제 분석 7-5)", () => {
  it("이 기기에서 되돌린 판을 클라우드가 아직 갖고 있어도 넣지 않는다", () => {
    const mine = { reportArchive: { week: {}, off: { [B]: true } } };
    const out = keepSubmissions(mine, { reportArchive: { week: { "2026-12-31": doc(B) } }, reportHistory: { weeks: { "2026-12-31": { total: 1 } } } });
    expect(out.reportArchive.week).toEqual({});
    expect(out.reportHistory).toBeUndefined();
  });
  it("다른 기기에서 되돌린 판은 여기서도 빠지고 앞 판이 남는다", () => {
    const mine = { reportArchive: { week: { "2026-12-31": doc(B, { previous: [doc(A)] }) } } };
    const out = keepSubmissions(mine, { reportArchive: { week: { "2026-12-31": doc(A) }, off: { [B]: true } } });
    expect(out.reportArchive).toEqual({ week: { "2026-12-31": doc(A) }, off: { [B]: true } });
  });
  it("되돌린 것이 없으면 받은 것을 그대로 돌려준다", () => {
    const a = { week: { "2026-12-31": doc(A) } };
    expect(dropUndone(a)).toBe(a);
  });
});
