// 사원등록(SWPM0108): 화면 안에서 사원 코드별 판정만 남기고 이름·주민번호·생년월일·입사일은 버린다(사용자 카드 2026-12-28). 사람은 모두 가짜.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { wehagoSourceOf, wehagoRows, staffFacts, AUTO_ONLY_SOURCES } from "../src/lib.js";
import { HR_SCREENS, hrYears, STEPS } from "../src/auto-lib.js";

const NOW = new Date("2026-12-28T03:00:00Z");
const emp = (over) => ({ cd_emp: "0002", nm_krname: "나직원", no_social: "950310-2", nm_dept: "1팀", da_enter: "20250401", da_retire: null, rank_no: 1, position_rank_no: 5, ...over });
const data = (...e) => ({ rank: [{ position_rank_no: 1, position_rank_name: "사원" }, { position_rank_no: 9, position_rank_name: "상무" }], position: [{ position_rank_no: 5, position_rank_name: "팀원" }], emp: e });
const one = (over) => staffFacts(data(emp(over)), NOW)[0];

describe("사원등록 판정", () => {
  it("응답 주소로 알아보고, 「지금 모으기」 때만 받는다", () => {
    expect(wehagoSourceOf("https://smarta.wehago.com/smarta/swpm0108/condition")).toBe("wehago_staff");
    expect(AUTO_ONLY_SOURCES).toContain("wehago_staff");
    expect(HR_SCREENS.staff).toMatchObject({ code: "SWPM0108", source: "wehago_staff", open: true });
    expect(STEPS.map((s) => s.id)).toContain("staff");
    expect(hrYears(new Date(2027, 0, 5), "staff")).toEqual([2027]);   // 사원 목록은 하나뿐이라 작년 화면은 열지 않음
  });
  it("이름·주민번호·생년월일·입사일·부서는 남지 않는다", () => {
    const rows = wehagoRows(JSON.stringify({ data: data(emp({ da_retire: "20260515" })) }), "wehago_staff");
    expect(Object.keys(rows[0]).sort()).toEqual(["고령", "마지막달", "병역확인", "사원코드", "일년된달", "임원", "청년끝"].sort());
    for (const s of ["나직원", "950310", "19950310", "20250401", "20260515", "1팀"]) expect(JSON.stringify(rows)).not.toContain(s);
  });
  it("1년이 되는 달: 월말에 근로기간 1년을 채운 첫 달", () => {
    expect(one({ da_enter: "20250401" }).일년된달).toBe("202603");
    expect(one({ da_enter: "20250402" }).일년된달).toBe("202604");
    expect(one({ da_enter: "20250315" }).일년된달).toBe("202603");
    expect(one({ da_enter: "20240229" }).일년된달).toBe("202502");
    expect(one({ da_enter: "" }).일년된달).toBe("");
  });
  it("마지막 달: 월말에 근무한 마지막 달(재직 중이면 빈칸)", () => {
    expect(one({ da_retire: null }).마지막달).toBe("");
    expect(one({ da_retire: "20260331" }).마지막달).toBe("202603");
    expect(one({ da_retire: "20260330" }).마지막달).toBe("202602");
    expect(one({ da_retire: "20260115" }).마지막달).toBe("202512");
  });
  it("청년: 34세까지, 채용 때 34세 이하면 4년(2025년에 뽑은 사람은 3년)", () => {
    expect(one({ no_social: "950310-2" }).청년끝).toBe("999912");                                   // 올해 말까지 청년이면 끝나는 달을 남기지 않음(나이가 드러남)
    expect(one({ no_social: "900601-1", da_enter: "20210701" }).청년끝).toBe("202506");             // 35세가 된 달의 앞 달까지, 4년(2025-06-30)과 같은 달
    expect(one({ no_social: "900601-1", da_enter: "20220901" }).청년끝).toBe("202608");             // 나이는 지났지만 채용 4년까지
    expect(one({ no_social: "900601-1", da_enter: "20230515" }).청년끝).toBe("999912");             // 2027년 4월까지 → 올해 말 뒤
    expect(one({ no_social: "901201-1", da_enter: "20250401" }).청년끝).toBe("999912");             // 3년: 2028년 3월까지
    expect(staffFacts(data(emp({ no_social: "901201-1", da_enter: "20250401" })), new Date("2028-12-01T00:00:00Z"))[0].청년끝).toBe("202803");
    expect(staffFacts(data(emp({ no_social: "911201-1", da_enter: "20260401" })), new Date("2030-12-01T00:00:00Z"))[0].청년끝).toBe("203003");
    expect(one({ no_social: "800101-1" }).청년끝).toBe("");
    expect(one({ no_social: "" }).청년끝).toBe(null);                                               // 모름
    expect(one({ no_social: "991301-1" }).청년끝).toBe(null);
  });
  it("병역 확인: 채용 때 35~40세면 군 복무 기간에 따라 청년일 수 있다", () => {
    expect(one({ no_social: "890101-1" }).병역확인).toBe(1);
    expect(one({ no_social: "840101-1" }).병역확인).toBe(0);   // 41세
    expect(one({ no_social: "950310-1" }).병역확인).toBe(0);
  });
  it("60세 이상은 채용 때 나이로 본다", () => {
    expect(one({ no_social: "650331-1" }).고령).toBe(1);
    expect(one({ no_social: "650402-1" }).고령).toBe(0);
    expect(one({ no_social: "050310-4" }).고령).toBe(0);
  });
  it("직급 번호와 직책 번호가 겹쳐도 따로 본다", () => {
    const o = { rank: [{ position_rank_no: 1, position_rank_name: "대표이사" }], position: [{ position_rank_no: 1, position_rank_name: "팀원" }], emp: [emp({ rank_no: 1, position_rank_no: 1 }), emp({ cd_emp: "0003", rank_no: 7, position_rank_no: 1 })] };
    expect(staffFacts(o, NOW).map((x) => x.임원)).toEqual([1, 0]);
  });
  it("임원은 직급·직책 이름으로 본다", () => {
    expect(one({ rank_no: 9 }).임원).toBe(1);
    expect(one({}).임원).toBe(0);
  });
  it("칸 이름이 다르면 칸 이름만 남기고, 목록 모양이 아니면 받지 않는다", () => {
    const rows = staffFacts({ emp: [{ code: "0001", name: "가나다" }] }, NOW);
    expect(rows).toEqual([{ 진단: 1, 줄수: 1, 칸: "code,name" }]);
    expect(staffFacts(data({ cd_emp: "1", nm_krname: "가", da_enter: "20250101" }), NOW)[0].진단).toBe(1);   // 주민번호 칸이 통째로 없음
    expect(wehagoRows(JSON.stringify({ data: { list: [] } }), "wehago_staff")).toEqual([{ 진단: 1, 줄수: 1, 칸: "list" }]);   // 응답 모양이 바뀜: 칸 이름만 알림
    expect(wehagoRows("[]", "wehago_staff")).toBe(null);
    expect(staffFacts(data(), NOW)).toEqual([]);
  });
});

// 이 화면은 열리는 순간 자료가 한 번만 온다. 확장이 부탁하기 전에 온 응답도 버리지 않는다.
describe("사원등록은 열자마자 온 응답을 쓴다", () => {
  let onPage, onAsk, sent;
  beforeEach(async () => {
    vi.resetModules(); vi.useFakeTimers();
    sent = [];
    globalThis.window = { addEventListener: (_, f) => { onPage = f; } };
    globalThis.location = { href: "https://smarta.wehago.com/#/smarta/humanresource/SWPM0108?cno=1" };
    globalThis.document = { title: "사원등록", querySelectorAll: () => [], querySelector: () => null, dispatchEvent: () => {} };
    globalThis.chrome = { runtime: { sendMessage: async (m) => { if (m.type === "captured") sent.push(m); return {}; }, onMessage: { addListener: (f) => { onAsk = f; } } } };
    await import("../src/wehago-relay.js");
  });
  afterEach(() => { vi.useRealTimers(); for (const k of ["window", "location", "document", "chrome"]) delete globalThis[k]; });
  const page = () => onPage({ source: globalThis.window, data: { __r261128: 1, url: "https://smarta.wehago.com/smarta/swpm0108/condition", text: JSON.stringify({ data: data(emp({})) }), body: "" } });
  it("평소에는 넘기지 않고, 부탁을 받으면 먼저 온 것을 넘긴다", async () => {
    page();
    expect(sent).toEqual([]);
    const got = new Promise((r) => onAsk({ type: "queryHr", source: "wehago_staff", open: true, ms: 5000 }, { }, r));
    await vi.advanceTimersByTimeAsync(20000);
    expect((await got).ok).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ source: "wehago_staff", auto: true, seq: 1 });
  });
  it("끝내 자료가 오지 않으면 화면이 안 뜬 것으로 알려 한 번 다시 열게 한다", async () => {
    const got = new Promise((r) => onAsk({ type: "queryHr", source: "wehago_staff", open: true, ms: 5000 }, { }, r));
    await vi.advanceTimersByTimeAsync(20000);
    expect(await got).toMatchObject({ ok: false, noScreen: true });
  });
});
