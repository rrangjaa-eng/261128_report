// 긴 설명이 한 덩어리 글로 돌아오지 않게 막는 검사(사용자 2026-12-28 「이유나 설명이 나오는 건 보기 편하게 전부 고쳐」, docs/design/STANDARD.md 4절).
// 화면을 만드는 코드의 글칸(<p>·<li>·<dd>·<div>·표 설명 칸)에 적힌 긴 글은 say·sayHtml(문장마다 한 줄)이나 howTable(표)을 거쳐야 한다.
// 그 자리에 바로 적은 글만 찾는다. 다른 파일에서 만든 글을 변수로 받아 그리는 칸은 그려진 화면 검사(npm run e2e:text)가 본다.
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { LINE_MAX, sayLines, WHOLE } from "./how";

type Fs = { readFileSync(p: URL, e: "utf8"): string; readdirSync(p: URL, o: { recursive: true }): string[] };
const fs = (await import("node:" + "fs")) as Fs;
const root = new URL("../", import.meta.url);
const files = fs.readdirSync(root, { recursive: true }).map(String).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !f.endsWith(".d.ts"));
/** 사람이 읽는 화면이 아니라 종이 양식이거나, 따로 정한 모양이 있는 파일. */
const PAPER: Record<string, string> = {
  "report/docs.ts": "대표 보고서(결재 양식. 상세 설명을 넣지 않는 문서)",
  "report/extras.ts": "대표 보고서에 넣는 항목(주석은 문서 모양 그대로)",
  "report/mgmtPick.ts": "경영관리 보고 인쇄 목차",
  "worklog/paper.ts": "업무 보고 문서(인쇄 양식의 주석)",
  "closing/divprint.ts": "배당 설명 인쇄 한 장(인쇄 양식)",
};
const DONE = new Set(["say", "sayHtml", "howTable", "howBox", "howSrc", "howText"]);
const BLOCK = /<\/?(p|div|table|ul|ol|li|dl|dt|dd|form|input|button|select|label|textarea|details|summary|tr|td|th|h\d|br|svg)\b/;
const plain = (t: string) => t.replace(/<[^>]*>/g, "").replace(/\u0001+/g, "○").trim();
/** 한눈에 읽기 어려운 글: 60자가 넘는데 문장이 둘 이상이거나, 한 줄이 90자를 넘는 것. */
const heavy = (t: string) => { const p = plain(t); return p.length > WHOLE && (sayLines(p).length > 1 || p.length > LINE_MAX); };

/** 글칸마다 say 를 거치지 않은 긴 글. */
export function rawTexts(src: string): string[] {
  const sf = ts.createSourceFile("x.ts", src, ts.ScriptTarget.Latest, true), out: string[] = [];
  const mask = (n: ts.TemplateExpression | ts.NoSubstitutionTemplateLiteral) => {
    if (!ts.isTemplateExpression(n)) return { text: n.text, spans: [] as { at: number; x: ts.Expression }[] };
    let text = n.head.text; const spans: { at: number; x: ts.Expression }[] = [];
    for (const s of n.templateSpans) { spans.push({ at: text.length, x: s.expression }); text += `\u0001${s.literal.text}`; }
    return { text, spans };
  };
  // 글칸 안의 식: say 를 거치지 않은 글(조건 갈래 포함)을 찾는다. 안에 다른 칸을 여는 글은 그 칸에서 따로 본다.
  const inside = (n: ts.Node): void => {
    if (ts.isCallExpression(n) && DONE.has(n.expression.getText())) return;
    if (ts.isTemplateExpression(n) || ts.isNoSubstitutionTemplateLiteral(n)) { const { text } = mask(n); if (!BLOCK.test(text) && heavy(text)) out.push(plain(text)); }
    else if (ts.isStringLiteral(n) && !BLOCK.test(n.text) && heavy(n.text)) out.push(plain(n.text));
    ts.forEachChild(n, inside);
  };
  const visit = (n: ts.Node): void => {
    if (ts.isTemplateExpression(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
      const { text, spans } = mask(n);
      for (const m of text.matchAll(/<(p|li|dd|div|td)((?:\s[^<>]*)?)>/g)) {
        const from = m.index + m[0].length, to = text.indexOf(`</${m[1]}>`, from);
        if (to < 0 || (m[1] === "td" && !/class="[^"]*\b(lbl|wy|meta)\b/.test(m[2]!)) || /role="status"/.test(m[2]!)) continue;
        const inner = text.slice(from, to);
        if (BLOCK.test(inner)) continue;
        if (heavy(inner)) out.push(plain(inner));
        for (const s of spans) if (s.at >= from && s.at < to) inside(s.x);
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return [...new Set(out)];
}

/** 이은 글이 저장한 값(확인함 표시)의 열쇠라 바꾸면 이미 확인한 것이 풀리는 곳. */
const KEYS: Record<string, string> = Object.fromEntries(["calc/prev.ts", "calc/collection.ts", "calc/reconcile.ts", "calc/trades.ts"].map((f) => [f, "점검의 자세한 글(확인함 값)"]));
/** 문장 여럿을 빈칸으로 한 덩어리로 잇는 코드(앞 문장 뒤에 붙이려고 빈칸으로 시작하는 문장 조각 포함)와, 이은 글을 문장 끝에서 되돌려 나누는 코드. */
export function glued(src: string): string[] {
  const sf = ts.createSourceFile("x.ts", src, ts.ScriptTarget.Latest, true), out: string[] = [];
  const visit = (n: ts.Node): void => {
    const t = ts.isTemplateExpression(n) ? n.head.text + n.templateSpans.map((x) => `○${x.literal.text}`).join("") : ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) ? n.text : "";
    if (/^ \S/.test(t) && /[가-힣)」○]\.(<\/\w+>)*\s*$/.test(t)) out.push(n.getText(sf));
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) {
      const on = n.expression.expression.getText(sf), arg = n.arguments[0];
      if (n.expression.name.text === "join" && arg && ts.isStringLiteral(arg) && arg.text === " " && /다\.["`'<]|\b(why|need|quiet|warnings|errors|notes|says)\b/.test(on) && !/<\w/.test(on)) out.push(on);   // 단추·꼬리표처럼 이미 그린 HTML 을 나란히 두는 것은 글이 아니다
      if (n.expression.name.text === "split" && arg && ts.isRegularExpressionLiteral(arg) && /\\\./.test(arg.text) && / |\\s/.test(arg.text)) out.push(n.getText(sf));
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

describe("긴 설명은 한 덩어리로 그리지 않는다", () => {
  const long = "가".repeat(40);
  it("찾는 법: 바로 적은 글·조건 갈래·이은 글을 잡고, say 를 거친 글과 짧은 글은 지나간다", () => {
    expect(rawTexts(`const a = \`<p class="meta">${long}입니다. ${long}입니다.</p>\`;`)).toHaveLength(1);
    expect(rawTexts(`const a = \`<li>\${x ? "${long}입니다. ${long}입니다." : ""}</li>\`;`)).toHaveLength(1);
    expect(rawTexts(`const a = \`<p>\${say("${long}입니다. ${long}입니다.")}</p><li>짧은 글입니다. 둘입니다.</li>\`;`)).toEqual([]);
  });
  // 같은 이름을 다시 정하면 공용 say 대신 자기 자신을 불러 화면이 멈춘다(2026-12-28 「자금계획 변동」).
  it("공용 say 를 가져온 파일은 say 라는 이름을 다시 쓰지 않는다", () => {
    const again = (n: ts.Node): boolean => ((ts.isVariableDeclaration(n) || ts.isParameter(n) || ts.isBindingElement(n) || ts.isFunctionDeclaration(n)) && !!n.name && ts.isIdentifier(n.name) && /^say(Html)?$/.test(n.name.text)) || !!ts.forEachChild(n, (c) => again(c) || undefined);
    const bad = files.filter((f) => { const t = fs.readFileSync(new URL(f, root), "utf8"); return /import \{[^}]*\bsay(Html)?\b[^}]*\} from "[^"]*\/how"/.test(t) && again(ts.createSourceFile("x.ts", t, ts.ScriptTarget.Latest, true)); });
    expect(bad).toEqual([]);
  });
  it("까닭 칸의 굵은 글과 까닭은 askWhy 한 곳에서 그린다", () => {
    const bad = files.filter((f) => /<b>\$\{esc\([^`\n]*\)\}<\/b> ?` : ""\}\$\{say\(/.test(fs.readFileSync(new URL(f, root), "utf8")));
    expect(bad).toEqual([]);
  });
  // 만드는 쪽이 문장을 한 덩어리로 이으면 그리는 쪽이 다시 짐작해 나눠야 한다(2026-12-28 「증상만 덮지 말고 근원을 고쳐」). 줄은 만드는 쪽이 linesOf 로 정한다.
  it("찾는 법: 문장을 빈칸으로 잇거나 이은 글을 문장으로 되돌리는 코드를 잡고, linesOf 와 낱말 잇기는 지나간다", () => {
    expect(glued('const a = [x ? "늘었습니다." : "", b].filter(Boolean).join(" ");')).toHaveLength(1);
    expect(glued('const a = r.why.join(" "), b = holds.map((h) => h.why).join(" ");')).toHaveLength(2);
    expect(glued('const [a, ...b] = why.split(/(?<=\\.) /);')).toHaveLength(1);
    expect(glued('const a = `늘었습니다.${x ? " 가장 큰 곳입니다." : ""}`, b = lead + ` ${n}건은 뺐습니다.`;')).toHaveLength(2);
    expect(glued('const a = `늘었습니다.${x ? "\\n가장 큰 곳입니다." : ""}`;')).toEqual([]);
    expect(glued('const a = linesOf(x && "늘었습니다."), b = ["is-sel", "op"].filter(Boolean).join(" ");')).toEqual([]);
  });
  it("문장은 만드는 쪽에서 줄로 나눠 넘긴다(linesOf)", () => {
    const bad = files.map((f) => [f, glued(fs.readFileSync(new URL(f, root), "utf8"))] as const).filter(([f, x]) => x.length && !PAPER[f] && !KEYS[f]).map(([f, x]) => `${f}: ${x.map((t) => t.slice(0, 80)).join(" | ")}`);
    expect(bad).toEqual([]);
  });
  it("모든 화면 코드", () => {
    const bad = files.map((f) => [f, rawTexts(fs.readFileSync(new URL(f, root), "utf8"))] as const).filter(([f, x]) => x.length && !PAPER[f]).map(([f, x]) => `${f}: ${x.map((t) => t.slice(0, 80)).join(" | ")}`);
    expect(bad).toEqual([]);
  });
});
