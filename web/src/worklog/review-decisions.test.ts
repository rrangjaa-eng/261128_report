// 검토 결정(라-1~4)과 분야 자동 판정·분야 목록 바꿈 시험. 테스트용 가상 자료만.
import { describe, expect, it } from "vitest";
import { emptyWorklog, entryProblems, type Entry, type Worklog } from "./model";
import { aggregate, periodOf } from "./aggregate";
import { confirm, draftItems, newReport } from "./draft";
import { buildHtml } from "./paper";
import { addEvents, transferEvent } from "./events";
import { keptRows } from "./measures";
import { isOffDay, nextBizDay } from "../calc/bizday";
import { guessArea, learnArea, migrateAreas, suggestAreas } from "./area";

const t = "2099-01-01T00:00:00Z";
const E = (o: Partial<Entry> & { id: string; date: string }): Entry => ({ area: "자금·지급", text: o.id, qty: [], caseId: null, createdAt: t, updatedAt: t, ...o });
const agg = (w: Worklog, kind: "week" | "month" | "year", d: string) => { const p = periodOf(kind, d); return aggregate(w, kind, p.start, p.end); };

describe("기한 영업일(라-3)", () => {
  it("주말·공휴일이면 다음 영업일", () => {
    expect(isOffDay("2026-12-25")).toBe(true);
    expect(nextBizDay("2026-09-26")).toBe("2026-09-29");   // 토 → 일 → 추석 대체공휴일(28) → 화
    expect(nextBizDay("2026-12-01")).toBe("2026-12-01");
    // 공식 발표 대조(2026-12-01): 노동절·제헌절 공휴일, 2027 대체공휴일 7일
    for (const d of ["2026-05-01", "2026-07-17", "2027-02-09", "2027-05-03", "2027-07-19", "2027-08-16", "2027-10-04", "2027-10-11", "2027-12-27"]) expect(isOffDay(d)).toBe(true);
  });
  it("처리일을 고치면 기한 판정은 고친 날로, 누른 날은 남는다", () => {
    const w: Worklog = { ...emptyWorklog(), routines: [{ id: "r", title: "월 마감", area: "회계·증빙", every: "month", day: 10, createdAt: t, updatedAt: t }],
      todos: [{ id: "x", title: "월 마감", due: "2099-03-10", area: "회계·증빙", kind: "정기", fromRoutine: "r|2099-03-10", doneOn: "2099-03-12", doneFor: "2099-03-10", createdAt: t, updatedAt: t }] };
    expect(keptRows(w, "2099-03-01", "2099-03-31", "2099-04-01")[0]).toMatchObject({ done: "2099-03-10", kept: true, fixed: true });
  });
});

describe("지난 기간 추가 성과(라-1)", () => {
  it("확정한 주 뒤에 적은 결과는 이번 주 「지난 기간 추가」로 한 번만, 연간은 한 번", () => {
    let w: Worklog = { ...emptyWorklog(), entries: [] };
    const r = confirm(newReport(w, "week", "2099-01-05", "w1", t), "<p>x</p>", "2099-01-10T00:00:00Z");
    w = { ...w, reports: [r], entries: [E({ id: "a", kind: "이슈", date: "2099-01-07", detail: { result: "고침", resultDate: "2099-01-07" }, updatedAt: "2099-01-13T01:00:00Z" })] };
    expect(agg(w, "week", "2099-01-12").late.map((u) => u.key)).toHaveLength(1);
    expect(agg(w, "week", "2099-01-12").achievements).toHaveLength(0);
    expect(agg(w, "year", "2099-06-01").achievements).toHaveLength(1);
    expect(agg(w, "year", "2099-06-01").late).toHaveLength(0);
  });
});

describe("사이트 기록 처리량(라-2)", () => {
  it("저절로 들고, 일지로 옮긴 것은 한 번만", () => {
    const ev = transferEvent({ madeAt: "2099-01-05T01:00:00Z", payDate: "20990106", file: "x", items: [{ sig: "a", amount: 100 }, { sig: "b", amount: 50 }] });
    let w = addEvents(emptyWorklog(), [ev], "2099-01-05T01:00:00Z");
    const q1 = agg(w, "week", "2099-01-05").qty;
    expect(q1.length).toBeGreaterThan(0);
    expect(q1.every((q) => q.site === q.amount)).toBe(true);
    w = { ...w, entries: [E({ id: "e", date: "2099-01-05", fromEvent: ev.id, qty: [{ item: "이체", amount: 2, unit: "건" }] })] };
    expect(agg(w, "week", "2099-01-05").qty.every((q) => !q.site)).toBe(true);
  });
  it("오래된 사이트 기록은 400일 또는 지난해 1월 1일 중 이른 날 전만 지운다", () => {
    const old = transferEvent({ madeAt: "2098-01-02T01:00:00Z", payDate: "20980103", file: "o", items: [{ sig: "o", amount: 1 }] });
    let w = addEvents(emptyWorklog(), [old], "2098-01-02T01:00:00Z");
    w = addEvents(w, [transferEvent({ madeAt: "2099-06-01T01:00:00Z", payDate: "20990602", file: "n", items: [{ sig: "n", amount: 1 }] })], "2099-06-01T01:00:00Z");
    expect(w.events).toHaveLength(2);
  });
});

describe("저장 검사·꼬리표", () => {
  it("결과 확인일은 오늘 뒤로 못 넣는다", () => {
    expect(entryProblems({ date: "2099-01-05", area: "기타", text: "x", qty: [], detail: { result: "r", resultDate: "2099-01-06" } }, "2099-01-05").join()).toMatch(/오늘 뒤/);
  });
  it("금액 근거가 없으면 근거 번호를 쓴다", () => {
    const w: Worklog = { ...emptyWorklog(), entries: [E({ id: "k", date: "2099-01-05", kind: "이슈", detail: { result: "r", resultDate: "2099-01-05", impact: { type: "돈을 지킴", amount: 1000 }, evidence: [{ label: "", url: "", key: { kind: "전표", id: "V-1" } }] } })] };
    expect(draftItems(w, "week", "2099-01-05", "2099-01-11")[0]!.text).toContain("오지급 방지 1,000원(전표 V-1)");
  });
});

describe("분야 자동 판정", () => {
  const w0 = emptyWorklog();
  it("단어·근거 번호로 정하고 못 정하면 null", () => {
    expect(guessArea({ text: "대량이체 파일 작성" }, w0).area).toBe("자금·지급");
    expect(guessArea({ text: "법인카드 전표 정리" }, w0).area).toBe("회계·증빙");
    expect(guessArea({ text: "11월 원천세 신고" }, w0).area).toBe("세무·신고");
    expect(guessArea({ text: "확인", detail: { evidence: [{ label: "", url: "", key: { kind: "프로젝트", id: "P-1" } }] } }, w0).area).toBe("경영 보고·분석");
    expect(guessArea({ text: "거래처 미팅" }, w0)).toEqual({ area: null, why: "맞는 단어 없음" });
  });
  it("고친 표현을 기억한다(숫자는 빼고)", () => {
    const w = learnArea(w0, "거래처 미팅 3건", "기타", t);
    expect(guessArea({ text: "거래처 미팅 5건" }, w).area).toBe("기타");
  });
  it("못 정하면 비슷한 지난 기록으로 추천", () => {
    const w: Worklog = { ...w0, entries: [E({ id: "p", date: "2099-01-02", area: "경영 보고·분석", text: "거래처 미팅 준비" })] };
    expect(suggestAreas({ text: "거래처 미팅", date: "2099-01-05" }, w)[0]!.area).toBe("경영 보고·분석");
  });
});

describe("분야 목록 바꿈(2026-11-30)", () => {
  it("예전 이름을 새 이름으로, 갈린 분야는 단어로 다시 정한다", () => {
    const w = { ...emptyWorklog(), entries: [
      E({ id: "a", date: "2099-01-02", area: "예산·실적" as never, text: "견적 대비 원가" }),
      E({ id: "b", date: "2099-01-02", area: "비용·정산" as never, text: "급여 이체 확인" }),
      E({ id: "c", date: "2099-01-02", area: "비용·정산" as never, text: "거래처 미팅" }),
      E({ id: "d", date: "2099-01-02", area: "기타", text: "그대로" }),
    ], areaLearn: { "출장비": { area: "비용·정산" as never, at: t } } } as Worklog;
    const m = migrateAreas(w);
    expect(m.entries.map((e) => e.area)).toEqual(["경영 보고·분석", "인사·급여·복리", "회계·증빙", "기타"]);
    expect(m.entries[1]!.areaWhy).toMatch(/예전 「비용·정산」/);
    expect(m.areaLearn!["출장비"]!.area).toBe("회계·증빙");
    expect(migrateAreas(m)).toBe(m);
  });
  it("2026-12-01 분야 8개: 이름 바뀐 셋은 그대로 옮기고, 세무·급여는 단어로 나누고 못 정하면 확인 필요", () => {
    const w = { ...emptyWorklog(), entries: [
      E({ id: "a", date: "2099-01-02", area: "회계·마감" as never, text: "전표 정리" }),
      E({ id: "b", date: "2099-01-02", area: "자금·출납" as never, text: "그대로" }),
      E({ id: "c", date: "2099-01-02", area: "프로젝트·경영 보고" as never, text: "그대로" }),
      E({ id: "d", date: "2099-01-02", area: "세무·급여" as never, text: "퇴직연금 납입 확인" }),
      E({ id: "e", date: "2099-01-02", area: "세무·급여" as never, text: "부가세 신고서 검토" }),
      E({ id: "f", date: "2099-01-02", area: "세무·급여" as never, text: "거래처 미팅" }),
    ] } as Worklog;
    const m = migrateAreas(w);
    expect(m.entries.map((e) => e.area)).toEqual(["회계·증빙", "자금·지급", "경영 보고·분석", "인사·급여·복리", "세무·신고", "기타"]);
    expect(m.entries[5]!.areaCheck).toBe(true);
    expect(migrateAreas(m)).toBe(m);
  });
});

describe("업무 범위(분야를 나눠도 처리량은 전체로)", () => {
  it("보고 요약에 담당 분야 수와 전체 건수", () => {
    const w: Worklog = { ...emptyWorklog(), entries: [E({ id: "a", date: "2099-01-05" }), E({ id: "b", date: "2099-01-06", area: "세무·신고" })] };
    const h = buildHtml(newReport(w, "week", "2099-01-05", "r", t), w, "2099-01-11", true);
    expect(h).toMatch(/처리한 업무<\/td><td class="a" data-l="내용">담당 분야 2개: 자금·지급, 세무·신고<\/td><td class="n key" data-l="건수·금액">2건/);
  });
});

describe("분야 이름 「구매·조달」(2026-12-01 사용자)", () => {
  it("법인카드로 산 물품은 구매·조달, 카드 정산만은 회계·증빙", () => {
    expect(guessArea({ text: "법인카드로 프로젝트 측량 소모품 구매" }, { cases: [], areaLearn: {} }).area).toBe("구매·조달");
    expect(guessArea({ text: "법인카드 사용 내역 정산·영수증 정리" }, { cases: [], areaLearn: {} }).area).toBe("회계·증빙");
  });
  it("예전 「총무·구매」 기록은 「구매·조달」로 옮김", () => {
    const wl = { ...emptyWorklog(), entries: [{ id: "e1", date: "2026-11-30", kind: "정기", area: "총무·구매", text: "비품 구입" } as never] };
    expect(migrateAreas(wl).entries[0]!.area).toBe("구매·조달");
  });
});
