import { describe, expect, it } from "vitest";
import { makeSample } from "../mock/sample";
import { projection } from "./docs";
import { NO_WHATIF, applyWhatIf, isNoWhatIf, readWhatIf, whatIfBlock, whatIfResult, type WhatIf } from "./whatif";

const st = () => ({ added: new Set<string>() });
const w = (x: Partial<WhatIf>): WhatIf => ({ ...NO_WHATIF, ...x });
const totalIn = (m: ReturnType<typeof makeSample>) =>
  m.fourWeeks.flows.reduce((a, f) => a + f.in, 0) + m.fourWeeks.expected.filter((e) => e.kind === "들어옴").reduce((a, e) => a + e.amount, 0);
const totalOut = (m: ReturnType<typeof makeSample>) => m.fourWeeks.flows.reduce((a, f) => a + f.out, 0);

describe("자금 가정 바꿔 보기", () => {
  it("가정이 없으면 전망이 그대로이고 원래 모델을 바꾸지 않는다", () => {
    const m = makeSample(), before = JSON.stringify(m.fourWeeks);
    const x = applyWhatIf(m, NO_WHATIF);
    expect(projection(x.model, st()).weeks.map((k) => k.endExp)).toEqual(projection(m, st()).weeks.map((k) => k.endExp));
    expect(x.moved).toBe(0);
    expect(x.less).toBe(0);
    applyWhatIf(m, w({ delayDays: 30, inPct: 50, extraOut: 1000 }));
    expect(JSON.stringify(m.fourWeeks)).toBe(before);
    expect(isNoWhatIf(NO_WHATIF)).toBe(true);
  });

  it("덜 들어오는 금액 + 남은 입금 = 원래 입금, 출금 예정은 그대로", () => {
    const m = makeSample();
    const x = applyWhatIf(m, w({ inPct: 80 }));
    expect(totalIn(x.model) + x.less).toBe(totalIn(m));
    expect(x.less).toBeGreaterThan(0);
    expect(totalOut(x.model)).toBe(totalOut(m));
  });

  it("늦어져 4주 밖으로 나간 입금은 moved 로 세고 이 기간 전망에서 뺀다", () => {
    const m = makeSample();
    const x = applyWhatIf(m, w({ delayDays: 60 }));
    expect(x.moved).toBe(totalIn(m));
    expect(totalIn(x.model)).toBe(0);
    const base = projection(m, st()), alt = projection(x.model, st());
    expect(base.weeks.at(-1)!.endExp - alt.weeks.at(-1)!.endExp).toBe(totalIn(m));
  });

  it("더 나가는 금액은 그 날짜부터 잔액에서 빠진다", () => {
    const m = makeSample(), d = m.fourWeeks.weeks[1]!.from;
    const x = applyWhatIf(m, w({ extraOut: 5_000_000, extraDate: d }));
    const base = projection(m, st()), alt = projection(x.model, st());
    expect(alt.weeks[0]!.endExp).toBe(base.weeks[0]!.endExp);
    expect(base.weeks[1]!.endExp - alt.weeks[1]!.endExp).toBe(5_000_000);
  });

  it("넣은 글자는 범위 안의 값으로 읽는다", () => {
    const m = makeSample(), from = m.fourWeeks.weeks[0]!.from;
    const get = (o: Record<string, string>) => (n: string) => o[n] ?? null;
    expect(readWhatIf(get({}), m)).toEqual({ ...NO_WHATIF, extraDate: from });
    expect(readWhatIf(get({ delayDays: "999", inPct: "-5", extraOut: "1,234,000", extraDate: "1999-01-01" }), m)).toEqual({ delayDays: 60, inPct: 0, extraOut: 1_234_000, extraDate: from });
    // 못 읽는 글은 숫자만 골라 읽지 않고 가정 없음(입금 비율 100%·0원).
    expect(readWhatIf(get({ inPct: "절반", extraOut: "1,00" }), m)).toEqual({ ...NO_WHATIF, extraDate: from });
    expect(readWhatIf(get({ inPct: "" }), m).inPct).toBe(100);
  });

  it("결과: 가정이 없으면 안내만, 있으면 주별 표와 계산 방법, 잔액이 모자라면 그 금액을 말한다", () => {
    const m = makeSample();
    expect(whatIfResult(m, st(), NO_WHATIF)).not.toContain("<table");
    const h = whatIfResult(m, st(), w({ delayDays: 14 }));
    expect(h).toContain("<table");
    expect((h.match(/<tr><td>/g) ?? []).length).toBe(m.fourWeeks.weeks.length);
    expect(h).toContain('<table class="how-t">');
    expect(h).toContain("<th>저장</th><td>안 함</td>");
    const bad = whatIfResult(m, st(), w({ extraOut: 10 ** 13, extraDate: m.fourWeeks.weeks[0]!.from }));
    expect(bad).toContain("모자랍니다");
    expect(whatIfBlock(m, st(), NO_WHATIF)).toContain(`id="whatif"`);
    // 지울 가정이 없으면 「가정 삭제」는 꺼 둔다(2026-12-29 E-51)
    expect(whatIfBlock(m, st(), NO_WHATIF)).toContain('<button type="reset" class="tool-btn" disabled>');
    expect(whatIfBlock(m, st(), w({ delayDays: 14 }))).toContain('<button type="reset" class="tool-btn">');
  });
});
