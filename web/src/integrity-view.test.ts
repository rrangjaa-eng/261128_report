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
  links: [], nameChecks: [],
  ...o,
});

describe("정합성 점검 칸", () => {
  it("점검마다 한 줄: 통과/어긋남/확인 못 함", () => {
    const h = renderIntegrity(rep());
    expect(h).toContain("정합성 점검");
    expect(h.match(/class="check is-/g)?.length).toBe(7);  // 4 + 중복 + 못 읽은 줄 + 계정코드 표
    expect(h).toContain("불일치");
    expect(h).toContain("통과");
    expect(h).toContain("미확인");
    expect(h).toContain("2026-11-27");
  });
  it("어긋난 계정 표(펼치기)와 부호 반대 비율", () => {
    const h = renderIntegrity(rep());
    expect(h).toContain("<details");
    expect(h).toContain("차입&lt;금&gt;");
    expect(h).toContain("−500");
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
    expect(h).toContain("중복 행");
    expect(h).toContain("3행");
    expect(h).toContain("읽기 실패 행");
    expect(h).toContain("차변 금액을 읽을 수 없음: x");
  });
  it("어긋남이 없으면 표도 비율도 없다", () => {
    const h = renderIntegrity(rep({ mismatches: [], flip: null, duplicates: 0, unreadable: [] }));
    expect(h).not.toContain("<table");
    expect(h).not.toContain("부호");
  });
});

describe("잇는 키 점검·계정코드 표", () => {
  it("다 이어지면 통과, 못 이은 게 있으면 목록, 자료 없으면 확인 못 함", () => {
    const h = renderIntegrity(rep({
      links: [
        { id: "a", title: "자금계획 → 분개장 원전표", key: "원전표", ok: 3, of: 4, label: "", what: "", why: "", note: "", misses: ["plan:2 장부에 없음"] },
        { id: "b", title: "차입금현황 → 분개장", key: "cd_trade", ok: 2, of: 2, label: "", what: "", why: "", note: "", misses: [] },
        { id: "c", title: "지급 요청 → 프로젝트", key: "pro_num", ok: 0, of: 0, label: "", what: "", why: "", note: "다시 모으면 생김", misses: [] },
      ],
      nameChecks: [{ code: "11900", name: "대손<충당금>", problem: "표에 없음" }],
    }));
    expect(h).toContain("3 / 4 (75%)");
    expect(h).toContain("plan:2 장부에 없음");
    expect(h).toContain("못 이음 있음");
    expect(h).toContain("자료 없음 · 다시 모으면 생김");
    expect(h).toContain("11900 대손&lt;충당금&gt;");
  });
});

describe("정합성 점검 요약", () => {
  it("문제 있는 줄이 위로, 제목 줄에 개수", () => {
    const h = renderIntegrity(rep());
    const order = [...h.matchAll(/class="check is-(\w+)"/g)].map((m) => m[1]);
    expect(order).toEqual(["fail", "fail", "unknown", "note", "ok", "ok", "ok"]);   // 마지막 ok 는 계정코드 표
    expect(h).toContain("오류 2 · 미확인 1 · 통과 3");
  });
});

import { homeFigures } from "./view";
describe("현황 위 숫자 = 점검 칸 머리 숫자(같은 줄 목록)", () => {
  it("오류·미확인 수가 같다(못 이은 키·자료 없는 키·이름 엇갈림 포함)", () => {
    const r = rep({ links: [{ id: "a", title: "가", key: "k", ok: 1, of: 2, note: "", misses: [] }, { id: "b", title: "나", key: "k", ok: 0, of: 0, note: "", misses: [] }] as never,
      nameChecks: [{ code: "1", name: "x", problem: "p" }] as never });
    const head = /오류 (\d+) · 미확인 (\d+)/.exec(renderIntegrity(r))!;
    const hf = homeFigures([], r, null);
    expect([hf.problems, hf.unknown]).toEqual([Number(head[1]), Number(head[2])]);
    expect(hf.problems).toBe(4);
  });
});
