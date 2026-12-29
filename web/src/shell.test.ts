import { describe, expect, it } from "vitest";
import indexHtml from "../index.html?raw";
import { labelOf, menuOf, MENUS, menuHtml, PAGES, restorePart, restoreHash, routeOf, segHtml } from "./shell";

describe("메뉴만 누른 주소 → 마지막 본 곳", () => {
  it("보고서 메뉴는 마지막에 대표 보고를 봤어도 목록 탭부터 연다", () => {
    expect(restoreHash("reports", "#report/week")).toBeNull();
    expect(restoreHash("reports", "#mgmt")).toBeNull();
  });
  it("현황(첫 화면)도 늘 요약", () => {
    expect(restoreHash("today", "#today/todo")).toBeNull();
  });
  it("마지막으로 본 곳이 메뉴 첫 탭(메뉴만 적힌 주소)이면 첫 탭을 연다", () => {
    expect(restoreHash("money", "#money")).toBeNull();
  });
  it("다른 메뉴는 마지막 본 곳 그대로", () => {
    expect(restoreHash("data", "#data/checks")).toBe("#data/checks");
    expect(restoreHash("money", "#money/pay")).toBe("#money/pay");
    expect(restoreHash("profit", "#closing/credit")).toBe("#closing/credit");
  });
  it("메뉴만 누른 주소가 아니거나 기억이 다른 메뉴면 그대로 둔다", () => {
    expect(restoreHash("data", "#money/pay")).toBeNull();
    expect(restoreHash("data", null)).toBeNull();
    expect(restoreHash("data", "#data")).toBeNull();
  });
});

describe("부분 단추 → 그 부분에서 마지막 본 곳", () => {
  it("결산·세금은 보던 단계, 다른 부분의 기억·보고서·현황은 그대로 둔다", () => {
    expect(restorePart("closing", "#closing/credit")).toBe("#closing/credit");
    expect(restorePart("watch", "#watch/cost-save")).toBe("#watch/cost-save");
    expect(restorePart("closing", "#results/pl")).toBeNull();
    expect(restorePart("closing", null)).toBeNull();
    expect(restorePart("report", "#report/month")).toBeNull();
    expect(restorePart("today", "#today/month")).toBeNull();
  });
});

describe("위 메뉴 줄(승인 목업 2026-12-25): 여섯 메뉴와 자료", () => {
  it("이름과 순서는 목업 그대로", () => {
    expect(MENUS.map((m) => m.name)).toEqual(["현황", "보고서", "업무일지", "자금", "손익·세금", "프로젝트", "자료"]);
  });
  it("화면(쪽)은 여덟 개 그대로 있고, 모든 부분에 메뉴나 부분 단추로 갈 수 있다", () => {
    expect([...PAGES].sort()).toEqual([...indexHtml.matchAll(/id="page-([a-z]+)"/g)].map((m) => m[1]).sort());
    const reach = new Set(MENUS.flatMap((m) => [m.go, ...m.parts.map((p) => p.go)]).map((go) => { const r = routeOf(`#${go}`); return `${r.page}/${r.pane}`; }));
    for (const block of indexHtml.split(/id="page-/).slice(1)) {
      const page = /^[a-z]+/.exec(block)![0], panes = [...block.matchAll(/data-pane="([a-z]+)"/g)].map((m) => m[1]);
      // 그 밖의 할 일은 메뉴가 아니라 확인표 아래 링크로 연다(2026-12-25)
      for (const pane of panes.length ? panes.filter((p) => `${page}/${p}` !== "today/todo") : [null]) expect(reach, `${page}/${pane}`).toContain(`${page}/${pane}`);
    }
  });
  it("손익·비용표·결산·경영 살핌은 손익·세금, 프로젝트·거래처는 프로젝트 메뉴", () => {
    const of = (h: string) => menuOf(routeOf(h)).id;
    for (const h of ["#results/pl", "#cost", "#closing/credit", "#watch/cost-save"]) expect(of(h), h).toBe("profit");
    for (const h of ["#results", "#results/proj", "#results/clients"]) expect(of(h), h).toBe("project");
    expect(of("#pay")).toBe("money");
    expect(of("#own/x")).toBe("today");
  });
  it("메뉴 줄은 메뉴마다 링크 하나, 부분 단추는 지금 부분만 눌림", () => {
    expect(menuHtml().match(/data-tab=/g)).toHaveLength(6);   // 자료는 오른쪽 단추
    const h = segHtml(routeOf("#closing/credit"));
    expect(h.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(h).toMatch(/data-go="closing" aria-pressed="true"[^>]*>결산·세금/);
    expect(segHtml(routeOf("#log"))).toBe("");
  });
  it("돌아가기 줄 이름은 메뉴 이름과 같다", () => {
    expect(labelOf("#money")).toBe("자금");
    expect(labelOf("#results/pl")).toBe("월별 손익");
    expect(labelOf("#results/proj")).toBe("프로젝트");
    expect(labelOf("#data/sources")).toBe("자료");
    expect(labelOf("#own/x", () => "in")).toBe(labelOf("#money/in"));   // 항목으로 찾아온 주소도 그 항목이 있는 화면 이름
  });
});
