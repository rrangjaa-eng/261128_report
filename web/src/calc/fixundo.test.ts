import { describe, expect, it } from "vitest";
import { emptyFixes, setFix, stampSeen, takeBack, type FixSet } from "./fixes";
import { fixSaid } from "./fixes";

const put = (f = emptyFixes(), sets: FixSet[]) => sets.reduce((g, x) => setFix(g, x.kind, x.key, x.value as never), f);
const A = "2026-12-29T01:00:00.000Z", B = "2026-12-29T01:00:05.000Z";

describe("방금 정한 것 되돌리기(문제 분석 7-4)", () => {
  it("처음 정한 것은 지우고, 고쳐 정한 것은 앞의 답으로 돌린다", () => {
    const was = put(emptyFixes(), [{ kind: "payDates", key: "q1", value: { date: "20261201", at: A } }]);
    const mine: FixSet[] = [{ kind: "payDates", key: "q1", value: { date: "20261205", at: B } }, { kind: "seen", key: "dup:1", value: { at: B, sig: "100" } }];
    expect(takeBack(put(was, mine), was, mine)).toEqual(was);
  });
  it("지운 것(직접 정한 것에서 되돌리기)은 다시 넣는다", () => {
    const was = put(emptyFixes(), [{ kind: "projects", key: "26001", value: { proNum: "77", at: A } }]);
    const mine: FixSet[] = [{ kind: "projects", key: "26001", value: null }];
    expect(takeBack(put(was, mine), was, mine)).toEqual(was);
  });
  it("그 뒤 다른 창이 다시 정한 것은 건드리지 않는다", () => {
    const mine: FixSet[] = [{ kind: "seen", key: "a", value: { at: A } }];
    const later = put(emptyFixes(), [{ kind: "seen", key: "a", value: { at: B } }]);
    expect(takeBack(later, emptyFixes(), mine)).toEqual(later);
    const gone: FixSet[] = [{ kind: "seen", key: "a", value: null }];
    expect(takeBack(later, put(emptyFixes(), mine), gone)).toEqual(later);
  });
  it("저장 뒤 확인함에 금액이 덧붙어도 되돌린다", () => {
    const mine: FixSet[] = [{ kind: "seen", key: "a", value: { at: A } }];
    expect(takeBack(stampSeen(put(emptyFixes(), mine), { a: "500" }), emptyFixes(), mine)).toEqual(emptyFixes());
  });
  it("무엇을 저장했는지 이름으로 적는다", () => {
    expect(fixSaid([{ kind: "seen", key: "a", value: { at: A } }], () => "전표 3번")).toBe("「전표 3번」을 확인함으로 저장했습니다.");
    expect(fixSaid([{ kind: "seen", key: "a", value: { at: A } }, { kind: "seen", key: "b", value: { at: A } }], () => "")).toBe("2건을 확인함으로 저장했습니다.");
    expect(fixSaid([{ kind: "trades", key: "a", value: { code: "1", name: "", at: A } }], () => "")).toBe("거래처 연결을 저장했습니다.");
    expect(fixSaid([{ kind: "trades", key: "a", value: null }], () => "가나")).toBe("「가나」 거래처 연결을 지웠습니다.");
  });
});
