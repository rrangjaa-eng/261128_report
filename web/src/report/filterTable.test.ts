import { describe, expect, it } from "vitest";
import { ftAttrs, gOk, ftSort, ftSumText, ftWrap, groupNames, groupOpen, keepUsable, toggleGroup, type FtState } from "./filterTable";

describe("거르기 단추가 많으면 앞 몇 개만 단추, 나머지는 고르기 상자(2026-12-04 제안서 3번)", () => {
  const chips = [{ k: "all", label: "전체", n: 9 }, { k: "a", label: "가", n: 5 }, { k: "b", label: "나", n: 3 }, { k: "c", label: "다", n: 2 }, { k: "d", label: "라", n: 1 }];
  it("chipMax 를 넘는 것은 찾기 칸 옆 고르기 상자로", () => {
    const h = ftWrap("x", { chips, chipMax: 3, moreLabel: "다른 까닭", find: "이름" }, "<table></table>");
    expect(h.match(/class="ft-chip"/g)?.length).toBe(3);
    expect(h).toMatch(/<select class="ft-more"[^>]*aria-label="다른 까닭"/);
    expect(h).toContain('<option value="c">다 2건</option>');
    expect(h).toContain('<option value="d">라 1건</option>');
    expect(h).not.toContain('data-ftk="c"');
    // 고르기 상자는 찾기 칸과 같은 줄(ft-tools) 안
    expect(h.indexOf("ft-more")).toBeGreaterThan(h.indexOf("ft-tools"));
  });
  it("chipMax 가 없거나 넘지 않으면 지금처럼 모두 단추", () => {
    const h = ftWrap("x", { chips, find: "이름" }, "<table></table>");
    expect(h.match(/class="ft-chip"/g)?.length).toBe(5);
    expect(h).not.toContain("ft-more");
  });
});

describe("긴 표는 쪽으로 나누지 않는다(사용자 카드 B안, 2026-12-28)", () => {
  it("쪽 넘기는 단추·한 쪽 줄 수가 없다", () => {
    expect(ftWrap("x", { find: "이름" }, "<table></table>")).not.toMatch(/ft-pager|data-ftp|data-limit|이전|다음/);
  });
  it("쌓는 표는 머리줄 정렬 단추를 고르기 상자 하나로도 낸다(휴대폰에서만 보임)", () => {
    // ftSort 로 만든 머리칸 그대로(머리칸 모양이 바뀌면 이 시험이 깨지게)
    const tbl = `<table><thead><tr><th>${ftSort("코드", "code", 1)}</th><th>${ftSort("금액", "amt")}</th></tr></thead></table>`;
    const h = ftWrap("x", { find: "이름", stack: true }, tbl);
    expect(h).toMatch(/<select class="ft-sortsel"[^>]*aria-label="정렬"/);
    expect(h).toContain('<option value="">정렬: 처음 순서</option>');
    expect(h).toContain('<option value="code|1">코드 ▲</option>');
    expect(h).toContain('<option value="code|-1">코드 ▼</option>');
    expect(h).toContain('<option value="amt|-1">금액 ▼</option>');
    // 처음 방향이 먼저
    expect(h.indexOf('"amt|-1"')).toBeLessThan(h.indexOf('"amt|1"'));
    expect(h.indexOf("ft-sortsel")).toBeGreaterThan(h.indexOf("ft-tools"));
  });
  it("쌓지 않는 표나 정렬 단추가 없는 표는 고르기 상자를 내지 않는다", () => {
    const tbl = `<table><thead><tr><th><button type="button" class="ft-sort" data-col="a" data-first="1">가</button></th></tr></thead></table>`;
    expect(ftWrap("x", { find: "이름" }, tbl)).not.toContain("ft-sortsel");
    expect(ftWrap("x", { find: "이름", stack: true }, "<table></table>")).not.toContain("ft-sortsel");
  });
});

describe("표 합계 줄: 값이 빈 칸(모름)은 합계에서 빼고 「모름 N건」(사용자 카드 Q3 2026-12-23)", () => {
  it("읽은 값만 더하고 빈 값 개수를 붙임", () => {
    expect(ftSumText(["100", "", "50", undefined])).toBe("150 · 모름 2건");
    expect(ftSumText(["100", "50"])).toBe("150");
  });
  it("차이 칸은 + 를 붙이고, 비교 안 한 줄이 있을 수 있는 칸은 「모름」을 적지 않음", () => {
    expect(ftSumText(["100", "-50"], { sign: true })).toBe("+50");
    expect(ftSumText(["100", ""], { sign: true, known: true })).toBe("+100");
    expect(ftSumText(["100", ""], { known: true })).toBe("100");
    expect(ftSumText(["", ""], { known: true })).toBe("—");   // 견준 것이 하나도 없으면 0 이 아니다
    expect(ftSumText([], { known: true })).toBe("0");
  });
});

describe("묶어 보기(프로젝트 화면, 사용자 승인 2026-12-25): 묶음마다 소계 줄, 접고 펴기", () => {
  const by = { options: [{ k: "month", label: "행사 달" }, { k: "team", label: "팀" }], head: `<tr class="ft-gh"><td><button type="button" class="cs-b"><span data-ft-g></span></button></td></tr>` };
  it("기준 단추와 소계 줄 틀을 낸다. 기준이 하나뿐이면 단추는 없다", () => {
    const h = ftWrap("x", { find: "이름", by }, "<table></table>");
    expect(h).toContain('data-by="month"');
    expect(h).toContain('data-ftby="month" aria-pressed="true">행사 달</button>');
    expect(h).toContain('data-ftby="team" aria-pressed="false">팀</button>');
    expect(h).toContain(`<template class="ft-gh-t">${by.head}</template>`);
    expect(ftWrap("x", { find: "이름", by: { ...by, options: [by.options[0]!] } }, "<table></table>")).not.toContain("data-ftby");
    expect(ftWrap("x", { find: "이름" }, "<table></table>")).not.toMatch(/data-by|ft-gh-t/);
  });
  it("묶음마다 적을 말은 표에 싣고, 따옴표가 있어도 속성이 깨지지 않는다", () => {
    const h = ftWrap("x", { find: "이름", by: { options: [{ k: "sec", label: "구분" }], notes: { "1|매출원가": { html: '<b class="q">확인</b>', nd: true } }, head: `<tr class="ft-gh"><td data-ft-note></td></tr>` } }, "<table></table>");
    expect(JSON.parse(/data-notes="([^"]*)"/.exec(h)![1]!.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">"))).toEqual({ "1|매출원가": { html: '<b class="q">확인</b>', nd: true } });
  });
  it("줄은 기준마다 제 묶음(순서|이름)을 갖는다", () => {
    expect(ftAttrs({ q: "가", by: { month: "03|12월", team: "1|기획" } })).toContain(' data-by-month="03|12월" data-by-team="1|기획"');
  });
  it("처음에는 첫 묶음만 펴고, 누른 것을 기억하며, 거르거나 찾는 동안에는 모두 편다(그때 접은 것만 빼고)", () => {
    const s: FtState = { k: "all", q: "", g: "", sort: "", dir: 1, more: 15 }, names = ["가", "나", "다"];
    const open = () => names.filter((n) => groupOpen(s, { k: "all" }, names, n));
    expect(open()).toEqual(["가"]);
    toggleGroup(s, { k: "all" }, names, "나"); expect(open()).toEqual(["가", "나"]);
    toggleGroup(s, { k: "all" }, names, "가"); expect(open()).toEqual(["나"]);
    s.q = "무대"; expect(open()).toEqual(names);
    toggleGroup(s, { k: "all" }, names, "다"); expect(open()).toEqual(["가", "나"]);
    s.q = ""; expect(open()).toEqual(["나"]);
    s.open = []; expect(open()).toEqual([]);
  });
  it("펴 둔 묶음의 줄을 다 처리해 묶음이 없어지면 처음처럼 첫 묶음을 편다(다 접힌 채로 남지 않게)", () => {
    const s: FtState = { k: "all", q: "", g: "", sort: "", dir: 1, more: 15, open: ["가"] }, names = ["나", "다"];
    expect(names.filter((n) => groupOpen(s, { k: "all" }, names, n))).toEqual(["나"]);
  });
  it("처음 접어 둘 묶음을 정하면 나머지는 모두 펴고, 처음 고른 칸(예: 최근 90일)은 거르는 중으로 보지 않는다", () => {
    const s: FtState = { k: "all", q: "", g: "90", sort: "", dir: 1, more: 15 }, names = ["가", "나", "다"], def = { k: "all", g: "90", shut: ["다"] };
    const open = () => names.filter((n) => groupOpen(s, def, names, n));
    expect(open()).toEqual(["가", "나"]);
    toggleGroup(s, def, names, "다"); expect(open()).toEqual(names);
    delete s.open;
    s.g = "year"; expect(open()).toEqual(names);
  });
  it("줄이 없어도 보일 묶음은 제 순서 자리에 놓인다. 거르거나 찾는 동안에는 줄이 있는 묶음만", () => {
    expect(groupNames(["2|나"], ["1|가", "3|다"], false)).toEqual(["1|가", "2|나", "3|다"]);
    expect(groupNames(["2|나"], ["1|가", "3|다"], true)).toEqual(["2|나"]);
  });
  it("접어 둘 묶음·늘 보일 묶음·처음 고른 칸을 표에 적는다", () => {
    const h = ftWrap("x", { find: "이름", group: { label: "등록한 때", def: "90", options: [["90", "최근 90일"], ["", "모두"]] }, by: { ...by, shut: ["3|다"], always: ["1|가"] } }, "<table></table>");
    expect(h).toContain('data-gdef="90"');
    expect(h).toContain('data-shut="[&quot;3|다&quot;]"');
    expect(h).toContain('data-always="[&quot;1|가&quot;]"');
    expect(h).toContain('<option value="90" selected>최근 90일</option><option value="">모두</option>');
    expect(h).not.toContain("등록한 때 전체");
  });
});

describe("고르는 값에 빈칸이 있어도 한 덩어리(거래처코드 없는 「기타 입금」, 팀 이름)", () => {
  it("줄의 값과 고른 값이 같은 규칙으로 견줘진다", () => {
    const row = (g: string | string[]) => ({ dataset: { g: /data-g="([^"]*)"/.exec(ftAttrs({ q: "", g }))![1]! } }) as unknown as HTMLElement;
    expect(gOk(row("기타 입금"), "기타 입금")).toBe(true);
    expect(gOk(row("기타 입금"), "기타")).toBe(false);
    expect(gOk(row(["90", "year"]), "year")).toBe(true);
    expect(gOk(row([]), "year")).toBe(false);
    expect(gOk(row([]), "")).toBe(true);
  });
});

describe("남겨 둔 거르기가 이 표에 이제 없으면 처음 모습으로(빈 표가 되지 않게)", () => {
  const d: FtState = { k: "all", q: "", g: "", sort: "", dir: 1, more: 15 }, none = { k: [], g: [], sort: [], by: [] };
  it("거르기 단추가 하나도 없는 표에 예전 단추·고르는 칸·정렬·묶음이 남아 있어도", () => {
    expect(keepUsable({ ...d, k: "issue", g: "영업", sort: "old", dir: -1, by: "gone", open: ["x"], q: "찾기" }, d, none)).toEqual({ ...d, q: "찾기" });
  });
  it("있는 것은 그대로", () => {
    const s: FtState = { ...d, k: "a", g: "영업", sort: "amt", dir: -1, by: "team", open: ["x"] };
    expect(keepUsable(s, d, { k: ["all", "a"], g: ["", "영업"], sort: ["amt"], by: ["side", "team"] })).toEqual(s);
  });
  it("휴대폰에서 더 본 줄 수는 남겨 둔 값을 쓰지 않는다(열 때마다 처음 15건, 예전 쪽 번호도 버림)", () => {
    expect(keepUsable({ ...d, more: 60, page: 3 } as FtState, d, none)).toEqual(d);
  });
  it("처음 고른 것이 따로 있으면 그것으로", () => {
    const def: FtState = { ...d, k: "late", g: "90", sort: "date", dir: -1 };
    expect(keepUsable({ ...def, k: "x", g: "y", sort: "z", dir: 1 }, def, none)).toEqual(def);
  });
});
