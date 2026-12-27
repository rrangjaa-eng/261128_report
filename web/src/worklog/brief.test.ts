// 월간·연간 업무 보고는 한 장: 업무 총괄(종류별 건수) · 주요 업무 여섯 건 · 진행 중인 업무(사용자 2026-12-27 「B안 총괄과 주요 업무」). 가상 자료.
import { afterEach, describe, expect, it } from "vitest";
import { emptyWorklog, type Detail, type Entry, type Report, type ReportKind, type Todo, type Worklog } from "./model";
import { confirm, editLine, newReport, pickYear, regenerate, yearWorks } from "./draft";
import { buildHtml, buildPage, detailHtml, reportHtml } from "./paper";
import { setLedger } from "./ledger";
import { dutyPicksHtml } from "./uiParts";

const t = "2099-01-05T01:00:00Z", TODAY = "2099-02-20";
const en = (id: string, text: string, detail?: Partial<Detail>, x: Partial<Entry> = {}): Entry => ({ id, date: "2099-01-05", area: "기타", text, qty: [], caseId: null, createdAt: t, updatedAt: t, ...(detail ? { detail: detail as Detail } : {}), ...x });
const W = (entries: Entry[], x: Partial<Worklog> = {}): Worklog => ({ ...emptyWorklog(), entries, ...x });
const rep = (wl: Worklog, k: ReportKind) => newReport(wl, k, "2099-01-05", "r", t);
const html = (wl: Worklog, r: Report) => reportHtml(r, wl, TODAY);
const heads = (h: string) => [...h.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/g)].map((m) => m[1]!.replace(/<[^>]+>/g, "").replace(/^\d+\.\s*/, "").trim());
/** n번째 항목의 줄마다 칸 글(머리 줄 뺌). */
const rowsOf = (h: string, n: number) => [...(h.split(/<section|<h2/).filter((x) => x.includes("<table") && !x.includes("kdoc-info"))[n - 1] ?? "").matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((m) => [...m[1]!.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) => c[1]!.replace(/<[^>]+>/g, "").trim())).filter((x) => x.length);
const mainOf = (h: string) => rowsOf(h, 2).map((r) => r.slice(-4));
const said = { problem: "금액이 서로 다름", action: "건별로 대조", result: "차이 정리" };
const eight = W([
  en("a", "매출 세금계산서 발행 오류 정정", said), en("b", "매입 계산서 누락 확인", said), en("c", "부가세 신고 자료 정리", said),
  en("d", "미수금 입금 확인", said), en("e", "2월 급여대장 작성", { action: "대장 작성" }), en("f", "사무실 임대차 계약 검토", { action: "조항 검토" }), en("g", "차량 보험 갱신", { action: "견적 비교" }), en("h", "법인카드 영수증 정리"),
]);
afterEach(() => setLedger(null));

describe("월간·연간 업무 보고는 총괄·주요 업무·진행 중 한 장", () => {
  it.each(["month", "year"] as const)("%s: 세 항목뿐이고 붙임이 없다. 확정본에도 붙임이 없다", (k) => {
    const r = rep(eight, k), h = html(eight, r);
    expect(heads(h)).toEqual(["업무 총괄", "주요 업무", "진행 중인 업무"]);
    expect(h).not.toMatch(/붙임|기한 준수|담당 업무|완료 예정일/);
    expect(confirm(r, buildHtml(r, eight, TODAY, false), t).confirmed!.html).not.toContain("붙임");
  });
  it("주간은 그대로: 처리 내역과 붙임", () => {
    const h = html(eight, rep(eight, "week"));
    expect(heads(h)).toEqual(expect.arrayContaining(["업무 총괄", "주요 업무 처리 내역", "진행 중인 업무", "붙임"]));
    expect(detailHtml(rep(eight, "week"), eight, TODAY)).toBe("");
  });
  it("날짜별 내역은 본인 화면용 글에 모두 있다", () => {
    const d = detailHtml(rep(eight, "month"), eight, TODAY);
    expect(heads(d)).toContain("월간 업무 내역"); expect(heads(d)).not.toContain("업무 총괄");
    for (const e of eight.entries) expect(d).toContain(e.text);
    expect(detailHtml(rep(eight, "year"), eight, TODAY)).toContain("연간 업무 내역");
  });
  it.each(["month", "year"] as const)("%s: 확정한 뒤 더 적거나 고친 일지도 날짜별 내역에 나온다. 확정한 문서는 그대로", (k) => {
    const r = rep(eight, k), c = confirm(r, buildHtml(r, eight, TODAY, false), t);
    const later = W([...eight.entries.map((e) => (e.id === "h" ? { ...e, text: "법인카드 전표 대조", detail: said as Detail } : e)), en("i", "퇴직연금 부담금 확인", said)]);
    const d = detailHtml(c, later, TODAY);
    expect(d).toContain("퇴직연금 부담금 확인"); expect(d).toContain("법인카드 전표 대조"); expect(d).not.toContain("법인카드 영수증 정리");
    expect(reportHtml(c, later, TODAY)).toBe(c.confirmed!.html);
  });
});

describe("총괄의 업무 종류별 건수", () => {
  it("구분마다 종류별 건수의 합이 처리 건수와 같다(전표·처리 기록·진행 중인 업무 포함)", () => {
    setLedger({ vouchers: [1, 2, 3].map((i) => ({ inserted: "2099-01-05", time: `09:0${i}`, type: "일반전표", src: "카드", key: `20990105-${i}` })), noInsert: 0, excluded: 0, asOf: "2099-01-06" } as never);
    const wl = W(eight.entries, { events: [{ id: "이체 파일|1", type: "이체 파일", at: t, date: "2099-01-05", label: "이체" }], todos: [{ id: "x", title: "회신 확인", fromEntry: "f", createdAt: t, updatedAt: t } as Todo] });
    const p = buildPage(rep(wl, "month"), wl, TODAY).page;
    for (const d of p.duties) expect(d.types.reduce((n, x) => n + x.n, 0)).toBe(d.acts);
    expect(p.duties.reduce((n, d) => n + d.acts, 0)).toBe(12);
    expect(p.duties[0]!.types[0]).toEqual({ type: "전표 입력·장부 정리", n: 3 });   // 많은 것부터
    expect(html(wl, rep(wl, "month")).replace(/&nbsp;|\u00a0/g, " ")).toMatch(/전표 입력·장부 정리 3,/);
  });
});

describe("주요 업무", () => {
  it("여섯 건까지, 구분마다 고루, 까닭·조치·결과를 많이 적은 업무 먼저", () => {
    const m = mainOf(html(eight, rep(eight, "month"))), names = m.map((x) => x[0]);
    expect(m).toHaveLength(6);
    expect(names).toEqual(expect.arrayContaining(["미수금 입금 확인", "2월 급여대장 작성"]));
    expect(names).not.toContain("부가세 신고 자료 정리");   // 회계·세무의 세 번째
    expect(m[0]).toEqual(["매출 세금계산서 발행 오류 정정", "금액이 서로 다름", "건별로 대조", "차이 정리"]);
  });
  it("진행 중인 업무는 아래 항목에만 싣는다. 직접 고르면 주요 업무에도", () => {
    const wl = W([en("a", "대출 만기 연장", said), en("b", "미수금 입금 확인", said)], { todos: [{ id: "x", title: "심사 결과 확인", fromEntry: "a", createdAt: t, updatedAt: t } as Todo] });
    for (const k of ["month", "year"] as const) expect(mainOf(html(wl, rep(wl, k))).map((x) => x[0])).toEqual(["미수금 입금 확인"]);
    expect(mainOf(html(wl, { ...rep(wl, "month"), dutyPicks: { 자금: ["a"] } })).map((x) => x[0])).toContain("대출 만기 연장");
    const y = regenerate({ ...rep(wl, "year"), picks: ["e:a"] }, wl, t).report;
    expect(mainOf(html(wl, y)).map((x) => x[0])).toEqual(["대출 만기 연장"]);
  });
  it("월간은 직접 고른 업무가 먼저 들어가고 모자란 만큼 시스템이 채운다", () => {
    const m = mainOf(html(eight, { ...rep(eight, "month"), dutyPicks: { "회계·세무": ["c"], "구매·카드": ["h"] } })).map((x) => x[0]);
    expect(m).toHaveLength(6); expect(m).toEqual(expect.arrayContaining(["부가세 신고 자료 정리", "법인카드 영수증 정리"]));
  });
  it("연간은 고른 차례로 앞의 여섯 건. 전체 선택을 눌러도 한 장", () => {
    const r0 = rep(eight, "year"), all = regenerate(pickYear(r0, eight, "all"), eight, t).report, order = yearWorks(eight, all.start, all.end, all.picks, true).on;
    expect(order).toHaveLength(8);
    expect(mainOf(html(eight, all)).map((x) => x[0]).sort()).toEqual(order.slice(0, 6).map((w) => w.title).sort());
    const two = regenerate({ ...r0, picks: ["e:h", "e:c"] }, eight, t).report;
    expect(mainOf(html(eight, two)).map((x) => x[0]).sort()).toEqual(["법인카드 영수증 정리", "부가세 신고 자료 정리"]);
  });
  it("행 수정·빼기를 따른다: 뺀 줄 자리는 다음 업무가 채운다", () => {
    let r = rep(eight, "month"); const k = r.items.find((x) => x.text.includes("미수금 입금 확인") && x.key.startsWith("w:"))!;
    expect(mainOf(html(eight, editLine(r, k.key, k.text.replace("건별로 대조", "거래처에 물어 확인"), t))).find((x) => x[0] === "미수금 입금 확인")![2]).toBe("거래처에 물어 확인");
    const m = mainOf(html(eight, editLine(r, k.key, "", t, true))).map((x) => x[0]);
    expect(m).toHaveLength(6); expect(m).not.toContain("미수금 입금 확인");
  });
  it("여러 날 이어진 일은 날짜 나열 없이 한 일만, 긴 글은 줄인다. 안 적은 칸은 —", () => {
    const wl = W([en("a", "자료 요청", { action: "거래처에 요청" }, { caseId: "c" }), en("b", "답 받음", { action: "내역 대조", result: "확정" }, { caseId: "c", date: "2099-01-09" }), en("z", "명함 신청", { action: "가".repeat(300) })],
      { cases: [{ id: "c", title: "계약 확인", area: "기타", createdAt: t, updatedAt: t, endedOn: "2099-01-09" }] });
    const m = mainOf(html(wl, rep(wl, "month"))), c = m.find((x) => x[0] === "계약 확인")!, z = m.find((x) => x[0] === "명함 신청")!;
    expect(c).toEqual(["계약 확인", "—", "거래처에 요청, 내역 대조", "확정"]);
    expect(z[2]!.length).toBeLessThanOrEqual(80); expect(z[2]).toMatch(/…$/); expect(z[3]).toBe("—");
  });
  it("이어진 일의 역할 꼬리표와 되풀이된 말은 뺀다. 줄일 때는 말마디째", () => {
    const wl = W([en("a", "자료 요청", { action: "거래처에 자료 요청", role: "조율" }, { caseId: "c" }), en("b", "답 받음", { action: "내역 대조.", result: "완료", role: "검토" }, { caseId: "c", date: "2099-01-08" }), en("d", "마침", { action: "차이가 나는 줄을 표로 정리해 담당 부서에 하나씩 확인함", result: "완료", role: "직접 처리" }, { caseId: "c", date: "2099-01-09" })],
      { cases: [{ id: "c", title: "계약 확인", area: "기타", createdAt: t, updatedAt: t, endedOn: "2099-01-09" }] });
    expect(mainOf(html(wl, rep(wl, "month")))[0]).toEqual(["계약 확인", "—", "거래처에 자료 요청, 내역 대조…", "완료"]);
  });
  it("뺀 말마디가 있으면 말줄임표로 알리고, 금액은 자르거나 빼지 않는다(코드 검토 2026-12-27)", () => {
    const wl = W([en("a", "증빙 확인", { action: "빠진 지출 증빙을 부서별로 나눠 절반만 먼저 확인하고, 나머지 절반은 담당자 휴가로 아직 확인하지 못해 다음 주로 넘김", result: "일부 확인, 나머지는 아직 확인하지 못함" }),
      en("b", "지원금 신청", { action: "서류 접수", result: "환급 확정", impacts: [{ type: "입금", amount: 123456789, status: "확정" }] } as never)]);
    const r = rep(wl, "month"), k = r.items.find((x) => x.key === "w:e:b")!;
    const m = mainOf(html(wl, { ...r, items: r.items.map((x) => (x === k ? { ...x, text: x.text.replace(/ — 금액:.*$/, "") + " — 금액: 지원금 등 수령 확정 123,456,789원" } : x)) }));
    const a = m.find((x) => x[0] === "증빙 확인")!, b = m.find((x) => x[0] === "지원금 신청")!;
    expect(a[2]).toBe("빠진 지출 증빙을 부서별로 나눠 절반만 먼저 확인하고…"); expect(a[3]).toBe("일부 확인, 나머지는 아직 확인하지 못함");
    expect(b[3]).toBe("환급 확정, 지원금 등 수령 확정 123,456,789원");
  });
  it("직접 고친 줄은 적은 그대로: 새로 적은 조각을 빼지 않고, 진행 중인 업무도 자르지 않는다", () => {
    const long = "가".repeat(40), wl = W([en("a", "증빙 확인", said), en("g", "사무실 정리")], { todos: [{ id: "x", title: "확인", fromEntry: "g", createdAt: t, updatedAt: t } as Todo] });
    let r = rep(wl, "month"); const w = r.items.find((x) => x.key === "w:e:a")!, o = r.items.find((x) => /^o:/.test(x.key) && x.text.includes("사무실 정리"))!;
    r = editLine(r, w.key, `${w.text} — 비고: 재확인 예정 — 남은 일: 두 건`, t);
    const m = mainOf(html(wl, r))[0]!; expect(m.join("|")).toContain("비고: 재확인 예정"); expect(m[3]).toContain("남은 일: 두 건");
    r = editLine(r, o.key, `${long} — 다음 조치: ${"나".repeat(70)}`, t);
    const h = html(wl, r); expect(h).toContain(long); expect(h).toContain("나".repeat(70));
  });
  it("적은 글의 괄호는 지우지 않는다. 이 기간에 적은 것이 없는 업무의 구분은 총괄과 같다", () => {
    const one = W([en("a", "대금 확인", { action: "내역 대조", result: "지급 보류 (중복 청구 확인)", resultDate: "2099-01-08" })]);
    expect(mainOf(html(one, rep(one, "month")))[0]![3]).toBe("지급 보류 (중복 청구 확인)");
    const wl = W([en("a", "부가세 신고", {}, { caseId: "c", date: "2098-12-10" })], { cases: [{ id: "c", title: "정산 회의", area: "기타", createdAt: t, updatedAt: t, endedOn: "2099-01-09" }] });
    const h = html(wl, rep(wl, "month")); expect(h.split("주요 업무")[1]!.match(/<td class="q"[^>]*>([^<]*)/)![1]).toBe("회계·세무");
  });
  it("연간에 결과를 적은 일이 모자라면 까닭·조치를 적은 일로 여섯 건을 채우고, 아무것도 안 적은 일은 넣지 않는다", () => {
    const wl = W([en("a", "매출 세금계산서 정정", said), ...["b", "c", "d", "e", "f", "g"].map((x, i) => en(x, `사무실 점검 ${i}`, { cause: "부서 요청" })), en("h", "명함 신청")]);
    const names = mainOf(html(wl, rep(wl, "year"))).map((x) => x[0]); expect(names).toHaveLength(6); expect(names[0]).toBe("매출 세금계산서 정정"); expect(names).not.toContain("명함 신청");
  });
  it("제목이 같은 업무는 하나만 앞에 두고, 되풀이는 다른 업무가 모자랄 때만 싣는다", () => {
    const wl = W([...["01", "03", "05"].map((m) => en(`a${m}`, "지출 증빙 보완", said, { date: `2099-${m}-05` })), en("b", "미수금 입금 확인", said), en("c", "부가세 신고 자료 정리", { action: "장부와 대조" }), en("d", "차량 보험 갱신", { action: "견적 비교" }), en("e", "급여대장 작성", { action: "대장 작성" }), en("f", "구매 계약서 검토", { action: "조항 검토" })]);
    const names = mainOf(reportHtml(rep(wl, "year"), wl, "2099-12-31")).map((x) => x[0]); expect(names).toHaveLength(6); expect(new Set(names).size).toBe(6);
  });
  it("진행 중인 업무가 많아도 한 장: 여섯 줄까지 싣고 남은 건수를 적는다", () => {
    const es = Array.from({ length: 9 }, (_, i) => en(`g${i}`, `사무실 정리 ${i}`)), wl = W(es, { todos: es.map((e, i) => ({ id: `x${i}`, title: `확인 ${i}`, fromEntry: e.id, createdAt: t, updatedAt: t }) as Todo) });
    const h = html(wl, rep(wl, "month")); expect(h).toContain("외 3건"); expect(rowsOf(h, 3).length).toBeLessThanOrEqual(7);
  });
});

it("월간 고르기는 여섯 건까지라고 알리고, 연간은 연간 고르기 하나만 보인다", () => {
  expect(dutyPicksHtml(eight, rep(eight, "month"), TODAY)).toContain("여섯 건");
  expect(dutyPicksHtml(eight, rep(eight, "year"), TODAY)).toBe("");
});
