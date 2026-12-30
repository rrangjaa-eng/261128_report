// 자료 › 수집 자료 표 한 장(사용자 승인 목업 2026-12-25 「메뉴마다 표 한 장」): 받는 주기 묶음 · 마지막 받은 때 · 다음 받을 날 · 쓰는 보고 · 맞춰 본 결과.
import { describe, expect, it } from "vitest";
import { ALL_SOURCES } from "./view";
import { COLLECT_GROUPS, REPORTS } from "./collectPlan";
import { renderData } from "./dataSheet";
import { groupOf, RULES } from "./report/checkEvidence";
import { chkRef } from "./report/format";
import { buildOwn } from "./report/fromCalc";
import { snapshot } from "./report/realcheck";
import type { Check } from "./report/model";
import type { Summary } from "./profile";
// @ts-expect-error 타입 선언 없는 .mjs 스크립트
import { makeCaptures } from "../../e2e/fixtures.mjs";

const NOW = Date.parse("2026-12-08T03:00:00Z"), TODAY = "2026-12-08T00:30:00Z";
const sum = (source: string, updatedAt = TODAY, rows = 10): Summary => ({ source, label: ALL_SOURCES[source] ?? source, rows, columns: [], updatedAt }) as unknown as Summary;
const all = () => Object.keys(ALL_SOURCES).map((k) => sum(k));
const chk = (title: string, status: Check["status"], x: Partial<Check> = {}): Check => ({ title, status, detail: "", ...x });
const draw = (x: Partial<Parameters<typeof renderData>[0]> = {}) => renderData({ summaries: all(), checks: [chk("전표 차변·대변 합", "ok")], cards: 0, now: NOW, ...x });
/** 묶음 이름 줄에 붙는 말과 단추(filterTable.ts 가 화면에서 채운다). */
const notesOf = (h: string) => JSON.parse(h.match(/data-notes="([^"]*)"/)![1]!.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#39;/g, "'").replace(/&amp;/g, "&")) as Record<string, { html: string; act?: string }>;
/** 묶음 줄 하나(펼침 앞까지). */
const line = (h: string, x: string) => h.match(new RegExp(`<tr class="csh-x[^>]*data-x="${x}"[\\s\\S]*?</tr>`))![0];
const body = (h: string, x: string) => h.split(`id="x-${x}"`)[1]!.split(/<tr class="(csh-x|sum)/)[0]!;

describe("묶음과 받기", () => {
  it("받는 묶음 12줄이 주기 머리줄 넷 아래에 있고, 줄마다 그 묶음만 받는 단추가 있다", () => {
    const h = draw();
    for (const g of COLLECT_GROUPS) expect(line(h, g.key)).toContain(`data-collect-steps="${g.steps.join(",")}"`);
    expect([...new Set([...h.matchAll(/data-by-every="([^"]+)"/g)].map((m) => m[1]))]).toEqual(["0|매일", "1|매주", "2|매달", "3|해마다"]);
    const n = notesOf(h);
    expect(n["0|매일"]!.act).toContain(">매일 묶음(4)<");
    expect(n["1|매주"]!.act).toContain(">매주 묶음(6)<");
    expect(n["2|매달"]!.act).toContain(">매달 묶음(10)<");
    // 해마다 묶음은 어느 묶음 단추에도 들지 않으므로 그 머리줄에 적는다(문제 분석 1-11: 1월에 매달 묶음만 받고 작년 장부를 빠뜨림)
    expect(n["3|해마다"]!.html).toContain("매달 묶음에 들지 않습니다. 받을 때가 되면 「받을 때 된 것 받기」나 줄의 「받기」로 받습니다.");
    expect(n["2|매달"]!.html).toBe("");
    expect(n["0|매일"]!.act).toContain('data-collect-bundle="day" data-collect-steps="journal,trial_balance,plan,');
  });
  it("받을 때 된 것이 있으면 한 번에 받는 단추, 없으면 단추 없음", () => {
    const h = draw({ summaries: [] });
    expect(h).toContain("받을 때 된 것 받기(12)");
    expect(line(h, "plan")).toContain(" nd");
    expect(line(h, "plan")).toContain("아직 없음");
    expect(draw()).not.toContain("data-collect-due");
  });
  it("묶음 자료가 하나라도 없으면 받을 때, 다 있고 오늘 받았으면 다음 날짜", () => {
    const h = draw({ summaries: [sum("wehago_journal"), sum("wehago_trial_balance"), sum("wehago_plan")] });
    expect(line(h, "journal")).toContain("12월 9일");
    expect(line(h, "journal")).not.toContain(" nd");
    expect(line(h, "plan")).toContain("받을 때");
  });
});

describe("찾기와 정렬(문제 분석 10-17)", () => {
  it("자료 이름·출처·담긴 자료 이름으로 찾고, 받은 때와 받을 날로 줄 세운다", () => {
    const h = draw(), x = line(h, "journal");
    expect(h).toContain('type="search"');
    expect(x).toMatch(/data-ft-row[^>]*data-q="[^"]*분개장/);
    expect(x).toMatch(/data-s-last="\d{4}-/);
    expect(x).toMatch(/data-s-next="\d{4}-/);
  });
});

describe("쓰는 보고", () => {
  it("모든 묶음에 쓰는 곳이 적혀 있다", () => {
    const h = draw();
    expect(line(h, "journal")).toContain("모든 보고");
    expect(line(h, "plan")).toContain("주간, 월간, 연간");
    expect(line(h, "hr")).toContain("결산·세금");
    for (const g of COLLECT_GROUPS) expect(g.use.length, g.key).toBeGreaterThan(0);
  });
  // 자료를 하나씩 빼 보고 실제로 달라지는 보고가 적어 둔 것 안에 있는지(실제 자료로는 2026-12-26 에 한 번 재어 적음).
  it("자료를 빼면 달라지는 보고는 모두 적혀 있다", () => {
    const T = "20261130", b = { extension: makeCaptures(new Date("2026-11-30T03:00:00Z")) as Record<string, unknown> }, was = snapshot(b, T)!;
    for (const g of COLLECT_GROUPS.filter((x) => x.key !== "journal")) {
      const now = snapshot({ extension: Object.fromEntries(Object.entries(b.extension).filter(([k]) => !g.sources.includes(k))) }, T)!;
      for (const r of REPORTS) {
        const pages = Object.keys(was.pages).filter((k) => k.startsWith(r.page));
        if (pages.some((k) => was.pages[k] !== now.pages[k])) expect(g.use, `${g.key} → ${r.name}`).toContain(r.id);
      }
    }
  });
});

describe("맞춰 본 결과", () => {
  it("맞지 않은 점검은 그 자료의 줄에 굵게, 노란 줄. 나머지는 모두 맞음", () => {
    const h = draw({ checks: [chk("시산표와 계정 잔액", "fail"), chk("전표 차변·대변 합", "fail"), chk("장부의 미지급 채무 · 자금계획에 없음", "ok")] });
    expect(line(h, "journal")).toContain(" nd");
    expect(line(h, "journal")).toContain("<b>불일치 2개: 시산표와 계정 잔액, 전표 차변·대변 합</b>");
    expect(line(h, "plan")).toContain("모두 맞음");
    expect(line(h, "plan")).not.toContain(" nd");
    expect(body(h, "journal")).toContain('href="#own/chk-시산표와-계정-잔액"');
  });
  it("확인하지 못한 점검만 있으면 맞다고 하지 않는다", () => {
    const l = line(draw({ checks: [chk("분개장 최신 여부", "unknown")] }), "journal");
    expect(l).toContain("미확인 점검 1개");
    expect(l).not.toContain("모두 맞음");
    expect(l).not.toContain(" nd");
  });
  it("맞춰 보는 점검이 없는 자료는 없다고 적고, 점검을 아직 못 했으면 그렇게 적는다", () => {
    expect(line(draw(), "fixed")).toContain("맞춰 보는 점검 없음");
    const h = draw({ checks: [], cards: null });
    expect(h).not.toMatch(/모두 맞|맞춰 보는 점검 없음/);
    expect(h).toContain("받은 자료끼리 아직 맞춰 보지 못했습니다.");
  });
  it("장부에 없는 카드는 신용카드 줄에", () => {
    const l = line(draw({ cards: 23 }), "card");
    expect(l).toContain("카드 23건이 아직 장부에 없습니다.");
    expect(l).toContain(" nd");
    expect(line(draw({ cards: 0 }), "card")).toContain("장부에 없는 카드 없음");   // 견줬고 0건
    const none = line(draw({ cards: null }), "card");                              // 카드 자료가 없어 못 견줌
    expect(none).toContain("장부와 견주지 못함");
    expect(none).not.toMatch(/없음</);
  });
  it("점검이 말하는 묶음은 모두 표에 있는 줄이다(없는 이름을 적으면 그 점검이 말없이 빠짐)", () => {
    const keys = new Set<string | null>([null, ...COLLECT_GROUPS.map((g) => g.key)]);
    for (const r of RULES) expect(keys.has(r.at ?? null), String(r.test)).toBe(true);
  });
  it("실제로 만든 점검 가운데 통과가 아닌 것은 하나도 빠짐없이 표에 있다", () => {
    const { checks } = buildOwn(makeCaptures(new Date("2026-11-30T03:00:00Z")), "20261130", { minCash: null } as never)!.model;
    const h = draw({ checks }), left = checks.filter((c) => c.status !== "ok");
    expect(left.length).toBeGreaterThan(3);
    for (const c of left) expect(h, c.title).toContain(`href="#own/${chkRef(c.title)}"`);
  });
  it("더 넓은 점검의 일부만 다시 보는 점검은 불일치로 또 세지 않고, 펼친 표에는 어느 점검에 든 것인지 적어 남긴다", () => {
    const W = "잇는 키 · 분개장 매출·원가 행 → 프로젝트 코드", P = "잇는 키 · 분개장 매출 행 → 프로젝트 코드";
    const h = draw({ checks: [chk(P, "fail", { label: "매출 줄", partOf: W }), chk(W, "fail", { label: "매출·원가 줄" })] });
    expect(h).toContain("불일치 점검 1개");
    expect(h).toContain("불일치 1개: 매출·원가 줄<");
    expect(h).toContain("「매출·원가 줄」에 포함");
  });
  it("자료 하나로 가를 수 없는 점검은 「여러 자료 함께」 줄에 남긴다(빠뜨리지 않음)", () => {
    const h = draw({ checks: [chk("읽기 실패 행", "fail")] });
    expect(line(h, "many")).toContain("불일치 1개: 읽기 실패 행");
    expect(draw()).not.toContain('data-x="many"');
  });
  it("점검마다 그 점검이 말하는 자료의 줄", () => {
    expect(groupOf("장부의 미지급 채무 · 자금계획에 없음")).toBe("plan");
    expect(groupOf("잇는 키 · 분개장 프로젝트 코드 → 인트라넷 프로젝트(지금·예전)")).toBe("proj");
    expect(groupOf("내년 인트라넷 목록 · 올해 목록과 같음")).toBe("projnext");
    expect(groupOf("빠진 행 · 인트라넷 지급 요청")).toBe("pay");
    expect(groupOf("빠진 행 · 인트라넷 프로젝트 목록")).toBe("proj");
    expect(groupOf("작년 말 잔액과 올해 초기이월")).toBe("prev");
    expect(groupOf("중복 행")).toBeNull();
    // 직접 올린 예전 인트라넷 자료와 견주는 점검: 그 줄의 「받기」로 풀리지 않으므로 어느 줄에도 붙이지 않는다.
    expect(groupOf("잇는 키 · 분개장 프로젝트(3월 이전) → 예전 인트라넷")).toBeNull();
    expect(groupOf("예전 인트라넷 프로젝트 매출")).toBeNull();
  });
});

describe("머리 한 줄", () => {
  it("주간 보고에 쓸 자료부터 말한다", () => {
    expect(draw()).toContain("주간 보고에 쓸 자료는 모두 받았습니다");
    expect(draw()).toContain("받은 자료가 모두 서로 맞습니다.");
    expect(draw({ summaries: all().filter((x) => x.source !== "wehago_plan") })).toContain("주간 보고에 쓸 자료 1가지를 받을 때입니다");
    const h = draw({ summaries: all().filter((x) => x.source !== "wehago_payroll") });
    expect(h).toContain("주간 보고에 쓸 자료는 모두 받았습니다");
    expect(h).toContain("그 밖에 인사 5종을 받을 때입니다.");
  });
  it("맞지 않는 점검 수는 점검 탭과 같다", () => {
    const h = draw({ checks: [chk("시산표와 계정 잔액", "fail"), chk("읽기 실패 행", "fail"), chk("분개장 최신 여부", "unknown")] });
    expect(h).toContain("불일치 점검 2개");
    expect(h).toContain("미확인 점검 1개");
    expect(h).not.toContain("모두 서로 맞습니다");
  });
});

describe("예전 화면에 있던 것", () => {
  it("펼치면 자료마다 받은 때와 줄 수", () => {
    const h = body(draw({ summaries: [sum("wehago_journal", TODAY, 1234), sum("wehago_trial_balance", TODAY, 66)] }), "journal");
    expect(h).toContain("1,234");
    expect(h).toContain("66");
  });
  it("옮겨 둔 작년 초기이월과 직접 올린 자료, 엑셀을 계산에 쓴 달", () => {
    const h = draw({ summaries: [...all(), sum("upload_journal")], notes: { upload_journal: "계산에 씀: 2026년 11월" } });
    expect(body(h, "opening")).toContain(ALL_SOURCES.wehago_opening_prev);
    const up = h.split("<tr").find((r) => r.includes("upload_journal"))!;
    expect(up).toContain("계산에 씀: 2026년 11월");
    expect(up).not.toContain("data-collect-steps");
  });
  it("자료별 항목은 같은 표의 옆 단추", () => {
    expect(draw()).toContain('data-span="cols"');
  });
  it("받는 묶음이 정해 둔 자료를 모두 담는다", () => {
    expect(COLLECT_GROUPS.flatMap((g) => [...g.sources, ...(g.moved ?? [])]).sort()).toEqual(Object.keys(ALL_SOURCES).sort());
  });
});

describe("마지막에 받지 못한 자료(문제 분석 8-1·8-11)", () => {
  const last = { card: { at: "2026-12-08T00:40:00Z", state: "못 함", note: "로그인이 풀렸습니다", label: "신용카드" } };
  it("그 줄을 노랑으로 하고 언제 못 받았는지, 펼치면 까닭을 적는다", () => {
    const h = draw({ last });
    expect(line(h, "card")).toContain(" nd");
    expect(line(h, "card")).toContain("12월 8일 09:40에 받지 못함");
    expect(body(h, "card")).toContain("로그인이 풀렸습니다");
    expect(line(h, "plan")).not.toContain("받지 못함");
  });
  it("그 뒤에 받았으면 적지 않는다", () => expect(line(draw({ last, summaries: all().map((s) => ({ ...s, updatedAt: "2026-12-08T01:00:00Z" })) }), "card")).not.toContain("받지 못함"));
  it("작년 분개장은 확인한 날과 받은 날이 다르면 나눠 적는다", () => {
    const h = draw({ summaries: all().map((s) => (s.source === "wehago_journal_prev" ? { ...s, updatedAt: "2026-12-02T01:00:00Z" } : s)) });
    expect(line(h, "prev")).toContain("분개장은 12월 2일 것");
    expect(line(draw(), "prev")).not.toContain("분개장은");
  });
});

describe("하루 한 번만 받는 작년·내년 목록(2026-12-30)", () => {
  const at = (x: Record<string, string>) => all().map((s) => ({ ...s, updatedAt: x[s.source] ?? "2026-12-08T02:00:00Z" }));
  it("줄에는 매시간 받는 자료의 때를 적고, 펼치면 자료마다 받은 때", () => {
    const h = draw({ auto: { on: true, ready: true, last: "", next: "" }, summaries: at({ intranet_payments_prev: "2026-12-08T00:00:00Z", intranet_payments_next: "2026-12-08T00:00:00Z", intranet_projects_prev: "2026-12-08T00:00:00Z" }) });
    for (const k of ["pay", "proj"]) { expect(line(h, k)).toContain("12월 8일 11:00"); expect(line(h, k)).not.toContain("09:00"); expect(body(h, k)).toContain("12월 8일 09:00"); expect(body(h, k)).toContain("하루 한 번"); }
  });
  it("그 목록이 다른 날 것이면 줄에도 적는다", () => {
    const h = draw({ summaries: at({ intranet_payments_next: "2026-12-07T02:00:00Z", intranet_projects_prev: "2026-12-07T02:00:00Z" }) });
    expect(line(h, "pay")).toContain("내년 목록은 12월 7일 것"); expect(line(h, "pay")).toContain("받을 때"); expect(line(h, "proj")).toContain("작년 목록은 12월 7일 것");
  });
  it("작년 것과 내년 것을 받은 날이 다르면 날을 따로, 같으면 한 번만 적는다", () => {
    const apart = line(draw({ summaries: at({ intranet_payments_prev: "2026-12-06T02:00:00Z", intranet_payments_next: "2026-12-07T02:00:00Z" }) }), "pay");
    expect(apart).toContain("작년 목록은 12월 6일 것입니다."); expect(apart).toContain("내년 목록은 12월 7일 것입니다."); expect(apart).not.toContain("작년·내년");
    const same = line(draw({ summaries: at({ intranet_payments_prev: "2026-12-07T02:00:00Z", intranet_payments_next: "2026-12-07T03:00:00Z" }) }), "pay");
    expect(same.match(/목록은 12월 7일 것입니다\./g)).toHaveLength(1);
  });
  it("그 목록을 못 받은 것은 올해 것을 그 뒤에 받았어도 남긴다", () => {
    const h = draw({ summaries: at({ intranet_payments_prev: "2026-12-07T02:00:00Z" }), last: { intranet_payments_prev: { at: "2026-12-08T01:00:00Z", state: "못 함", note: "로그인" } } });
    expect(line(h, "pay")).toContain("받지 못함");
  });
});

describe("매시간 자동 수집 한 줄(확장 0.11.48부터)", () => {
  const auto = { on: true, ready: true, last: "2026-12-08T02:00:00Z", next: "2026-12-08T04:00:00Z" };
  const top = (h: string) => h.match(/<td>자동 수집<\/td>[\s\S]*?<\/tr>/)?.[0] ?? "";
  it("켜져 있으면 받는 시간과 마지막·다음, 「끄기」", () => {
    const x = top(draw({ auto }));
    expect(x).toContain("매일 9시부터 19시까지 매시간");
    expect(x).toContain("마지막 12월 8일 11:00");
    expect(x).toContain("다음 12월 8일 13:00");
    expect(x).toMatch(/data-auto="off"[^>]*>끄기</);
  });
  it("꺼져 있으면 「켜기」만, 회사를 아직 모르면 시작하는 법", () => {
    const off = top(draw({ auto: { ...auto, on: false, next: "" } }));
    expect(off).toMatch(/data-auto="on"[^>]*>켜기</);
    expect(off).not.toContain("다음");
    expect(top(draw({ auto: { ...auto, ready: false, last: "" } }))).toContain("「자료 수집」을 한 번 누르면 시작합니다");
  });
  it("자동 수집을 모르는 옛 확장이면 줄이 없다", () => expect(draw()).not.toContain("자동 수집"));
});
