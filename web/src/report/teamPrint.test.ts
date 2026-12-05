import { describe, expect, it } from "vitest";
import { makeSample } from "../mock/sample";
import { renderTeam } from "./docs";

// 2026-12-04 제안서 16번: 팀장 보고에서 팀장이 할 일(확인 필요 사항)을 1번으로, 비용 0원인 달 영업이익률은 「–」.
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
  it("이번 달 비용(원가+판관비)이 0원이면 영업이익률 「–」(100.0% 아님)", () => {
    const d = { id: t.id, name: t.name, month: { revenue: 5_000_000, cost: 0, sga: 0 }, ytd: { revenue: 9_000_000, cost: 3_000_000, sga: 1_000_000 } };
    const h = renderTeam({ ...m, deptPL: [d as never] }, t.id);
    const row = h.match(/<tr><td[^>]*>영업이익률<\/td>(.*?)<\/tr>/)?.[1] ?? "";
    expect(row).not.toContain("100.0");
    const [mo, ytd] = txt(row).trim().split(" ");
    expect(mo).toBe("–");
    expect(ytd).toBe("55.6%");   // 누계는 그대로 셈((9−3−1)÷9)
  });
});
