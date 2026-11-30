import { describe, it, expect } from "vitest";
import { makeSample } from "../mock/sample";
import { renderCeoMonth, renderCeoWeek, renderCeoYear, renderOwn, renderTeam, projection, payoutsOf } from "./views";
import { parseHash } from "./app";
import { sum } from "./derive";

const st = () => ({ added: new Set<string>() });
const refs = (h: string) => [...h.matchAll(/href="#own\/([^"]+)"/g)].map((x) => x[1]);
const ids = (h: string) => new Set([...h.matchAll(/id="r-([^"]+)"/g)].map((x) => x[1]));

describe("보고 화면 시안", () => {
  it("대표·팀장 보고의 모든 숫자·글자 링크는 본인 화면에 그 항목이 있다", () => {
    const m = makeSample();
    const own = ids(renderOwn(m, st()));
    const all = [renderCeoWeek(m, st()), renderCeoMonth(m, st()), renderCeoYear(m, st()), ...m.teams.map((t) => renderTeam(m, t.id)), renderOwn(m, st())].flatMap(refs);
    expect(all.length).toBeGreaterThan(50);
    expect(all.filter((r) => !own.has(r))).toEqual([]);
  });

  it("팀장 화면에는 자금 숫자와 다른 팀이 없다", () => {
    const m = makeSample();
    for (const t of m.teams) {
      const h = renderTeam(m, t.id).replace(/<select[\s\S]*?<\/select>/, "");   // 팀 고르기 칸(인쇄 안 됨)은 뺌
      for (const o of m.teams.filter((x) => x.id !== t.id)) expect(h).not.toContain(o.name);
      for (const w of ["잔액", "출금", "미수금", "들어올", "나갈", "자금"]) expect(h).not.toContain(w);
      for (const p of m.projects.filter((p) => p.teamId !== t.id)) expect(h).not.toContain(p.name);
    }
  });

  it("출금 체크를 풀거나 지급 요청을 더하면 4주 잔액이 바뀐다", () => {
    const m = makeSample();
    const s = st();
    const base = projection(m, s);
    m.payouts[0].checked = false;
    expect(projection(m, s).weeks[3].end).toBe(base.weeks[3].end + m.payouts[0].amount);
    s.added.add("q1");
    expect(projection(m, s).payTotal).toBe(base.payTotal - m.payouts[0].amount + m.unplannedRequests[0].amount);
    expect(renderCeoWeek(m, s)).toContain("req-q1");
    expect(payoutsOf(m, s).filter((p) => p.checked)).toHaveLength(m.payouts.length);
  });

  it("가짜 숫자끼리 맞다: 팀 합 = 이번 달 매출, 근거 전표 합 = 그 숫자, 달말 잔액 이어짐", () => {
    const m = makeSample();
    expect(m.teams.reduce((a, t) => a + t.actualMonth, 0)).toBe(m.monthSales.sales);
    expect(m.teams.reduce((a, t) => a + t.actualYtd, 0)).toBe(m.profit.ytd.revenue);
    expect(m.trades.sales.reduce((a, t) => a + t.month, 0)).toBe(m.monthSales.sales);
    expect(sum(m.lastMonth.inItems)).toBe(m.lastMonth.inTotal);
    const nov = m.yearMonths.find((f) => f.month === m.lastMonth.month)!;
    expect([nov.in, nov.out]).toEqual([m.lastMonth.inTotal, m.lastMonth.outTotal]);
    const amount = (ref: string) => {
      const [k, id] = ref.split("-");
      const xs: Record<string, { id: string; amount?: number; balance?: number; actualCost?: number }[]> =
        { pay: m.payouts, ar: m.overdue, proj: m.projects, in: m.lastMonth.inItems, out: m.lastMonth.outItems, acct: m.accounts };
      const x = xs[k].find((y) => y.id === id)!;
      return x.amount ?? x.balance ?? x.actualCost;
    };
    const cost = (k: "month" | "ytd") => m.costAccounts.reduce((a, c) => a + c[k], 0);
    expect([cost("month"), cost("ytd")]).toEqual([m.profit.month.cost, m.profit.ytd.cost]);
    for (const c of m.costAccounts) {
      expect(c.code.endsWith("00")).toBe(true);
      if (c.subs.length) expect(c.subs.reduce((a, x) => a + x.ytd, 0)).toBe(c.ytd);
      for (const x of c.subs) expect([x.code.slice(0, 3), x.code.endsWith("00")]).toEqual([c.code.slice(0, 3), false]);
    }
    for (const [r, ls] of Object.entries(m.evidence)) expect(sum(ls)).toBe(amount(r));
  });

  it("미확정 기간은 '아직 다 안 들어옴'", () => {
    const m = makeSample();
    expect(renderCeoWeek(m, st())).toContain("마감 전");
    m.monthSales.complete = true;
    expect(renderCeoWeek(m, st())).not.toContain("마감 전");
  });

  it("주소 읽기", () => {
    expect(parseHash("#own/proj-P2611")).toEqual({ screen: "own", arg: "proj-P2611" });
    expect(parseHash("#team/t2")).toEqual({ screen: "team", arg: "t2" });
    expect(parseHash("")).toEqual({ screen: "data", arg: "" });
    expect(parseHash("#zzz").screen).toBe("data");
  });

  it("글자는 이스케이프된다", () => {
    const m = makeSample();
    m.payouts[0].client = "<b>x</b>";
    expect(renderCeoWeek(m, st())).not.toContain("<b>x</b>");
  });
});

describe("지급 요청 대조", () => {
  it("금요일 출금마다 지급요청서 대조 결과: 요청자·날, 요청서 없음, 금액 다름", () => {
    const m = makeSample();
    const own = renderOwn(m, { added: new Set() });   // 요청자·날·요청 금액(원)은 본인 확인표에
    expect(own).toContain("요청서 없음");
    expect(own).toContain("요청 금액 12,100,000");
    expect(own).toContain("김민수 <span class=\"nowrap\">11/24</span>");
    const h = renderCeoWeek(m, { added: new Set() });   // 대표 보고엔 지급요청서 칸 없음(사용자 2026-11-30)
    expect(h).toContain(">연말 시상식</a></td><td>시상식 음향</td>");   // 프로젝트(코드로 찾은 이름)와 상세를 나눠서
    expect(h).not.toContain("지급요청서");
    expect(renderCeoWeek(m, { added: new Set() })).not.toContain("확인 필요 사항");   // 대표 보고엔 확인 필요 사항 없음(사용자 2026-11-30)
  });
});

describe("프로젝트 예산", () => {
  it("남은 예산·예산 넘음·끝날 때 예상 원가(옛 규칙)", async () => {
    const { projectBudget } = await import("./derive");
    const m = makeSample();
    const p = (id: string) => projectBudget(m.projects.find((x) => x.id === id)!);
    expect(p("P2604")).toMatchObject({ remain: 14_000_000, over: 0, endCost: 262_000_000 });
    expect(p("P2611")).toMatchObject({ remain: 0, over: 14_000_000, endCost: 182_000_000 });
    expect(p("P2601")).toMatchObject({ remain: 0, endCost: 133_000_000 });   // 끝난 프로젝트는 쓴 돈만
    expect(renderOwn(m, { added: new Set() })).toContain("예산 넘음 14,000,000");
  });
  it("예상 금액은 확정 잔액에 들어가지 않고 따로 쌓인다", () => {
    const m = makeSample();
    const pj = projection(m, { added: new Set() });
    const net = m.fourWeeks.expected.reduce((a, e) => a + (e.kind === "들어옴" ? e.amount : -e.amount), 0);
    expect(pj.weeks[3].endExp - pj.weeks[3].end).toBe(net);
    m.fourWeeks.expected = [];
    expect(projection(m, { added: new Set() }).weeks[3].end).toBe(pj.weeks[3].end);
  });
});

describe("대표가 한 번에 알아보는 보고", () => {
  it("금액은 억·만 원, 여유 = 가장 적을 때 잔액 − 최소 보유현금", async () => {
    const { eok } = await import("./format");
    expect(eok(447_700_000)).toBe("4억 4,770만");
    expect(eok(84_100_000)).toBe("8,410만");
    expect(eok(100_000_000)).toBe("1억");
    expect(eok(-12_345_678)).toBe("−1,235만");
    expect(eok(0)).toBe("0");
    expect(eok(5_000)).toBe("5,000원");
    const m = makeSample();
    const pj = projection(m, { added: new Set() });
    const h = renderCeoWeek(m, { added: new Set() });
    expect(h).toContain(eok(pj.low.balance));
    expect(h).toContain("늘 남겨 둘 돈 1억원 포함");
    expect(h.replace(/<title>[^<]*<\/title>/g, "")).not.toMatch(/\d{1,3},\d{3},\d{3}/);   // 원 단위 9자리 숫자가 보고서 글에 없음(그림에 올리면 나오는 것만 원 단위)
  });
  it("최소 보유현금보다 적어지면 판단이 '모자람'이고 확인 필요 사항에 오른다", () => {
    const m = makeSample();
    m.minCash = 400_000_000;
    const h = renderCeoWeek(m, { added: new Set() });
    expect(h).toContain("<b>모자람.</b>");

  });
});

describe("지급요청서 사유 나누기", () => {
  it("[코드]는 프로젝트 코드로 찾고, 못 찾으면 코드 그대로, 대괄호가 없으면 상세만", async () => {
    const { splitReason } = await import("./docs");
    const m = makeSample();
    expect(splitReason(m, "[P2611] 시상식 조명")).toEqual({ id: "P2611", project: "연말 시상식", detail: "시상식 조명" });
    expect(splitReason(m, "[X999] 기타")).toEqual({ id: null, project: "X999", detail: "기타" });
    expect(splitReason(m, "사무실 임차료")).toEqual({ id: null, project: "", detail: "사무실 임차료" });
  });
});
