import { describe, it, expect } from "vitest";
import { evidenceHtml, hitTable } from "./evidenceView";
import type { Check } from "./model";

const c: Check = { status: "fail", title: "가", detail: "1건 다름", evidence: { facts: [["견준 것", "A ↔ B"]], tables: [{ title: "대조", heads: ["이름", "금액(원)"], rows: [["x", 1000]] }] },
  sources: ["위하고 분개장 · 3행"], rows: [{ 이름: "x", "금액(원)": 1000, _fix: "a|b" }] };

describe("점검 근거 서랍", () => {
  it("계산 탭(판정·견준 것·결과·쓴 자료) → 근거 표 → 걸린 건", () => {
    const v = evidenceHtml(c);
    expect(v.tabs.map((t) => t.title)).toEqual(["계산", "대조", "걸린 건 1"]);
    expect(v.html).toContain("불일치"); expect(v.html).toContain("A ↔ B"); expect(v.html).toContain("1건 다름"); expect(v.html).toContain("위하고 분개장 · 3행");
    expect(v.html).toContain(`<td class="n">1,000</td>`);
  });
  it("걸린 건에서 처리용 칸(_)은 뺀다", () => {
    expect(hitTable(c)!.heads).toEqual(["이름", "금액(원)"]);
    expect(hitTable({ status: "ok", title: "나", detail: "" })).toBeNull();
  });
});
