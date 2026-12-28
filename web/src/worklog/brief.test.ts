// 월간·연간 업무 보고는 두 장: 1쪽 주요 업무, 2쪽 업무 처리 현황(종류별 내용과 주별·월별 건수)·진행 중인 업무(사용자 2026-12-27 「주요 업무를 1페이지로 하고 다른 걸 2페이지로」). 두 쪽 다 A4 아래까지 채운다(같은 날 「페이지를 다 채워야 될거 아냐」). 가상 자료.
import { linked } from "./testkit";
import { afterEach, describe, expect, it } from "vitest";
import { emptyWorklog, type Detail, type Entry, type Report, type ReportKind, type Todo, type Worklog } from "./model";
import { confirm, editLine, newReport, pickYear, regenerate, yearWorks } from "./draft";
import { buildHtml, buildPage, detailHtml, reportHtml } from "./paper";
import { setLedger } from "./ledger";
import { dutyPicksHtml } from "./uiParts";

const t = "2099-01-05T01:00:00Z", TODAY = "2099-02-20";
const en = (id: string, text: string, detail?: Partial<Detail>, x: Partial<Entry> = {}): Entry => ({ id, date: "2099-01-05", area: "기타", text, qty: [], createdAt: t, updatedAt: t, ...(detail ? { detail: detail as Detail } : {}), ...x });
const W = (entries: Entry[], x: Partial<Worklog> = {}): Worklog => ({ ...emptyWorklog(), entries, ...x });
const rep = (wl: Worklog, k: ReportKind) => newReport(wl, k, "2099-01-05", "r", t);
const html = (wl: Worklog, r: Report) => reportHtml(r, wl, TODAY);
const heads = (h: string) => [...h.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/g)].map((m) => m[1]!.replace(/<[^>]+>/g, "").replace(/^\d+\.\s*/, "").trim());
/** n번째 항목의 줄마다 칸 글(머리 줄 뺌). */
const rowsOf = (h: string, n: number) => [...(h.split(/<section|<h2/).filter((x) => x.includes("<table") && !x.includes("kdoc-info"))[n - 1] ?? "").matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((m) => [...m[1]!.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((c) => c[1]!.replace(/<[^>]+>/g, "").trim())).filter((x) => x.length);
const mainOf = (h: string) => rowsOf(h, 1).map((r) => r.slice(-4));
const said = { problem: "금액이 서로 다름", action: "건별로 대조", result: "차이 정리" };
const eight = W([
  en("a", "매출 세금계산서 발행 오류 정정", said), en("b", "매입 계산서 누락 확인", said), en("c", "부가세 신고 자료 정리", said),
  en("d", "미수금 입금 확인", said), en("e", "2월 급여대장 작성", { action: "대장 작성" }), en("f", "사무실 임대차 계약 검토", { action: "조항 검토" }), en("g", "차량 보험 갱신", { action: "견적 비교" }), en("h", "법인카드 영수증 정리"),
]);
const many = W([...eight.entries, ...Array.from({ length: 8 }, (_, i) => en(`m${i}`, `${["사무실 비품 정리", "지출 증빙 보완", "급여 자료 정리", "계약서 검토"][i % 4]} ${i}`, { action: "처리함" }))]);
/** 한 쪽에 다 들어가지 않을 만큼 많은 업무(제목은 저마다 다름). */
const lots = W([...many.entries, ...Array.from({ length: 40 }, (_, i) => en(`z${i}`, `${["거래처 대금 지급", "세금계산서 발행", "급여 자료 확인", "비품 구매", "사무실 점검"][i % 5]} ${i}`, said))]);
const crowd = (wl: Worklog): Worklog => ({ ...wl, entries: [...wl.entries, ...Array.from({ length: 40 }, (_, i) => en(`z${i}`, `사무실 점검 ${String.fromCharCode(0xac00 + i * 28)}`, { action: "층마다 돌며 고칠 곳을 적음, 업체 두 곳에 견적을 받아 견줌, 고친 뒤 다시 돌며 하나씩 확인함, 남은 곳은 목록으로 정리해 둠, 다음 점검 날을 정해 알림" }))] });
/** 처리 현황 표의 줄: [종류, 내용, 기간마다 건수…, 계]. 연간은 종류와 내용이 한 칸. */
const nums = (r: string[]) => r.filter((x) => /^(—|[\d,]+)$/.test(x)).map((x) => (x === "—" ? 0 : +x.replace(/,/g, "")));
/** 처리 현황의 계 줄: 기간마다 건수, 끝은 계. */
const statusSum = (h: string) => nums(rowsOf(h.slice(h.indexOf("2. 업무 처리 현황") - 5), 1).at(-1)!);
afterEach(() => setLedger(null));

describe("월간·연간 업무 보고는 1쪽 주요 업무, 2쪽 처리 현황·진행 중", () => {
  it.each(["month", "year"] as const)("%s: 세 항목뿐이고 붙임이 없다. 확정본에도 붙임이 없다", (k) => {
    const r = rep(eight, k), h = html(eight, r);
    expect(heads(h)).toEqual(["주요 업무", "업무 처리 현황 (단위: 건)", "진행 중인 업무"]);
    expect(h.match(/class="wl-pg"/g)).toHaveLength(2);
    const [, one, two] = h.split('class="wl-pg"'); expect(one).toContain("kdoc-title"); expect(one).toContain("1. 주요 업무"); expect(one).not.toContain("2. 업무"); expect(two).toContain("3. 진행 중인 업무");
    expect(h).not.toMatch(/붙임|기한 준수|담당 업무|완료 예정일/);
    expect(confirm(r, buildHtml(r, eight, TODAY, false), t).confirmed!.html).not.toContain("붙임");
  });
  it("문서 안에 style 을 넣지 않는다: 실제 사이트의 보안 설정이 막아 쪽이 안 채워진다(줄 수는 data-rows 로)", () => {
    const wl = emptyWorklog();
    for (const k of ["month", "year"] as ReportKind[]) { const h = html(wl, newReport(wl, k, TODAY, "r", "2099-06-30T00:00:00Z")); expect(h).not.toContain("style="); expect(h).toContain('data-rows="0"'); }
  });
  it("한 줄을 아주 길게 고쳐도 그 줄은 적은 그대로 싣고, 나머지 업무도 들어가는 만큼 싣는다(검토 2026-12-27)", () => {
    for (const k of ["month", "year"] as const) {
      const r0 = rep(lots, k), row = r0.items.find((x) => x.sec === "2" && x.refs.includes("a"))!, long = "길게 적은 결과 ".repeat(25).trim();
      const h = html(lots, editLine(r0, row.key, `${row.text.split(" — ")[0]} — 결과: ${long}`, t));
      expect(h).toContain(long); expect(mainOf(h).length).toBeGreaterThan(4);
    }
  });
  it("기록이 없는 기간도 두 쪽뿐이다: 쪽 밖에 항목을 더 붙이지 않는다", () => {
    const wl = emptyWorklog();
    for (const k of ["month", "year"] as const) { const h = html(wl, rep(wl, k)); expect(heads(h)).toHaveLength(3); expect(h).toContain("이 기간 기록 없음"); }
  });
  it("주간은 그대로: 처리 내역과 붙임", () => {
    const h = html(eight, rep(eight, "week"));
    expect(heads(h)).toEqual(expect.arrayContaining(["업무 총괄", "주요 업무 처리 내역", "진행 중인 업무", "붙임"]));
    expect(detailHtml(rep(eight, "week"), eight, TODAY)).toBe("");
  });
  it("날짜별 내역은 본인 화면용 글에 모두 있다", () => {
    const d = detailHtml(rep(eight, "month"), eight, TODAY);
    expect(heads(d)).toContain("월간 업무 내역"); expect(d).not.toContain("업무 처리 현황");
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

describe("업무 처리 현황", () => {
  const voucher = (d: string, i: number) => ({ inserted: d, time: `09:0${i}`, type: "일반전표", src: "카드", key: `${d}-${i}` });
  const book = (...ds: string[]) => setLedger({ vouchers: ds.map(voucher), noInsert: 0, excluded: 0, asOf: "2099-12-31" } as never);
  it("구분마다 종류별 건수의 합이 처리 건수와 같다(전표·처리 기록·진행 중인 업무 포함)", () => {
    book("2099-01-05", "2099-01-05", "2099-01-05");
    const wl = W(eight.entries, { events: [{ id: "이체 파일|1", type: "이체 파일", at: t, date: "2099-01-05", label: "이체" }], todos: [{ id: "x", title: "회신 확인", fromEntry: "f", createdAt: t, updatedAt: t } as Todo] });
    const p = buildPage(rep(wl, "month"), wl, TODAY).page;
    for (const d of p.duties) expect(d.types.reduce((n, x) => n + x.n, 0)).toBe(d.acts);
    expect(p.duties.reduce((n, d) => n + d.acts, 0)).toBe(12);
    expect(p.duties[0]!.types[0]).toMatchObject({ type: "전표 입력·장부 정리", n: 3 });   // 많은 것부터
  });
  // 2099-01-01 은 목요일: 1주차 1~4일, 2주차 5~11일, 3주차 12~18일, 4주차 19~25일, 5주차 26~31일.
  it("월간은 주별, 연간은 월별 건수이고 줄마다·칸마다 더하면 계와 같다", () => {
    book("2099-01-02", "2099-01-12", "2099-01-12", "2099-03-03", "2099-12-31");
    const wl = W([en("a", "매출 세금계산서 발행 오류 정정", said), en("d", "미수금 입금 확인", said, { date: "2099-01-30" }), en("e", "미수금 입금 확인", said, { date: "2099-07-01" })]);
    const m = rowsOf(html(wl, rep(wl, "month")), 2), y = rowsOf(html(wl, rep(wl, "year")), 2);
    expect(nums(m.find((x) => x.includes("전표 입력·장부 정리"))!)).toEqual([1, 0, 2, 0, 0, 3]);
    expect(nums(m.at(-1)!)).toEqual([1, 1, 2, 0, 1, 5]);
    expect(nums(y.find((x) => x.some((c) => c.startsWith("전표 입력·장부 정리")))!)).toEqual([3, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1, 5]);
    expect(nums(y.at(-1)!)).toEqual([5, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 1, 8]);
    for (const rows of [m, y]) for (const x of rows.map(nums).filter((v) => v.length > 1)) expect(x.slice(0, -1).reduce((a, b) => a + b, 0)).toBe(x.at(-1));
  });
  it("주차는 주간 보고 이름과 같다. 앞뒤 달 주차에 걸친 날은 첫 주·마지막 주에 넣어 빠지지 않는다", () => {
    // 2099-05-01(금)은 4월 5주차라 5월 첫 칸에. 2099-06-29·30(월·화)은 7월 1주차라 6월 마지막 칸에.
    const wl = W([en("a", "미수금 입금 확인", said, { date: "2099-05-01" }), en("b", "미수금 입금 확인", said, { date: "2099-06-30" })]);
    const of = (d: string) => nums(rowsOf(reportHtml(newReport(wl, "month", d, "r", t), wl, "2099-12-31"), 2).at(-1)!);
    expect(of("2099-05-01")).toEqual([1, 0, 0, 0, 1]); expect(of("2099-06-01")).toEqual([0, 0, 0, 1, 1]);
  });
  it("일지에 짝지은 전표는 전표를 넣은 날에 센다", () => {
    book("2099-01-02", "2099-01-12", "2099-01-12");
    const wl = W([en("a", "카드 전표 입력", {}, { date: "2099-01-20", drafts: [{ id: "draft|전표|2099-01-12", n: 2 }] } as never)]);
    expect(nums(rowsOf(html(wl, rep(wl, "month")), 2).at(-1)!)).toEqual([1, 0, 2, 0, 0, 3]);
  });
  it("주요 내용은 일지에 적은 업무와 자료에서 센 건수만. 뺀 업무는 싣지 않고, 칸에 다 못 실으면 「등」", () => {
    book("2099-01-02");
    const wl = W(["미수금 입금 확인", "외화 입금 정리", "입금 예정일 확인"].map((x, i) => en(`d${i}`, x, i ? undefined : said))), r = rep(wl, "month");
    const row = (x: Report) => rowsOf(html(wl, x), 2).find((v) => v.includes("입금·미수 확인"))!;
    expect(row(r).join("|")).toContain("미수금 입금 확인, 외화 입금 정리, 입금 예정일 확인|");
    const lots = W(Array.from({ length: 9 }, (_, i) => en(`d${i}`, `거래처 ${i} 미수금 입금 확인`)));
    expect(rowsOf(html(lots, rep(lots, "month")), 2).find((v) => v.includes("입금·미수 확인"))!.join("|")).toMatch(/거래처 \d 미수금 입금 확인 등\|/);
    const k = r.items.find((x) => x.text.includes("미수금 입금 확인") && x.key.startsWith("w:"))!;
    expect(row(editLine(r, k.key, "", t, true)).join("|")).not.toContain("미수금");
    expect(rowsOf(html(wl, r), 2).find((v) => v.includes("전표 입력·장부 정리"))!.join("|")).toContain("전표 1건 입력");
  });
  it("구분마다 처리 건수, 맨 아래에 완료·진행 업무 수. 처리한 것이 없는 구분은 —", () => {
    const wl = W([en("a", "미수금 입금 확인", said)]), h = html(wl, rep(wl, "month"));
    expect(h).toMatch(/자금<br><span class="s">1건<\/span>/); expect(h).toContain("(완료 업무 1건, 진행 업무 0건)");
    expect(rowsOf(h, 2).find((x) => x[0]!.startsWith("총무"))!.slice(1).every((x) => x === "—" || x === "0")).toBe(true);
  });
});

describe("앞 기간에 적고 이 기간에 결정한 업무", () => {
  it("결과를 앞 기간에 확인했으면 이 기간에 결정한 날의 달·주에 센다", () => {
    const wl = W([en("x", "사무실 임대차 계약 검토", { result: "검토함", resultDate: "2098-12-20", decision: { by: "대표", what: "계약", outcome: "승인", date: "2099-01-08" } } as never, { date: "2098-12-10" })]);
    expect(statusSum(html(wl, rep(wl, "year")))).toEqual([1, ...Array(11).fill(0), 1]);
    expect(statusSum(html(wl, rep(wl, "month"))).slice(0, 3)).toEqual([0, 1, 0]);
  });
});
describe("진행 중 줄에서 빼거나 고친 업무는 처리 현황도 따른다", () => {
  const wl = W([en("a", "미수금 입금 확인"), en("b", "외화 입금 정리", said)], { todos: [{ id: "x", title: "회신 확인", fromEntry: "a", createdAt: t, updatedAt: t } as Todo] });
  const of = (r: Report) => r.items.find((x) => x.key.startsWith("o:"))!;
  it("연간에 진행 중 줄로만 실린 업무를 빼면 처리 현황에도 이름과 건수가 없다", () => {
    const r = rep(wl, "year"), was = html(wl, r), h = html(wl, editLine(r, of(r).key, "", t, true));
    expect(was).toContain("미수금 입금 확인"); expect(nums(rowsOf(was, 2).at(-1)!).at(-1)).toBe(2);
    expect(h).not.toContain("미수금 입금 확인"); expect(nums(rowsOf(h, 2).at(-1)!).at(-1)).toBe(1);
  });
  it("진행 중 줄의 제목을 고치면 주요 업무와 처리 현황도 고친 제목이다", () => {
    const wl1 = { ...wl, entries: wl.entries.slice(0, 1) }, r = rep(wl1, "year"), h = html(wl1, editLine(r, of(r).key, of(r).text.replace("미수금 입금 확인", "거래처 입금 대조"), t));
    expect(h).not.toContain("미수금 입금 확인"); expect(h.split("거래처 입금 대조")).toHaveLength(4);
  });
});
describe("휴대폰에서 보는 처리 현황", () => {
  it("계가 줄마다 크게 보일 칸이고, 건수 없는 주·달은 접을 표시가 붙는다", () => {
    const wl = emptyWorklog(); setLedger({ vouchers: [{ inserted: "2099-01-07", time: "09:00", type: "일반전표", src: "카드", key: "20990105-1" }], noInsert: 0, excluded: 0, asOf: "2099-01-31" });
    try { for (const k of ["month", "year"] as const) { const tr = html(wl, rep(wl, k)).split("2. 업무 처리 현황")[1]!.match(/<tr class="duty">[\s\S]*?<\/tr>/)![0];
      expect(tr.match(/class="n key"[^>]*>1</g)).toHaveLength(1); expect(tr.match(/class="n z"[^>]*>—</g)!.length).toBe((tr.match(/<td class="n/g)!.length) - 2); } } finally { setLedger(null); }
  });
});
describe("주요 업무", () => {
  it("쪽이 찰 때까지, 구분마다 고루, 까닭·조치·결과를 많이 적은 업무 먼저", () => {
    const m = mainOf(html(many, rep(many, "month"))), names = m.map((x) => x[0]);
    expect(m).toHaveLength(16);   // 자리가 있으면 까닭·조치·결과가 없는 업무까지 모두
    expect(names).toEqual(expect.arrayContaining(["미수금 입금 확인", "2월 급여대장 작성", "법인카드 영수증 정리"]));
    const full = mainOf(html(lots, rep(lots, "month"))).map((x) => x[0]);
    expect(full.length).toBeGreaterThan(16); expect(full.length).toBeLessThan(35);
    expect(full).toContain("미수금 입금 확인"); expect(full).toContain("법인카드 영수증 정리");   // 번호만 다른 비슷한 업무보다 앞(사용자 2026-12-28)
    expect(mainOf(html(eight, rep(eight, "month")))).toHaveLength(8);
    expect(m[0]).toEqual(["매출 세금계산서 발행 오류 정정", "금액이 서로 다름", "건별로 대조", "차이 정리"]);
  });
  const open = (...ids: string[]): Partial<Worklog> => ({ todos: ids.map((x) => ({ id: `t${x}`, title: `${x} 다음 조치`, fromEntry: x, createdAt: t, updatedAt: t }) as Todo) });
  it("끝난 업무로 1쪽이 차지 않으면 진행 중인 업무로 채우고, 결과 칸에 「진행 중」이라고 적는다(사용자 2026-12-27 「모든 업무가 진행중이어도 1쪽이 비면 안되는데?」)", () => {
    const wl = W([en("a", "대출 만기 연장", said), en("b", "미수금 입금 확인", said), en("c", "명함 신청", { action: "시안 확인" })], open("a", "c"));
    for (const k of ["month", "year"] as const) {
      const m = mainOf(html(wl, rep(wl, k))), of = (x: string) => m.find((r) => r[0] === x)!;
      expect(m).toHaveLength(3); expect(of("명함 신청")[3]).toBe("진행 중"); expect(of("대출 만기 연장")[3]).toBe("진행 중 (차이 정리)"); expect(of("미수금 입금 확인")[3]).toBe("차이 정리");
      expect(rowsOf(html(wl, rep(wl, k)), 3).map((r) => r.at(-2))).toEqual(expect.arrayContaining(["대출 만기 연장", "명함 신청"]));   // 2쪽 「진행 중인 업무」에도 그대로
    }
    const all = W(eight.entries, open(..."abcdefgh"));
    for (const k of ["month", "year"] as const) { const m = mainOf(html(all, rep(all, k))); expect(m).toHaveLength(8); expect(m.every((r) => r[3]!.startsWith("진행 중"))).toBe(true); }
  });
  it("끝난 업무로 1쪽이 차면 진행 중인 업무는 싣지 않는다. 직접 고르면 싣는다", () => {
    const wl = W(lots.entries, open("d"));
    for (const k of ["month", "year"] as const) expect(mainOf(html(wl, rep(wl, k))).map((x) => x[0])).not.toContain("미수금 입금 확인");
    expect(mainOf(html(wl, { ...rep(wl, "month"), dutyPicks: { 자금: ["d"] } })).map((x) => x[0])).toContain("미수금 입금 확인");
    expect(mainOf(html(wl, regenerate({ ...rep(wl, "year"), picks: ["e:d"] }, wl, t).report)).map((x) => x[0])).toContain("미수금 입금 확인");
  });
  it("연간에 고른 업무가 적으면 진행 중인 업무로도 채우되 끝난 업무 뒤에. 뺀 업무는 채우지 않는다", () => {
    const wl = W(eight.entries, open("a", "b")), r = regenerate({ ...rep(wl, "year"), picks: ["e:h"] }, wl, t).report;
    expect(mainOf(html(wl, r))).toHaveLength(8); expect(yearWorks(wl, r.start, r.end, r.picks).fill.slice(-2).map((w) => w.key).sort()).toEqual(["e:a", "e:b"]);
    const off = mainOf(html(wl, regenerate(pickYear(r, wl, { key: "e:a", on: false }), wl, t).report)).map((x) => x[0]); expect(off).toHaveLength(7); expect(off).not.toContain("매출 세금계산서 발행 오류 정정");
    expect(html(wl, regenerate(pickYear(r, wl, "none"), wl, t).report).split('class="wl-pg"')[1]).toContain("해당 없음");
  });
  it("이 기간에 적은 것이 없어도 앞에서 이어진 진행 업무로 채운다. 뺀 줄은 싣지 않는다", () => {
    const wl = W([en("a", "대출 만기 연장", { action: "서류 접수" }, { date: "2098-12-10" })], open("a"));
    for (const k of ["month", "year"] as const) {
      const r = rep(wl, k), m = mainOf(html(wl, r)); expect(m).toHaveLength(1); expect(m[0]![0]).toBe("대출 만기 연장"); expect(m[0]![2]).toContain("서류 접수"); expect(m[0]![3]).toBe("진행 중");
      expect(html(wl, editLine(r, r.items.find((x) => x.key.startsWith("o:"))!.key, "", t, true))).not.toContain("대출 만기 연장");
    }
    const none = regenerate(pickYear(rep(wl, "year"), wl, "none"), wl, t).report; expect(html(wl, none).split('class="wl-pg"')[1]).toContain("해당 없음");
  });
  it("앞에서 이어진 진행 업무가 늘 하던 업무보다 먼저다. 직접 고른 늘 하던 업무와 이어지기만 한 늘 하던 업무의 자리는 그대로(자동 검토 2026-12-28)", () => {
    const usual = crowd(W([])).entries.map((e, i) => ({ ...e, text: `주간 점검 ${String.fromCharCode(0xac00 + i * 28)}` })), carried = (id: string, text: string) => en(id, text, { action: "서류 접수" }, { date: "2098-12-10" });
    const wl = W([...usual, carried("a", "대출 만기 연장"), carried("w", "주간 회의 자료")], open("a", "w")), names = (r: Report) => mainOf(html(wl, r)).map((x) => x[0]!);
    for (const k of ["month", "year"] as const) { const m = names(rep(wl, k)); expect(m).toContain("대출 만기 연장"); expect(m).not.toContain("주간 회의 자료"); expect(m.length).toBeGreaterThan(5); }
    const ids = usual.map((e) => e.id), two = ids.slice(-2), last = usual.slice(-2).map((e) => e.text);
    expect(names({ ...rep(wl, "month"), dutyPicks: { 총무: two } })).toEqual(expect.arrayContaining([...last, "대출 만기 연장"]));
    expect(names(regenerate({ ...rep(wl, "year"), picks: ids.map((x) => `e:${x}`) }, wl, t).report)).not.toContain("대출 만기 연장");
  });
  it("연간에서 뺀 업무는 이어진 업무로도 처리 내역으로도 다시 실리지 않는다(코드 검토 2026-12-27)", () => {
    const one = (h: string) => h.split('class="wl-pg"')[1]!;
    const wl = W([en("a", "대출 만기 연장", { ...said, resultDate: "2099-01-08" }, { date: "2098-12-10" }), en("b", "명함 신청")], open("a")), r0 = rep(wl, "year");
    expect(one(html(wl, r0))).toContain("대출 만기 연장"); expect(one(html(wl, regenerate(pickYear(regenerate({ ...r0, picks: ["e:b", "e:a"] }, wl, t).report, wl, { key: "e:a", on: false }), wl, t).report))).not.toContain("대출 만기 연장");
    const w2 = W([en("a", "대출 만기 연장", said), en("b", "명함 신청", said)]), off = regenerate(pickYear(rep(w2, "year"), w2, { key: "e:a", on: false }), w2, t).report;
    expect(one(html(w2, editLine(off, "s:e:b", "", t, true)))).not.toContain("대출 만기 연장");
  });
  it("확정한 지난달 보고 뒤에 결과를 적은 업무가 아직 진행 중이면 한 번만, 「진행 중」으로 싣는다", () => {
    const es = [en("a", "대출 만기 연장", { action: "서류 접수" }, { date: "2098-12-10" }), en("b", "추가 서류 제출", { action: "서류 보완" }, { date: "2098-12-12", kind: "개선" })];
    const todos = [{ id: "x", title: "추가 서류 제출", fromEntry: "a", entryId: "b", doneOn: "2098-12-12", createdAt: t, updatedAt: t }, { id: "y", title: "심사 결과 확인", fromEntry: "b", createdAt: t, updatedAt: t }] as Todo[];
    const w0 = W(es, { todos }), dec = confirm(newReport(w0, "month", "2098-12-05", "d", "2099-01-02T01:00:00Z"), "<p></p>", "2099-01-02T01:00:00Z");
    const wl = { ...w0, reports: [dec], entries: [es[0]!, { ...es[1]!, detail: { ...es[1]!.detail!, result: "승인됨", resultDate: "2098-12-28" } }] };
    const r = rep(wl, "month"), m = mainOf(html(wl, r)); expect(r.items.some((x) => x.key.startsWith("l:"))).toBe(true); expect(m).toHaveLength(1); expect(m[0]![3]).toBe("진행 중 (승인됨)");
  });
  it.each(["month", "year"] as const)("%s: 기간이 끝난 뒤에 확인한 결과의 금액은 고르는 데 쓰지 않는다(자동 검토 2026-12-28)", (k) => {
    const wl = crowd(W([en("a", "사무실 의자 수리", { result: "보험금 30,000,000원 수령", resultDate: "2100-01-03" })])), titles = (x: Worklog) => mainOf(html(x, rep(x, k))).map((r) => r[0]);
    expect(titles(wl).length).toBeGreaterThan(5); expect(titles(wl)).not.toContain("사무실 의자 수리");
    const now = { ...wl, entries: wl.entries.map((e) => (e.id === "a" ? { ...e, detail: { ...e.detail!, resultDate: "2099-01-05" } } : e)) }; expect(titles(now)).toContain("사무실 의자 수리");
  });
  it("결과 글에 「진행 중단」이 있어도 진행 중 표시를 붙인다. 업무 구분은 2쪽과 같다", () => {
    const wl = linked(W([en("p", "급여 자료 확인", {}, { date: "2098-12-10" }), en("a", "세금계산서 발행", { action: "발행", result: "협의 진행 중단하고 다시 검토" })], open("a")), "p", "a");
    const h = html(wl, rep(wl, "month")); expect(mainOf(h)[0]![3]).toBe("진행 중 (협의 진행 중단하고 다시 검토)"); expect(rowsOf(h, 1)[0]![0]).toBe(rowsOf(h, 3)[0]![0]);
  });
  it("연간 「전체 선택」도 끝난 업무가 먼저, 진행 중인 업무는 뒤에", () => {
    const wl = W([...lots.entries.map((e) => ({ ...e, detail: undefined })), ...Array.from({ length: 20 }, (_, i) => en(`o${i}`, `계약 갱신 ${i}`, said))], open(...Array.from({ length: 20 }, (_, i) => `o${i}`)));
    const all = regenerate(pickYear(rep(wl, "year"), wl, "all"), wl, t).report; expect(mainOf(html(wl, all)).some((x) => x[3]!.startsWith("진행 중"))).toBe(false);
  });
  it("장부 전표뿐인 기간은 처리한 내역을 1쪽에 싣는다. 기록이 전혀 없을 때만 비었다고 적는다", () => {
    const wl = emptyWorklog(); expect(html(wl, rep(wl, "month"))).toContain("이 기간 기록 없음");
    setLedger({ vouchers: [{ inserted: "2099-01-07", time: "09:00", type: "일반전표", src: "카드", key: "20990105-1" }], noInsert: 0, excluded: 0, asOf: "2099-01-31" });
    for (const k of ["month", "year"] as const) { const m = mainOf(html(wl, rep(wl, k))); expect(m).toHaveLength(1); expect(m[0]!.join()).toContain("1건"); }
  });
  it("월간은 직접 고른 업무가 먼저 들어가고 모자란 만큼 시스템이 채운다", () => {
    const m = mainOf(html(many, { ...rep(many, "month"), dutyPicks: { "회계·세무": ["c"], "구매·카드": ["h"] } })).map((x) => x[0]);
    expect(m).toHaveLength(16);
    const f = mainOf(html(lots, { ...rep(lots, "month"), dutyPicks: { "구매·카드": ["h"] } })).map((x) => x[0]); expect(f).toContain("법인카드 영수증 정리");
  });
  it("연간은 고른 업무부터 한 쪽이 찰 때까지. 적게 골랐으면 나머지 업무로 채우고, 체크를 푼 업무는 채우지 않는다", () => {
    const r0 = rep(eight, "year"), all = regenerate(pickYear(rep(lots, "year"), lots, "all"), lots, t).report, order = yearWorks(lots, all.start, all.end, all.picks, true).on;
    expect(order).toHaveLength(56);
    const on = mainOf(html(lots, all)).map((x) => x[0]); expect(on.length).toBeGreaterThan(16); expect(on.length).toBeLessThan(35);
    expect(on.sort()).toEqual(order.slice(0, on.length).map((w) => w.title).sort());
    const two = regenerate({ ...r0, picks: ["e:h", "e:c"] }, eight, t).report;
    expect(mainOf(html(eight, two))).toHaveLength(8);
    const few = regenerate({ ...rep(lots, "year"), picks: ["e:h", "e:c"] }, lots, t).report, names = mainOf(html(lots, few)).map((x) => x[0]);
    expect(names).toEqual(expect.arrayContaining(["법인카드 영수증 정리", "부가세 신고 자료 정리"])); expect(names.length).toBeGreaterThan(16);
    const off = regenerate(pickYear(r0, eight, { key: "e:h", on: false }), eight, t).report;
    expect(mainOf(html(eight, off)).map((x) => x[0])).not.toContain("법인카드 영수증 정리"); expect(mainOf(html(eight, off))).toHaveLength(7);
    expect(mainOf(html(eight, regenerate(pickYear(off, eight, { key: "e:h", on: true }), eight, t).report))).toHaveLength(8);
  });
  it("행 수정·빼기를 따른다: 뺀 줄 자리는 다음 업무가 채운다", () => {
    const r = rep(many, "month"); const k = r.items.find((x) => x.text.includes("미수금 입금 확인") && x.key.startsWith("w:"))!;
    expect(mainOf(html(many, editLine(r, k.key, k.text.replace("건별로 대조", "거래처에 물어 확인"), t))).find((x) => x[0] === "미수금 입금 확인")![2]).toBe("거래처에 물어 확인");
    const m = mainOf(html(many, editLine(r, k.key, "", t, true))).map((x) => x[0]);
    expect(m).toHaveLength(15); expect(m).not.toContain("미수금 입금 확인");
  });
  it("여러 날 이어진 일은 날짜 나열 없이 한 일만, 긴 글은 줄인다. 안 적은 칸은 —", () => {
    const wl = linked(W([en("a", "계약 확인", { action: "거래처에 요청" }), en("b", "답 받음", { action: "내역 대조", result: "확정" }, { date: "2099-01-09" }), en("z", "명함 신청", { action: "가".repeat(300) })]), "a", "b");
    const m = mainOf(html(wl, rep(wl, "month"))), c = m.find((x) => x[0] === "계약 확인")!, z = m.find((x) => x[0] === "명함 신청")!;
    expect(c).toEqual(["계약 확인", "—", "거래처에 요청, 내역 대조", "확정"]);
    expect(z[2]!.length).toBeLessThanOrEqual(150); expect(z[2]).toMatch(/…$/); expect(z[3]).toBe("—");
  });
  it("이어진 일의 역할 꼬리표와 되풀이된 말은 뺀다. 자리가 있으면 다 싣고, 줄일 때는 말마디째", () => {
    const wl = linked(W([en("a", "계약 확인", { action: "거래처에 자료 요청", role: "조율" }), en("b", "답 받음", { action: "내역 대조.", result: "완료", role: "검토" }, { date: "2099-01-08" }), en("d", "마침", { action: "차이가 나는 줄을 표로 정리해 담당 부서에 하나씩 확인함", result: "완료", role: "직접 처리" }, { date: "2099-01-09" })]), "a", "b", "d");
    expect(mainOf(html(wl, rep(wl, "month")))[0]).toEqual(["계약 확인", "—", "거래처에 자료 요청, 내역 대조, 차이가 나는 줄을 표로 정리해 담당 부서에 하나씩 확인함", "완료"]);
    const w2 = crowd(wl); expect(mainOf(html(w2, rep(w2, "month"))).find((x) => x[0] === "계약 확인")).toEqual(["계약 확인", "—", "거래처에 자료 요청, 내역 대조…", "완료"]);
  });
  it("뺀 말마디가 있으면 말줄임표로 알리고, 금액은 자르거나 빼지 않는다(코드 검토 2026-12-27)", () => {
    const wl = crowd(W([en("a", "증빙 확인", { action: "빠진 지출 증빙을 부서별로 나눠 절반만 먼저 확인하고, 나머지 절반은 담당자 휴가로 아직 확인하지 못해 다음 주로 넘김", result: "일부 확인, 나머지는 아직 확인하지 못함" }),
      en("b", "지원금 신청", { action: "서류 접수", result: "환급 확정", impacts: [{ type: "입금", amount: 123456789, status: "확정" }] } as never)]));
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
  it("적은 글의 괄호는 지우지 않는다", () => {
    const one = W([en("a", "대금 확인", { action: "내역 대조", result: "지급 보류 (중복 청구 확인)", resultDate: "2099-01-08" })]);
    expect(mainOf(html(one, rep(one, "month")))[0]![3]).toBe("지급 보류 (중복 청구 확인)");
  });
  it("연간에 결과를 적은 일이 모자라면 까닭·조치를 적은 일, 그다음 나머지 일로 채운다", () => {
    const wl = W([en("a", "매출 세금계산서 정정", said), ...[..."bcdefgijklmn"].map((x, i) => en(x, `사무실 점검 ${i}`, { cause: "부서 요청" })), en("h", "명함 신청")]);
    const names = mainOf(html(wl, rep(wl, "year"))).map((x) => x[0]); expect(names).toHaveLength(14); expect(names[0]).toBe("매출 세금계산서 정정"); expect(names).toContain("명함 신청");
    expect(yearWorks(wl, "2099-01-01", "2099-12-31", undefined).fill.slice(0, 2).map((w) => w.title)).toEqual(["사무실 점검 0", "명함 신청"]);   // 번호만 다른 점검은 하나만 앞에(사용자 2026-12-28)
  });
  it("제목이 같은 업무는 하나만 앞에 두고, 되풀이는 다른 업무가 모자랄 때만 싣는다", () => {
    const wl = W([...["01", "03", "05"].map((m) => en(`a${m}`, "지출 증빙 보완", said, { date: `2099-${m}-05` })), ...Array.from({ length: 6 }, (_, i) => en(`v${i}`, `사무실 점검 ${i}`, { action: "점검" })), en("b", "미수금 입금 확인", said), en("c", "부가세 신고 자료 정리", { action: "장부와 대조" }), en("d", "차량 보험 갱신", { action: "견적 비교" }), en("e", "급여대장 작성", { action: "대장 작성" }), en("f", "구매 계약서 검토", { action: "조항 검토" })]);
    const at = (x: Worklog) => mainOf(reportHtml(rep(x, "year"), x, "2099-12-31")).map((v) => v[0]);
    expect(at(wl)).toHaveLength(14); expect(at(crowd(wl)).filter((x) => x === "지출 증빙 보완")).toHaveLength(1);
  });
  it("진행 중인 업무는 2쪽에 들어가는 만큼 싣고 남은 건수를 적는다", () => {
    const es = Array.from({ length: 60 }, (_, i) => en(`g${i}`, `사무실 정리 ${i}`)), wl = W(es, { todos: es.map((e, i) => ({ id: `x${i}`, title: `확인 ${i}`, fromEntry: e.id, createdAt: t, updatedAt: t }) as Todo) });
    for (const k of ["month", "year"] as const) { const h = html(wl, rep(wl, k)), n = rowsOf(h, 3).length - 1; expect(n).toBeGreaterThan(12); expect(n).toBeLessThan(45); expect(h).toContain(`외 ${60 - n}건`); }
  });
});

it("월간 고르기는 1쪽이 찰 때까지라고 알리고, 연간은 연간 고르기 하나만 보인다", () => {
  expect(dutyPicksHtml(eight, rep(eight, "month"), TODAY)).toContain("1쪽이 찰 때까지");
  expect(dutyPicksHtml(eight, rep(eight, "year"), TODAY)).toBe("");
});
