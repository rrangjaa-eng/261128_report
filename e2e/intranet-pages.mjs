// 인트라넷 다른 해 목록의 쪽 넘기기(2026-12-23 「2쪽으로 넘기자 2027년 조회가 풀렸습니다」)를 실제 크롬 화면에서 확인한다.
// 가짜 인트라넷(이 파일 안, 바깥으로 나가지 않음)은 수집 기록으로 확인한 대로 움직인다:
//   · 주소(GET)의 gyear 는 무시하고 기본 해를 보인다. 그 해 목록은 검색 양식(POST)의 gyear 로만 나온다.
//   · page 는 주소에서 읽는다(프로젝트 = 건너뛸 줄 수, 지급요청 = 쪽 번호).
// 확장의 화면 스크립트(dist-ext/intranet-read.js)와 모으기(collect.js)를 그대로 돌린다.
import { build } from "esbuild";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import assert from "node:assert/strict";

const PER = 10;
const DATA = { project: { 2025: 0, 2026: 156, 2027: 32, 2028: 0 }, payment: { 2025: 0, 2026: 790, 2027: 25, 2028: 0 } };
const DEFAULT_YEAR = 2026;

function listHtml(kind, year, page) {
  const total = DATA[kind][year], skip = kind === "project" ? page : (Math.max(1, page) - 1) * PER;
  const rows = Array.from({ length: Math.max(0, Math.min(PER, total - skip)) }, (_, i) => total - skip - i);
  const link = (n) => `/${kind}/index/?page=${kind === "project" ? (n - 1) * PER || 1 : n}&gyear=${year}&team=0&subteam=&search=`;
  const pages = Math.ceil(total / PER), cur = Math.floor(skip / PER) + 1;
  return `<!doctype html><meta charset="utf-8"><form method="post" action="/${kind}/index">
    <select name="gyear">${Object.keys(DATA[kind]).map((y) => `<option value="${y}"${+y === year ? " selected" : ""}>${y}</option>`).join("")}</select>
    <select name="team"><option value="">팀</option><option value="1">1팀</option></select>
    <input type="text" name="search"><input type="submit" name="Submit" value="검색"></form>
    <table><tr><th>번호</th><th>이름</th><th>금액</th></tr><tr><td>0</td><td>합계</td><td></td></tr>
    ${rows.map((n) => `<tr><td>${n}</td><td><a href="/${kind}/view?pro_num=${year}${n}&quo_num=${year}${n}">${year}-${n}</a></td><td>1</td></tr>`).join("")}</table>
    ${Array.from({ length: pages }, (_, i) => i + 1).filter((n) => n !== cur).map((n) => `<a href="${link(n)}">${n}</a>`).join(" ")}
    ${cur < pages ? `<a href="${link(cur + 1)}">&gt;</a>` : ""}`;
}

const { outputFiles } = await build({ entryPoints: ["extension/src/collect.js"], bundle: true, format: "esm", platform: "node", write: false, logLevel: "warning" });
const { makeCollector } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString("base64")}`);
const reader = await readFile("dist-ext/intranet-read.js", "utf8");

const browser = await chromium.launch();
try {
  const ctx = await browser.newContext();
  await ctx.route("**/*", async (route) => {
    const req = route.request(), u = new URL(req.url());
    const kind = /^\/(project|payment)\/index/.exec(u.pathname)?.[1];
    if (u.host !== "intranet.plant8.co.kr" || !kind) return route.abort();
    const post = req.method() === "POST" ? new URLSearchParams(req.postData() || "") : null;
    return route.fulfill({ contentType: "text/html; charset=utf-8", body: listHtml(kind, Number(post?.get("gyear")) || DEFAULT_YEAR, Number(u.searchParams.get("page")) || 0) });
  });
  const pages = new Map(), saved = {};
  let nextId = 1, col;
  globalThis.chrome = {
    runtime: { getPlatformInfo() {}, getManifest: () => ({ version: "시험" }) },
    storage: { local: { get: async () => ({}), set: async () => {} } },
    windows: { remove: async () => {} },
    tabs: {
      query: async () => [],
      get: async (id) => ({ url: pages.get(id)?.url() }),
      remove: async (id) => { await pages.get(id)?.close(); pages.delete(id); },
      create: async () => {
        const id = nextId++, page = await ctx.newPage();
        await page.exposeFunction("__send", (m) => { col.intercept(id, m); });
        await page.addInitScript((code) => {
          window.chrome = { runtime: { sendMessage: (m) => window.__send(m), onMessage: { addListener: (f) => { window.__ask = f; } } } };
          document.addEventListener("DOMContentLoaded", () => { if (location.protocol === "https:") (0, eval)(code); });
        }, reader);
        pages.set(id, page);
        return { id };
      },
      update: async (id, { url }) => { if (url !== "about:blank") await pages.get(id).goto(url); },
      sendMessage: (id, msg) => pages.get(id).evaluate((m) => new Promise((ok) => window.__ask(m, null, ok)), msg),
    },
  };
  col = makeCollector({ replaceSources: async (x) => { Object.assign(saved, x); } });
  col.start(["intranet_projects_next", "intranet_payments_next"]);
  for (const t0 = Date.now(); col.status().running && Date.now() - t0 < 60000; ) await new Promise((r) => setTimeout(r, 100));
  for (const s of col.status().steps) assert.equal(s.state, "끝", `${s.label}: ${s.note}`);
  for (const [kind, store] of [["project", "intranet_projects_next"], ["payment", "intranet_payments_next"]]) {
    const rows = Object.values(saved[store]).flat();
    assert.deepEqual(rows.map((r) => r.이름), Array.from({ length: DATA[kind][2027] }, (_, i) => `2027-${DATA[kind][2027] - i}`), `${store}: 2027년 줄이 빠짐없이`);
  }
  console.log("인트라넷 내년 목록 쪽 넘기기: 프로젝트 32줄(4쪽)·지급요청 25줄(3쪽) 확인");
} finally { await browser.close(); }
