import { readFile } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8", ".woff2": "font/woff2" };

const SECURITY = { "x-content-type-options": "nosniff", "referrer-policy": "no-referrer",
  "x-frame-options": "DENY", "cache-control": "no-store",
  "content-security-policy": "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'" };

function send(res, status, body, type = "text/plain; charset=utf-8") {
  res.writeHead(status, { ...SECURITY, "content-type": type });
  res.end(body);
}

// check: 요청 머리글 → {ok, email}. root: 만든 화면 폴더(dist).
// law: 조문 중계(lawwatch.mjs, 등록한 사이트 주소를 Referer 로). lawOc: 확장(이 PC)이 대신 받을 때 쓸 OC.
export function makeHandler({ check, root, lawOc, law }) {
  const base = normalize(root + sep);
  return async function handle(req, res) {
    const who = await check(req.headers);
    if (!who.ok) return send(res, 403, "허용되지 않은 접근입니다.");

    const url = new URL(req.url || "/", "http://x");
    if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "허용되지 않은 요청입니다.");
    if (url.pathname === "/api/me") return send(res, 200, JSON.stringify({ email: who.email }), TYPES[".json"]);
    if (url.pathname === "/api/law") {
      const q = url.searchParams, num = (v) => (v === null || v === "" ? undefined : Number(v));
      const r = law ? await law({ law: q.get("law") || "", jo: num(q.get("jo")), sub: num(q.get("sub")) ?? 0 })
        : { status: 503, error: "법령 중계 없음" };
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
      const body = await readFile(file);
      send(res, 200, req.method === "HEAD" ? "" : body, TYPES[extname(file)] || "application/octet-stream");
    } catch {
      send(res, 404, "없음");
    }
  };
}
