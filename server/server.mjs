import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { makeChecker } from "./auth.mjs";
import { makeHandler } from "./app.mjs";
import { makeLawProxy } from "./lawwatch.mjs";
import { makeCloudSave, makeCloudRead, makeCloudSig, metadataToken, SNAPSHOT_NAME } from "./cloudsave.mjs";
import { makeInboxRead, makeWorklogStore } from "./worklog.mjs";
import { makeAccountStore } from "./accounts.mjs";
import { makeInboxRun } from "./inbox-run.mjs";
import { makeTransferMade } from "./transfer-made.mjs";
import { makeDocStore } from "./docs.mjs";
import { makeSavedValues } from "./savedvalues.mjs";
import { makePlanLog } from "./planlog.mjs";
import { makeHistoryPrune } from "./historyprune.mjs";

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
// 모은 자료가 바뀐 저장(시각 이름)만 기록에 더한다. 저장 때 이미 읽은 백업을 넘겨 버킷에서 다시 받지 않는다.
// 기록 정리(historyprune.mjs, 사용자 카드 2026-12-17): 90일 지난 history/ 는 달마다 하나만. 하루 한 번, 자금계획 기록을 채운 뒤에.
const prune = bucket ? makeHistoryPrune({ bucket, token, ingested: () => planlog.last() }) : undefined;
const save = bucket ? makeCloudSave({ bucket, token, onSaved: async (name, b) => {
  if (!SNAPSHOT_NAME.test(name)) return;
  await planlog.after(name, b);
  prune.run().catch((e) => console.error("기록 정리", e));   // 저장 응답을 기다리게 하지 않는다
} }) : undefined;
// 올려 둔 최신 자료 읽기(확장이 없는 기기의 읽기 전용 보기).
const latest = bucket ? makeCloudRead({ bucket, token }) : undefined;
// 최신본의 지문만(사이트를 열 때 이 PC 자료와 견주기).
const latestSig = bucket ? makeCloudSig({ bucket, token }) : undefined;
// 업무일지도 같은 버킷 worklog/ 에(PC·휴대폰 공용).
const worklog = bucket ? makeWorklogStore({ bucket, token }) : undefined;
// 업무일지 메일·드라이브 초안 칸(읽기만).
const inbox = bucket ? makeInboxRead({ bucket, token }) : undefined;
// 「지금 읽기」: 메일·드라이브 예약 작업을 시작하는 열쇠와 작업 번호(배포가 넣음). 열쇠가 없으면 단추만 꺼진다.
const inboxRun = bucket ? makeInboxRun({ bucket, token, key: process.env.INBOX_RUN_KEY || "", routine: process.env.INBOX_ROUTINE || "" }) : undefined;
// 거래처 계좌도 같은 버킷 accounts/ 에(지급 화면 이체 파일용).
const accounts = bucket ? makeAccountStore({ bucket, token }) : undefined;
// 이체 파일을 만들기 직전에 먼저 적는 기록도 같은 버킷 transfer/ 에(두 PC 동시에 만들기 막기).
const transferMade = bucket ? makeTransferMade({ bucket, token }) : undefined;
// 회사 서류 원본도 같은 버킷 docs/ 에(자료 › 서류).
const docs = bucket ? makeDocStore({ bucket, token }) : undefined;
// 본인이 정한 값을 최신본·기록에서 꺼내기(브라우저 저장소를 지워도 되살림).
const saved = bucket ? makeSavedValues({ bucket, token }) : undefined;
createServer(makeHandler({ check, root, lawOc, law: makeLawProxy({ oc: lawOc, referer: SITE }), save, worklog, accounts, latest, latestSig, saved, planlog, inbox, inboxRun, docs, transferMade })).listen(port, () => console.log(`listening on ${port}`));
