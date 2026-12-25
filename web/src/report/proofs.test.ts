import { describe, expect, it } from "vitest";
import { cashLine, catTail, weekGroups } from "./proofs";

describe("주 서랍: 확정 묶음 먼저, 어림은 접기(2026-12-04 제안서 6번)", () => {
  const rows: { label: string; sign: "+" | "−"; amount: number; rough: boolean }[] = [
    { label: "가 지급", sign: "−", amount: 300, rough: false },
    { label: "나 입금", sign: "+", amount: 500, rough: false },
    { label: "다 남은 예산", sign: "−", amount: 200, rough: true },
    { label: "라 미수", sign: "+", amount: 100, rough: true },
  ];
  it("확정 묶음과 소계, 어림 묶음은 접힌 details 와 소계. 줄에는 꼬리말 없음", () => {
    const h = weekGroups(rows, "<b>1,000원</b>");
    expect(h).toContain("확정 <small>잔액에 반영 · 2행</small>");
    expect(h).toContain("소계");
    expect(h).toContain("+200원");   // 확정 500 − 300
    expect(h).toMatch(/<details class="wk-rough"><summary>추정 <small>잔액 미반영 · 2행 · −100원<\/small><\/summary>/);
    expect(h).not.toContain("(잔액에 반영)");
    expect(h.indexOf("확정")).toBeLessThan(h.indexOf("추정"));
    expect(h).toContain("주말 잔액");
  });
  it("어림이 없으면 접기도 없음", () => {
    expect(weekGroups(rows.slice(0, 2), "x")).not.toContain("<details");
  });
});

describe("cashLine 자금 핵심 한 줄", () => {
  it("가장 적은 날·여유·이번 금요일 출금을 한 줄에, 자세히로 잇는다", () => {
    const h = cashLine({ date: "2026-12-18", balance: 5000 }, 2000, 700, "2026-12-11");
    expect(h).toContain('class="cash-line"');
    expect(h).toContain("가장 적은 날");
    expect(h).toContain("3,000");
    expect(h).toContain("이번 금요일");
    expect(h).toContain("700");
    expect(h).toContain('href="#own/fw-low"');
  });
  it("최소 보유현금이 없으면 여유를 빼고, 모자라면 「부족」", () => {
    expect(cashLine({ date: "2026-12-18", balance: 5000 }, 0, 0, "2026-12-11")).not.toContain("여유");
    expect(cashLine({ date: "2026-12-18", balance: 1000 }, 2000, 0, "2026-12-11")).toContain("부족");
  });
});

describe("빈 주 서랍", () => {
  it("남은 입출금이 없으면 빈 묶음 대신 한 줄 안내, 주말 잔액은 그대로", () => {
    const h = weekGroups([], "<b>10원</b>");
    expect(h).toContain("이 주에 남은 입출금이 없습니다");
    expect(h).not.toContain("0줄");
    expect(h).toContain("주말 잔액");
  });
});

describe("주 서랍 종류 꼬리", () => {
  it("이름에 이미 종류가 들어 있으면 종류를 되풀이하지 않는다", () => {
    expect(catTail("[1] 가 지급 요청(장부·자금계획에 없음)", "지급 요청(장부에 없음)")).toBe("");
    expect(catTail("미지급금 지급 · 가 (예정일 지남)", "예정일 지난 자금계획")).toBe("");
    expect(catTail("급여", "고정 지출")).toContain("고정 지출");
  });
});

describe("주 서랍 줄 = 주별 표(검토 지적 1)", () => {
  it("가짜 자료 모든 주: 확정 줄 합(입금−출금)이 표의 입금−출금과 같다", async () => {
    const { makeSample } = await import("../mock/sample");
    const { projection } = await import("./views");
    const { weekRows } = await import("./proofs");
    const m = makeSample(), st = { added: new Set<string>() }, pj = projection(m, st);
    for (const w of pj.weeks) {
      const sure = weekRows(m, st, w).filter((r) => !r.rough);
      const net = sure.reduce((a, r) => a + (r.sign === "+" ? r.amount : -r.amount), 0);
      expect(Math.round(net)).toBe(Math.round(w.in - w.out));
    }
  });
});

describe("진행 프로젝트 서랍의 수익률 단위(2026-12-07 제안서 15번)", () => {
  it("수익률이 10%보다 낮은 진행 프로젝트만, % 값 그대로 적는다", async () => {
    const { makeSample } = await import("../mock/sample");
    const { projection } = await import("./views");
    const { ownFigures } = await import("./proofs");
    const m = makeSample();
    const st = { added: new Set<string>() };
    const h = ownFigures(m, st, projection(m, st));
    const t = h.slice(h.indexOf('data-key="proj-run"'));
    const body = t.slice(0, t.indexOf("</template>"));
    expect(body).toContain("P2604");      // 매출 240·원가 228 → 5.0%
    expect(body).toContain("5.0%");
    expect(body).not.toContain("500.0%");
    expect(body).not.toContain("P2609");  // 22.5%
  });
});

describe("현금 보유 개월 수 칸(2026-12-07 제안서 2번)", () => {
  const figs = async (runway: unknown) => {
    const { makeSample } = await import("../mock/sample");
    const { projection } = await import("./views");
    const { ownFigures } = await import("./proofs");
    const m = makeSample(); (m as { runway?: unknown }).runway = runway;
    const st = { added: new Set<string>() };
    return ownFigures(m, st, projection(m, st));
  };
  it("결산에서 넘어온 개월 수를 그대로 한 칸에 적고, 주의면 색을 준다", async () => {
    const h = await figs({ months: 1.24, level: "warn", basis: "현금 잔액 A ÷ 최근 3개월 평균 = 1.2개월분", to: "20261130" });
    expect(h).toMatch(/<div class="fig for-cash is-warn"><button type="button" class="fig-b" data-proof="runway"><dt>현금 보유 개월 수<small>이달 남은 출금 뺀 잔액 ÷ 월평균 지출<\/small><\/dt><dd>1\.2개월분<\/dd>/);
    const t = h.slice(h.indexOf('data-key="runway"'));
    expect(t.slice(0, t.indexOf("</template>"))).toContain("현금 잔액 A ÷ 최근 3개월 평균 = 1.2개월분");
  });
  it("양호·참고면 색 없이, 값이 없으면 칸을 내지 않는다", async () => {
    expect(await figs({ months: 4, level: "ok", basis: "x", to: "20261130" })).toContain('<div class="fig for-cash"><button type="button" class="fig-b" data-proof="runway">');
    expect(await figs(null)).not.toContain('data-proof="runway"');
  });
});

describe("위 숫자 칸 금액 꼴(3-나 2026-12-17)", () => {
  it("칸 값은 요약 꼴(억·만), 서랍 내역은 원 단위까지", async () => {
    const { makeSample } = await import("../mock/sample");
    const { projection } = await import("./views");
    const { ownFigures } = await import("./proofs");
    const { eok, wonT } = await import("../calc/money");
    const m = makeSample(); const st = { added: new Set<string>() };
    const h = ownFigures(m, st, projection(m, st));
    expect(h).toContain(`data-proof="acct"><dt>현재 예금 잔액<small>확정</small></dt><dd>${eok(m.fourWeeks.opening)}</dd>`);
    const t = h.slice(h.indexOf('data-key="acct"'));
    expect(t.slice(0, t.indexOf("</template>"))).toContain(`<b>${wonT(m.fourWeeks.opening)}</b>`);
  });
});

// 흩어진 답 고치기(2026-12-25)
describe("자금 화면의 답은 한 가지", () => {
  const draw = async (edit: (m: ReturnType<typeof import("../mock/sample").makeSample>) => void, added: string[] = []) => {
    const { makeSample } = await import("../mock/sample");
    const { projection } = await import("./views");
    const { ownFigures } = await import("./proofs");
    const m = makeSample(); edit(m);
    const st = { added: new Set(added) };
    const pj = projection(m, st);
    return { m, pj, h: ownFigures(m, st, pj) };
  };
  const drawer = (h: string, key: string) => { const t = h.slice(h.indexOf(`data-key="${key}"`)); return t.slice(0, t.indexOf("</template>")); };
  const lowFig = (h: string) => h.match(/<div class="(fig[^"]*)"><button type="button" class="fig-b" data-proof="fw-low">/)![1]!;
  it("금요일 출금 근거: 더한 지급 요청은 한 번만 적고, 줄 합계가 합과 같다", async () => {
    const { h, m } = await draw(() => {}, ["q1"]);
    const q = m.unplannedRequests.find((x) => x.id === "q1")!, t = drawer(h, "pay");
    expect(t.split(`<dt>${q.client}`).length - 1).toBe(1 + m.payouts.filter((x) => x.checked && x.client === q.client).length);
    expect(t).toContain("자금계획에 없는 요청");
    const amts = [...t.matchAll(/<dd>(?:<b>)?([\d,]+)원/g)].map((x) => +x[1]!.replace(/,/g, ""));
    expect(amts.slice(0, -1).reduce((a, x) => a + x, 0)).toBe(amts[amts.length - 1]);
  });
  it("4주 최저 잔액(확정) 칸의 색은 적힌 숫자(확정분)로 정한다: 예상을 넣어야만 모자라면 부족이 아니다", async () => {
    const rough = (m: { fourWeeks: { weeks: { from: string }[]; expected: unknown[] } }) => m.fourWeeks.expected.push({ id: "r1", date: m.fourWeeks.weeks[0]!.from, kind: "나감", label: "남은 예산", amount: 400_000_000, cat: "자금계획에 없는 미수" });
    const { pj } = await draw(rough);
    expect(pj.lowExp.balance).toBeLessThan(pj.low.balance);
    expect(lowFig((await draw((m) => { rough(m); m.minCash = pj.low.balance; })).h)).not.toContain("is-bad");
    expect(lowFig((await draw((m) => { rough(m); m.minCash = pj.low.balance + 1; })).h)).toContain("is-bad");
  });
  it("최소 보유현금을 정하지 않아도 0원 아래면 부족", async () => {
    const { h } = await draw((m) => { m.minCash = null; m.fourWeeks.opening = -1_000_000_000; });
    expect(lowFig(h)).toContain("is-bad");
    expect(drawer(h, "fw-low")).toMatch(/잔액이 <b>[\d,]+원<\/b> 부족/);
  });
  it("통장 잔액을 모르면 부족을 판단하지 않는다(색도 말도 없음)", async () => {
    const { h } = await draw((m) => { m.minCash = 1e12; m.fourWeeks.opening = 0; m.fourWeeks.noBalance = true; });
    expect(lowFig(h)).not.toMatch(/is-bad|is-warn/);
    expect(drawer(h, "fw-low")).not.toContain("부족");
  });
  it("모자라면 「여유 −」가 아니라 「부족」으로 적는다(자금 한 줄·서랍·자세히 모두)", async () => {
    const { renderOwn } = await import("./views");
    const { m, pj, h } = await draw((x) => { x.minCash = 1e12; });
    const t = drawer(h, "fw-low");
    expect(t).toContain("부족"); expect(t).not.toContain("여유");
    const own = renderOwn(m, { added: new Set<string>() });
    const p = own.slice(own.indexOf('<p id="r-fw-low">')); const line = p.slice(0, p.indexOf("</p>"));
    expect(line).toContain("부족"); expect(line).not.toContain("여유");
    expect(pj.low.balance).toBeLessThan(m.minCash!);
  });
});
