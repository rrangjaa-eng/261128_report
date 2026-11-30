import { describe, it, expect } from "vitest";
import { renderIntegrity } from "./view";
import type { IntegrityReport } from "./calc/integrity";

const rep = (o: Partial<IntegrityReport> = {}): IntegrityReport => ({
  checks: [
    { id: "trial-balance", status: "fail", title: "시산표와 계정 잔액", detail: "2개 계정이 다릅니다." },
    { id: "voucher-balanced", status: "ok", title: "전표 차변·대변 합", detail: "모두 같습니다." },
    { id: "count-match", status: "unknown", title: "받은 줄 수", detail: "모름" },
    { id: "freshness", status: "ok", title: "분개장 최신 여부", detail: "d" },
  ],
  mismatches: [
    { account: "26000", name: "차입<금>", kind: "부채", computed: 300, trial: -500, diff: 800, flip: true },
    { account: "12000", name: "", kind: null, computed: 0, trial: null, diff: null, flip: false },
  ],
  flip: { matched: 1, of: 2, kinds: { 부채: 1 } },
  duplicates: 3, unreadable: [{ source: "분개장", reason: "차변 금액을 읽을 수 없음: x" }],
  meta: { asOf: "20261127", asOfFrom: "조회 조건(end_date)", openingPart: "bsflist_01", journalLines: 10 },
  ...o,
});

describe("정합성 점검 칸", () => {
  it("점검마다 한 줄: 통과/어긋남/확인 못 함", () => {
    const h = renderIntegrity(rep());
    expect(h).toContain("정합성 점검");
    expect(h.match(/class="check is-/g)?.length).toBe(6);  // 4 + 중복 + 못 읽은 줄
    expect(h).toContain("어긋남");
    expect(h).toContain("통과");
    expect(h).toContain("확인 못 함");
    expect(h).toContain("2026-11-27");
  });
  it("어긋난 계정 표(펼치기)와 부호 반대 비율", () => {
    const h = renderIntegrity(rep());
    expect(h).toContain("<details");
    expect(h).toContain("차입&lt;금&gt;");
    expect(h).toContain("-500");
    expect(h).toContain("800");
    expect(h).toMatch(/2개 중 1개\(50%\)/);
  });
  it("표는 30줄까지", () => {
    const many = Array.from({ length: 45 }, (_, i) => ({ account: String(10000 + i), name: "", kind: "자산" as const, computed: i, trial: 0, diff: i, flip: false }));
    const h = renderIntegrity(rep({ mismatches: many }));
    expect(h.match(/<tr class="mm/g)?.length).toBe(30);
    expect(h).toContain("45개 중 30개");
  });
  it("중복·못 읽은 줄 수", () => {
    const h = renderIntegrity(rep());
    expect(h).toContain("중복 줄");
    expect(h).toContain("3줄");
    expect(h).toContain("못 읽은 줄");
    expect(h).toContain("차변 금액을 읽을 수 없음: x");
  });
  it("어긋남이 없으면 표도 비율도 없다", () => {
    const h = renderIntegrity(rep({ mismatches: [], flip: null, duplicates: 0, unreadable: [] }));
    expect(h).not.toContain("<table");
    expect(h).not.toContain("부호");
  });
});

describe("정합성 점검 요약", () => {
  it("문제 있는 줄이 위로, 제목 줄에 개수", () => {
    const h = renderIntegrity(rep());
    const order = [...h.matchAll(/class="check is-(\w+)"/g)].map((m) => m[1]);
    expect(order).toEqual(["fail", "fail", "unknown", "note", "ok", "ok"]);
    expect(h).toContain("문제 2 · 확인 못 함 1 · 통과 2");
  });
});
