// 화면마다 다르던 이름·꼴을 한 벌로(문제 분석 묶음 10, 2026-12-29). 예전 이름이 화면 코드에 다시 들어오면 막는다.
import { describe, expect, it } from "vitest";

type Fs = { readFileSync(p: URL, e: "utf8"): string; readdirSync(p: URL, o?: { recursive: true }): string[] };
const fs = (await import("node:" + "fs")) as Fs;
const src = new URL("./", import.meta.url);
const files = fs.readdirSync(src, { recursive: true }).map(String).filter((f) => /\.(ts|css)$/.test(f) && !f.endsWith(".test.ts"));
const read = (f: string) => fs.readFileSync(new URL(f, src), "utf8");
const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
const css = (f: string) => read(`styles/${f}`).replace(/\/\*[\s\S]*?\*\//g, "");

describe("한 가지 일에는 한 이름", () => {
  const OLD: [string, string][] = [
    ["엑셀 올리기", "엑셀 업로드"], ["백업 다운로드", "백업 파일 받기"], ["저장된 계좌", "거래처 계좌"], ["그 밖에 남은 일", "그 밖의 할 일"],
    ["계산서를 덜", "계산서 미발행"], ["수정하면 없어짐", "고치면 맞춰짐"], ["새로 작성", "일지 작성"], ["<th>원</th>", "항목(단위: 원)"],
  ];
  it.each(OLD)("「%s」 대신 「%s」", (old) => {
    expect(files.filter((f) => read(f).includes(old))).toEqual([]);
    expect(html).not.toContain(old);
  });
  it("키보드 안내(J 키)는 단추 이름이 줄어드는 좁은 화면에서 함께 숨는다", () => {
    expect(html).toMatch(/<span class="wide">[^<]*\(J 키\)/);
    expect(css("11-site-frame.css")).toMatch(/@media \(max-width: 1100px\) \{[^@]*\.page-head \.wide[^{]*\{ display: none; \}/);
  });
});

describe("색과 붙는 줄은 한 뜻으로", () => {
  it("음수라는 까닭만으로 빨갛게 하지 않는다(빨강은 자금계획 변동의 줄어든 금액과 모자란 잔액만)", () => {
    expect(css("13-closing-scroll.css")).not.toContain("td.neg");
    expect(css("20-layout.css")).not.toMatch(/(^|\n)\.csh \.neg/);
    expect(files.filter((f) => f.endsWith(".ts") && /["' ]neg["' ]/.test(read(f)))).toEqual(["planchg/sheet.ts"]);
  });
  it("확인할 노란 줄은 합계 칸 바탕에 가리지 않는다", () => {
    expect(css("19-ink-line.css")).toContain(".csh > :is(tbody, tfoot) > tr.sum:not(.nd) > td:not(.wy), .csh > :is(tbody, tfoot) > tr:not(.nd) > .tot, .csh > thead .tot { background: var(--head); }");
  });
  it("맺음 줄이 여럿이면 마지막 하나만 아래에 붙고, 4주 표는 끝 잔액 줄이 붙는다", () => {
    expect(css("11-site-frame.css")).toContain("> tfoot > tr.sum:not(:has(~ tr.sum)) > td { position: sticky; bottom: 0;");
    expect(css("11-site-frame.css")).toMatch(/\.csh-w > tbody > tr\[data-row="end"\] > td \{ position: sticky; bottom: 0;/);
  });
});
