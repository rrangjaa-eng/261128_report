import { describe, expect, it } from "vitest";
import { makeSample } from "../mock/sample";
import { renderTeam } from "./docs";

// 2026-12-04 제안서 16번: 팀장 보고에서 팀장이 할 일(확인 필요 사항)을 1번으로, 비용 0원인 달 영업이익률은 「—」.
const txt = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("팀장 보고 순서와 영업이익률", () => {
  const m = makeSample();
  const t = m.teams[0]!;
  it("확인 필요 사항이 1번, 팀 손익 2번, 프로젝트 수익률 3번", () => {
    const h = txt(renderTeam(m, t.id));
    const a = h.indexOf("1. 확인 필요 사항"), b = h.indexOf("2. 팀 손익"), c = h.indexOf("3. 프로젝트 수익률");
    expect(a).toBeGreaterThan(0);
    expect(a).toBeLessThan(b);
    expect(b).toBeLessThan(c);
  });
  it("이번 달 비용(원가+판관비)이 0원이면 영업이익률 「—」(100.0% 아님)", () => {
    const d = { id: t.id, name: t.name, month: { revenue: 5_000_000, cost: 0, sga: 0 }, ytd: { revenue: 9_000_000, cost: 3_000_000, sga: 1_000_000 } };
    const h = renderTeam({ ...m, deptPL: [d as never] }, t.id);
    const row = h.match(/<tr><td[^>]*>영업이익률<\/td>(.*?)<\/tr>/)?.[1] ?? "";
    expect(row).not.toContain("100.0");
    const [mo, ytd] = txt(row).trim().split(" ");
    expect(mo).toBe("—");
    expect(ytd).toBe("55.6%");   // 누계는 그대로 셈((9−3−1)÷9)
  });
  it("기간 끝은 그 달 말일(기준일이 다음 달이어도), 잠정이면 달·누계 칸에 * 와 잠정 안내(2026-12-07 제안서 18번)", () => {
    const x = makeSample();
    x.asOf = "2026-12-07"; x.monthSales = { ...x.monthSales, month: "2026-11", complete: true };
    x.profit.month = { ...x.profit.month, complete: true, provisional: true }; x.profit.ytd = { ...x.profit.ytd, complete: true, provisional: true };
    x.deptPL = [{ id: x.teams[0]!.id, name: x.teams[0]!.name, month: { revenue: 5, cost: 1, sga: 1 }, ytd: { revenue: 9, cost: 3, sga: 1 } } as never];
    const h = txt(renderTeam(x, x.teams[0]!.id));
    expect(h).toContain("2026. 11. 1. ~ 2026. 11. 30.");
    expect(h).toContain("구분 11월* 올해 누계*");
    expect(h).toContain("* 결산 전 잠정치");
    x.profit.month.provisional = false; x.profit.ytd.provisional = false;
    const done = txt(renderTeam(x, x.teams[0]!.id));
    expect(done).toContain("구분 11월 올해 누계 ");
    expect(done).not.toContain("* 결산 전 잠정치");
    x.asOf = "2026-11-20";
    expect(txt(renderTeam(x, x.teams[0]!.id))).toContain("2026. 11. 1. ~ 2026. 11. 20.");
  });
});
