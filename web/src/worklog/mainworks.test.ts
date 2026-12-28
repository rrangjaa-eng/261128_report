// 월간·연간 「주요 업무」 고르는 기준(사용자 2026-12-28 「기존의 업무들과 계속 유사한 업무들은 고르지 말고 평소 업무보다 드문 업무가 있으면 그것도 고르게 해」). 가상 자료.
import { sayLines } from "../calc/how";
import { describe, expect, it } from "vitest";
import { emptyWorklog, type Detail, type Entry, type Worklog } from "./model";
import { newReport, yearWorks } from "./draft";
import { dutyPicksHtml, yearPicksHtml } from "./uiParts";
import { reportHtml, reportPaper } from "./paper";
import { amountIn, MAIN_RULE, mainOrder, mainWhy, type MainWork } from "./mainworks";

const t = "2099-01-05T01:00:00Z", END = "2099-12-31";
let n = 0;
const en = (date: string, text: string, detail?: Partial<Detail>): Entry => ({ id: `e${++n}`, date, area: "기타", text, qty: [], createdAt: t, updatedAt: t, ...(detail ? { detail: detail as Detail } : {}) });
/** 한 해 내내 되풀이한 일: 거래처만 다른 계산서 발행(달마다 두 번)과 카드 영수증 정리(달마다 한 번). */
const names = ["가람", "나래", "다솜", "라온", "마루", "바다", "사랑", "아람", "자람", "차오", "카라", "타래"];
const usual = () => names.flatMap((x, i) => { const m = String(i + 1).padStart(2, "0"); return [en(`2099-${m}-03`, `${x}상사 세금계산서를 발행했다`), en(`2099-${m}-18`, `매출 세금계산서 발행_${x}산업`), en(`2099-${m}-10`, `법인카드 영수증 정리(${i + 1}월)`)]; });
const wlOf = (...es: Entry[]): Worklog => ({ ...emptyWorklog(), entries: [...usual(), ...es] });
const work = (e: Entry): MainWork => ({ title: e.text, entries: [e] });
const order = (wl: Worklog, es = wl.entries) => mainOrder(es.map(work), wl, END).map((w) => w.title);
const why = (wl: Worklog, e: Entry) => mainWhy(work(e), wl, END);

describe("주요 업무 고르는 기준", () => {
  it("거래처 이름만 다른 되풀이 업무는 자세히 적었어도 고르지 않고 맨 뒤에 둔다", () => {
    const again = en("2099-12-20", "하늘상사 세금계산서를 발행했다", { cause: "요청", action: "발행", result: "끝" }), plain = en("2099-12-21", "명함 신청");
    const wl = wlOf(again, plain);
    expect(why(wl, again)).toMatchObject({ pick: false, tier: "되풀이" });
    expect(order(wl, [again, plain])).toEqual(["명함 신청", "하늘상사 세금계산서를 발행했다"]);
  });
  it("붙여 쓴 제목도 같은 업무로 센다", () => {
    const e = en("2099-12-20", "매출세금계산서발행_하늘상사");
    expect(why(wlOf(e), e).tier).toBe("되풀이");
  });
  it("대표 지시, 회사에 영향을 준 일은 자세히 적은 평소 업무보다 먼저다", () => {
    const boss = en("2099-12-01", "사무실 후보지 등기부 검토", { trigger: "대표 지시" }), fix = en("2099-12-02", "급여대장 오류를 바로잡음"), save = en("2099-12-03", "보험 다시 견적", { impact: { type: "세금·비용을 줄임", status: "확정" } as Detail["impact"] });
    const long = [en("2099-03-04", "차량 정비 예약", { cause: "가", action: "나", result: "다" }), en("2099-06-04", "차량 정비 예약"), en("2099-09-04", "차량 정비 예약")];
    const wl = wlOf(boss, fix, save, ...long);
    expect(order(wl, [long[0]!, boss, fix, save]).at(-1)).toBe("차량 정비 예약");
    expect(why(wl, boss).why).toContain("대표 지시"); expect(why(wl, fix).why).toContain("문제 해결"); expect(why(wl, save).why).toContain("세액·비용 감면");
  });
  it("대표 지시라도 늘 하던 일이면 고르지 않는다", () => {
    const e = en("2099-12-20", "하늘상사 세금계산서를 발행했다", { trigger: "대표 지시" });
    expect(why(wlOf(e), e)).toMatchObject({ pick: false, tier: "되풀이" });
  });
  it("늘 하던 일이라도 드문 문제를 바로잡았으면 고른다", () => {
    const e = en("2099-12-20", "세금계산서 이중 발행을 찾아 바로잡음");
    expect(why(wlOf(e), e)).toMatchObject({ pick: true, tier: "주요" });
  });
  it("평소보다 드문 업무를 고르고, 앞이 모두 주요 업무로 차지 않게 섞는다", () => {
    const rare = en("2099-12-05", "정기예금 해지 처리"), big = ["급여대장 오류를 바로잡음", "보험료 오류를 바로잡음", "퇴직금 오류를 바로잡음", "연차수당 오류를 바로잡음"].map((x) => en("2099-12-02", x));
    const wl = wlOf(rare, ...big);
    expect(why(wl, rare)).toMatchObject({ pick: true, tier: "드묾" });
    expect(order(wl, [...big, rare]).indexOf(rare.text)).toBe(2);
  });
  it("기록이 석 달·스무 날이 안 되면 드물다고 하지 않는다", () => {
    const e = en("2099-01-05", "정기예금 해지 처리"), wl = { ...emptyWorklog(), entries: [e, en("2099-01-06", "명함 신청")] };
    expect(mainWhy(work(e), wl, "2099-01-31").tier).toBe("그 밖");
  });
  it("기간 뒤에 적은 일지는 판단에 넣지 않는다(지난달 보고가 나중에 바뀌지 않게)", () => {
    const e = en("2099-07-05", "정기예금 해지 처리"), later = ["08", "09", "10", "11", "12"].map((m) => en(`2099-${m}-05`, "정기예금 해지 처리")), wl = wlOf(e, ...later);
    expect(mainWhy(work(e), wl, "2099-07-31").tier).toBe("드묾"); expect(mainWhy(work(e), wl, END).tier).toBe("되풀이");
  });
  it("비슷한 주요 업무가 여럿이면 하나만 앞에 둔다", () => {
    const a = en("2099-11-02", "인턴십 지원금 신청 접수"), b = en("2099-12-02", "인턴십 지원금 신청 보완"), c = en("2099-12-05", "명함 신청");
    expect(order(wlOf(a, b, c), [a, b, c]).at(-1)).toMatch(/인턴십 지원금/);
  });
  it("전표·승인 기록을 그대로 넣은 줄은 되풀이로 본다", () => {
    const e = { ...en("2099-12-20", "장부 전표 5건 입력"), drafts: [{ id: "2099-12-20|전표", made: "장부 전표 5건 입력" }] } as unknown as Entry;
    expect(why(wlOf(e), e).tier).toBe("되풀이");
  });
  it("전달·확인·문의로 끝난 연락은 드물어도 「드묾」으로 고르지 않는다", () => {
    const e = en("2099-12-20", "정기예금 만기 안내문을 전달했다");
    expect(why(wlOf(e), e)).toMatchObject({ pick: false, tier: "그 밖" });
  });
  it("대표 지시라도 서류를 전달한 연락에는 드물다는 까닭을 더하지 않는다", () => {
    const e = en("2099-12-20", "정기예금 만기 안내문을 전달했다", { trigger: "대표 지시" });
    expect(why(wlOf(e), e).why).toEqual(["대표 지시"]);
  });
  it("연간 자동 고르기도 비슷한 업무는 하나만 앞에 둔다", () => {
    const es = [en("2099-11-02", "인턴십 지원금 신청 접수"), en("2099-12-02", "인턴십 지원금 신청 보완"), en("2099-12-03", "사무실 이전 계약 검토"), en("2099-12-04", "퇴직연금 운용사 변경")], wl = wlOf(...es);
    expect(yearWorks(wl, "2099-01-01", END).fill.slice(0, 3).filter((w) => /인턴십/.test(w.title))).toHaveLength(1);
  });
  it("「10월 정산」처럼 때마다 돌아오는 일은 드물다고 하지 않는다", () => {
    const e = en("2099-12-20", "10월 물류비 정산표 작성");
    expect(why(wlOf(e), e).tier).toBe("그 밖");
    const w = en("2099-12-21", "주간 자금 보고 작성"); expect(why(wlOf(w), w).tier).toBe("되풀이");
  });
  it("그 밖의 업무는 까닭·조치·결과를 많이 적은 것부터, 진행 중은 끝난 것 다음·되풀이보다 앞이다", () => {
    const wl0 = emptyWorklog(), a = en("2099-01-05", "명함 신청"), b = en("2099-01-06", "차량 정비 예약", { action: "예약", result: "끝" }), c = en("2099-01-07", "비품 구매", { action: "구매", result: "끝" }), wl = { ...wl0, entries: [a, b, c] };
    expect(mainOrder([a, b, c].map(work), wl, "2099-01-31").at(-1)!.title).toBe("명함 신청");
    const again = en("2099-12-20", "하늘상사 세금계산서를 발행했다"), w2 = wlOf(again, a, b);
    expect(mainOrder([again, b, a].map(work), w2, END, { going: (w) => w.title === b.text }).map((w) => w.title)).toEqual(["명함 신청", "차량 정비 예약", "하늘상사 세금계산서를 발행했다"]);
  });
  it("늘 하던 일을 자세히 적었어도, 비슷한 말로 적은 효과 있는 업무가 그 뒤로 밀리지 않는다", () => {
    const again = en("2099-12-20", "하늘상사 세금계산서를 발행했다", { cause: "가", action: "나", result: "다" }), good = en("2099-12-21", "세금계산서 발행 방식 바꿈", { impact: { type: "세금·비용을 줄임", status: "확정" } as Detail["impact"] }), plain = en("2099-12-22", "명함 신청");
    const wl = wlOf(again, good, plain);
    expect(why(wl, good)).toMatchObject({ pick: true, tier: "주요", like: why(wl, again).like });
    expect(order(wl, [again, plain, good])).toEqual([good.text, plain.text, again.text]);
  });
  it("직접 고른 업무와 비슷한 업무는 뒤로 간다", () => {
    const a = en("2099-11-02", "인턴십 지원금 신청 접수"), b = en("2099-12-02", "인턴십 지원금 신청 보완"), c = en("2099-12-05", "명함 신청");
    expect(mainOrder([b, c].map(work), wlOf(a, b, c), END, { after: [work(a)] }).map((w) => w.title)).toEqual(["명함 신청", "인턴십 지원금 신청 보완"]);
  });
  it("업무 종류를 모르는 말로만 적은 일도 되풀이하면 고르지 않는다", () => {
    const es = names.flatMap((x, i) => ["04", "19"].map((d) => en(`2099-${String(i + 1).padStart(2, "0")}-${d}`, `${x}테크 계약서 검토`))), one = en("2099-12-20", "기념 책자 인쇄");
    const wl = wlOf(...es, one);
    expect(why(wl, es[0]!)).toMatchObject({ pick: false, tier: "되풀이" }); expect(why(wl, one).tier).toBe("드묾");
  });
  it("여러 달 이어서 한 일 하나(한 줄기)는 되풀이가 아니다", () => {
    const es = [3, 4, 5, 6, 7, 8, 9].map((m) => en(`2099-0${m}-06`, `본사 사무실 이전 ${["후보지 조사", "견적", "계약", "공사", "점검", "이사", "정산"][m - 3]}`, { action: "가", result: "나" }));
    const todos = es.slice(1).map((e, i) => ({ id: `t${i}`, title: e.text, area: "기타", fromEntry: es[i]!.id, entryId: e.id, createdAt: t, updatedAt: t })) as unknown as Worklog["todos"];
    const wl = { ...wlOf(...es), todos };
    expect(mainWhy({ title: es[0]!.text, entries: es }, wl, END).tier).not.toBe("되풀이");
    expect(mainWhy({ title: es[0]!.text, entries: es }, { ...wl, todos: [] }, END).tier).toBe("되풀이");   // 이어지지 않은 일이면 되풀이
  });
  it("어느 일에나 붙는 말 하나만 같은 것은 비슷한 업무가 아니다", () => {
    const es = names.map((x, i) => en(`2099-${String(i + 1).padStart(2, "0")}-07`, `${x}상사 대금 지급 확인`)), e = en("2099-12-20", "임원 퇴직금 중간정산 지급 확인", { cause: "가", action: "나", result: "다" });
    const wl = wlOf(...es, e);
    expect(why(wl, e).tier).not.toBe("되풀이"); expect(why(wl, es[0]!).tier).toBe("되풀이");
  });
  it("늘 하던 일은 금액이 커도 고르지 않는다", () => {
    const e = en("2099-12-20", "하늘상사 세금계산서 발행 30,000,000원");
    expect(why(wlOf(e), e)).toMatchObject({ pick: false, tier: "되풀이" });
  });
  it("제목은 늘 하던 일이라도 이어서 적은 일지에서 문제를 찾았으면 고른다", () => {
    const a = en("2099-12-20", "하늘상사 세금계산서를 발행했다"), b = en("2099-12-21", "이중 발행을 찾아 취소함");
    expect(mainWhy({ title: a.text, entries: [a, b] }, wlOf(a, b), END)).toMatchObject({ pick: true, tier: "주요" });
  });
  it("문제 칸에 달마다 같은 문제를 적은 일도 되풀이로 본다", () => {
    const es = names.map((_, i) => en(`2099-${String(i + 1).padStart(2, "0")}-22`, "세금계산서 발행", { problem: "중복 발행을 발견" })), wl = wlOf(...es);
    expect(why(wl, es.at(-1)!)).toMatchObject({ pick: false, tier: "되풀이" });
  });
  it("이름에 주간·월간이 적힌 일은 기록이 적고 대표 지시·큰 금액이어도 고르지 않고, 고친 일이나 효과가 있으면 고른다", () => {
    const boss = [1, 8, 15, 22].map((d) => en(`2099-12-${String(d).padStart(2, "0")}`, "주간 자금 보고 작성", { trigger: "대표 지시" }));
    const big = en("2099-12-23", "월간 임차료 29,620,000원 지급"), fix = en("2099-12-24", "주간 자금 보고 양식 개선", { trigger: "대표 지시" }), gain = en("2099-12-26", "월간 보안 점검", { impact: { type: "세금·비용을 줄임", status: "확정" } as Detail["impact"] });
    const wl: Worklog = { ...emptyWorklog(), entries: [...boss, big, fix, gain] };
    expect(why(wl, boss[3]!)).toMatchObject({ pick: false, tier: "되풀이" });
    expect(why(wl, big)).toMatchObject({ pick: false, tier: "되풀이" });
    expect(why(wl, fix)).toMatchObject({ pick: true, tier: "주요" });
    expect(why(wl, gain)).toMatchObject({ pick: true, tier: "주요" });
  });
  it("금액은 적힌 것만 읽는다", () => {
    expect(amountIn(en("2099-12-01", "보험 해지 환급 1,250만 원"))).toBe(12_500_000);
    expect(amountIn(en("2099-12-01", "납입금_29,620,000"))).toBe(29_620_000);
    expect(amountIn(en("2099-12-01", "대출 3억 5천만 원 연장"))).toBe(350_000_000);
    expect(amountIn(en("2099-12-01", "용역비 29,620,000원 지급"))).toBe(29_620_000);
    expect(amountIn(en("2099-12-01", "보증금 1억2천만원, 월세 350만 원"))).toBe(120_000_000);
    expect(amountIn(en("2099-12-01", "대출 1.5억 원 상환"))).toBe(150_000_000);
    expect(amountIn(en("2099-12-01", "전표 1,250건 입력"))).toBe(0);
    expect(amountIn(en("2099-12-01", "3개월 지원"))).toBe(0);
    expect(amountIn(en("2099-12-01", "12월 2026 500만원 정산"))).toBe(5_000_000);
    expect(amountIn(en("2099-12-01", "장비 3.5천만 원"))).toBe(35_000_000);
    expect(amountIn(en("2099-12-01", "임대료,15,000,000원 · 3건,12,000,000"))).toBe(15_000_000);
    for (const [x, n] of [["보증금 천만원 반환", 10_000_000], ["보증금 천만 원 반환", 10_000_000], ["대출 억원 단위", 100_000_000], ["대출 이천오백만 원", 25_000_000], ["대출 일억 오천만원 연장", 150_000_000], ["용역비 1천5백만원", 15_000_000], ["대출 삼십억 원", 3_000_000_000], ["대출 0.5 억원", 50_000_000], ["보증금 수천만원", 0], ["보증금 수 천만원", 0], ["신청 회원 확인", 0], ["거래처 만원권 교환", 10_000]] as const) expect([x, amountIn(en("2099-12-01", x))]).toEqual([x, n]);
    for (const x of ["송금 12,000,000 VND", "송금 USD 15,000,000", "주식 10,000,000주"]) expect(amountIn(en("2099-12-01", x))).toBe(0);
    expect(amountIn(en("2099-12-01", "효과", { impact: { type: "돈을 지킴", amount: 7_000_000, status: "확정" } as Detail["impact"] }))).toBe(7_000_000);
  });
  it("적힌 금액이 1천만 원 이상이면 주요 업무이고 까닭에 적는다", () => {
    const e = en("2099-12-01", "대출 3억 원 연장");
    expect(why(wlOf(e), e)).toMatchObject({ pick: true, tier: "주요" }); expect(why(wlOf(e), e).why).toContain("금액이 큼");
  });
  it("고르는 화면에는 기준과 업무마다 고른 까닭이 보이고, 보고서에는 싣지 않는다", () => {
    const wl = wlOf(en("2099-12-01", "사무실 후보지 등기부 검토", { trigger: "대표 지시" }));
    const y = newReport(wl, "year", "2099-12-01", "y", t), m = newReport(wl, "month", "2099-12-01", "m", t), h = yearPicksHtml(wl, y, reportPaper(y, wl, END).first);
    for (const x of sayLines(MAIN_RULE)) expect(h).toContain(`<span>${x}</span>`); expect(h).toMatch(/등기부 검토<\/label> <span class="meta">대표 지시/); expect(h).toMatch(/비슷한 업무 \d+일/);
    for (const x of sayLines(MAIN_RULE)) expect(dutyPicksHtml(wl, m, END)).toContain(`<span>${x}</span>`);
    for (const r of [y, m]) expect(reportHtml(r, wl, END)).not.toMatch(/비슷한 업무|드문 업무/);
  });
});
