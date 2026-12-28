import { describe, expect, it } from "vitest";
import { askWhy, howBox, howRows, howSrc, howTable, howText, linesOf, misadds, say, sayHtml, sayLines, tooLong } from "./how";

describe("계산 방법: 줄마다 이름·금액·근거로 나눈 표", () => {
  const h = howRows(["예산", 1_000_000, "사전견적 × 원가율 60%"], false, ["− 장부 원가", 400_000], ["= 남은 예산", 600_000], ["날짜", "행사 뒤 2달째 달 마지막 금요일"]);
  it("없는 줄은 빼고 순서대로 둔다", () => expect(h.map((r) => r[0])).toEqual(["예산", "− 장부 원가", "= 남은 예산", "날짜"]));
  it("금액은 오른쪽 칸, 근거는 옆 칸, 글만 있는 줄은 두 칸을 합친다", () => {
    const t = howTable(h);
    expect(t).toContain('<tr><th>예산</th><td class="n">1,000,000원</td><td>사전견적 × 원가율 60%</td></tr>');
    expect(t).toContain('<tr><th>날짜</th><td colspan="2">행사 뒤 2달째 달 마지막 금요일</td></tr>');
  });
  it("「= 」로 시작하는 줄은 결과 줄", () => expect(howTable(h)).toContain('<tr class="sum"><th>= 남은 예산</th>'));
  it("금액이 없는 표는 두 칸", () => expect(howTable(howRows(["기간", "올해"]))).toBe('<table class="how-t"><tbody><tr><th>기간</th><td>올해</td></tr></tbody></table>'));
  it("비율처럼 글로 된 값도 근거가 있으면 숫자 칸에", () => expect(howTable(howRows(["부가세", "9.5%", "이 프로젝트 장부"]))).toContain('<td class="n">9.5%</td><td>이 프로젝트 장부</td>'));
  it("글로 된 값은 왼쪽 맞춤(숫자 칸이 아님)", () => expect(howTable(howRows(["쓴 자료", "위하고 분개장", "3행"]))).toContain("<td>위하고 분개장</td><td>3행</td>"));
  it("서랍만 읽는 표는 화면에 보이지 않는 template 안에", () => expect(howSrc(h)).toBe(`<template class="how-src">${howTable(h)}</template>`));
  it("글자를 안전하게 바꾼다", () => expect(howTable(howRows(["<b>", "a&b"]))).toContain("<th>&lt;b&gt;</th><td>a&amp;b</td>"));
  it("접은 상자, 줄이 없으면 아무것도 그리지 않는다", () => {
    expect(howBox(h)).toMatch(/^<details class="how"><summary>계산 방법<\/summary><table/);
    expect(howBox([])).toBe("");
    expect(howBox(undefined)).toBe("");
  });
  it("줄을 더해도 결과와 다른 표를 찾는다. 환급·부족은 모자란 만큼", () => {
    expect(misadds([["앞", 1000], ["+ 더함", 200], ["= 합", 1260]])).toEqual(["= 합"]);
    expect(misadds([["앞", 100], ["− 뺌", 20], ["= 합", 80], ["다른 금액", 7], ["= 큰 금액", 80]])).toEqual([]);
    expect(misadds([["세금", 100], ["− 낸 금액", 150], ["= 환급", 50]])).toEqual([]);
  });
  it("글로 이어 읽기와 긴 줄 찾기", () => {
    expect(howText(h)).toContain("− 장부 원가 400,000원");
    expect(tooLong(h)).toEqual([]);
    expect(tooLong([["가".repeat(31), "나"], ["다", "라".repeat(91)]])).toHaveLength(2);
  });
});

describe("이어 쓴 글은 문장마다 한 줄", () => {
  it("문장 끝과 할 일을 가리키는 「→」 앞에서 나눈다", () => {
    expect(sayLines("계산서가 없습니다. 거래처에 물어보세요.")).toEqual(["계산서가 없습니다.", "거래처에 물어보세요."]);
    expect(sayLines("장부에 원가 없음(3건) → 전표 확인")).toEqual(["장부에 원가 없음(3건)", "→ 전표 확인"]);
    expect(sayLines("가\n나")).toEqual(["가", "나"]);
  });
  it("통장 이름 사이의 화살표와 소수점, 날짜는 나누지 않는다", () => {
    expect(sayLines("국민 통장 → 신한 통장 이체")).toHaveLength(1);
    expect(sayLines("비율 1.5배, 2026. 12. 1. 기준")).toHaveLength(1);
  });
  it("문장 하나면 글만, 여럿이면 줄마다. 글자는 안전하게 바꾼다", () => {
    expect(say("a<b")).toBe("a&lt;b");
    const a = `${"가".repeat(30)}입니다.`, b = `${"나".repeat(30)}입니다.`;
    expect(say(`${a} ${b}`)).toBe(`<span class="say"><span>${a}</span> <span>${b}</span></span>`);
    expect(say("가 있습니다. 나 있습니다.")).toBe("가 있습니다. 나 있습니다.");   // 통째로 60자 이하면 이미 한눈에 읽힌다
    expect(say(["가", "나"])).toContain("<span>가</span> <span>나</span>");
    expect(say("")).toBe("");
  });
  it("linesOf: 만드는 쪽이 줄을 정하고, say 는 그 줄대로 그린다(문장만으로 된 짧은 글은 한 줄)", () => {
    const a = `${"가".repeat(30)}입니다`, b = `${"나".repeat(30)}입니다`;
    expect(linesOf(a, "", false, null, b)).toBe(`${a}\n${b}`);
    expect(say(linesOf(a, b))).toBe(`<span class="say"><span>${a}</span> <span>${b}</span></span>`);   // 문장 끝 표시가 없어도 나뉜다
    expect([say(linesOf("늘었습니다.", "빠졌습니다.")), say(["늘었습니다.", "빠졌습니다."])]).toEqual(["늘었습니다. 빠졌습니다.", "늘었습니다. 빠졌습니다."]);
    expect(sayHtml([`<b>${a}</b>`, `<b>${b}</b> <button>빼기</button>`])).toBe(`<span class="say"><span><b>${a}</b></span> <span><b>${b}</b> <button>빼기</button></span></span>`);
    expect(sayHtml(["<b>확인.</b>", "빼기."])).toBe("<b>확인.</b> 빼기.");
  });
  it("긴 줄은 괄호 밖의 「 · 」에서도 나누고, 짧은 줄은 그대로 둔다", () => {
    const long = `${"가".repeat(50)}(나 · 다) · ${"라".repeat(50)}`;
    expect(sayLines(long)).toEqual([`${"가".repeat(50)}(나 · 다)`, "라".repeat(50)]);
    expect(sayLines("매출 · 원가 · 이익")).toEqual(["매출 · 원가 · 이익"]);
  });
  it("askWhy: 굵은 확인할 것도 문장마다 한 줄, 짧으면 까닭과 한 줄", () => {
    const l = `${"가".repeat(40)}입니다. ${"나".repeat(40)}입니다.`;
    expect(askWhy(l, "까닭")).toBe(`<span class="say"><span><b>${"가".repeat(40)}입니다.</b></span> <span><b>${"나".repeat(40)}입니다.</b></span> <span>까닭</span></span>`);
    expect(askWhy(`${"가".repeat(30)}니다.`, `${"나".repeat(30)}니다.`)).toBe(`<span class="say"><span><b>${"가".repeat(30)}니다.</b></span> <span>${"나".repeat(30)}니다.</span></span>`);   // 저마다 짧아도 더해서 길면 나눈다
    expect([askWhy("확인", "까닭"), askWhy("", "까닭"), askWhy("<확인>")]).toEqual(["<b>확인</b> 까닭", "까닭", "<b>&lt;확인&gt;</b>"]);
  });
  it("sayHtml: 태그 속성 안의 문장은 자르지 않는다", () => {
    const h = `<input title="가나다입니다. 라마바입니다. 사아자">${"가".repeat(50)}입니다. ${"나".repeat(30)}입니다.`;
    expect(sayHtml(h)).toContain('<input title="가나다입니다. 라마바입니다. 사아자">');
  });
  it("sayHtml: 태그가 든 글도 문장마다 한 줄, 태그 안에서는 자르지 않는다", () => {
    const a = `${"가".repeat(60)}입니다.`;
    expect(sayHtml(`${a} <b>굵은 글. 이어짐</b> 뒤입니다. 끝 &amp; 끝.`)).toBe(`<span class="say"><span>${a}</span> <span><b>굵은 글. 이어짐</b> 뒤입니다.</span> <span>끝 &amp; 끝.</span></span>`);
    expect(sayHtml("한 문장입니다.")).toBe("한 문장입니다.");
    expect(sayHtml("하나입니다. 둘입니다.")).toBe("하나입니다. 둘입니다.");
    const once = sayHtml(`${a} 둘입니다.`);
    expect(sayHtml(once)).toBe(once);
    // 태그 안의 줄바꿈에서는 나누지 않고, 이미 줄로 그린 글이 섞여도 나머지는 나눈다(코드 검토 2026-12-28)
    const tagged = `<b title="하나\n둘">${"가".repeat(40)}\n${"나".repeat(40)}</b>`;
    expect(sayHtml(tagged)).toBe(tagged);
    expect(sayHtml([once, `${a} 셋입니다.`])).toBe(`<span class="say"><span>${once}</span> <span>${a}</span> <span>셋입니다.</span></span>`);
  });
});
