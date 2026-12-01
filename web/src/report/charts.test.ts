// 그림 글씨가 선과 겹치지 않게(사용자 2026-12-01).
import { describe, it, expect } from "vitest";
import { lineChart } from "./charts";

describe("꺾은선 「가장 적음」 이름표", () => {
  it("낮은 곳 뒤로 같은 높이 선이 이어져도 이름표가 선 위에 놓이지 않는다", () => {
    const v = [5, 5, 3, 3, 3, 3, 4, 4].map((x) => x * 1e8);
    const h = lineChart({ label: "t", x: v.map((_, i) => `${i}`), series: [{ label: "확정", values: v }], low: { i: 2, text: "가장 적음 3억" } });
    const circle = h.match(/<circle cx="([\d.]+)" cy="([\d.]+)" r="4.5"/)!;
    const t = h.match(/<text x="([\d.]+)" y="([\d.]+)"[^>]*>가장 적음/)!;
    const lineY = +circle[2], textY = +t[2];
    expect(textY - 11 > lineY + 1 || textY + 3 < lineY - 1).toBe(true);   // 글자 칸이 선 높이를 지나지 않음
    expect(h).toContain('paint-order="stroke"');
  });
});
