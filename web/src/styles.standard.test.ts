// docs/design/STANDARD.md 6절(CSS 쓰는 법)을 지키는지 본다.
// - 새 색값(#…)을 더하지 않는다: 지금 쓰는 색값 목록 밖의 값이 나오면 실패한다.
// - !important 는 숨기기(display)에만 쓴다.
import { describe, expect, it } from "vitest";

// 웹 쪽 tsconfig 에는 node 형식이 없고, vitest 는 CSS 를 ?raw 로 읽어도 빈 글자로 준다. 그래서 node:fs 를 형식만 적어 불러온다.
type Fs = { readFileSync(p: URL, e: "utf8"): string; readdirSync(p: URL): string[] };
const fs = (await import("node:" + "fs")) as Fs;
const dir = new URL("./styles/", import.meta.url);
// 입구 파일(style.css)도 함께 본다.
const files = ["../style.css", ...fs.readdirSync(dir).filter((f) => f.endsWith(".css")).sort()];
const css = (f: string) => fs.readFileSync(new URL(f, dir), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
// 선언 묶음({ … } 안, 선택자 제외)마다 선언 하나씩.
const decls = (f: string) =>
  [...css(f).matchAll(/\{([^{}]*)\}/g)].flatMap((m) => m[1].split(";").map((d) => d.trim()).filter(Boolean));

// 2026-12-04 지금 쓰는 색값(CSS와 TS 그림, 2026-12-24 안 쓰는 6개 뺌). 줄이는 것은 괜찮지만 더하려면 사용자 결정(STANDARD.md 4줄)이 먼저다.
const ALLOWED_HEX = new Set(
  ("#000 #1b1d21 #1f2731 #333 " +
    "#555 #555a62 #666 #6b6b6b #6f747c #7a4a00 #7c8a86 #8a4b00 #999 #a12020 " +
    "#a3161a #aaa #b9bec6 #c4ccd6 #c8c8c8 #d5dae0 #d6d6d6 #e2e2e2 " +
    "#e3e7ec #ececec #eef1f4 #efefef #f1f1f1 #f3f3f3 #f7f8fa " +
    "#fafafa #fff " +
    // 사용자가 승인한 새 화면 색(2026-12-25, 01-base.css :root 한 곳)
    "#3a2918 #4e4032 #6a5847 #e2cdb6 #f1e4d6 #ffed5c #fff5ea #fff9cc #fff9f4 #fffefd " +
    // 코드로 그리는 그림(report/charts.ts·worklog/paper.ts)이 쓰는 회색(전수 조사 묶음 9에서 검사에 넣음, 새 색 아님)
    "#444 #888 #a8a8a8 #b5b5b5").split(" "),
);

// TS 안의 색값: 따옴표 안의 「#abc」 꼴(차트·일지 그림의 fill·stroke). 테스트 파일은 뺀다.
const srcDir = new URL("./", import.meta.url);
const tsHex = () => (fs as unknown as { readdirSync(p: URL, o: { recursive: true }): string[] }).readdirSync(srcDir, { recursive: true }).map(String)
  .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
  .flatMap((f) => fs.readFileSync(new URL(f, srcDir), "utf8").split("\n").flatMap((l, i) =>
    [...l.matchAll(/["'`]#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})["'`]/g)].map((m) => ({ at: `${f}:${i + 1}`, hex: "#" + m[1]!.toLowerCase() }))));

describe("디자인 기준: CSS 쓰는 법", () => {
  it("styles 폴더의 CSS 를 읽는다(빈 글자가 아님)", () => {
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) expect(css(f).length, f).toBeGreaterThan(0);
  });

  it("목록에 없는 새 색값을 쓰지 않는다", () => {
    const bad: string[] = [];
    for (const f of files) {
      for (const d of decls(f)) {
        // %23… 는 data: 주소 안의 # 이다.
        for (const h of d.matchAll(/(?:#|%23)([0-9a-fA-F]{3,8})\b/g)) {
          if (!ALLOWED_HEX.has("#" + h[1].toLowerCase())) bad.push(`${f}: ${h[0]}`);
        }
      }
    }
    expect(bad).toEqual([]);
  });

  it("건별 표(csh-t)는 종류마다 머리 칸 너비를 정한다(규칙이 지워지면 이름이 쪼개진다)", () => {
    const kinds = (fs as unknown as { readdirSync(p: URL, o: { recursive: true }): string[] }).readdirSync(srcDir, { recursive: true }).map(String)
      .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
      .flatMap((f) => [...fs.readFileSync(new URL(f, srcDir), "utf8").matchAll(/class="csh csh-t (csh-[^"$]+)"/g)].map((m) => m[1]!.trim().split(" ")));
    const heads = files.flatMap((f) => [...css(f).matchAll(/([^{}]+)\{([^{}]*)\}/g)]).filter((m) => /\bth\b/.test(m[1]!) && /(?:^|[;\s])width:/.test(m[2]!)).map((m) => m[1]!);
    expect(kinds.length).toBeGreaterThan(10);
    // 입금 예정(csh-in)은 건별 표의 기본 너비(.csh-t > thead … th)를 그대로 쓴다.
    expect(kinds.filter((k) => k[0] !== "csh-in" && !k.some((c) => heads.some((h) => new RegExp(`\\.${c}(?![\\w-])`).test(h)))).map((k) => k.join(" "))).toEqual([]);
  });

  it("코드로 그리는 그림(TS 안의 색값)도 같은 목록 안에서만 쓴다(전수 조사 묶음 9)", () => {
    expect(tsHex().filter((h) => !ALLOWED_HEX.has(h.hex)).map((h) => `${h.at}: ${h.hex}`)).toEqual([]);
  });

  it("허용 색값 목록에 쓰지 않는 색이 남지 않는다(쓸모없어진 예외를 남기지 않음, 전수 조사 묶음 9)", () => {
    const used = new Set([...files.flatMap((f) => decls(f).flatMap((d) => [...d.matchAll(/(?:#|%23)([0-9a-fA-F]{3,8})\b/g)].map((h) => "#" + h[1]!.toLowerCase()))), ...tsHex().map((h) => h.hex)]);
    expect([...ALLOWED_HEX].filter((h) => !used.has(h))).toEqual([]);
  });
  it("!important 는 display 에만 쓴다", () => {
    const bad: string[] = [];
    for (const f of files) {
      for (const d of decls(f)) {
        const m = /^([\w-]+)\s*:[\s\S]*!\s*important$/i.exec(d);
        if (m && m[1].toLowerCase() !== "display") bad.push(`${f}: ${d}`);
        else if (!m && /!\s*important/i.test(d)) bad.push(`${f}: ${d}`);
      }
    }
    expect(bad).toEqual([]);
  });
  it("표 첫 칸(팀·구분 이름)은 글자마다 끊지 않는다(사용자 2026-12-17 「팀 이름이 세로로 나와서 표가 뚱뚱해졌잖아」)", () => {
    // overflow-wrap: anywhere 는 칸의 가장 좁은 너비를 글자 하나로 만든다. 숫자 칸이 많은 표에서 첫 칸이 글자 하나 너비로 줄어
    // 이름이 세로로 쌓였다. 긴 덩어리만 넘칠 때 끊는 break-word 를 쓴다(가장 좁은 너비는 가장 긴 낱말).
    // 표 칸(td)에는 anywhere 를 쓰지 않는다. 클래스로 이름 칸을 고른 규칙(td.cl.full 등)도 같다.
    // 예외: 업무일지 문서의 긴 글 칸(첫 칸은 07-worklog.css 에서 overflow-wrap: normal 로 따로 막음),
    // 휴대폰 600px 이하 쌓는 표(칸이 표 칸이 아니라 격자 칸이라 너비를 나누지 않음).
    const OK = new Set([".wl-doc .grid td .a, .wl-doc .grid td", ".kdoc table.grid.stack > tbody > tr > td"]);
    const bad: string[] = [];
    for (const f of files) for (const m of css(f).matchAll(/([^{}]*\btd\b[^{}]*)\{([^{}]*)\}/g)) if (/overflow-wrap:\s*anywhere/.test(m[2]) && !OK.has(m[1].trim())) bad.push(`${f}: ${m[1].trim()}`);
    expect(bad).toEqual([]);
  });
  it("표 칸은 어디서도 글자마다 끊지 않는다: 기본 규칙(01-base.css) 한 곳이 낱말 단위(사용자 2026-12-26 「계정이 세로로 나오는 것도 불편한데」)", () => {
    // 기본 규칙이 break-all 이라 따로 막은 표(보고서)만 멀쩡하고, 막지 않은 표(경영 살핌·근거 표 등)는 이름이 한 글자씩 세로로 쪼개졌다.
    const bad: string[] = [];
    for (const f of files) for (const m of css(f).matchAll(/([^{}]*\bt[dh]\b[^{}]*)\{([^{}]*)\}/g)) if (/word-break:\s*break-all/.test(m[2])) bad.push(`${f}: ${m[1].trim()}`);
    expect(bad).toEqual([]);
    expect(css("01-base.css")).toMatch(/(^|\})\s*th, td \{[^}]*word-break: keep-all; overflow-wrap: break-word;/);
  });
});

describe("인쇄 글씨는 9pt(12px) 아래로 줄이지 않는다(STANDARD 5절, 2026-12-17)", () => {
  // @media print { … } 안의 font-size 만 본다(중괄호를 세어 블록 끝을 찾음).
  const printBlocks = (s: string) => {
    const out: string[] = [];
    for (const m of s.matchAll(/@media[^{]*\bprint\b[^{]*\{/g)) {
      let i = m.index! + m[0].length, depth = 1;
      const start = i;
      while (i < s.length && depth) { if (s[i] === "{") depth++; else if (s[i] === "}") depth--; i++; }
      out.push(s.slice(start, i - 1));
    }
    return out;
  };
  const px = (v: string) => { const m = /^([\d.]+)(px|pt)$/.exec(v.trim()); return m ? (m[2] === "pt" ? +m[1] * 4 / 3 : +m[1]) : null; };
  it("인쇄 블록 안 font-size 는 모두 12px(9pt) 이상", () => {
    const bad: string[] = [];
    for (const f of files) for (const b of printBlocks(css(f))) for (const m of b.matchAll(/([^{};]+)\{[^{}]*?font-size:\s*([\d.]+(?:px|pt))/g)) {
      const v = px(m[2]!);
      if (v !== null && v < 11.99) bad.push(`${f}: ${m[1]!.trim()} → ${m[2]}`);
    }
    expect(bad).toEqual([]);
  });
  it("화면 글씨도 12px 아래로 줄이지 않는다(휴대폰 칸 이름·작은 글 포함). 크기를 안 정한 small 은 바탕 규칙이 12px 를 지킨다", () => {
    const bad = files.flatMap((f) => [...css(f).matchAll(/([^{};]+)\{[^{}]*?\bfont(?:-size)?:[^;{}]*?(?<![\w.-])([\d.]+)px/g)].filter((m) => +m[2]! > 0 && +m[2]! < 12).map((m) => `${f}: ${m[1]!.trim()} → ${m[2]}px`));
    expect(bad).toEqual([]);
    expect(css("01-base.css")).toMatch(/(^|\})\s*small \{ font-size: max\(12px, /);
  });
  it("코드로 그리는 그림(SVG)은 글자 크기를 숫자로 박지 않는다 — report/charts.ts FS 한 곳(12 = 인쇄 9pt)", () => {
    const src = new URL("./", import.meta.url);
    const all = (fs as unknown as { readdirSync(p: URL, o: { recursive: true }): string[] }).readdirSync(src, { recursive: true })
      .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));
    expect(all).toContain("report/charts.ts");   // 하위 폴더까지 읽었나(빈 목록이면 그냥 통과하지 않게)
    const bad = all.flatMap((f) => [...fs.readFileSync(new URL(f, src), "utf8").matchAll(/font-size(?:="|:\s*)(\d[\d.]*)/g)].map((m) => `${f}: ${m[0]}`));
    expect(bad).toEqual([]);
  });
  it("종이 규칙(종이 전용 파일 03·09·18 전부 + 종이 안 부품을 고르는 규칙)은 화면 전용 미디어가 아니면 12px·1em 아래로 줄이지 않는다(font 줄임형·rem 포함)", () => {
    // 규칙마다 둘러싼 @media 조건을 함께 모은다(중괄호를 세어). screen 만 있는 조건(인쇄에 안 걸림)은 뺀다.
    const rules = (s: string) => {
      const out: { sel: string; body: string; media: string }[] = [];
      const walk = (t: string, media: string) => {
        let i = 0;
        while (i < t.length) {
          const open = t.indexOf("{", i); if (open < 0) break;
          const head = t.slice(i, open).trim();
          let k = open + 1, depth = 1;
          while (k < t.length && depth) { if (t[k] === "{") depth++; else if (t[k] === "}") depth--; k++; }
          const inner = t.slice(open + 1, k - 1);
          if (head.startsWith("@media")) walk(inner, `${media} ${head}`);
          else if (/^@(supports|layer|container)\b/.test(head)) walk(inner, media);
          else if (!head.startsWith("@")) out.push({ sel: head, body: inner, media });
          i = k;
        }
      };
      walk(s, "");
      return out;
    };
    const screenOnly = (m: string) => /\bscreen\b/.test(m) && !/\bprint\b/.test(m);
    // 종이 전용 파일은 규칙 전부, 다른 파일은 종이나 종이 안 부품(.grid·.approve·.unit·.sub-item·.remark·.gist-box·.paper)을 고르는 규칙.
    const paperFiles = ["03-report-paper.css", "09-report-docs.css", "18-print-sheet.css"];
    for (const f of paperFiles) expect(files).toContain(f);
    const paper = /\.(doc|kdoc|wl-doc|mgdoc|grid|approve|unit|sub-item|remark|gist-box|paper)\b|#print-sheet/;
    const bad: string[] = [];
    for (const f of files) for (const r of rules(css(f))) {
      if (screenOnly(r.media) || !(paperFiles.includes(f) || paper.test(r.sel))) continue;
      // font-size 와 font 줄임형(「font: 11px/16px …」)의 크기를 모두 본다.
      for (const m of r.body.matchAll(/font(?:-size)?:[^;]*?(?<![\w.-])([\d.]+)(px|pt|r?em|%)/g)) {
        const v = +m[1]!, u = m[2]!;
        const small = u === "px" ? v < 11.99 : u === "pt" ? v * 4 / 3 < 11.99 : u === "rem" ? v * 16 < 11.99 : u === "em" ? v < 1 : v < 100;
        if (small) bad.push(`${f}: ${r.sel} → ${v}${u}${r.media ? ` (${r.media.trim()})` : ""}`);
      }
    }
    expect(bad).toEqual([]);
  });
});

describe("인쇄 쪽 넘김: 「뒤에서 넘기지 않음」은 제목에만(2026-12-17)", () => {
  it("break-after: avoid 는 표 밑 설명(.remark)까지 잡는 넓은 「.sub-item > p」 에 걸지 않는다", () => {
    const bad = files.flatMap((f) => [...css(f).matchAll(/([^{}]+)\{[^{}]*break-after:\s*avoid/g)].flatMap((m) => m[1]!.split(",").map((x) => x.trim()).filter((x) => /\.sub-item\b[^,]*\bp(?::not\([^)]*\))?$/.test(x)).map((x) => `${f}: ${x}`)));
    expect(bad).toEqual([]);
  });
});

// 같은 선택자·같은 속성을 두 곳에서 정하면 앞의 것은 죽은 값(사본)이 된다(전수 조사 묶음 8, CSS 사본).
// 허용: 한 파일 안에서 여러 선택자 묶음이 기본값을 주고 바로 그 선택자 하나만 다른 값으로 고치는 꼴.
// 막음: 값이 같은 사본, 다른 파일에서 덮어쓰기, 선택자 하나짜리 규칙을 뒤에서 또 덮어쓰기.
const splitTop = (sel: string) => {
  const out: string[] = []; let depth = 0; let cur = "";
  for (const ch of sel) {
    if (ch === "(") depth++; else if (ch === ")") depth--;
    if (ch === "," && depth === 0) { out.push(cur); cur = ""; } else cur += ch;
  }
  out.push(cur);
  return out.map((x) => x.trim().replace(/\s+/g, " ")).filter(Boolean);
};
type Use = { f: string; val: string; group: boolean };
const cssCopies = (sheets: [string, string][]) => {
  const uses = new Map<string, Use[]>();
  for (const [f, text] of sheets) {
    const stack: string[] = []; let buf = "";
    for (const ch of text) {
      if (ch === "{") { stack.push(buf.trim()); buf = ""; continue; }
      if (ch !== "}") { buf += ch; continue; }
      const sel = stack.pop() ?? "";
      if (buf.trim() && !sel.startsWith("@")) {
        const ctx = stack.filter((x) => x.startsWith("@")).join(" ");
        const sels = splitTop(sel);
        for (const d of buf.split(";")) {
          const m = /^\s*([\w-]+)\s*:\s*([\s\S]+?)\s*$/.exec(d);
          if (!m) continue;
          for (const one of sels) {
            const k = `${ctx}|${one}|${m[1]}`;
            const arr = uses.get(k) ?? [];
            arr.push({ f, val: m[2]!, group: sels.length > 1 });
            uses.set(k, arr);
          }
        }
      }
      buf = "";
    }
  }
  const bad: string[] = [];
  for (const [k, v] of uses) {
    for (let i = 1; i < v.length; i++) {
      const a = v[i - 1]!, b = v[i]!;
      if (a.val === b.val || a.f !== b.f || !a.group) bad.push(`${k}: ${a.f}=${a.val} → ${b.f}=${b.val}`);
    }
  }
  return bad;
};

describe("디자인 기준: 같은 선택자·속성은 한 곳", () => {
  it("값이 같은 사본·다른 파일 덮어쓰기·하나짜리 규칙 덮어쓰기가 없다", () => {
    expect(cssCopies(files.map((f) => [f, css(f)]))).toEqual([]);
  });
  it("가려내기 본보기: 값 같은 사본은 잡고, 묶음 기본값 뒤 고침은 둔다", () => {
    expect(splitTop(':is(a, b) c, d')).toEqual([":is(a, b) c", "d"]);
    // 묶음 기본값 뒤 한 선택자 고침(한 파일) = 됨
    expect(cssCopies([["a.css", ".x, .y { color: red; } .x { color: blue; }"]])).toEqual([]);
    // 값이 같은 사본 · 하나짜리 규칙 덮어쓰기 · 다른 파일 덮어쓰기 = 잡음
    expect(cssCopies([["a.css", ".x, .y { gap: 1px; } .x { gap: 1px; }"]])).toHaveLength(1);
    expect(cssCopies([["a.css", ".x { gap: 1px; } .x { gap: 2px; }"]])).toHaveLength(1);
    expect(cssCopies([["a.css", ".x, .y { gap: 1px; }"], ["b.css", ".x { gap: 2px; }"]])).toHaveLength(1);
    // 미디어가 다르면 다른 자리
    expect(cssCopies([["a.css", ".x { gap: 1px; } @media print { .x { gap: 2px; } }"]])).toEqual([]);
  });
});

describe("저장된 문서가 쓰는 모양", () => {
  it("제출 확정한 지난 대표 주간 보고의 여백·출금 합계 줄 모양(kdoc-week·key-amt)을 지우지 않는다", () => {
    for (const x of [".kdoc-week .gist-sec.gist-box {", ".kdoc-week .item > h2 {", ".grid tr.key-amt td.n {", ".gist-box .grid tr.key-amt {"]) expect(files.map(css).join("\n")).toContain(x);
  });
  it("날짜 칸이 있던 때 확정한 대표 보고의 결재란 모양(sign-day)을 지우지 않는다", () => {
    for (const x of [".approve tr:nth-child(2) td { height: 38px;", ".approve tr.sign-day td { height: 18px;"]) expect(files.map(css).join("\n")).toContain(x);
  });
  it("확정한 지난 업무 보고서의 표 너비(wl-ach)를 지우지 않는다", () => {
    const all = files.map(css).join("\n");
    for (const n of [1, 2, 3, 4]) expect(all).toContain(`.wl-doc .wl-ach .grid th:nth-child(${n})`);
    expect(all).toMatch(/\.wl-doc \.wl-ach \.grid \{ table-layout: fixed/);
  });
});
