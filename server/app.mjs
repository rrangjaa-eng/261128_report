import { readFile } from "node:fs/promises";
import { promisify } from "node:util";
import { gzip, gzipSync } from "node:zlib";
import { basename, extname, join, normalize, sep } from "node:path";
import { MAX_BYTES, unzip } from "./cloudsave.mjs";
import { WORKLOG_MAX } from "./worklog.mjs";
import { WORKLOG_FORMAT } from "./worklog-format.mjs";

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8", ".woff2": "font/woff2", ".zip": "application/zip" };

const SECURITY = { "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
  "x-frame-options": "DENY", "cache-control": "no-store",
  "content-security-policy": "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'" };

// 서류 파일은 새 탭에서 브라우저 PDF 보기로 연다. 그 보기가 막히지 않게 CSP 만 바꾸고(종류는 docs.mjs 가 PDF·PNG·JPG 로 한정), 다른 사이트가 끌어다 쓰지 못하게 한다.
const DOC_FILE = { "content-security-policy": "script-src 'none'; object-src 'self'; base-uri 'none'; frame-ancestors 'none'", "cross-origin-resource-policy": "same-origin" };

// 화면 파일 보내기(2026-12-04 느림 고침): 예전에는 모든 파일을 「저장 금지」·압축 없이 보내 열 때마다 JS 1.1MB 를 다시 받았다.
// - 이름에 지문이 붙은 /assets/ 파일(vite 가 내용이 바뀌면 이름을 바꿈)은 1년 보관(immutable). index.html 등은 그대로 저장 금지.
// - 글자 파일(html·js·css·svg·json)은 브라우저가 받으면 gzip 으로 보낸다. 압축본은 파일 이름으로 담아 둔다(배포 뒤 바뀌지 않음).
const IMMUTABLE = "public, max-age=31536000, immutable";
const TEXTY = new Set([".html", ".js", ".css", ".svg", ".json"]);
const gzCache = new Map();
const takesGzip = (req) => /\bgzip\b/.test(String(req.headers["accept-encoding"] ?? ""));
export const isHashedAsset = (path) => /^\/assets\/[^/]+-[A-Za-z0-9_-]{8,}\.[a-z0-9]+$/.test(path);

function send(res, status, body, type = "text/plain; charset=utf-8", extra = {}) {
  res.writeHead(status, { ...SECURITY, ...extra, "content-type": type });
  res.end(body);
}

// check: 요청 머리글 → {ok, email}. root: 만든 화면 폴더(dist).
// law: 조문 중계(lawwatch.mjs, 등록한 사이트 주소를 Referer 로). lawOc: 확장(이 PC)이 대신 받을 때 쓸 OC.
// save: 모은 자료를 본인 버킷에 두기(cloudsave.mjs). 없으면 /api/save 는 503.
// saved·latestSig: 본인이 정한 값 꺼내기(savedvalues.mjs)·최신본 지문. 없으면 404(올려 둔 것 없음). 503은 서버가 바쁠 때도 오므로 「없음」으로 쓰지 않는다.
export function makeHandler({ check, root, lawOc, law, save, worklog, accounts, latest, latestSig, saved, planlog, inbox, inboxRun, docs, transferMade }) {
  const base = normalize(root + sep);
  // 지금 올라가 있는 화면의 판 = index.html 이 부르는 첫 스크립트 이름(내용이 바뀌면 vite 가 이름을 바꾼다). 켜 둔 창이 자기 것과 견준다(web/src/newBuild.ts).
  let build;
  const buildName = () => (build ??= readFile(join(base, "index.html"), "utf8").then((s) => /<script[^>]*\ssrc="(\/assets\/[^"]+)"/.exec(s)?.[1] ?? "", () => ""));
  // 모든 요청을 한 곳에서 받아 예외를 답으로 바꾼다(코덱스 검토 서버 M10: 잘못된 주소·끊긴 업로드에 프로세스가 죽던 것).
  return async function guarded(req, res) {
    try { await handle(req, res); }
    catch (e) {
      if (res.headersSent) { res.destroy(); return; }
      if (e instanceof URIError || e instanceof TypeError && /URL/i.test(String(e.message))) return send(res, 400, "잘못된 주소입니다.");
      console.error("요청 처리 실패:", e instanceof Error ? e.message : e);
      send(res, 500, "처리하지 못했습니다.");
    }
  };
  async function handle(req, res) {
    const who = await check(req.headers);
    if (!who.ok) return send(res, 403, "허용되지 않은 접근입니다.");

    const url = new URL(req.url || "/", "http://x");
    if (url.pathname === "/api/save" && req.method === "POST") return saveRequest(req, res, save);
    if (url.pathname === "/api/worklog") return storeRequest(req, res, worklog, "일지", WORKLOG_FORMAT);
    if (url.pathname === "/api/accounts") return storeRequest(req, res, accounts, "계좌");
    if (url.pathname === "/api/transfer-made") return storeRequest(req, res, transferMade, "이체 파일 기록");
    if (url.pathname === "/api/docs" && req.method === "POST") return docRequest(req, res, docs, url.searchParams);
    if (url.pathname === "/api/worklog-inbox/run") return inboxRunRequest(req, res, inboxRun);
    if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "허용되지 않은 요청입니다.");
    // 올려 둔 최신 자료(읽기만): 확장이 없는 기기에서 보기용. 본인 확인(check)을 지난 요청만 여기까지 온다.
    if (url.pathname === "/api/latest") {
      if (!latest) return send(res, 503, JSON.stringify({ error: "저장 칸 없음" }), TYPES[".json"]);
      const r = await latest();
      if (r.status !== 200) return send(res, r.status, JSON.stringify({ error: r.error }), TYPES[".json"]);
      res.writeHead(200, { ...SECURITY, "content-type": TYPES[".json"], "content-encoding": "gzip" });
      return res.end(req.method === "HEAD" ? "" : r.gz);
    }
    // 최신본의 지문만(본문 없이): 사이트를 열 때 이 PC 자료와 견준다(web/src/cloudFresh.ts).
    if (url.pathname === "/api/latest-sig") {
      const r = latestSig ? await latestSig() : { status: 404, error: "저장 칸 없음" };
      return send(res, r.status, JSON.stringify(r), TYPES[".json"]);
    }
    if (url.pathname === "/api/saved-values" || url.pathname === "/api/saved-points") {
      if (!saved) return send(res, 404, JSON.stringify({ error: "저장 칸 없음" }), TYPES[".json"]);
      const r = url.pathname === "/api/saved-points" ? await saved.points() : await saved.get(url.searchParams.get("name") || "");
      return send(res, r.status || 200, JSON.stringify(r), TYPES[".json"]);
    }
    // 업무일지 메일·드라이브 초안(worklog.mjs makeInboxRead): 읽기만. run = 「지금 읽기」 상태(inbox-run.mjs).
    if (url.pathname === "/api/worklog-inbox") {
      if (!inbox) return send(res, 503, JSON.stringify({ error: "저장 칸 없음" }), TYPES[".json"]);
      const r = await inbox.get(), run = await inboxRun?.state(r.data?.readAt);
      return send(res, r.status, JSON.stringify({ ...r, ...(run ? { run } : {}) }), TYPES[".json"]);
    }
    // 회사 서류(docs.mjs): 목록과 파일 열기.
    if (url.pathname === "/api/docs" || url.pathname === "/api/docs/file") {
      if (!docs) return send(res, 503, JSON.stringify({ error: "저장 칸 없음" }), TYPES[".json"]);
      const r = url.pathname === "/api/docs" ? await docs.list() : await docs.file(url.searchParams.get("id") || "");
      if (!r.body) return send(res, r.status, JSON.stringify(r), TYPES[".json"]);
      return send(res, 200, req.method === "HEAD" ? "" : r.body, r.type, { ...DOC_FILE, "content-disposition": `inline; filename*=UTF-8''${encodeURIComponent(r.name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}` });
    }
    // 자금계획 줄 기록(planlog.mjs): 자금 현황 「자금계획 변동」이 읽는다.
    if (url.pathname === "/api/planlog") {
      if (!planlog) return send(res, 503, JSON.stringify({ error: "저장 칸 없음" }), TYPES[".json"]);
      const r = await planlog.get();
      return send(res, r.status, JSON.stringify(r), TYPES[".json"]);
    }
    if (url.pathname === "/api/me") return send(res, 200, JSON.stringify({ email: who.email, build: await buildName() }), TYPES[".json"]);
    if (url.pathname === "/api/law" || url.pathname === "/api/law-delegated") {
      const q = url.searchParams, num = (v) => (v === null || v === "" ? undefined : Number(v));
      const article = { law: q.get("law") || "", jo: num(q.get("jo")), sub: num(q.get("sub")) ?? 0 };
      const delegated = url.pathname === "/api/law-delegated";
      if (!(delegated ? law?.delegated : law)) return send(res, 503, JSON.stringify({ status: 503, error: "법령 중계 없음" }), TYPES[".json"]);
      const r = delegated ? await law.delegated(article) : await law(article);
      return send(res, r.status || 200, JSON.stringify(r), TYPES[".json"]);
    }
    if (url.pathname === "/api/law-oc") {
      if (!lawOc) return send(res, 503, JSON.stringify({ error: "LAW_OC 없음" }), TYPES[".json"]);
      return send(res, 200, JSON.stringify({ oc: lawOc }), TYPES[".json"]);
    }

    let path = decodeURIComponent(url.pathname);
    if (path.endsWith("/")) path += "index.html";
    const file = normalize(join(base, path));
    if (!file.startsWith(base)) return send(res, 404, "없음");
    try {
      const ext = extname(file);
      // .zip(확장 내려받기)은 화면에 열지 않고 내려받게 한다.
      const extra = ext === ".zip" ? { "content-disposition": `attachment; filename="${basename(file)}"` } : {};
      if (isHashedAsset(path)) extra["cache-control"] = IMMUTABLE;
      const gz = TEXTY.has(ext) && takesGzip(req);
      let body;
      if (TEXTY.has(ext)) extra.vary = "accept-encoding";
      if (gz) {
        body = gzCache.get(file);
        if (!body) { body = gzipSync(await readFile(file), { level: 9 }); if (isHashedAsset(path)) gzCache.set(file, body); }
        extra["content-encoding"] = "gzip";
      } else body = await readFile(file);
      send(res, 200, req.method === "HEAD" ? "" : body, TYPES[ext] || "application/octet-stream", extra);
    } catch {
      send(res, 404, "없음");
    }
  }
}

// 쓰는 요청의 막이와 본문 읽기 한 곳(/api/save·/api/worklog·/api/worklog-inbox/run·/api/accounts·/api/transfer-made·/api/docs). 막으면 답을 보내고 null.
// 다른 사이트가 본인 로그인으로 몰래 보내지 못하게: 직접 붙이는 머리글(남의 사이트는 사전 확인에서 막힘)과 같은 출처만.
async function readBody(req, res, max, ready, what = "") {
  const fail = (status, error) => { send(res, status, JSON.stringify({ error }), TYPES[".json"]); return null; };
  if (req.headers["x-report-save"] !== "1") return fail(403, "허용되지 않은 요청");
  const origin = req.headers.origin;
  if (origin && origin !== `https://${req.headers.host}` && origin !== `http://${req.headers.host}`) return fail(403, "다른 출처");
  if (!ready) return fail(503, `${what}저장 칸 없음`);
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > max) return fail(413, "너무 큽니다");
    chunks.push(c);
  }
  const body = Buffer.concat(chunks);
  if (req.headers["x-report-gzip"] !== "1") return body;
  // 화면이 압축해 보낸 큰 글(web/src/askServer.ts). 한도는 푼 크기로도 본다.
  try { return await unzip(body, max); }
  catch (e) { return e?.code === "ERR_BUFFER_TOO_LARGE" ? fail(413, "너무 큽니다") : fail(400, "압축을 풀 수 없음"); }
}

// 업무일지·거래처 계좌·만든 이체 파일 기록 읽기·쓰기(worklog.mjs makeJsonStore).
async function storeRequest(req, res, store, what, format = 0) {
  const json = TYPES[".json"];
  if (!store) return send(res, 503, JSON.stringify({ error: `${what} 저장 칸 없음` }), json);
  const answer = async (r) => {
    const s = JSON.stringify(r);
    return takesGzip(req) ? send(res, r.status, await promisify(gzip)(s), json, { "content-encoding": "gzip", vary: "accept-encoding" }) : send(res, r.status, s, json);
  };
  if (req.method === "GET") return answer(await store.get());
  if (req.method !== "PUT") return send(res, 405, JSON.stringify({ error: "허용되지 않은 요청" }), json);
  const body = await readBody(req, res, store.max ?? WORKLOG_MAX, store);
  if (!body) return;
  if (format && !(Number(req.headers["x-worklog-format"]) >= format)) return send(res, 426, JSON.stringify({ error: "이 창은 새 판이 나오기 전에 열어 둔 창입니다. 새로 고치면 적은 것까지 합쳐 저장합니다" }), json);
  const r = await store.put(body.toString("utf8"), req.headers["x-store-generation"] ?? req.headers["x-worklog-generation"]);
  return answer(r);
}

// 메일·드라이브 지금 읽기(inbox-run.mjs): 예약 작업을 시작하는 것만. 보낸 본문은 쓰지 않는다.
async function inboxRunRequest(req, res, inboxRun) {
  if (req.method !== "POST") return send(res, 405, JSON.stringify({ error: "허용되지 않은 요청" }), TYPES[".json"]);
  if (!(await readBody(req, res, 1000, inboxRun))) return;
  const r = await inboxRun.start();
  send(res, r.status, JSON.stringify(r), TYPES[".json"]);
}

// 모은 자료 백업(cloudsave.mjs)
async function saveRequest(req, res, save) {
  const body = await readBody(req, res, MAX_BYTES, save);
  if (!body) return;
  const r = await save(body);
  send(res, r.status, JSON.stringify(r), TYPES[".json"]);
}

// 회사 서류 올리기(docs.mjs): 본문은 파일 그대로, 종류·이름·날짜는 주소에.
async function docRequest(req, res, docs, q) {
  const body = await readBody(req, res, docs?.max, docs, "서류 ");
  if (!body) return;
  const r = await docs.add({ kind: q.get("kind"), name: q.get("name"), date: q.get("date"), body });
  send(res, r.status, JSON.stringify(r), TYPES[".json"]);
}
