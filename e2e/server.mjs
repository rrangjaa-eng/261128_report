// 검사용 작은 서버: 실제 서버의 화면 제공부(server/app.mjs makeHandler)를 그대로 쓰되 본인 확인(IAP)만 통과시킨다.
// 보안 머리글(CSP 등)도 실제와 같다. /api/* 는 검사 스크립트(run.mjs)가 브라우저 쪽에서 가짜 응답으로 가로챈다.
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { makeHandler } from "../server/app.mjs";

export async function startServer(root = fileURLToPath(new URL("../dist", import.meta.url))) {
  const handle = makeHandler({ check: async () => ({ ok: true, email: "tester@example.com" }), root });
  const server = createServer((req, res) => { handle(req, res).catch(() => { res.statusCode = 500; res.end("검사 서버 오류"); }); });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const { port } = server.address();
  return { url: `http://127.0.0.1:${port}`, close: () => new Promise((ok) => server.close(ok)) };
}
