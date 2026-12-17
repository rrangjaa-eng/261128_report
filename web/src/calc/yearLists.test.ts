import { describe, expect, it } from "vitest";
import { listYearOf, yearListRows } from "./yearLists";
import type { Captures } from "../localstore";

const src = (label: string, parts: Record<string, { at: string; rows: Record<string, unknown>[] }>) => ({ label, at: "", parts });
const pay = (번호: string, quo_num: string) => ({ 번호, quo_num, pro_num: "1", 금액: "1" });
const proj = (pro_num: string) => ({ pro_num, 행사명: `[${pro_num}] x` });

describe("목록의 해", () => {
  it("조각 열쇠의 gyear, 없으면 받은 때의 서울 해", () => {
    expect(listYearOf("page=1&gyear=2027", "2026-12-17T00:00:00Z")).toBe("2027");
    expect(listYearOf("page=3", "2026-12-17T00:00:00Z")).toBe("2026");
    // 12-31 15:30 UTC = 서울 2027-01-01
    expect(listYearOf("page=1", "2026-12-31T15:30:00Z")).toBe("2027");
    expect(listYearOf("page=1", "2029-12-31T14:59:00Z")).toBe("2029");
    expect(listYearOf("page=1", "2029-12-31T15:00:00Z")).toBe("2030");
  });
});

describe("연도별 목록 공통 규칙", () => {
  it("12/31 밤에 시작해 1/1(서울)에 저장된 올해 목록도 열쇠의 해(gyear)로 본다(확장 0.11.27)", () => {
    const c: Captures = {
      // 2026-12-31T15:05Z = 서울 2027-01-01 00:05. 받은 시각으로 짐작하면 2027 이 되어 내년 목록과 섞인다.
      intranet_payments: src("지급", { "page=1&gyear=2026": { at: "2026-12-31T15:05:00Z", rows: [pay("1", "100")] } }),
      intranet_payments_next: src("내년", { "page=1&gyear=2027": { at: "2026-12-31T15:06:00Z", rows: [pay("1", "300")] } }),
    };
    const r = yearListRows(c, "payment");
    expect(r.baseYear).toBe("2026");
    expect(r.rows.map((x) => [x.quo_num, x.목록연도])).toEqual([["100", "2026"], ["300", "2027"]]);
  });
  it("세 해 목록을 합치고 줄마다 목록연도를 붙인다", () => {
    const c: Captures = {
      intranet_payments: src("지급", { "page=1": { at: "2026-12-17T00:00:00Z", rows: [pay("2", "200"), pay("1", "100")] } }),
      intranet_payments_next: src("내년", { "page=1&gyear=2027": { at: "2026-12-17T00:00:00Z", rows: [pay("1", "300")] } }),
    };
    const r = yearListRows(c, "payment");
    expect(r.baseYear).toBe("2026");
    expect(r.rows.map((x) => [x.번호, x.quo_num, x.목록연도])).toEqual([["2", "200", "2026"], ["1", "100", "2026"], ["2027-1", "300", "2027"]]);
    // 번호 빠짐 점검은 목록마다 원래 번호로
    expect(r.bySource.map((s) => [s.source, s.rows.map((x) => x.번호)])).toEqual([["intranet_payments", ["2", "1"]], ["intranet_payments_next", ["1"]]]);
  });
  it("한 해 목록은 가장 늦게 받은 자료 하나로(1월: 12월에 받은 「내년」 목록 = 새해 기본 목록, 그새 지운 요청은 안 남음)", () => {
    const c: Captures = {
      intranet_payments: src("지급", { "page=1": { at: "2027-01-04T00:00:00Z", rows: [pay("1", "300"), pay("2", "301")] } }),
      intranet_payments_prev: src("작년", { "page=1&gyear=2026": { at: "2027-01-04T00:00:00Z", rows: [pay("5", "100")] } }),
      intranet_payments_next: src("내년", { "page=1&gyear=2027": { at: "2026-12-20T00:00:00Z", rows: [pay("1", "300"), pay("2", "399")] } }),
    };
    const r = yearListRows(c, "payment");
    expect(r.baseYear).toBe("2027");
    expect(r.nextSame).toBeUndefined();
    expect(r.rows.map((x) => [x.번호, x.quo_num])).toEqual([["1", "300"], ["2", "301"], ["2026-5", "100"]]);
  });
  it("2029→2030 해 바뀜도 같은 규칙", () => {
    const c: Captures = {
      intranet_payments: src("지급", { "page=1": { at: "2029-12-31T15:10:00Z", rows: [pay("1", "900")] } }),
      intranet_payments_prev: src("작년", { "page=1&gyear=2029": { at: "2029-12-31T15:10:00Z", rows: [pay("1", "800")] } }),
    };
    const r = yearListRows(c, "payment");
    expect(r.baseYear).toBe("2030");
    expect(r.rows.map((x) => x.번호)).toEqual(["1", "2029-1"]);
  });
  it("진단 조각은 자료가 아니다", () => {
    const c: Captures = {
      intranet_projects: src("프로젝트", { "page=1": { at: "2026-12-17T00:00:00Z", rows: [proj("10")] } }),
      intranet_projects_next: src("내년", { 진단: { at: "2026-12-17T00:00:00Z", rows: [{ 까닭: "x" }] } }),
    };
    expect(yearListRows(c, "project").rows.map((x) => x.pro_num)).toEqual(["10"]);
  });
  it("프로젝트도 같은 규칙(pro_num 으로 한 번만, 번호는 바꾸지 않음)", () => {
    const c: Captures = {
      intranet_projects: src("프로젝트", { "page=1": { at: "2026-12-17T00:00:00Z", rows: [proj("10")] } }),
      intranet_projects_next: src("내년", { "page=1&gyear=2027": { at: "2026-12-17T00:00:00Z", rows: [proj("20"), proj("10")] } }),
      intranet_projects_prev: src("작년", { "page=1&gyear=2025": { at: "2026-12-16T00:00:00Z", rows: [proj("5")] } }),
    };
    const r = yearListRows(c, "project");
    expect(r.rows.map((x) => x.pro_num)).toEqual(["10", "20", "5"]);
  });
  it("내년 목록이 올해 목록과 같은 줄뿐이면 알린다(내년 목록을 못 받은 것)", () => {
    const c: Captures = {
      intranet_projects: src("프로젝트", { "page=1": { at: "2026-12-17T00:00:00Z", rows: [proj("10"), proj("11")] } }),
      intranet_projects_next: src("내년", { "page=1&gyear=2027": { at: "2026-12-17T00:00:00Z", rows: [proj("10"), proj("11")] } }),
    };
    expect(yearListRows(c, "project").nextSame).toBe(2);
  });
});
