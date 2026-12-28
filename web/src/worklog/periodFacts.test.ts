// 월간·연간 업무 보고에서 사이트가 세는 것: 기록 건수(정기·이슈·개선), 달·주차별, 분야별, 되풀이한 일, 계기, 영업외 수익(장부 적요별).
import { describe, expect, it } from "vitest";
import { monthsText, nonOpByRemark, periodFacts, remarkHead } from "./periodFacts";
import { emptyWorklog, type Entry, type Worklog } from "./model";
import type { NonOpLine } from "./ledger";

const e = (id: string, date: string, text: string, x: Partial<Entry> = {}): Entry => ({ id, date, area: "회계·증빙", text, createdAt: `${date}T01:00:00Z`, updatedAt: `${date}T01:00:00Z`, ...x } as Entry);
const wl = (...entries: Entry[]): Worklog => ({ ...emptyWorklog(), entries });

describe("기록 건수", () => {
  const w = wl(e("a", "2031-01-05", "매출 세금계산서 발행"), e("b", "2031-01-20", "매출 세금계산서 발행", { kind: "이슈" }), e("c", "2031-03-02", "지급 절차 정리", { kind: "개선", area: "자금·지급" }),
    e("x", "2030-12-31", "작년 일"), e("d", "2031-03-03", "지운 일", { deleted: true } as Partial<Entry>));
  it("기간 안의 지우지 않은 일지만 정기·이슈·개선으로 나눠 센다", () => {
    expect(periodFacts(w, "year", "2031-01-01", "2031-12-31").total).toEqual({ n: 3, 정기: 1, 이슈: 1, 개선: 1 });
  });
  it("연간은 열두 달, 월간은 주차로 나누고 칸을 더하면 전체와 같다", () => {
    const y = periodFacts(w, "year", "2031-01-01", "2031-12-31"), m = periodFacts(w, "month", "2031-01-01", "2031-01-31");
    expect(y.slots.map((s) => s.c.n)).toEqual([2, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(m.slots.reduce((n, s) => n + s.c.n, 0)).toBe(2);
    expect(m.slots[0]!.name).toBe("1주차");
  });
  it("분야는 건수 많은 순서이고, 보고에서 뺀 일지는 세지 않는다", () => {
    const f = periodFacts(w, "year", "2031-01-01", "2031-12-31");
    expect(f.areas.map((a) => [a.area, a.c.n])).toEqual([["회계·증빙", 2], ["자금·지급", 1]]);
    expect(periodFacts(w, "year", "2031-01-01", "2031-12-31", new Set(["c"])).areas).toHaveLength(1);
  });
  it("되풀이한 일은 두 번 넘게 한 업무 종류와 한 달 수를 센다", () => {
    expect(periodFacts(w, "year", "2031-01-01", "2031-12-31").repeats[0]).toEqual({ type: "매출 세금계산서 발행", n: 2, months: 1 });
  });
  it("계기는 적혀 있거나 글에서 알 수 있는 것만 센다", () => {
    const f = periodFacts(wl(e("a", "2031-01-05", "정리", { detail: { trigger: "대표 지시" } } as Partial<Entry>), e("b", "2031-01-06", "정리")), "year", "2031-01-01", "2031-12-31");
    expect(f.triggers).toEqual([{ name: "대표 지시", n: 1 }]);
    expect(f.triggered).toBe(1);
  });
});

describe("이어진 달 이름", () => {
  it("붙은 달은 묶고 떨어진 달은 가운뎃점으로", () => {
    expect(monthsText(["2031-01-02", "2031-03-01", "2031-04-01", "2031-12-01"])).toBe("1·3~4·12월");
    expect(monthsText(["2031-05-02"])).toBe("5월");
  });
});

describe("영업외 수익을 장부 적요로 묶기", () => {
  it("사람 이름·차수·날짜는 떼고 항목 이름만 남긴다", () => {
    expect(remarkHead("청년지원금_홍길동_3월", "x")).toBe("청년지원금");
    expect(remarkHead("도약장려금1차_홍길동", "x")).toBe("도약장려금");
    expect(remarkHead("2512 고용보험", "x")).toBe("고용보험");
    expect(remarkHead("예금이자 251220-260320", "x")).toBe("예금이자");
    for (const s of ["2026년 3월분 고용보험", "2026년 고용보험", "2026-03 고용보험", "2026.03. 고용보험", "2026-03-05 고용보험", "3월 고용보험", "3월분 고용보험", "고용보험 2026년 3월", "고용보험（홍길동）"]) expect(remarkHead(s, "x"), s).toBe("고용보험");
    expect(remarkHead("2026년 3월", "이자수익")).toBe("이자수익");
    expect(remarkHead("  ", "이자수익")).toBe("이자수익");
  });
  const l = (date: string, deptName: string, remark: string, amount: number): NonOpLine => ({ date, deptCode: deptName, deptName, account: "1", accountName: "잡이익", amount, remark });
  const xs = [l("2031-01-05", "가부", "지원금_홍길동_1월", 300), l("2031-02-05", "가부", "지원금_홍길동_2월", 200), l("2031-02-06", "가부", "예금이자", 100), l("2031-02-06", "나부", "카드할인", 50), l("2030-12-31", "가부", "지원금", 999)];
  it("기간 안에서 금액이 가장 큰 부서의 것을 적요마다 모은다", () => {
    expect(nonOpByRemark(xs, "2031-01-01", "2031-12-31")).toEqual({ dept: "가부", rows: [{ head: "지원금", n: 2, amount: 500 }, { head: "예금이자", n: 1, amount: 100 }], total: 600 });
  });
  it("작성 부서가 장부에 있으면 그 부서로, 이름은 작성 부서 이름으로", () => {
    expect(nonOpByRemark(xs, "2031-01-01", "2031-12-31", "나부본부")).toMatchObject({ dept: "나부본부", total: 50 });
  });
  it("없으면 null", () => expect(nonOpByRemark(xs, "2032-01-01", "2032-12-31")).toBeNull());
});
