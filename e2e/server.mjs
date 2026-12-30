// 검사용 작은 서버: 실제 서버의 화면 제공부(server/app.mjs makeHandler)를 그대로 쓰되 본인 확인(IAP)만 통과시킨다.
// 보안 머리글(CSP 등)도 실제와 같다. /api/* 는 검사 스크립트(run.mjs)가 브라우저 쪽에서 가짜 응답으로 가로챈다.
import { OFFSET } from "./clock-on.mjs";   // 맨 먼저: 아래 가짜 자료가 이 시계로 만들어진다
import { installClock } from "./clock.mjs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { makeHandler } from "../server/app.mjs";
import { sourceSigs } from "../server/cloudsave.mjs";
import { INBOX } from "./fixtures.mjs";

export async function startServer(root = fileURLToPath(new URL("../dist", import.meta.url))) {
  const handle = makeHandler({ check: async () => ({ ok: true, email: "tester@example.com" }), root });
  const server = createServer((req, res) => { handle(req, res).catch(() => { res.statusCode = 500; res.end("검사 서버 오류"); }); });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const { port } = server.address();
  return { url: `http://127.0.0.1:${port}`, close: () => new Promise((ok) => server.close(ok)) };
}

/** 확장 흉내(검사 run.mjs·겉모양 비교 style-diff.mjs 가 함께 씀, 중복 계산 묶음 12-다). */
export async function fakeExtension(page, captures) {
  // 확장 흉내: main.ts ask() 가 보내는 ping·getAll·status·collect·restore·law 에 background.js onMessageExternal 과 같은 모양으로 답한다.
  await page.addInitScript((captures) => {
    const runtime = { lastError: undefined, sendMessage(_id, msg, cb) {
      const t = msg && msg.type;
      const v = t === "ping" ? { ok: true, version: "9.9.9" }
        : t === "getAll" ? (window.__getAll = (window.__getAll || 0) + 1, { ok: true, captures: structuredClone(window.__captures ?? captures) })
        : t === "status" ? window.__status ?? { ok: true, running: false, finishedAt: "", steps: [] }
        : t === "rev" ? { ok: true, rev: window.__rev ?? 1 }
        // 매시간 자동 수집 끄기·켜기(0.11.48)
        : t === "auto" ? { ok: true, auto: (window.__status.auto = { ...window.__status.auto, on: msg.on }) }
        : t === "collect" ? (window.__collects = [...(window.__collects || []), msg], { ok: true, started: false })
        : t === "restore" ? { ok: true }
        // 클라우드 최신본으로 채우기(0.11.39): 다음 getAll 부터 채운 자료를 준다.
        : t === "merge" ? (window.__merges = [...(window.__merges || []), msg.captures], Object.assign(captures, structuredClone(msg.captures)), { ok: true })
        : t === "law" ? { status: 503, error: "검사용 확장" }
        : undefined;
      setTimeout(() => cb(v), 5);
    } };
    window.chrome = Object.assign(window.chrome || {}, { runtime });
  }, captures);
}

/** 클라우드 기록 목록: 실제만큼 많은 430곳(2026-12-28 목록이 뜨지 않음). 옛 기록은 요약이 없다. */
const SAVED_POINTS = Array.from({ length: 430 }, (_, i) => ({ name: `history/e2e-${i}.json.gz`, madeAt: new Date(Date.UTC(2026, 11, 27, 5, 15) - i * 3600e3).toISOString(),
  has: i < 270 ? { fixes: ["trades"], settings: ["closing-answers", "minCash"], edits: 2, transfers: true } : null }));

const PAST = { checkFixes: { trades: { "검사옛상사": { code: "99990", name: "검사옛상사", at: "2026-12-01T00:00:00.000Z" } } }, settings: { minCash: 12345678 } };   // 고른 지난 기록의 값

/** 서버 API 가짜 응답(server/app.mjs 와 같은 모양). extension = 확장이 있으면 /api/latest 는 없음, saved = 되살릴 값, inbox = 메일·드라이브 초안 칸, fresh = 확장이 있어도 견줄 클라우드 최신본(없으면 견줄 자료가 없는 최신본), log = {unknownApi, worklogPosts}. */
export async function fakeApi(page, { latest, extension, saved = null, inbox = null, fresh = null, log }) {
  await page.context().addInitScript(installClock, OFFSET);   // 화면도 같은 시계로(같은 창에서 새로 여는 쪽까지)
  const docs = [];   // 올린 서류(server/docs.mjs 모양)
  await page.route("**/api/**", (route) => {
    const req = route.request(), u = new URL(req.url()), p = u.pathname, get = req.method() === "GET";
    const json = (body, status = 200) => route.fulfill({ status, contentType: "application/json; charset=utf-8", body: JSON.stringify(body) });
    switch (p) {
      case "/api/me": return json({ email: "tester@example.com" });
      case "/api/save": return json({ status: 200, saved: true });
      case "/api/worklog": case "/api/accounts": case "/api/transfer-made":
        if (p === "/api/worklog" && !get) log.worklogPosts.push(req.postData() ?? "");
        return json(get ? { status: 200, data: null, generation: "0" } : { status: 200, generation: "1" });
      case "/api/docs": {
        if (get) return json({ status: 200, docs });
        const kind = u.searchParams.get("kind");
        docs.unshift({ id: `${kind}/e2e-${docs.length}.pdf`, kind, name: u.searchParams.get("name"), date: u.searchParams.get("date"), at: "2026-12-28T06:00:00.000Z", size: req.postDataBuffer()?.length ?? 0 });
        return json({ status: 200, id: docs[0].id });
      }
      // 메일·드라이브 초안과 「지금 읽기」(server/inbox-run.mjs 모양): 누르면 읽는 중이 되고, log.runDone 을 켜면 새 줄 하나와 함께 다 읽은 것으로 답한다. log.runFail 은 시작 실패.
      case "/api/worklog-inbox": {
        const more = log.runDone && log.askedAt ? { ...inbox, readAt: new Date(Date.parse(log.askedAt) + 60_000).toISOString(), items: [...inbox.items, { ...inbox.items[0], id: "e2e-mail-now", text: "E2E 지금 읽은 메일" }] } : inbox;
        return json({ status: 200, data: more, generation: inbox ? "1" : "0", run: { on: true, state: log.askedAt && !log.runDone ? "reading" : "idle", ...(log.askedAt ? { askedAt: log.askedAt, url: "https://claude.ai/code/session_e2e" } : {}) } });
      }
      case "/api/worklog-inbox/run":
        if (log.runFail) return json({ status: 502, error: "예약 작업을 시작하는 열쇠가 맞지 않습니다" }, 502);
        log.runs = (log.runs ?? 0) + 1; log.askedAt ??= new Date(Date.parse(inbox.readAt) + 60_000).toISOString();
        return json({ status: 200, run: { on: true, state: "reading", askedAt: log.askedAt, url: "https://claude.ai/code/session_e2e" } });
      case "/api/latest-sig": return fresh ? json({ status: 200, sha256: "e2e", srcSig: sourceSigs(fresh) }) : json({ status: 200, sha256: "e2e", srcSig: {} });
      case "/api/latest": if (fresh) { log.bodies = (log.bodies ?? 0) + 1; return json(fresh); } return extension ? json({ error: "올려 둔 자료 없음" }, 404) : json(latest);
      case "/api/law": {
        const q = u.searchParams;
        return json({ status: 200, law: q.get("law"), jo: Number(q.get("jo")), sub: Number(q.get("sub") || 0), title: "검사용 조문", mst: "0",
          effective: "20260101", text: "검사용 가짜 조문입니다.", hash: "e2e", fetchedAt: new Date().toISOString() });
      }
      case "/api/law-delegated": {
        // 그 조문을 부르는 시행령·시행규칙(검사용): 통합고용(조특법 29조의8)만 시행령 조문 하나.
        const q = u.searchParams, hire = q.get("law") === "조세특례제한법" && q.get("jo") === "29" && q.get("sub") === "8";
        return json({ status: 200, law: q.get("law"), jo: Number(q.get("jo")), sub: Number(q.get("sub") || 0), none: [], cut: false, hash: hire ? "e2e-d" : "",
          items: hire ? [{ law: "조세특례제한법 시행령", jo: 26, sub: 8, title: "제26조의8", effective: "20260918", text: "법 제29조의8제1항 검사용 가짜 시행령: 400만원, 900만원, 1천만원" }] : [] });
      }
      case "/api/law-oc": return json({ oc: "" });
      case "/api/saved-values": return json({ status: 200, name: "latest", madeAt: SAVED_POINTS.find((x) => x.name === u.searchParams.get("name"))?.madeAt ?? null, checkFixes: {}, settings: {}, reportEdits: {}, ...(saved ?? {}), ...(u.searchParams.get("name") ? PAST : {}) });
      case "/api/saved-points": return json({ status: 200, points: SAVED_POINTS });
      // 자금계획 줄 기록(server/planlog.mjs 모양): 지금 자금계획에 없는 줄 하나 → 「없어짐」 한 줄. 오늘 새로 나타난 줄 하나와 예정일이 바뀐 줄 하나 → 업무일지 「자금계획 등록 2건」
      case "/api/planlog": return json({ status: 200, more: false, log: { version: 1, from: "2026-11-30T00:00:00.000Z", at: "2026-11-30T00:00:00.000Z", last: "",
        lines: { "999-2026110101": { t: "999", tn: "검사상사", f: "1", io: "지급", h: [["2026-11-30T00:00:00.000Z", "20261226", 1000000]] },
          "998-2026110102": { t: "998", tn: "검사등록상사", f: "1", io: "지급", h: [[INBOX.items[0].at, "20261228", 2000000]] },
          "997-2026110103": { t: "997", tn: "검사변경상사", f: "1", io: "입금", h: [["2026-11-30T00:00:00.000Z", "20261226", 3000000], [INBOX.items[0].at, "20261230", 3000000]] } } } });
      default: log.unknownApi.push(`${req.method()} ${p}`); return json({ error: "검사에 없는 API" }, 404);
    }
  });
}
