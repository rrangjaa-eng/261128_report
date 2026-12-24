// 「비용」 뜻 하나(전수 조사 묶음 7, 사용자 카드 2026-12-24): 이익 표의 비용(cost)은 원가 + 판관비 전부(감가상각비 포함, 시산표·위하고 손익계산서와 같음).
// 감가상각비(depreciation)는 「그중」 몫으로만 보인다. 예전에는 cost 에 감가상각을 빼 두고 화면마다 다시 더해(+ depreciation),
// 본인 확인표의 「비용」과 대표·경영관리 보고의 「비용」 숫자가 달랐고, 스스로 점검은 둘 중 하나만 맞아도 통과했다.
import { describe, expect, it } from "vitest";
import { profitOf } from "./derive";
import { profitTable } from "./docs";
import type { ReportModel } from "./model";

type Fs = { readFileSync(p: URL, e: "utf8"): string; readdirSync(p: URL): string[] };
const fs = (await import("node:" + "fs")) as Fs;
const dir = new URL("./", import.meta.url);

describe("이익 표 「비용」 = 원가 + 판관비 전부(감가상각 포함)", () => {
  it("영업이익 = 매출 − 비용(감가상각을 두 번 빼지 않음)", () => {
    expect(profitOf({ label: "", complete: true, revenue: 1000, cost: 700, depreciation: 50 })).toBe(300);
  });
  it("본인 확인표 손익 표: 비용 줄은 cost 그대로, 감가상각비는 「그중」 줄", () => {
    const per = { label: "11월", complete: true, revenue: 1000, cost: 700, depreciation: 50 };
    const h = profitTable({ month: per, ytd: { ...per, label: "누계" }, depreciationYear: 50 } as ReportModel["profit"], false);
    const row = (label: string) => h.match(new RegExp(`<td>${label}</td><td class="n">([^<]+)</td>`))?.[1];
    expect(row("비용\\(원가 \\+ 판관비\\)")).toBe("700");
    expect(row("그중 감가상각비")).toBe("50");
    expect(h).toContain("300");   // 영업이익
  });
  it("보고 코드에서 비용에 감가상각을 다시 더하지 않는다(+ depreciation)", () => {
    const hits: string[] = [];
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".ts") && !x.endsWith(".test.ts"))) {
      fs.readFileSync(new URL(f, dir), "utf8").split("\n").forEach((l, i) => {
        if (/\.cost\s*\+\s*[\w.?]*\.depreciation|-\s*[\w.]*\.depreciation\b/.test(l)) hits.push(`${f}:${i + 1}: ${l.trim().slice(0, 100)}`);
      });
    }
    expect(hits).toEqual([]);
  });
});
