// 경영관리 보고 근거 묶음(사용자 2026-12-17): 대표 보고 숫자마다 근거 묶음 하나, 화면에만 보이는 설명, 고른 것만 인쇄할 요약.
import { describe, it, expect } from "vitest";
import { makeSample } from "../mock/sample";
import { renderCeoWeek, renderCeoMonth, renderCeoYear, renderTeam } from "./docs";
import { renderMgmtWeek, renderMgmtMonth, renderMgmtYear, renderMgmtTeam, type MgmtDoc } from "./mgmtDocs";
import { pickSummary, tocHtml } from "./mgmtPick";
import { collectFigures } from "./format";
import type { ReportModel } from "./model";
import type { CashEvent } from "../calc/cashflow";
import { BUDGET_CAT } from "../calc/budget";
import { toExpected } from "./fromCalcUtil";

const st = { added: new Set<string>() };
function docs(m: ReportModel): Record<string, MgmtDoc> {
  const team = m.teams[0]!.id;
  const run = (ceoDraw: () => string, mg: (c: { ceo: ReturnType<typeof collectFigures>["figs"]; edits: never[]; missing: string[] }) => MgmtDoc) =>
    mg({ ceo: collectFigures(ceoDraw).figs, edits: [], missing: [] });
  return {
    week: run(() => renderCeoWeek(m, st), (c) => renderMgmtWeek(m, st, c)),
    month: run(() => renderCeoMonth(m, st), (c) => renderMgmtMonth(m, c)),
    year: run(() => renderCeoYear(m, st), (c) => renderMgmtYear(m, c)),
    team: run(() => renderTeam(m, team), (c) => renderMgmtTeam(m, team, c)),
  };
}
const sectionOf = (html: string, id: string) => {
  const i = html.indexOf(`id="mgb-${id}"`);
  const j = html.indexOf(`<section class="mg-basis`, i + 1);
  return i < 0 ? "" : html.slice(i, j < 0 ? undefined : j);
};

describe("경영관리 보고 근거 묶음", () => {
  const all = docs(makeSample());

  it("네 보고 모두: 근거가 있는 대표 보고 숫자(대조 항목)는 빠짐없이 어느 한 근거 묶음에 들어 있다", () => {
    for (const [k, d] of Object.entries(all)) {
      expect(d.bases.length, k).toBeGreaterThan(0);
      const covered = new Set(d.bases.flatMap((b) => b.refs));
      // 근거 없음(mgmt null)은 붙임 1 대조표에 「근거 없음」으로만 나온다(예: 건별 자료가 없는 달).
      expect(d.rec.filter((r) => r.mgmt != null && !covered.has(r.ref)).map((r) => r.ref), k).toEqual([]);
    }
  });

  it("근거 묶음 번호는 문서 안에서 겹치지 않고, 문서에 그 자리(id)가 있다", () => {
    for (const [k, d] of Object.entries(all)) {
      const ids = d.bases.map((b) => b.id);
      expect(new Set(ids).size, k).toBe(ids.length);
      for (const id of ids) expect(d.html, `${k} ${id}`).toContain(`id="mgb-${id}"`);
    }
  });

  it("묶음마다 대표에게 설명할 글이 있고, 그 글은 화면에만(no-print) 있다", () => {
    for (const [k, d] of Object.entries(all)) for (const b of d.bases) {
      expect(b.say.trim(), `${k} ${b.id}`).not.toBe("");
      expect(b.sum.trim(), `${k} ${b.id}`).not.toBe("");
      const sec = sectionOf(d.html, b.id);
      expect(sec, `${k} ${b.id}`).toMatch(/<aside class="mg-say no-print"/);
    }
  });

  it("설명 글에는 실제 숫자가 들어간다(금요일 출금: 건수·합계)", () => {
    const pay = all.week!.bases.find((b) => b.id === "w-pay")!;
    expect(pay.say).toMatch(/\d+건/);
    expect(pay.say).toMatch(/\d+(억|만)/);
    expect(pay.asks.length).toBeGreaterThan(0);
  });

  it("건별 줄은 줄 하나만 골라 인쇄할 수 있게 열쇠(data-pick)와 묶음의 줄 목록을 갖는다", () => {
    const d = all.year!;
    const proj = d.bases.find((b) => b.id === "y-proj")!;
    expect(proj.rows.length).toBeGreaterThan(0);
    for (const r of proj.rows) expect(d.html).toContain(`data-pick="${r.key}"`);
  });
});

describe("프로젝트 남은 예산 예상 출금 근거(사용자 2026-12-17 질문)", () => {
  it("주간: 프로젝트마다 한 줄(코드·이름·금액), 합계 = 4주 안 남은 예산 예상 출금 합", () => {
    const m = makeSample();
    const d = docs(m).week!;
    const b = d.bases.find((x) => x.id === "w-budget")!;
    expect(b).toBeTruthy();
    const want = m.fourWeeks.expected.filter((e) => e.cat === "프로젝트 남은 예산");
    expect(b.rows.map((r) => r.amount).reduce((a, x) => a + x, 0)).toBe(want.reduce((a, e) => a + e.amount, 0));
    const sec = sectionOf(d.html, "w-budget");
    expect(sec).toContain("P2604");
    expect(sec).toContain("15,400,000");
  });

  it("월간·연간: 남은 예산 예상 출금을 프로젝트·달별로 보이고 계산식(how)을 함께 적는다", () => {
    const m = makeSample();
    // 실제 길: calc/budget.ts 의 예상 출금(CashEvent) → toExpected(id 는 rid 로 바뀜) → 근거 묶음. id 글자 꼴에 기대지 않는다.
    const how = "예산 3,000,000원 − 장부 원가 2,000,000원 = 남은 예산 1,000,000원. 부가세 10.0%";
    const ev = (n: number, date: string, amount: number): CashEvent => ({ id: `budget:P2604:${n}`, project: "P2604", date, direction: "out", amount, source: "budget", label: "[P2604] 축제 남은 예산", cat: BUDGET_CAT, how });
    m.expectedAll = [ev(1, "20270129", 1_100_000), ev(2, "20270226", 550_000)].map(toExpected);
    const all = docs(m);
    for (const [k, id] of [["month", "m-budget"], ["year", "y-budget"]] as const) {
      const b = all[k]!.bases.find((x) => x.id === id)!;
      expect(b, k).toBeTruthy();
      const sec = sectionOf(all[k]!.html, id);
      expect(sec, k).toContain("P2604");
      expect(sec, k).toContain("남은 예산 1,000,000원");
      expect(b.rows.map((r) => r.key), k).toEqual([`${id}:P2604`]); // 두 번 나눠 나가도 프로젝트 한 줄
      expect(sec, k).not.toMatch(/(?<![\w-])budget[_:]/); // 안쪽 id 가 화면·설명에 나오지 않음
    }
  });
});

describe("고른 것만 인쇄: 요약 표와 목차", () => {
  const d = docs(makeSample()).week!;
  it("요약 표는 고른 묶음만, 대표 보고 숫자·근거 합계·대조·한 줄 요약을 보인다", () => {
    const html = pickSummary(d.bases, d.rec, new Map([["w-pay", "all"]]));
    expect(html).toContain("고른 근거 요약");
    expect(html).toContain(d.bases.find((b) => b.id === "w-pay")!.sum);
    expect(html).toContain("일치");
    expect(html).not.toContain(d.bases.find((b) => b.id === "w-sales")!.sum);
  });
  it("줄만 고르면 그 줄들의 합과 줄 수를 요약에 쓴다", () => {
    const b = d.bases.find((x) => x.rows.length >= 2)!;
    const [r0, r1] = b.rows;
    const html = pickSummary(d.bases, d.rec, new Map([[b.id, new Set([r0!.key])]]));
    expect(html).toContain("1줄");
    expect(html).toContain(r0!.amount.toLocaleString("ko-KR"));
    expect(html).not.toContain(`>${r1!.label}<`);
  });
  it("목차는 모든 묶음을 번호 순으로, 고르기 칸과 이동 단추를 갖고 화면에만 보인다", () => {
    const html = tocHtml(d.bases, d.rec, new Map());
    expect(html).toMatch(/class="mg-toc no-print"/);
    for (const b of d.bases) {
      expect(html).toContain(`data-basis="${b.id}"`);
      expect(html).toContain(`data-go="mgb-${b.id}"`);   // 주소(#mgmt/…)를 바꾸지 않고 그 자리로 내린다
    }
  });
});
