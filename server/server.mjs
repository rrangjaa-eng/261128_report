import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { makeChecker } from "./auth.mjs";
import { makeHandler } from "./app.mjs";
import { makeLawProxy } from "./lawwatch.mjs";

const check = makeChecker({ allowedEmail: process.env.ALLOWED_EMAIL, audience: process.env.IAP_AUDIENCE });
const root = fileURLToPath(new URL("../dist", import.meta.url));
const port = Number(process.env.PORT || 8080);
// 법령정보센터 OC 에 등록할 사이트 주소. 서버는 이 주소를 Referer 로 실어 조문을 받는다.
const SITE = process.env.LAW_REFERER || "https://report-261128-627830629386.us-central1.run.app/";
const lawOc = process.env.LAW_OC || "";
createServer(makeHandler({ check, root, lawOc, law: makeLawProxy({ oc: lawOc, referer: SITE }) })).listen(port, () => console.log(`listening on ${port}`));
