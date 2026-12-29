import { describe, expect, it } from "vitest";
import { makeSample } from "../mock/sample";
import { applyEdits, editStatus, pastTexts, liveEdits, mergeEdits, readEdits, setRow, editId, paygKey, dropUnused } from "./edits";
import { projection, renderCeoWeek, renderCeoYear } from "./docs";
import { editsBox } from "./editsBox";
import { editForm, formValues, wonFieldBad } from "./reportPage";
import { planRef } from "../calc/cashflow";
import { sum } from "./derive";
import { wonT } from "../calc/money";

const now = new Date("2026-11-30T10:00:00Z");
function model() {
  const m = makeSample();
  m.payouts.forEach((p, i) => (p.key = `plan:000000010${i}-202611300${i}`));
  m.overdue.forEach((r, i) => (r.key = `ar:10${i}:jl:${i}`));
  return m;
}

describe("자금계획 원 전표 열쇠", () => {
  it("비고에서 거래처코드-전표번호를 뽑는다", () => {
    expect(planRef("매입 - 0000000101-2026100603-[지급예정일:2026.12.04]-(세금계산서교부분)[인스토리]", "101")).toBe("0000000101-2026100603");
    expect(planRef("메모", "101")).toBeNull();
  });
});

describe("다른 지급 주 보고에서 고친 것", () => {
  it("이 주 모델에 없어도 다른 주에 있으면 「자료에서 빠진 것」으로 보이지 않고, 둘 다 없을 때만 빠진 것", () => {
    const m = model(), p = m.payouts[0]!, e = setRow(m, {}, "pay", p.key!, { amount: 1_000 }, now);
    const last = { ...m, payouts: m.payouts.slice(1) };
    expect(editStatus(last, e, () => [m])).toEqual([]);
    expect(editsBox(last, editStatus(last, e, () => [m]), "")).not.toContain("지우기");
    expect(editStatus(last, e, () => [last]).map((x) => x.state)).toEqual(["자료에 없음"]);
    expect(editStatus(last, e, () => [last, null, m]), "다른 보고 하나에라도 있으면 빠진 것이 아니다").toEqual([]);
    expect(liveEdits(editStatus(last, e))).toEqual([]);
    expect(editStatus(m, e, () => { throw new Error("없는 줄이 없으면 다른 주를 셈하지 않는다"); })).toHaveLength(1);
  });
});

describe("대표 보고 고친 값", () => {
  it("출금 금액을 고치면 합계·잔액이 그 값으로 다시 계산되고, 원래 모델은 그대로", () => {
    const m = model();
    const p = m.payouts[0]!;
    const before = projection(m, { added: new Set() });
    const e = setRow(m, {}, "pay", p.key!, { amount: p.amount + 1_000_000 }, now);
    const m2 = applyEdits(m, e);
    const after = projection(m2, { added: new Set() });
    expect(after.payTotal - before.payTotal).toBe(1_000_000);
    expect(after.low.balance).toBeLessThanOrEqual(before.low.balance);
    expect(m.payouts[0]!.amount).toBe(p.amount);       // 본인 확인표 모델은 안 바뀜
    expect(m2.edited?.has(editId("pay", p.key!, "amount"))).toBe(true);
    expect(renderCeoWeek(m2, { added: new Set() })).toContain(`class="ed no-print"`);
  });

  it("빼기: 출금은 체크 해제, 외상매출금은 목록에서 빠져 합계가 줄어든다", () => {
    const m = model();
    const r = m.overdue[0]!;
    let e = setRow(m, {}, "pay", m.payouts[0]!.key!, { drop: true }, now);
    e = setRow(m, e, "ar", r.key!, { drop: true }, now);
    const m2 = applyEdits(m, e);
    expect(m2.payouts[0]!.checked).toBe(false);
    expect(sum(m2.overdue)).toBe(sum(m.overdue) - r.amount);
  });

  it("프로젝트·내용을 고치면 출금 표에 그 프로젝트 이름과 내용이 나온다", () => {
    const m = model();
    const proj = m.projects[1]!;
    const e = setRow(m, {}, "pay", m.payouts[0]!.key!, { project: proj.id, what: "현장 설치비" }, now);
    const html = renderCeoWeek(applyEdits(m, e), { added: new Set() });
    expect(html).toContain("현장 설치비");
    expect(html).toContain(proj.name);
  });

  it("프로젝트 이름·계약 금액을 고치면 연간 보고에 반영", () => {
    const m = model();
    const p = m.projects[0]!;
    const e = setRow(m, {}, "proj", p.id, { name: "고친 이름", planRevenue: 123_450_000 }, now);
    const m2 = applyEdits(m, e);
    expect(m2.projects[0]!.name).toBe("고친 이름");
    expect(m2.projects[0]!.planRevenue).toBe(123_450_000);
    expect(renderCeoYear(m2, { added: new Set() })).toContain(`data-edit="proj|${p.id}"`);
  });

  it("원래 값으로 되돌리면 고친 것에서 빠진다", () => {
    const m = model();
    const p = m.payouts[0]!;
    let e = setRow(m, {}, "pay", p.key!, { amount: 1 }, now);
    e = setRow(m, e, "pay", p.key!, { amount: p.amount }, now);
    expect(e).toEqual({});
  });

  it("상태: 원자료가 바뀌면 '원자료 바뀜', 줄이 사라지면 '자료에 없음'", () => {
    const m = model();
    const p = m.payouts[0]!;
    const e = setRow(m, {}, "pay", p.key!, { amount: 5 }, now);
    expect(editStatus(m, e)[0]!.state).toBe("적용");
    const changed = model(); changed.payouts[0]!.amount += 10;
    expect(editStatus(changed, e)[0]!.state).toBe("원자료 바뀜");
    const gone = model(); gone.payouts.shift();
    expect(editStatus(gone, e)[0]!.state).toBe("자료에 없음");
    expect(applyEdits(gone, e).payouts.length).toBe(gone.payouts.length);   // 없는 줄은 건드리지 않음
  });

  it("빠진 줄은 고칠 때의 이름으로 보인다(내부 열쇠를 보이지 않음)", () => {
    const m = model(), p = m.payouts[0]!;
    const e = setRow(m, {}, "pay", p.key!, { amount: 5 }, now);
    expect(Object.values(e)[0]!.label).toBe(p.client);
    expect(Object.values(readEdits(JSON.parse(JSON.stringify(e))))[0]!.label).toBe(p.client);   // 저장했다 읽어도 남음
    const gone = model(); gone.payouts = [];
    expect(editStatus(gone, e)[0]!.label).toBe(p.client);
  });

  it("이름을 저장하기 전에 고친 것: 같은 거래처코드의 이름, 없으면 읽히는 글(열쇠 아님)", () => {
    const m = model(), old = (kind: string, key: string) => readEdits({ x: { kind, key, field: "amount", value: 1, orig: 2, at: "" } });
    m.payouts[0]!.key = "plan:00123-2026120401"; m.payouts[0]!.client = "가상무대";
    const label = (kind: string, key: string) => editStatus(m, old(kind, key))[0]!.label;
    expect(label("pay", "plan:00123-2026110199")).toBe("가상무대");
    expect(label("ar", "ar:123:zz")).toBe("가상무대");
    expect(label("pay", "plan:00999-2026110199|20261101|5")).toBe("이름이 남지 않은 거래처");
    expect(label("proj", "25001")).toBe("프로젝트 25001");
    expect(label("inv", m.projects[0]!.id)).toBe(m.projects[0]!.name);
    expect(label("req", "777")).toBe("지급요청 777");
    expect(label("payg", "8110@2026-12-04")).toBe("12월 4일에 낸 같은 항목 묶음");
  });

  it("보고서 옆 「고친 곳」: 종류마다 머리줄, 칸마다 원래·고친 값·되돌리기, 보고서에 있는 줄만 눌러 찾는다", () => {
    const m = model(), [a, b] = [m.payouts[0]!, m.payouts[1]!], p = m.projects[0]!;
    let e = setRow(m, {}, "pay", a.key!, { amount: a.amount + 1, what: "고친 내용" }, now);
    e = setRow(m, e, "pay", b.key!, { amount: b.amount + 2 }, now);
    e = setRow(m, e, "proj", p.id, { name: "고친 이름" }, now);
    const changed = model(); changed.payouts[1]!.amount += 10;   // b 의 원자료가 바뀜
    const html = editsBox(changed, editStatus(changed, e), renderCeoWeek(applyEdits(changed, e), { added: new Set() }), `pay|${a.key}`);
    expect(html).toContain("고친 곳 4</h2>");
    expect(html).toContain("원래 자료는 그대로 있고 대표 보고에서만 바뀝니다.");
    expect([...html.matchAll(/<th role="rowheader" scope="colgroup"[^>]*>([^<]+)</g)].map((x) => x[1])).toEqual(["금요일 출금", "프로젝트"]);
    expect((html.match(/data-undo=/g) ?? []).length).toBe(4);
    expect(html).toContain(`지금 ${wonT(b.amount + 10)}`);                     // 원자료가 바뀐 칸은 지금 값도
    expect(html.indexOf(`지금 ${wonT(b.amount + 10)}`)).toBeLessThan(html.indexOf("고친 내용"));   // 손볼 것 먼저
    expect((html.match(/data-ed-go=/g) ?? []).length).toBe(3);                 // 프로젝트는 주간 보고에 없는 줄
    expect((html.match(/class="on"/g) ?? []).length).toBe(2);                  // 고른 줄(칸 둘)
    expect(html).not.toContain(">plan:");
    expect(editsBox(m, editStatus(m, {}), "")).toContain("이 보고서에서 고친 곳이 없습니다.");
  });

  it("자료에서 빠져 안 쓰는 것은 맨 아래 한 줄로 접고, 펴면 줄마다 「지우기」와 「모두 지우기」", () => {
    const m = model(), [a, b] = [m.payouts[0]!, m.payouts[1]!];
    let e = setRow(m, {}, "pay", a.key!, { amount: 5 }, now);
    e = setRow(m, e, "pay", b.key!, { amount: 6 }, now);
    const gone = model(); gone.payouts.shift();
    const html = editsBox(gone, editStatus(gone, e), renderCeoWeek(applyEdits(gone, e), { added: new Set() }));
    const at = html.indexOf("안 쓰는 고침 1건");
    expect(html.slice(at - 80, at)).toMatch(/<details[^>]*><summary[^>]*>$/);   // 접어 둔다: 오래 쓰면 수십 건이 쌓여 쓰는 고침을 가린다
    expect(html.slice(at)).toContain("data-undo-gone");
    expect(dropUnused(e, editStatus(gone, e))).toEqual(Object.fromEntries(Object.entries(e).filter(([, x]) => x.key === b.key)));
    expect(html).toContain("고친 곳 1</h2>");
    expect(html.indexOf(b.client)).toBeLessThan(at);
    expect(html.slice(at)).toContain(a.client);
    expect(html.slice(at)).toContain(">지우기<");
    expect(html.slice(at)).not.toContain("data-ed-go");
  });

  it("다른 열쇠로 고친 줄도 보고서의 그 줄로 간다", () => {
    const m = model(), p = m.payouts[0]!;
    const e = setRow(m, {}, "pay", p.key!, { amount: 5 }, now);
    p.keyAlt = p.key!; p.key = "plan:새열쇠";
    expect(editsBox(m, editStatus(m, e), renderCeoWeek(applyEdits(m, e), { added: new Set() }))).toContain('data-ed-go="pay|plan:새열쇠"');
  });

  it("열쇠가 없는 줄은 고칠 수 없다(data-edit 없음)", () => {
    const m = makeSample();   // 열쇠 없음
    expect(renderCeoWeek(m, { added: new Set() })).not.toContain(`data-edit="pay|`);
  });

  it("입력 창: 원자료 값을 보이고, 입력 값을 칸 모양으로 바꾼다", () => {
    const m = model();
    const p = m.payouts[0]!;
    const html = editForm(m, {}, "pay", p.key!)!;
    expect(html).toContain("금요일 출금 수정");
    const v = formValues("pay", (n) => ({ project: "", what: "x", amount: "1,234,000" } as Record<string, string>)[n] ?? null, () => false);
    expect(v).toEqual({ project: "", what: "x", amount: 1_234_000, drop: false });
    expect(editForm(m, {}, "pay", "없는 열쇠")).toBeNull();
  });
  it("출금 내용 칸 아래에 같은 거래처·자금항목에 지난번 적은 글을 최근 것부터 보인다(지금 적힌 글·다른 거래처는 빼고, 같은 글은 한 번)", () => {
    const m = model(), at = (d: string) => `2026-${d}T00:00:00Z`;
    const ed = (kind: "pay" | "payg", key: string, value: string, d: string, field = "what") => ({ [`${kind}|${key}|${field}`]: { kind, key, field, value, orig: "", at: at(d) } });
    const e = readEdits({ ...ed("pay", "plan:100-2026100101", "10월 임차료", "10-02"), ...ed("pay", "plan:0000000100-2026110101", "11월 <임차료>", "11-02"), ...ed("pay", "plan:0000000100-2026110102", "10월 임차료", "09-02"),
      ...ed("pay", "plan:0000000109-2026110101", "남의 글", "11-03"), ...ed("payg", "501@2026-11-06", "정기 지급", "11-04"), ...ed("payg", "501@2026-11-06", "인건비", "11-04", "name") });
    const key = m.payouts[0]!.key!;
    expect(pastTexts(e, "pay", key, "what")).toEqual(["11월 <임차료>", "10월 임차료"]);
    expect(pastTexts(e, "payg", "501@2026-12-04", "what")).toEqual(["정기 지급"]);
    expect(pastTexts(e, "payg", "501@2026-12-04", "name")).toEqual(["인건비"]);
    expect(pastTexts(e, "pay", "plan:열쇠모름", "what")).toEqual([]);
    const html = editForm(m, e, "pay", key)!;
    expect(html).toContain("지난번 적은 글");
    expect(html).toContain('data-ed-past="11월 &lt;임차료&gt;"');
    expect(html).not.toContain("남의 글");
    const now2 = editForm(m, setRow(m, e, "pay", key, { what: "10월 임차료" }, now), "pay", key)!;
    expect(now2).not.toContain('data-ed-past="10월 임차료"');
    expect(editForm(m, {}, "pay", key)).not.toContain("지난번 적은 글");
  });
  it("금액 칸은 금액 읽기 한 규칙: 괄호는 음수, 쉼표 어긋난 글은 저장 전에 막는다(숫자만 골라 읽지 않음)", () => {
    const g = (amount: string) => (n: string) => ({ project: "", what: "x", amount } as Record<string, string>)[n] ?? null;
    expect(formValues("pay", g("(1,000)"), () => false).amount).toBe(-1000);
    expect(formValues("pay", g(""), () => false).amount).toBe(0);
    expect(wonFieldBad("pay", g("1,00"))).toBe("amount");
    expect(wonFieldBad("pay", g("1.5만"))).toBe("amount");
    expect(wonFieldBad("pay", g("1,000원"))).toBeNull();
  });

  it("금액만 고치면 줄바꿈 든 내용은 고친 것으로 잡히지 않는다", () => {
    const m = model();
    const p = m.payouts[0]!;
    p.request = { id: "q", date: "2026-12-04", requester: "", client: p.client, amount: p.amount, reason: "", project: null, item: "세팅 4일\n세팅 팀장", detail: "" };
    const vals = formValues("pay", (n) => ({ project: "", what: "세팅 4일 세팅 팀장", amount: "1,000" } as Record<string, string>)[n] ?? null, () => false);
    expect(Object.keys(setRow(m, {}, "pay", p.key!, vals, now))).toEqual([editId("pay", p.key!, "amount")]);
  });

  it("저장 값이 망가졌으면 버린다", () => {
    expect(readEdits(null)).toEqual({});
    expect(readEdits({ a: { kind: "zzz", key: "k", field: "f", value: 1, orig: 1 } })).toEqual({});
    const ok = { "pay|k|amount": { kind: "pay", key: "k", field: "amount", value: 1, orig: 2, at: "" } };
    expect(readEdits(ok)).toEqual(ok);
  });
});

describe("월간 보고 올해 비용", () => {
  it("팀 총이익 표(그 달 | 누계): 팀 비용 = 원가 + 프로젝트 판관비, 매출 − 팀 비용 = 팀 총이익(그 밖 판관비는 빼지 않음)", async () => {
    const { renderCeoMonth } = await import("./docs");
    const m = makeSample();
    m.teams = [{ id: "d1", name: "기획1팀", targetYear: 0, actualYtd: 900, actualMonth: 0, profitYtd: 300, profitMonth: 0 }];
    m.deptPL = [{ id: "d1", name: "기획1팀", team: true, month: { revenue: 100_000_000, cost: 50_000_000, sga: 15_000_000, sgaProject: 10_000_000 }, ytd: { revenue: 1_000_000_000, cost: 600_000_000, sga: 150_000_000, sgaProject: 20_000_000 } }];
    const h = renderCeoMonth(m, { added: new Set() }).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    // 한 표에 그 달과 누계 두 칸, 이름은 하나(「올해」「올해 누계」를 섞지 않음)
    expect(h).toMatch(/기획1팀 매출 1억 10억 팀 비용 6,000만 6억 2,000만 팀 총이익 4,000만 3억 8,000만 팀 총이익률 40\.0% 38\.0%/);
    expect(h).not.toContain("팀별(올해)");
    expect(h).toContain("3. 외상매출금 현황");
    expect(h).toMatch(/5\. 부서별 실적\([^)]*\) 가\. 팀 총이익/);
    m.teams[0]!.targetRate = 40;
    const h2 = renderCeoMonth(m, { added: new Set() }).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    expect(h2).toMatch(/목표 수익률 — 40% · 미달 \(−?-?2\.0%\)/);
    m.deptPL = [...m.deptPL!, { id: "d4", name: "경영관리", team: false, month: { revenue: 0, cost: 0, sga: 0 }, ytd: { revenue: 0, cost: 0, sga: 0, nonOpIn: 30_000_000, nonOpOut: 0 } },
      { id: "d5", name: "작은부서", team: false, month: { revenue: 0, cost: 0, sga: 0 }, ytd: { revenue: 0, cost: 0, sga: 0, nonOpIn: 91, nonOpOut: 1 } }];
    const h3 = renderCeoMonth(m, { added: new Set() }).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    expect(h3).toMatch(/영업외 손익 .*경영관리 \(매출 없는 부서\) 누계 수익 3,000만 · 비용 0 0 3,000만/);
    expect(h3).toContain("그 밖 1곳");   // 1만 원 미만 부서는 한 줄로
    expect(h3).not.toContain("작은부서");
  });

  it("팀별 영업이익 가로 표(예전 월간 팀 표): 급여·판관비·영업이익·평균 인원·1인당·급여 대비, 본부 합계, 영업외 수익·비용 따로", async () => {
    const { renderCeoMonth, renderCeoYear } = await import("./docs");
    const m = makeSample();
    m.teams = [{ id: "d2", name: "기획1팀", targetYear: 0, actualYtd: 0, actualMonth: 0, profitYtd: 0, profitMonth: 0 }, { id: "d3", name: "기획2팀", targetYear: 0, actualYtd: 0, actualMonth: 0, profitYtd: 0, profitMonth: 0 }];
    const z = { revenue: 0, cost: 0, sga: 0, salary: 0, heads: 0 };
    m.deptPL = [
      { id: "d2", name: "기획1팀", team: true, month: z, ytd: { revenue: 1_000_000_000, cost: 600_000_000, sga: 150_000_000, sgaProject: 20_000_000, salary: 100_000_000, heads: 2.5 } },
      { id: "d3", name: "기획2팀", team: true, month: z, ytd: { revenue: 500_000_000, cost: 400_000_000, sga: 60_000_000, sgaProject: 0, salary: 50_000_000, heads: 2, nonOpOut: 4 } },
      { id: "d1", name: "기획본부", team: false, month: z, ytd: { revenue: 0, cost: 0, sga: 70_000_000, salary: 60_000_000, heads: 1, nonOpOut: 3_000_000 } },
      { id: "d4", name: "경영관리", team: false, month: z, ytd: { revenue: 0, cost: 0, sga: 40_000_000, salary: 35_000_000, heads: 1, nonOpIn: 30_000_000 } },
    ];
    const t = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    const h = t(renderCeoMonth(m, { added: new Set() }));
    // 기획1팀: 총이익 = 10억 − 6억 − 2,000만 = 3억 8,000만, 판관비 = 1억 5,000만 − 1억 − 2,000만 = 3,000만, 영업이익 2억 5,000만, 1인당 = 2억 5,000만 ÷ 2.5 = 1억, 급여 대비 2.5배
    expect(h).toContain("구분 매출 팀 총이익 이익률");   // 손익 표의 매출총이익(매출 − 원가)과 셈이 달라 이름도 다르다(2026-12-29 문제 분석 5-5)
    expect(h).toMatch(/기획1팀 10억 3억 8,000만 38\.0% 1억 3,000만 2억 5,000만 2\.5명 1억 2\.5배/);
    expect(h).toMatch(/기획본부 자체 비용 6,000만 1,000만 −7,000만 1\.0명/);
    // 본부 합계: 영업이익 2억 5,000만 + 4,000만 − 7,000만 = 2억 2,000만, 인원 5.5
    expect(h).toMatch(/기획본부 합계 15억 4억 8,000만 32\.0% 2억 1,000만 5,000만 2억 2,000만 5\.5명 4,000만 1\.0배/);
    // 회사: 경영관리 비용까지 뺌 → 1억 8,000만, 인원은 기획본부만 5.5
    expect(h).toMatch(/공통 부서 3,500만 500만 −4,000만 — 회사 전체 인원은 기획본부 합계 15억 4억 8,000만 32\.0% 2억 4,500만 5,500만 1억 8,000만 5\.5명 3,273만 0\.7배/);
    // 매출 없는 부서(본부)의 프로젝트 코드 붙은 판관비는 팀 총이익 쪽이 아니라 급여·판관비에 남는다(sgaKind M08, 전수 조사 묶음 5).
    // 프로젝트 코드 붙은 급여 1,000만이 있어도 본부 자체 비용 줄·회사 전체가 위와 같아야 한다(사라지거나 두 번 빠지지 않음).
    const m2 = { ...m, deptPL: m.deptPL!.map((d) => d.id === "d1" ? { ...d, ytd: { ...d.ytd, sgaProject: 10_000_000, salary: 50_000_000, projectSalary: 10_000_000 } } : d) };
    const h2 = t(renderCeoMonth(m2, { added: new Set() }));
    expect(h2).toMatch(/기획본부 자체 비용 6,000만 1,000만 −7,000만 1\.0명/);
    expect(h2).toMatch(/공통 부서 3,500만 500만 −4,000만 — 회사 전체 인원은 기획본부 합계 15억 4억 8,000만 32\.0% 2억 4,500만 5,500만 1억 8,000만 5\.5명 3,273만 0\.7배/);
    // 영업외는 수익과 비용을 따로(순액으로 깎지 않음)
    expect(h).toMatch(/\+ 영업외 수익 \(경영관리 3,000만\) 3,000만/);
    expect(h).toMatch(/− 영업외 비용 \(기획본부 300만\) 300만/);
    expect(h).toMatch(/세전이익 2억 700만/);
    expect(h).not.toMatch(/[가-힣]\. 영업외 손익/);
    // 회사 손익 아래는 간단한 안내만(사용자 2026-12-02)
    expect(h).not.toMatch(/감가상각비는|지난달 이익|넣지 않음\(본인 확인표에 목록\)/);
    // 월간은 누계 표 하나만(사용자 2026-12-02)
    expect(h.match(/[가-힣]\. 영업이익 구분/g)?.length).toBe(1);
    expect(h).toContain(`부서별 실적(${m.profit.ytd.label}`);
    // 굵게는 영업이익·1인당·세전이익만
    const raw = renderCeoMonth(m, { added: new Set() });
    expect(raw).toContain('class="grid teamop');
    expect(raw).toContain("<b>2억 5,000만</b>");
    expect(t(renderCeoYear(m, { added: new Set() }))).toMatch(/기획1팀 10억 3억 8,000만 38\.0%/);
    // 팀 목표 표: 목표·실제·차이를 칸마다 하나씩
    m.teams[0]!.targetRate = 40; m.teams[0]!.targetYear = 1_200_000_000; m.teams[0]!.actualYtd = 1_000_000_000;
    const g = t(renderCeoMonth(m, { added: new Set() }));
    expect(g).toMatch(/팀 매출 연 목표 매출 누계 달성률 목표 수익률 실제 수익률 차이 기획1팀 12억 10억 83% 40\.0% 38\.0% −2\.0% 미달/);
  });

  it("팀장 보고에 팀 손익(매출 − 비용 = 이익), 연간 프로젝트 표에 장부 원가", async () => {
    const { renderTeam, renderCeoYear } = await import("./docs");
    const m = makeSample();
    const t = m.teams[0]!;
    m.deptPL = [{ id: t.id, name: t.name, team: true, month: { revenue: 100_000_000, cost: 60_000_000, sga: 10_000_000 }, ytd: { revenue: 1_000_000_000, cost: 600_000_000, sga: 150_000_000 } }];
    const h = renderTeam(m, t.id).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    expect(h).toMatch(/매출 1억 10억 비용\(원가 \+ 판관비\) 7,000만 7억 5,000만 이익 3,000만 2억 5,000만/);
    const y = renderCeoYear(m, { added: new Set() });
    expect(y).toContain(`<th class="n">매출</th><th class="n">원가</th><th class="n">이익</th>`);
    expect(y).not.toContain("예상 원가");
  });

  it("장부 원가 0인 프로젝트는 수익률 순위에서 빼고 건수만 적는다", async () => {
    const { topBottom } = await import("./derive");
    const m = makeSample();
    const z = { ...m.projects[0]!, id: "zero", planCost: 0, actualRevenue: 1_000_000, actualCost: 0, requested: 0, prior: null, done: false };
    const r = topBottom([...m.projects, z]);
    expect([...r.top, ...r.bottom].some((p) => p.id === "zero")).toBe(false);
    expect(r.noCost.map((p) => p.id)).toContain("zero");
  });
});

describe("묶은 출금(같은 자금항목 3건 이상)도 고칠 수 있다", () => {
  it("묶음 줄 밑에 건별 줄을 열쇠와 함께 넣고, 한 건을 고치면 묶음 합계와 고침 표시가 따라간다", () => {
    const m = model();
    const base = m.payouts[0]!;
    m.payouts = [...m.payouts, ...[1, 2, 3].map((i) => ({ ...base, id: `w${i}`, client: `직원${i}`, amount: 100_000, request: null, checked: true, key: `plan:00000009${i}-2026120300`, item: "114", itemName: "복리후생비" }))];
    const h = renderCeoWeek(m, { added: new Set() });
    expect(h).toContain(`class="payg-sum"`);
    for (const i of [1, 2, 3]) expect(h).toContain(`class="payg-item" data-edit="pay|plan:00000009${i}-2026120300"`);
    const m2 = applyEdits(m, setRow(m, {}, "pay", "plan:000000091-2026120300", { amount: 50_000 }, now));
    const h2 = renderCeoWeek(m2, { added: new Set() });
    expect(h2).toMatch(/묶음\(지급요청서 없음\)<sup class="ed no-print">고침<\/sup>/);
    expect(h2).toContain("25만");
  });
});

describe("묶은 출금 줄의 이름·내용을 고친다", () => {
  it("고친 이름·내용이 묶음 줄에 나오고 고침 표시가 붙는다", () => {
    const m = model();
    const base = m.payouts[0]!;
    m.payouts = [...m.payouts, ...[1, 2, 3].map((i) => ({ ...base, id: `w${i}`, client: `직원${i}`, amount: 100_000, request: null, checked: true, key: `plan:00000009${i}-2026120300`, item: "114", itemName: "복리후생비" }))];
    expect(renderCeoWeek(m, { added: new Set() })).toContain(`class="payg-sum" data-edit="payg|${paygKey(m, "114")}"`);
    const e = setRow(m, {}, "payg", paygKey(m, "114"), { name: "12월 복지포인트", what: "직원 3명 복지포인트" }, now);
    const h = renderCeoWeek(applyEdits(m, e), { added: new Set() });
    expect(h).toContain("12월 복지포인트");
    expect(h).toContain("직원 3명 복지포인트");
    expect(h).not.toContain("복리후생비 3건");
    expect(Object.keys(readEdits(JSON.parse(JSON.stringify(e))))).toHaveLength(2);
  });
  it("묶음 열쇠는 자금항목 + 그 주 금요일: 다음 주 같은 항목 묶음에는 붙지 않는다(땜빵 조사 묶음 2)", () => {
    const m = model();
    const base = m.payouts[0]!;
    m.payouts = [...m.payouts, ...[1, 2, 3].map((i) => ({ ...base, id: `w${i}`, client: `직원${i}`, amount: 100_000, request: null, checked: true, key: `plan:00000009${i}-2026120300`, item: "114", itemName: "복리후생비" }))];
    const key = paygKey(m, "114");
    expect(key).toBe(`114@${m.fourWeeks.payDate}`);
    const e = setRow(m, {}, "payg", key, { name: "12월 복지포인트" }, now);
    expect(renderCeoWeek(applyEdits(m, e), { added: new Set() })).toContain("12월 복지포인트");
    const next = { ...m, fourWeeks: { ...m.fourWeeks, payDate: "2099-01-02" } };
    const h = renderCeoWeek(applyEdits(next, e), { added: new Set() });
    expect(h).not.toContain("12월 복지포인트");
    expect(h).toContain("복리후생비 3건");
    expect(editStatus(next, e).map((x) => x.state)).toEqual(["자료에 없음"]);
  });
});

describe("묶음 줄 고친 값은 묶음이 있을 때만(중복 계산 묶음 9, M16)", () => {
  it("같은 항목이 3건 → 2건이 되면 묶음 줄이 없으므로 고친 이름을 「자료에 없음」으로 보고 붙이지 않는다", () => {
    const m = model();
    const base = m.payouts[0]!;
    const w = (i: number) => ({ ...base, id: `w${i}`, client: `직원${i}`, amount: 100_000, request: null, checked: true, key: `plan:00000009${i}-2026120300`, item: "114", itemName: "복리후생비" });
    m.payouts = [...m.payouts, w(1), w(2), w(3)];
    const e = setRow(m, {}, "payg", paygKey(m, "114"), { name: "12월 복지포인트" }, now);
    const two = { ...m, payouts: m.payouts.filter((p) => p.id !== "w3") };
    expect(editStatus(two, e).map((x) => x.state)).toEqual(["자료에 없음"]);
    expect(renderCeoWeek(applyEdits(two, e), { added: new Set() })).not.toContain("12월 복지포인트");
  });
});

describe("mergeEdits: 다른 탭이 저장한 고친 값을 지우지 않는다(2026-12-04 화면 점검)", () => {
  it("이 탭에서 바꾼 줄·지운 줄만 저장소 값에 반영", async () => {
    const { mergeEdits } = await import("./edits");
    const e = (at: string) => ({ kind: "proj", key: "k", field: "f", value: 1, orig: 0, at }) as never;
    const stored = { a: e("1"), b: e("2"), x: e("9") };   // x 는 다른 탭이 저장
    const old = { a: e("1"), b: e("2") };
    const next = { a: e("5"), c: e("6") };                // a 바꿈, b 지움, c 새로
    expect(Object.keys(mergeEdits(stored, old, next)).sort()).toEqual(["a", "c", "x"]);
    expect(mergeEdits(stored, old, next).a).toMatchObject({ at: "5" });
  });
});

// 코덱스 검토 보고 M08(2026-12-16): 본부 이름이 겹쳐도(A본부·AB본부) 한 팀은 한 본부에만 넣는다(가장 길게 맞는 본부). 회사 인원이 두 번 세지지 않게.
describe("본부·팀 겹침", () => {
  it.each([2027, 2030])("팀은 가장 길게 맞는 본부 하나에만 들어간다(%i년)", async () => {
    const { renderCeoMonth } = await import("./docs");
    const m = makeSample();
    m.teams = [{ id: "t1", name: "AB1팀", targetYear: 0, actualYtd: 0, actualMonth: 0, profitYtd: 0, profitMonth: 0 }];
    const z = { revenue: 0, cost: 0, sga: 0, salary: 0, heads: 0 };
    m.deptPL = [
      { id: "t1", name: "AB1팀", team: true, month: z, ytd: { revenue: 100_000_000, cost: 0, sga: 0, salary: 10_000_000, heads: 1 } },
      { id: "h1", name: "A본부", team: false, month: z, ytd: { revenue: 0, cost: 0, sga: 0, salary: 0, heads: 1 } },
      { id: "h2", name: "AB본부", team: false, month: z, ytd: { revenue: 0, cost: 0, sga: 0, salary: 0, heads: 1 } },
    ];
    const h = renderCeoMonth(m, { added: new Set() }).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    expect(h).toContain("AB본부 합계");
    expect(h).not.toContain("A본부 합계");
    expect(h).toMatch(/회사 전체 인원은 AB본부 합계 .* 2\.0명/);
  });
});

it("고치는 창을 연 사이 다른 기기에서 온 값은 손대지 않은 칸이면 남는다", () => {
  const m = model(), p = m.payouts[0]!, k = p.key!, id = (f: string) => editId("pay", k, f), later = new Date(now.getTime() + 60_000);
  const theirs = (v: number) => setRow(m, {}, "pay", k, { amount: v }, new Date(now.getTime() + 30_000));
  // 창을 열 때 금액을 고친 적이 없었다: 내용만 고쳐 저장한다.
  const a = mergeEdits(theirs(7), {}, setRow(m, {}, "pay", k, { amount: p.amount, what: "고친 내용" }, later));
  expect([a[id("amount")]?.value, a[id("what")]?.value]).toEqual([7, "고친 내용"]);
  // 창을 열 때 금액이 5로 고쳐져 있었고 그사이 7이 왔다.
  const open = setRow(m, {}, "pay", k, { amount: 5 }, now);
  const b = mergeEdits(theirs(7), open, setRow(m, open, "pay", k, { amount: 5, what: "고친 내용" }, later));
  expect([b[id("amount")]?.value, b[id("what")]?.value]).toEqual([7, "고친 내용"]);
});
