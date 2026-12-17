// 그림 글씨가 선과 겹치지 않게(사용자 2026-12-01).
import { describe, it, expect } from "vitest";
import { lineChart, bulletChart, columnsChart, FS, textW } from "./charts";

describe("꺾은선 「가장 적음」 이름표", () => {
  it("낮은 곳 뒤로 같은 높이 선이 이어져도 이름표가 선 위에 놓이지 않는다", () => {
    const v = [5, 5, 3, 3, 3, 3, 4, 4].map((x) => x * 1e8);
    const h = lineChart({ label: "t", x: v.map((_, i) => `${i}`), series: [{ label: "확정", values: v }], low: { i: 2, text: "가장 적음 3억" } });
    const circle = h.match(/<circle cx="([\d.]+)" cy="([\d.]+)" r="4.5"/)!;
    const t = h.match(/<text x="([\d.]+)" y="([\d.]+)"[^>]*>가장 적음/)!;
    const lineY = +circle[2], textY = +t[2];
    expect(textY - FS > lineY + 1 || textY + 3 < lineY - 1).toBe(true);   // 글자 칸이 선 높이를 지나지 않음
    expect(h).toContain('paint-order="stroke"');
  });
});

describe("자금 그림 「정기예금 포함」 선(사용자 2026-12-01)", () => {
  it("검정 점선·네모 점으로 그리고 범례에 이름이 나온다, 값이 없는 달은 끊는다", () => {
    const h = lineChart({ label: "t", x: ["1월", "2월", "3월"], series: [{ label: "월말 잔액", values: [3e8, 2e8, 2.5e8] }, { label: "정기예금 포함", values: [5e8, 4e8, null], dotted: true }] });
    expect(h).toContain('stroke-dasharray="0.1 4"');
    expect(h).toContain(">정기예금 포함</text>");
    expect((h.match(/<rect x="[\d.]+" y="[\d.]+" width="5" height="5"/g) ?? []).length).toBe(3);   // 점 2개 + 범례 1개
    expect(h).not.toContain("#6b6b6b\" stroke-width=\"2\" stroke-dasharray=\"0.1");   // 회색 아님(흑백 인쇄)
  });
});

import { tickLabels } from "./charts";
describe("눈금 글자", () => {
  it("값이 거의 일정해도 눈금 글자가 겹치지 않음(「2.4억」 반복 고침)", () => {
    const t = tickLabels([240_000_000, 240_500_000, 241_000_000, 241_500_000, 242_000_000]);
    expect(new Set(t).size).toBe(5);
    expect(t[0]).toBe("2.4억");
  });
  it("간격이 넉넉하면 예전 그대로", () => {
    expect(tickLabels([0, 100_000_000, 200_000_000])).toEqual(["0", "1억", "2억"]);
  });
});

describe("lineChart x 글씨", () => {
  it("끝 글씨와 바로 앞 정기 글씨가 겹치면 앞 것을 뺀다(12/26·12/27)", async () => {
    const { lineChart } = await import("./charts");
    const x = Array.from({ length: 23 }, (_, i) => `12/${5 + i}`);   // 12/5 ~ 12/27, 7일마다 → 12/5·12/12·12/19·12/26 + 끝 12/27
    const svg = lineChart({ label: "t", x, xEvery: 7, series: [{ label: "a", values: x.map(() => 1) }] });
    expect(svg).toContain(">12/27<"); expect(svg).toContain(">12/19<"); expect(svg).not.toContain(">12/26<");
  });
  it("떨어져 있으면 둘 다 보인다", async () => {
    const { lineChart } = await import("./charts");
    const x = Array.from({ length: 28 }, (_, i) => `d${i}`);
    const svg = lineChart({ label: "t", x, xEvery: 7, series: [{ label: "a", values: x.map(() => 1) }] });
    expect(svg).toContain(">d21<"); expect(svg).toContain(">d27<");
  });
});

import { stackBar } from "./charts";
describe("올해 전망 쌓은 막대(확정 · 확보 · 목표까지)", () => {
  it("세 번째 칸 「목표까지 나머지」는 빗금 없이 흰 칸 — 빗금은 어림(새 일감)처럼 읽혀 쓰지 않는다", () => {
    const h = stackBar({ label: "t", parts: [{ label: "확정", value: 30 }, { label: "확보", value: 10 }, { label: "목표까지 나머지", value: 10 }], target: { label: "목표", value: 50 } });
    expect(h).not.toContain("sb-hatch");
    const fills = [...h.matchAll(/<rect [^>]*fill="([^"]+)" stroke=/g)].map((m) => m[1]);
    expect(fills.slice(0, 3)).toEqual(["#3a3a3a", "#a8a8a8", "#fff"]);   // 막대 세 칸(뒤는 같은 색 범례)
  });
});

describe("그림 글씨는 인쇄 최소 9pt(STANDARD 5절, 2026-12-17)", () => {
  it("모든 그림의 글자 크기는 12 이상(종이 본문 너비에서 거의 1:1로 그려짐)", () => {
    const outs = [
      lineChart({ label: "a", x: ["1", "2", "3"], series: [{ label: "확정", values: [1e8, 2e8, 3e8] }, { label: "예상", values: [null, 2e8, 4e8] }] }),
      bulletChart({ label: "b", rows: [{ name: "1팀", value: 1e8, target: 2e8, note: "50%" }] }),
      columnsChart({ label: "c", x: ["1월"], a: { label: "매출", values: [1e8] }, b: { label: "이익", values: [1e7] } }),
      stackBar({ label: "d", parts: [{ label: "확정", value: 1e8 }], target: null }),
    ];
    for (const h of outs) for (const m of h.matchAll(/font-size="([\d.]+)"/g)) expect(+m[1]!).toBeGreaterThanOrEqual(12);
  });
});

describe("그림 왼쪽 글씨가 잘리지 않는다(2026-12-17 리뷰: 글씨 12로 키운 뒤 「5,000만」 눈금)", () => {
  const starts = (h: string) => [...h.matchAll(/<text x="([\d.-]+)"[^>]*text-anchor="end"[^>]*>([^<]+)</g)].map((m) => +m[1]! - textW(m[2]!));
  it("꺾은선·기둥: 눈금 글씨 왼쪽 끝이 그림 안(0 이상)", () => {
    const vals = [-4.5e7, 1.2e7, 4.8e7];
    for (const h of [lineChart({ label: "a", x: ["1", "2", "3"], series: [{ label: "확정", values: vals }] }),
      columnsChart({ label: "c", x: ["1월", "2월", "3월"], a: { label: "매출", values: vals }, b: { label: "이익", values: vals } })]) {
      const s = starts(h);
      expect(s.length).toBeGreaterThan(2);
      for (const x of s) expect(x).toBeGreaterThanOrEqual(0);
    }
  });
  it("막대: 긴 팀 이름도 왼쪽 끝이 그림 안", () => {
    const h = bulletChart({ label: "b", rows: [{ name: "기획본부 사업개발팀", value: 1e8, target: 2e8, note: "50%" }] });
    for (const x of starts(h)) expect(x).toBeGreaterThanOrEqual(0);
  });
  it("막대: 아주 긴 이름은 그림 폭 1/3 안에서 줄임표, 막대 자리는 남는다(전체 이름은 title)", () => {
    const long = "가".repeat(40);
    const h = bulletChart({ label: "b", rows: [{ name: long, value: 1e8, target: 2e8, note: "50%" }] });
    for (const x of starts(h)) expect(x).toBeGreaterThanOrEqual(0);
    const rect = /<rect x="([\d.]+)" y="[\d.]+" width="[\d.]+" height="13"/.exec(h)!;
    expect(+rect[1]!).toBeLessThanOrEqual(680 / 3 + 1);
    expect(h).toContain("…</text>");
    expect(h).toContain(`<title>${long} 실적`);
  });
});
