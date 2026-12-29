// 첫 화면 「확인할 것」의 판단 한 곳(판단 구조 2단계): 대상마다 상태와 까닭이 남고, 목록·건수는 「물어볼 것」에서만 나온다.
import { describe, expect, it } from "vitest";
import { judgeHome, type HomeIn } from "./homeJudge";
import { buildOwn } from "./report/fromCalc";
import { caps } from "./report/judge.test.data";
import type { ReportModel } from "./report/model";
import { chkRef } from "./report/format";
import { JUDGE_STATES } from "./calc/judge";

const own = (today = "20261201") => buildOwn(caps(), today, { minCash: 100000 })!.model;
const inp = (o: Partial<HomeIn> = {}): HomeIn => ({ today: "2026-12-01", model: own(), targets: {}, madeTransfer: () => false, transferLeft: () => 0, closing: { lawNeeds: 0, planConfirmed: true, planYear: 2027 }, taxes: [], todos: [], lateNexts: [], ...o });
const ids = (o: Partial<HomeIn> = {}) => judgeHome(inp(o)).items.map((x) => x.id);
const of = (o: Partial<HomeIn>, topic: string) => judgeHome(inp(o)).judged.filter((j) => j.topic === topic);
const loan = (o: object) => ({ ...own(), loans: [{ key: "7", name: "은행", balance: 100, due: null, dueFrom: "모름", ...o }] }) as unknown as ReportModel;

describe("첫 화면 판단", () => {
  it("모든 대상이 네 상태 중 하나와 까닭을 갖고, 줄은 「물어볼 것」에서만 나온다", () => {
    for (const day of ["20261201", "20261220"]) {
      const h = judgeHome(inp({ model: own(day), today: day.replace(/(\d{4})(\d{2})/, "$1-$2-") }));
      expect(h.judged.length).toBeGreaterThan(10);
      for (const j of h.judged) { expect(JUDGE_STATES).toContain(j.state); expect(j.why.length, `${j.topic} ${j.target}`).toBeGreaterThan(0); }
      expect(new Set(h.judged.map((j) => `${j.topic}|${j.target}`)).size).toBe(h.judged.length);   // 같은 대상을 두 번 판단하지 않음
      const shown = h.judged.flatMap((j) => (j.item ? [j] : []));
      expect(shown.every((j) => j.state === "물어볼 것")).toBe(true);
    }
  });
  it("자료가 없으면 아무것도 묻지 않는다", () => {
    expect(judgeHome(inp({ model: null, closing: null, taxes: null })).items).toEqual([]);
    expect(judgeHome(inp({ model: null, closing: null, taxes: null })).judged.every((j) => j.state === "판단 못 함")).toBe(true);
  });
  it("대량이체 파일: 만들었거나 출금일이 지났으면 끝남, 아니면 묻는다", () => {
    const m = { ...own(), payouts: [{ id: "a", client: "A", amount: 1, checked: true }] } as unknown as ReportModel, d = m.fourWeeks.payDate;
    expect(ids({ model: m })).toContain("pay");
    expect(of({ model: m, madeTransfer: (x) => x === d }, "대량이체")[0]).toMatchObject({ state: "끝남" });
    expect(of({ model: m, today: "2026-12-31" }, "대량이체")[0]).toMatchObject({ state: "끝남" });
    expect(of({ model: { ...m, payouts: [] } }, "대량이체")[0]).toMatchObject({ state: "끝남" });
    expect(judgeHome(inp({ model: m })).items.find((x) => x.id === "pay")).toMatchObject({ kind: "자금", title: "12월 4일 출금 대량이체 파일", due: d, acts: [{ hash: "#money/pay" }] });
  });
  it("이체 파일을 만든 뒤 파일에 없는 지급이 생기면 다시 올린다(2026-12-29 문제 분석 2-4)", () => {
    const m = { ...own(), payouts: [{ id: "a", client: "A", amount: 1, checked: true }] } as unknown as ReportModel, d = m.fourWeeks.payDate;
    const h = judgeHome(inp({ model: m, madeTransfer: (x) => x === d, transferLeft: (x) => (x === d ? 2 : 0) }));
    expect(h.items.find((x) => x.id === "pay")).toMatchObject({ sub: "이체 파일을 만들었지만 파일에 없는 지급이 2건 있습니다. 나중에 더해졌거나 금액이 바뀐 지급, 또는 나누기·기본 계좌를 정해야 하거나 파일에서 뺀 지급입니다.", due: d });
    expect(of({ model: m, madeTransfer: () => true, transferLeft: () => 0 }, "대량이체")[0]).toMatchObject({ state: "끝남" });
    expect(of({ model: m, madeTransfer: () => true, transferLeft: () => null }, "대량이체")[0]).toMatchObject({ state: "판단 못 함" });
  });
  it("세법 기준·세금 납부·내년 예산", () => {
    const h = judgeHome(inp({ closing: { lawNeeds: 3, planConfirmed: false, planYear: 2027 }, taxes: [{ id: "x", date: "20261210", label: "원천세", amount: null, state: "예정" }] }));
    expect(h.items.find((x) => x.id === "law")!.title).toBe("세법 기준 3개 확인");
    expect(h.items.find((x) => x.id === "taxx")).toMatchObject({ title: "원천세 납부", sub: "금액 미확인 · 예정", due: "2026-12-10" });
    expect(h.items.find((x) => x.id === "need-budget")).toMatchObject({ title: "2027년 예산 확정", level: "참고" });
    expect(of({}, "세법 기준")[0]!.state).toBe("끝남"); expect(of({}, "내년 예산")[0]!.state).toBe("끝남");
  });
  it("팀 목표: 하나라도 넣었으면 끝남", () => {
    const m = { ...own(), teams: [{ id: "1", name: "1팀" }] } as unknown as ReportModel;
    expect(ids({ model: m })).toContain("need-team-goal");
    expect(ids({ model: m, targets: { "1": 5 } })).not.toContain("need-team-goal");
  });
  it("날짜가 지난 직접 입력 출금은 「냈나요?」로 묻는다(2026-12-29 문제 분석 4-6)", () => {
    const m = { ...own(), manualPast: [{ id: "a", date: "20261120", label: "계약금", amount: 5000 }] } as unknown as ReportModel;
    expect(judgeHome(inp({ model: m })).items.find((x) => x.id === "need-manual-a")).toMatchObject({ grp: "입력 대기", title: "11월 20일 계약금, 냈나요?", amt: 5000, acts: [{ hash: "#own/manual" }] });
    expect(of({ model: { ...m, manualPast: [] } }, "직접 입력 출금")).toEqual([]);
  });
  it("같은 점검을 문장과 줄로 두 번 올리지 않는다: 처리할 줄이 올라오면 문장은 뺀다", () => {
    const chk = (rows: object[]) => ({ ...own(), advice: [{ text: "맞지 않습니다", figure: null, ref: chkRef("갑"), level: "주의" }], checks: [{ status: "fail", title: "갑", detail: "", rows }] }) as unknown as ReportModel;
    expect(judgeHome(inp({ model: chk([{ _seen: "k:1", _sig: "s" }]) })).items.filter((x) => x.kind === "점검").map((x) => x.id)).toEqual(["fix-k:1"]);
    expect(judgeHome(inp({ model: chk([{ 값: 1 }]) })).items.filter((x) => x.kind === "점검").map((x) => x.title)).toEqual(["맞지 않습니다"]);   // 처리할 줄이 없으면 문장이 유일한 알림
  });
  it("미지급·지급 요청도 건별 줄이 올라오면 합계 문장을 또 올리지 않고, 건별 줄이 없으면 문장을 남긴다", () => {
    const m = own(), say = m.advice.filter((a) => a.ref === "ap" || a.ref === "req"), texts = say.map((a) => a.text);
    expect(say.map((a) => a.ref).sort()).toEqual(["ap", "req"]);
    const items = judgeHome(inp({ model: m })).items, acts = JSON.stringify(items);
    expect(acts).toContain("apnoplan:"); expect(acts).toContain("notplan:");
    expect(items.filter((x) => texts.includes(x.title))).toEqual([]);
    // 건별 줄은 점검마다 3건까지: 나머지는 「n건 더」 줄이 말하므로 문장이 빠져도 잃는 것이 없다.
    const ap = m.advice.find((a) => a.ref === "ap")!, many = { ...m, checks: m.checks.map((c) => (c.title === ap.check ? { ...c, rows: Array.from({ length: 5 }, (_, i) => ({ ...c.rows![0], _seen: `apnoplan:${i}`, _sig: "1" })) } : c)) } as ReportModel;
    const got = judgeHome(inp({ model: many })).items;
    expect(got.filter((x) => x.id.startsWith("fix-apnoplan:"))).toHaveLength(3);
    expect(got.filter((x) => x.id.startsWith("fixmore-") && x.title.includes("2건"))).toHaveLength(1);
    expect(got.some((x) => x.title === ap.text)).toBe(false);
    const bare = { ...m, checks: m.checks.map(({ rows: _r, ...c }) => c) } as ReportModel;
    expect(judgeHome(inp({ model: bare })).items.filter((x) => texts.includes(x.title))).toHaveLength(2);
  });
  it("차입금 만기: 모르면 묻고, 지난 만기는 장부가 보류가 아닐 때만 묻고, 만기 전이면 지켜본다", () => {
    const st = (o: object, more: Partial<HomeIn> = {}) => of({ model: loan(o), ...more }, "차입금 만기")[0]!.state;
    expect(st({})).toBe("물어볼 것");
    expect(st({ due: "2027-01-31", dueFrom: "차입금현황" })).toBe("지켜보는 중");
    expect(st({ due: "2026-11-30", dueFrom: "차입금현황" })).toBe("물어볼 것");
    expect(st({ due: "2026-11-30", dueFrom: "입력", dueState: "예정" })).toBe("물어볼 것");
    expect(st({ balance: 0 })).toBe("끝남");
    const held = { ...loan({ due: "2026-11-30", dueFrom: "차입금현황" }), holds: [{ id: "book", name: "분개장", state: "오래됨", why: "분개장이 오래됐습니다." }] } as ReportModel;
    expect(of({ model: held }, "차입금 만기")[0]!.state).toBe("판단 못 함");
  });
  it("점검 줄: 종류마다 3건까지 한 줄씩, 나머지는 점검마다 「n건 더」. 확인할 일이 아닌 줄도 까닭을 남긴다", () => {
    const rows = [1, 2, 3, 4, 5].map((n) => ({ 거래처: `가${n}`, "금액(원)": n * 1000, _seen: `dup:${n}`, _sig: "s", _todo: "할 일" }));
    const m = { ...own(), checks: [{ status: "fail", title: "중복", detail: "d", rows: [...rows, { 거래처: "참고", _info: 1 }] }, { status: "ok", title: "통과", detail: "" }, { status: "unknown", title: "보류한 점검", detail: "", held: "오래됨", rows: [{ _seen: "z:1" }, { _collect: 1 }] }, { status: "unknown", title: "줄 없음", detail: "" }] } as unknown as ReportModel;
    const h = judgeHome(inp({ model: m, todos: [{ id: "t", title: "적어 둔 일", fromCheck: "dup:1", createdAt: "", updatedAt: "" }] }));
    expect(h.items.filter((x) => x.id.startsWith("fix")).map((x) => x.id)).toEqual(["fix-dup:1", "fix-dup:2", "fix-dup:3", "fix-보류한 점검", "fixmore-중복"]);
    const first = h.items.find((x) => x.id === "fix-dup:1")!;
    expect(first).toMatchObject({ title: "가1 · 1,000", sub: "중복", level: "확인" });
    expect(first.acts.map((a) => a.label)).toEqual(["확인함", "일지 할 일에 있음", "해당 행 보기"]);
    expect(h.items.find((x) => x.id === "fixmore-중복")!.title).toBe("중복: 바로 처리할 건 2건 더");
    const st = Object.fromEntries(h.judged.filter((j) => j.topic === "점검 줄").map((j) => [j.target, j.state]));
    expect(Object.values(st).filter((s) => s === "물어볼 것")).toHaveLength(6);
    expect(Object.values(st)).toContain("끝남"); expect(Object.values(st)).toContain("판단 못 함");
    expect(Object.keys(st)).toHaveLength(8);
  });
  it("줄이 하나라도 올라온 점검만 문장을 뺀다. 「n건 더」로만 남을 점검은 문장 한 줄로 둔다(같은 일은 한 번만)", () => {
    const rows = (p: string) => [1, 2, 3].map((n) => ({ 거래처: `${p}${n}`, _seen: `dup:${p}${n}`, _sig: "s" }));
    const say = (t: string) => ({ text: `「${t}」이 맞지 않습니다.`, figure: null, ref: chkRef(t), level: "주의" });
    const m = { ...own(), checks: ["첫째", "둘째"].map((t) => ({ status: "fail", title: t, detail: "d", rows: rows(t) })), advice: ["첫째", "둘째"].map(say) } as unknown as ReportModel;
    const about = judgeHome(inp({ model: m })).items.filter((x) => x.kind === "점검");
    expect(about.map((x) => x.title)).toEqual(["「둘째」이 맞지 않습니다.", "첫째1", "첫째2", "첫째3"]);
  });
  it("자료 보류 줄이 이미 말한 점검(오래됨·빠진 행)의 줄은 또 올리지 않는다", () => {
    const hold = { id: "book", name: "분개장", state: "일부", why: "분개장에 빠진 행이 있습니다." };
    const m = (state: string) => ({ ...own(), advice: [], holds: [hold], checks: [{ status: "fail", title: "빠진 행 · 분개장", detail: "d", holdOf: { id: "book", state }, rows: [{ 달: "11월", _collect: 1 }] }] }) as unknown as ReportModel;
    const at = (state: string) => of({ model: m(state) }, "점검 줄")[0]!;
    expect(at("일부")).toMatchObject({ state: "판단 못 함", rule: "held" }); expect(at("일부").item).toBeUndefined();
    expect(at("오래됨").state).toBe("물어볼 것");
  });
  it("업무일지 할 일과 지난 다음 조치", () => {
    const h = judgeHome(inp({ todos: [{ id: "t1", title: "증빙", due: "2026-12-02", fromRoutine: "r|1", createdAt: "", updatedAt: "" }, { id: "t2", title: "정리", createdAt: "", updatedAt: "" }], lateNexts: [{ entryId: "e", idx: 1, title: "일지", what: "회신", due: "2026-11-01" }] }));
    expect(h.items.find((x) => x.id === "t1")!.acts.map((a) => a.label)).toEqual(["완료 처리", "일부 처리"]);
    expect(h.items.find((x) => x.id === "t2")).toMatchObject({ level: "참고", sub: "업무일지 할 일" });
    expect(h.items.find((x) => x.title === "회신")).toMatchObject({ due: "2026-11-01", acts: [{ todoHow: "cont" }] });
  });
});
