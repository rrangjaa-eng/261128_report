import { opsHtml } from "./remainview";
import { describe, it, expect } from "vitest";
import { buildClosing } from "./build";
import { dividendHtml, renderBudget, splitSecs } from "./view";
import { renderCredit } from "./creditview";
import { renderSurplus } from "./surplusview";
import { closingValues } from "./values";
import { valuesHtml } from "./valuesview";
import { renderClosing } from "./sheet";
import type { Captures } from "../localstore";

const j = (da_date: string, no_acct: string, cd_acctit: string, nm_acctit: string, mn_bungae1: number, mn_bungae2: number, nm_remark = "") =>
  ({ da_date, no_acct, cd_acctit, nm_acctit, mn_bungae1, mn_bungae2, nm_remark });
const caps: Captures = { wehago_journal: { label: "분개장", parts: { a: { at: "x", rows: [
  j("20260105", "1", "10800", "외상매출금", 500_000_000, 0), j("20260105", "1", "40100", "용역매출", 0, 500_000_000),
  j("20260110", "2", "81300", "접대비", 30_000_000, 0, "<b>거래처</b>"), j("20260110", "2", "10300", "보통예금", 0, 30_000_000),
] } } } };

describe("결산·세금 준비 칸", () => {
  const h = renderClosing(buildClosing(caps, {}, "20261130")!);
  it("세무사 확인 전 예상 금액임을 표 제목 줄에 밝힌다", () => { expect(h.slice(0, h.indexOf("<table"))).toContain("세무사 확인 전 예상 금액입니다."); });
  it("표 아래에 결산 숫자 점검(대차·시산표 손익·모르는 계정)을 통과·어긋남·확인 못 함으로 보인다", () => {
    const foot = h.slice(h.indexOf('data-x="cl-check"'));
    expect(foot).toContain("결산 숫자 점검");
    expect(foot.match(/class="check is-ok"/g)?.length).toBe(2);         // 대차·모르는 계정
    expect(foot).toMatch(/class="check is-unknown"><span class="check-state">미확인<\/span><span class="check-title">시산표와 손익/);
  });
  it("법인세 예상: 지금까지와 연말 어림", () => { expect(h).toContain("지금까지"); expect(h).toContain("연말 추정"); expect(h).toContain("추가 납부세액"); });
  it("감면·공제: 판정 네 가지와 조문, 질문 칸", () => {
    expect(h).toContain("확인 필요");
    expect(h).toContain("조세특례제한법 제6조");
    expect(h).toContain('data-law="조세특례제한법"');
  });
  it("대손충당금은 '쌓으면 세금 −'", () => { expect(h).toContain("쌓으면 세금 −"); });
  it("근거 줄의 글자는 이스케이프한다", () => { expect(h).not.toContain("<b>거래처</b>"); });
});

describe("결산 칸 — 신용평가·처분·배당·예산·대표 요약", () => {
  const a = { shareholders: "가 / 100 / 아니오 / 50,000,000 / 0" };
  const m = buildClosing(caps, a, "20261130")!;
  const h = renderClosing(m);
  it("신용평가 미리보기: 등급 범위·추정 문구·비재무 질문", () => {
    expect(h).toContain("신용평가 미리보기");
    expect(h).toContain("추정");
    expect(h).toContain('href="#closing/vals/lastRating"');
  });
  it("이익잉여금처분계산서·배당 권장·내년 예산 칸", () => {
    expect(h).toContain("이익잉여금처분계산서");
    expect(h).toContain("배당 권장");
    const vals = valuesHtml(closingValues(m, a));
    for (const k of ["sh_0_name", "sh_0_wage", "bg_growth", "founded", "cr_ceo", "cr_lastGrade"]) expect(vals, k).toContain(`data-set-value="${k}"`);   // 예전 글 주주도 칸으로 보인다
    expect(vals).toContain("data-holder-add");
    expect(h).toContain("2027년 예산");
    expect(h).toContain("이 예산으로 확정");
  });
  it("대표 연간 보고에 들어갈 것은 등급 범위와 할 일만", () => {
    expect(h).toContain("대표 연간 보고에 들어갈 것");
  });
  it("값을 고치는 칸은 「정한 값」 한 곳뿐: 서류에는 결산할 해 고르기만 있다", () => {
    expect(h.match(/<form/g)).toHaveLength(1);
    expect((h.match(/data-q="([^"]*)"/g) ?? [])).toEqual(['data-q="closingYear"']);
  });
  it("신용평가·잉여금·배당·예산의 근거 묶음이 서류 안에 하나도 빠지지 않는다", () => {
    for (const x of [{}, { ...a, dv_big: "없음", dv_wage: "올림", dv_gift: "있음", dv_retire: "없음", cr_lastGrade: "BB+", cr_lastDebt: 120 }]) {
      const k = buildClosing(caps, x, "20261130")!, all = renderClosing(k);
      for (const s of [renderSurplus(k), renderCredit(k), dividendHtml(k), renderBudget(k)].flatMap(splitSecs)) expect(all.includes(s.html), s.title).toBe(true);
    }
  });
});
describe("근거 줄", () => {
  it("큰 금액 순으로 보인다", async () => {
    const { lineTableHtml } = await import("./view");
    const l = (v: string, amount: number) => ({ date: "20260101", voucher: v, account: "1", accountName: "", remark: "", amount });
    const h = lineTableHtml([l("작은", 1), l("큰", 100)]);
    expect(h.indexOf("큰")).toBeLessThan(h.indexOf("작은"));
  });
});

describe("이익잉여금·배당 판단", () => {
  const open = { wehago_opening: { label: "초기이월", parts: { bsflist_01: { at: "x", rows: [{ cd_acctit: "37500", nm_acctit: "이월이익잉여금", mn_amt: 100_000_000 }] } } } };
  it("꼭 넣을 값이 비면 「판단 보류」와 빈 값을 넣을 곳을 보이고, 그 값 넷이 「정한 값」에서 노랗다", () => {
    const m = buildClosing({ ...caps, ...open } as Captures, {}, "20261130")!, s = renderSurplus(m);
    expect(closingValues(m, {}).filter((v) => v.need && v.key.startsWith("dv_"))).toHaveLength(4);
    expect(s).toContain("<b>판단 보류</b>");
    expect(s).toContain('href="#closing/vals/dv_big"');
    expect(s).toContain("전기이월 미처분이익잉여금</dt><dd>100,000,000원");
  });
  it("값을 넣으면 한 줄 결론·까닭·판단 근거 표·처분계산서(안)·할 일·정관·쉬운 뜻·세무사 확인이 차례로", () => {
    const m = buildClosing({ ...caps, ...open } as Captures, { dv_big: "없음", dv_wage: "없음", dv_gift: "없음", dv_retire: "없음" }, "20261130", { forecast: { low: null, soon: { date: "20261130", balance: 0, deposit: 0, monthOut: 0, nextEnd: "20261231", out: 0, loans: [], corpOut: 0, debts: [] } } })!;
    const s = renderSurplus(m);
    expect(m.advice.verdict).not.toBe("보류");
    const order = [">사유</h4>", "근거: 판단 근거 표", ">참고 자료</h4>", "이익잉여금처분계산서(안)", ">할 일과 효과</h4>", "정관으로 본 처리 규칙", "용어 설명", "세무사에게 확인할 것"].map((t) => s.indexOf(t));
    expect(order.every((x) => x > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(s).toContain("= 배당에 쓸 수 있는 현금");
    expect(s).toMatch(/3\. 당기순이익 <span class="tag is-check">예상<\/span>/);
  });
  it("일상어(돈·통장·빚·손님)를 쓰지 않는다", () => {
    const s = renderSurplus(buildClosing({ ...caps, ...open } as Captures, { dv_big: "없음", dv_wage: "올림", dv_gift: "있음", dv_retire: "없음" }, "20261130")!).replace(/<[^>]+>/g, " ");
    expect(s).not.toMatch(/돈|통장|빚|손님|버틸/);
  });
});

describe("신용평가 미리보기", () => {
  it("한 줄 결론·까닭·재무 12항목·비재무 11항목·할 일·세무사 확인이 차례로, 영역 다섯 개", () => {
    const s = renderCredit(buildClosing(caps, {}, "20261130")!);
    const order = [">사유</h4>", "근거: 재무 12항목", "근거: 비재무 11항목", ">할 일과 효과", "점수 계산 방법", "세무사에게 확인할 것"].map((t) => s.indexOf(t));
    expect(order.every((x) => x > 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    for (const a of ["안정성", "수익성", "현금흐름", "활동성", "성장성"]) expect(s).toContain(a);
    expect(s).toMatch(/비재무 체크리스트 \d+개 항목 입력/);
  });
  it("작년 평가서 값을 넣으면 비교 표가 나온다", () => {
    const s = renderCredit(buildClosing(caps, { cr_lastGrade: "BB+", cr_lastYear: 2025, cr_lastDebt: 120 }, "20261130")!);
    expect(s).toContain("근거: 작년에 받은 평가와 비교");
    expect(s).toContain("120.0%");
  });
  it("일상어(돈·통장·빚·손님)를 쓰지 않는다", () => {
    expect(renderCredit(buildClosing(caps, { cr_lastGrade: "BB+" }, "20261130")!).replace(/<[^>]+>/g, " ")).not.toMatch(/돈|통장|빚|손님|버틸/);
  });
});

describe("단계 안 묶음 나누기(스크롤 줄이기)", () => {
  it("h3 와 묶음 이름을 적은 h4 마다 나누고, 첫 묶음은 머리 앞 글도 가진다", () => {
    const ss = splitSecs(`<p>앞</p><h3 id="a">가나다라(설명)</h3><p>1</p><h4>안 나눔</h4><h4 data-sec="근거 표">근거: 표</h4><p>2</p><h3>마바사아: 뒤</h3><p>3</p>`);
    expect(ss.map((x) => [x.id, x.title])).toEqual([["a", "가나다라"], ["s1", "근거 표"], ["s2", "마바사아"]]);
    expect(ss[0]!.html).toBe(`<p>앞</p><h3 id="a">가나다라(설명)</h3><p>1</p><h4>안 나눔</h4>`);
    expect(ss.map((x) => x.html).join("")).toContain("<p>3</p>");
  });
});

describe("영업외수익을 뺀 기준: 전체 기준과 같은 장부 줄", () => {
  const m = buildClosing(caps, {}, "20261130")!;
  it("두 기준은 「+ 영업외수익」 줄과 그 줄에서 이어지는 합계만 다르고, 손익 줄은 장부 값 그대로 같다", () => {
    for (const [a, b] of [[m.now, m.nowOps], [m.yearEnd, m.yearEndOps]] as const) {
      const at = (e: typeof a, l: string) => e.steps.find((s) => s.label === l)!.amount;
      for (const l of ["매출", "− 매출원가", "− 판관비", "= 영업이익", "− 영업외비용"]) expect(at(b, l), l).toBe(at(a, l));
      expect(at(b, "+ 영업외수익")).toBe(0);
      expect(at(a, "= 세전이익") - at(b, "= 세전이익")).toBe(at(a, "+ 영업외수익"));
    }
    expect(m.now.steps.find((s) => s.label === "매출")!.amount).toBe(m.st.revenue);
    expect(m.nowOps.pretax).toBe(m.st.pretax - m.st.nonOpIn + m.now.dep.adj);
  });
  it("장부 기준(지금까지) 표가 접히지 않고 연말 어림보다 먼저, 법인세 예상 표와 같은 줄 수로 나온다", () => {
    const h = opsHtml(m);
    expect(h).not.toContain("<details");
    expect(h.indexOf("결산 때 넣을 비용까지 반영</h4>")).toBeGreaterThan(0);
    expect(h.indexOf("결산 때 넣을 비용까지 반영</h4>")).toBeLessThan(h.indexOf(`<h4 data-pg-with>연말 추정</h4>`));   // 지금까지와 연말 어림은 한 쪽에(2026-12-02 사용자)
    expect((h.match(/<tr/g) ?? []).length).toBe(2 * (m.now.steps.length + 1));
  });
});

describe("세무조정 표: 휴대폰은 공용 세로 쌓기(.ft-stack), 이름은 굵게 하지 않음", () => {
  const h = renderClosing(buildClosing(caps, {}, "20261130")!);
  const items = h.slice(h.indexOf('class="tb-items"') - 40, h.indexOf("</table>", h.indexOf('class="tb-items"')));
  it("항목별·해마다 표는 .ft-stack 안, 줄마다 data-ft-row, 숫자 칸은 칸 이름(data-l)", () => {
    expect(h).toMatch(/<div class="ft-stack"><table class="tb-items">/);
    expect(items).toMatch(/<tr class="tb-row" data-ft-row>/);
    expect(items).toContain('data-l="장부 비용"');
    expect(items).toContain('data-l="세금에 주는 영향"');
    const carry = (h.match(/<table class="tb-carry">/g) ?? []).length;
    expect(carry).toBeGreaterThan(0);
    expect((h.match(/<div class="ft-stack"><table class="tb-carry">/g) ?? []).length).toBe(carry);
  });
  it("항목 이름 칸은 c-name, 이름은 굵게 하지 않는다(굵게는 세금 영향·합계·올해만)", () => {
    expect(items).toMatch(/<td class="clip c-name"><button type="button" class="tb-open"[^>]*>[^<]/);
  });
  it("합계는 tfoot 하나(휴대폰에서도 공용 쌓기가 거르지 않는 표의 tfoot 을 한 줄로 보인다)", () => {
    expect(h).toMatch(/<\/tbody>\n<tfoot><tr><td><b>합계<\/b>/);
    expect(h).not.toContain("tb-total");
  });
});
