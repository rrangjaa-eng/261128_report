import { expect, it } from "vitest";
import { escapeHtml, escapeHtmlValue, escapeText, escapeValue } from "./escape";

it("보고서와 표의 작은따옴표 표기를 각각 유지한다", () => {
  const s = `가&<>"'&amp;`;
  expect(escapeHtml(s)).toBe("가&amp;&lt;&gt;&quot;&#39;&amp;amp;");
  expect(escapeText(s)).toBe("가&amp;&lt;&gt;&quot;'&amp;amp;");
});
it("입력값은 빈 값만 비우고 숫자와 참거짓은 보존한다", () => {
  for (const escape of [escapeValue, escapeHtmlValue]) {
    expect([null, undefined, 0, false, "&"].map(escape)).toEqual(["", "", "0", "false", "&amp;"]);
  }
  expect(escapeHtmlValue("'")).toBe("&#39;");
  expect(escapeValue("'")).toBe("'");
});
