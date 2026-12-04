import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { makeChecker } from "./auth.mjs";
import { makeHandler } from "./app.mjs";
import { makeLawProxy } from "./lawwatch.mjs";
import { makeCloudSave, makeCloudRead, metadataToken } from "./cloudsave.mjs";
import { makeWorklogStore } from "./worklog.mjs";
import { makeAccountStore } from "./accounts.mjs";
import { makeSavedValues } from "./savedvalues.mjs";
import { makePlanLog } from "./planlog.mjs";

const check = makeChecker({ allowedEmail: process.env.ALLOWED_EMAIL, audience: process.env.IAP_AUDIENCE });
const root = fileURLToPath(new URL("../dist", import.meta.url));
const port = Number(process.env.PORT || 8080);
// 법령정보센터 OC 에 등록할 사이트 주소. 서버는 이 주소를 Referer 로 실어 조문을 받는다.
const SITE = process.env.LAW_REFERER || "https://report-261128-627830629386.us-central1.run.app/";
const lawOc = process.env.LAW_OC || "";
// 모은 자료를 둘 본인 버킷(배포가 DATA_BUCKET 으로 넣음). 없으면 저장만 꺼진다.
const bucket = process.env.DATA_BUCKET || "";
const token = metadataToken();
// 자금계획 줄 기록(planlog/, 지우지 않음): 모은 자료가 바뀐 저장 뒤마다 이어 채운다.
const planlog = bucket ? makePlanLog({ bucket, token }) : undefined;
const save0 = bucket ? makeCloudSave({ bucket, token }) : undefined;
const save = save0 ? async (gz) => { const r = await save0(gz); if (r.saved && /T\d{2}-/.test(r.name ?? "")) await planlog.after(); return r; } : undefined;
// 올려 둔 최신 자료 읽기(확장이 없는 기기의 읽기 전용 보기).
const latest = bucket ? makeCloudRead({ bucket, token }) : undefined;
// 업무일지도 같은 버킷 worklog/ 에(PC·휴대폰 공용).
const worklog = bucket ? makeWorklogStore({ bucket, token }) : undefined;
// 거래처 계좌도 같은 버킷 accounts/ 에(지급 화면 이체 파일용).
const accounts = bucket ? makeAccountStore({ bucket, token }) : undefined;
// 본인이 정한 값을 최신본·기록에서 꺼내기(브라우저 저장소를 지워도 되살림).
const saved = bucket ? makeSavedValues({ bucket, token }) : undefined;
createServer(makeHandler({ check, root, lawOc, law: makeLawProxy({ oc: lawOc, referer: SITE }), save, worklog, accounts, latest, saved, planlog })).listen(port, () => console.log(`listening on ${port}`));
