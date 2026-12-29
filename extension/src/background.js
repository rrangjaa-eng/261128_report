// 모은 자료를 이 PC 브라우저(chrome.storage.local)에만 둔다. 밖으로 보내는 곳은 없다.
// 허용한 사이트 한 곳(manifest externally_connectable)이 물으면 모은 자료를 넘긴다.
import { SOURCES, replacedSource } from "./lib.js";
import { makeCollector } from "./collect.js";
import { checkRestore } from "./restore-lib.js";
import { COLLECT_LOG, NOTICE_ICON, runNotice } from "./runlog.js";
import { AUTO, autoNotice, autoSteps, inHours, nextSlot } from "./autorun.js";
import { otherCompany, COMPANY_KEY } from "./auto-lib.js";
import { mergeSources } from "../../server/source-merge.mjs";
import { isObj } from "../../server/worklog.mjs";
import { lawForOc } from "../../server/lawwatch.mjs";

const STORE = "captures";
// 자료가 바뀔 때마다 고치는 번호(0.11.14, 제안서 2차 5-2 1번). 사이트가 몇 초마다 이것만 물어, 바뀌었으면 자료를 다시 받아 다시 계산한다.
const REV = "capturesRev";

async function load() {
  return (await chrome.storage.local.get(STORE))[STORE] || {};
}

// 저장은 한 번에 하나씩(두 응답이 겹쳐도 앞의 것이 지워지지 않게).
let queue = Promise.resolve();
let clearGeneration = 0;
function save(source, key, rows) {
  const job = queue.then(() => saveNow(source, key, rows));
  queue = job.catch(() => {});   // 한 번 실패해도 다음 저장은 계속된다
  return job;                     // 실패는 부른 쪽이 알도록 그대로(0.11.15: 예전엔 실패해도 「성공」으로 답함)
}

// 저장 실패 알림(0.11.15, 점검 7단계): 확장 단추에 「!」, 마우스를 올리면 까닭. 다음 저장이 되면 지운다.
function saveFailed(e) {
  const why = String(e?.message || e);
  chrome.action?.setBadgeText({ text: "!" })?.catch?.(() => {});
  chrome.action?.setTitle({ title: `자료를 이 PC에 저장하지 못했습니다(${why}). 크롬 저장 공간을 확인해 주세요.` })?.catch?.(() => {});
  return why;
}
function saveOk() {
  chrome.action?.setBadgeText({ text: "" })?.catch?.(() => {});
  chrome.action?.setTitle({ title: "대표 보고 자료 모으기" })?.catch?.(() => {});
}

async function saveNow(source, key, rows) {
  if (!SOURCES[source] || !Array.isArray(rows)) return;
  const all = await load();
  const s = all[source] || { label: SOURCES[source].label, parts: {} };
  s.parts[key] = { at: new Date().toISOString(), rows };
  // 통째로 다시 받는 경우처럼 같은 자리를 다시 받아 되찾은 조각도 삭제 목록에서 뺀다.
  if (s.removed && Object.hasOwn(s.removed, key)) {
    delete s.removed[key];
    if (!Object.keys(s.removed).length) delete s.removed;
  }
  all[source] = s;
  await chrome.storage.local.set({ [STORE]: all, [REV]: Date.now() });
}

/** 한 자료의 조각을 통째로 바꾼다(자료 수집이 끝까지 받았을 때만). */
function replaceSources(bySource) {
  const job = queue.then(async () => {
    const all = await load();
    const at = new Date().toISOString();
    for (const [source, parts] of Object.entries(bySource)) {
      if (!SOURCES[source]) continue;
      // 조각 모양·at·뺀 조각 기록(removed)은 lib.js replacedSource 한 곳에서(코덱스 검토 서버 H03, 땜빵 조사 묶음 1).
      all[source] = replacedSource(all[source], parts, at, SOURCES[source].label);
    }
    await chrome.storage.local.set({ [STORE]: all, [REV]: Date.now() });
  });
  queue = job.catch(() => {});   // 한 번 실패해도 다음 저장은 계속된다
  return job;                     // 실패는 부른 단계가 알도록 그대로 돌려준다
}

const collector = makeCollector({ replaceSources: (bySource) => {
  if (collector.status().stopping) throw new Error("수집 중단");
  return replaceSources(bySource);
}, onDone: (steps, byAuto) => {
  // 끝남·실패를 컴퓨터 알림으로(0.11.47). 알림이 꺼져 있으면 아무 일도 없다: 같은 내용이 자료 화면과 확장 창에 남는다.
  // 손으로 받은 것은 늘 알리고, 받은 결과를 자동 수집의 「이미 알린 것」에도 적는다(손으로 받아 풀린 뒤 다시 안 되면 새로 알리게).
  if (!byAuto) tellPc(runNotice(steps));
  readAuto().then(async (a) => { const { told, notice } = autoNotice(steps, a.told || ""); if (byAuto) tellPc(notice); await setAuto({ told }); }).catch((e) => console.warn("자동 수집 알림", e));
} });
function tellPc(n) { if (n) chrome.notifications?.create("collect", { type: "basic", iconUrl: NOTICE_ICON, ...n }); }

// 매시간 자동 수집(0.11.48, autorun.js). 크롬이 켜져 있는 동안만 울린다.
const readAuto = async () => (await chrome.storage.local.get(AUTO))[AUTO] || {};
let autoWrites = Promise.resolve();   // 끄기와 받은 때 적기가 겹쳐도 앞의 것이 지워지지 않게 한 줄로
function setAuto(x) {
  const job = autoWrites.then(async () => chrome.storage.local.set({ [AUTO]: { ...(await readAuto()), ...x } }));
  autoWrites = job.catch(() => {});
  return job;
}
const setAlarm = () => chrome.alarms.create(AUTO, { when: nextSlot(Date.now()) });
/** 확장이 켜질 때마다: 켜져 있는데 맞춰 둔 시각이 없으면(처음 설치·크롬이 지움) 맞춘다. */
async function armAuto() {
  if ((await readAuto()).off) await chrome.alarms.clear(AUTO);
  else if (!(await chrome.alarms.get(AUTO))) await setAlarm();
}
/** 처음 한 번은 본인이 「자료 수집」을 눌러 회사를 기억해야 시작한다(엉뚱한 회사가 열려 있을 때 스스로 기억하지 않게). */
const autoReady = async () => !!(await chrome.storage.local.get(COMPANY_KEY))[COMPANY_KEY];
async function autoInfo() {
  const a = await readAuto(), t = a.off ? undefined : (await chrome.alarms.get(AUTO))?.scheduledTime;
  return { on: !a.off, next: t ? new Date(t).toISOString() : "", last: a.last || "", ready: await autoReady() };
}
async function onAuto() {
  if ((await readAuto()).off) return;
  await setAlarm();
  const now = Date.now();
  if (!inHours(now) || !(await autoReady())) return;
  const generation = clearGeneration;
  await readCno();
  const steps = autoSteps(await load(), now);
  if (cnoError || generation !== clearGeneration) return;
  if (collector.start(steps, false, true)) await setAuto({ last: new Date(now).toISOString() });   // 이미 모으는 중이면 건너뛴다
}
chrome.alarms?.onAlarm.addListener((x) => (x.name === AUTO ? onAuto().catch((e) => console.warn("자동 수집", e)) : undefined));
const arm = () => armAuto().catch((e) => console.warn("자동 수집 시각", e));
if (chrome.alarms) { arm(); chrome.runtime.onStartup?.addListener(arm); }   // 크롬을 켤 때도(확장이 저절로 깨지 않아 시각을 못 맞추는 일이 없게)
/** 사이트가 묻는 수집 상태에 자동 수집 상태를 함께. */
const fullReport = async () => ({ ...(await collector.report()), ...(chrome.alarms ? { auto: await autoInfo() } : {}) });

// 기억한 위하고 회사 번호는 메모리에 두고(시작 때 읽고, 바뀌면 고침) 받은 응답을 예전처럼 바로 넘긴다.
// 저장소를 읽고 넘기면 늦어져, 「자료 수집」가 달마다 기다리는 응답(자금계획 등)을 놓칠 수 있다.
// 못 읽으면 「기억한 회사 없음」으로 보지 않는다(그러면 다른 회사 확인이 꺼진다): cnoError 를 두고 응답을 받지 않으며, 다음 응답 때 다시 읽는다(사후 검토 2026-12-17).
let savedCno = "", cnoError = "";
const readCno = () => chrome.storage.local.get(COMPANY_KEY).then((v) => { savedCno = v[COMPANY_KEY] || ""; cnoError = ""; }, (e) => { cnoError = String(e?.message || e); });
const cnoNote = () => `기억한 위하고 회사 번호를 읽지 못해 받지 않았습니다(${cnoError})`;
let cnoReady = readCno().then(() => { cnoReady = null; });
chrome.storage.onChanged.addListener((ch, area) => {
  if (area === "local" && ch[COMPANY_KEY]) savedCno = ch[COMPANY_KEY].newValue || "";
});

function onCaptured(m, sender, reply) {
  collector.heard(sender.tab.id, m.seq, m.page);   // 버리는 응답도 번호는 센다(모으기가 「다 왔나」를 번호로 본다, 묶음 6)
  if (cnoError) { reply({ ok: false, error: cnoNote() }); return false; }
  if (otherCompany(savedCno, m)) { reply({ ok: false, skipped: "다른 회사" }); return false; }
  if (collector.intercept(sender.tab.id, m)) { reply({ ok: true }); return false; }
  // 본인이 직접 연 화면은 지급 요청서 보기만 저장한다(요청마다 따로 두어 섞이지 않음). 그 밖은 「자료 수집」가 끝까지 받은 것만 둔다:
  // 거래처를 골라 보거나 기간을 좁힌 조회, 쪽만 넘겨 본 목록이 모아 둔 자료에 섞이거나 같은 자리를 덮었다(0.9.7·0.11.2·0.11.35 에 자료마다 막던 것을 0.11.47 에 한 규칙으로).
  if (m.source !== "intranet_payment_details") { reply({ ok: true, skipped: "직접 본 화면" }); return false; }
  if (m.rows?.length) { save(m.source, m.key, m.rows).then(() => { saveOk(); reply({ ok: true }); }, (e) => reply({ ok: false, error: saveFailed(e) })); return true; }
  reply({ ok: true });
  return false;
}

/** 사이트가 클라우드 최신본과 견주어 준 자료를 조각별로 합친다(0.11.39, server/source-merge.mjs 한 규칙). 그 사이 이 PC가 새로 받은 조각은 덮지 않는다.
 *  사이트가 이미 그 자료로 보이고 있으므로 바뀜 번호(REV)는 고치지 않는다. 이 확장이 아직 모르는 자료 이름은 뺀다. */
function fillFromCloud(captures) {
  const known = isObj(captures) ? Object.fromEntries(Object.entries(captures).filter(([k]) => Object.hasOwn(SOURCES, k))) : captures;
  const c = checkRestore(known);
  if (!c.ok) return Promise.reject(new Error(c.error));
  const job = queue.then(async () => {
    const { extension } = mergeSources({ extension: await load(), uploads: {} }, { extension: c.captures, uploads: {} });
    await chrome.storage.local.set({ [STORE]: extension });
  });
  queue = job.catch(() => {});
  return job;
}

chrome.runtime.onMessage.addListener((m, sender, reply) => {
  // 위하고 회사 확인(0.11.3): 기억한 회사가 아닌 위하고 화면에서 온 응답은 「자료 수집」든 직접 연 화면이든 버린다.
  if (m?.type === "captured" && sender.tab) {
    const generation = clearGeneration;
    const capture = () => generation === clearGeneration ? onCaptured(m, sender, reply) : reply({ ok: false, skipped: "자료 지움" });
    if (cnoReady) { cnoReady.then(capture); return true; }   // 깨어난 직후 첫 응답만 읽기를 기다린다
    if (cnoError) { readCno().then(capture); return true; }   // 전에 못 읽었으면 다시 읽고 본다
    return onCaptured(m, sender, reply);
  }
  if (m?.type === "company") { chrome.storage.local.get(COMPANY_KEY).then((v) => reply({ cno: v[COMPANY_KEY] || "" }), (e) => reply({ error: String(e?.message || e) })); return true; }
  if (m?.type === "forgetCompany") { chrome.storage.local.remove(COMPANY_KEY).then(() => reply({ ok: true })); return true; }
  if (m?.type === "cardStep" && sender.tab) { collector.cardStep(sender.tab.id, m.t); return false; }
  if (m?.type === "isCollectTab") { reply({ yes: !!(sender.tab && collector.isCollectTab(sender.tab.id)) }); return false; }
  if (m?.type === "summary") { load().then((all) => reply(Object.fromEntries(Object.entries(all).map(([k, s]) => [k, { label: s.label, parts: Object.keys(s.parts).length, at: s.at || Object.values(s.parts).map((p) => p.at || "").sort().at(-1) || "", rows: Object.values(s.parts).reduce((n, p) => n + p.rows.length, 0) }])))); return true; }
  if (m?.type === "lastRun") { collector.report().then(reply, (e) => reply({ steps: [], last: {}, error: String(e?.message || e) })); return true; }
  if (m?.type === "clear") {
    clearGeneration++;
    collector.stop();
    // 저장 중이던 작업이 끝난 뒤 자료와 변경 번호를 한 번에 바꾼다.
    const job = queue.then(() => chrome.storage.local.set({ [STORE]: {}, [REV]: Date.now(), [COLLECT_LOG]: { run: null, last: {} } }));
    collector.forget();
    queue = job.catch(() => {});
    job.then(() => reply({ ok: true }), e => reply({ ok: false, error: saveFailed(e) }));
    return true;
  }
  return false;
});

chrome.runtime.onMessageExternal.addListener((m, sender, reply) => {
  if (m?.type === "ping") { reply({ ok: true, version: chrome.runtime.getManifest().version }); return false; }
  if (m?.type === "rev") { chrome.storage.local.get(REV).then((v) => reply({ ok: true, rev: v[REV] || 0 }), () => reply({ ok: false })); return true; }   // 0.11.14
  if (m?.type === "getAll") { load().then((all) => reply({ ok: true, captures: all })); return true; }
  // 기억한 회사 번호를 못 읽으면 응답을 받지 않으므로 모으기도 시작하지 않고 까닭을 답한다(단계마다 시간 초과로 끝나지 않게, 사후 검토 2026-12-17).
  if (m?.type === "collect") {
    const generation = clearGeneration;
    readCno().then(() => reply(generation !== clearGeneration ? { ok: false, error: "자료 지움" } : cnoError ? { ok: false, error: cnoNote() } : { ok: true, started: collector.start(m.only, m.asked) }));
    return true;
  }
  // 근거 조문: 이 PC(법령정보센터에 등록한 IP)에서 받는다. 보내는 것은 법령 이름·조문 번호·OC 뿐.
  if (m?.type === "law") { lawForOc(m.oc)({ law: m.law, jo: m.jo, sub: m.sub ?? 0 }).then(reply, () => reply({ status: 502, error: "조문 받기 실패" })); return true; }
  if (m?.type === "law-delegated") { lawForOc(m.oc).delegated({ law: m.law, jo: m.jo, sub: m.sub ?? 0 }).then(reply, () => reply({ status: 502, error: "시행령 조문 받기 실패" })); return true; }
  if (m?.type === "stop") { reply({ ok: true, stopping: collector.stop() }); return false; }   // 수집 중단(0.11.5)
  if (m?.type === "status") { fullReport().then((r) => reply({ ok: true, ...r }), (e) => reply({ ok: false, error: String(e?.message || e) })); return true; }
  if (m?.type === "auto") { setAuto({ off: !m.on, told: "" }).then(armAuto).then(autoInfo).then((auto) => reply({ ok: true, auto }), (e) => reply({ ok: false, error: String(e?.message || e) })); return true; }   // 자동 수집 끄고 켜기(0.11.48)
  if (m?.type === "merge") { fillFromCloud(m.captures).then(() => reply({ ok: true }), (e) => reply({ ok: false, error: String(e?.message || e) })); return true; }   // 클라우드 최신본의 늦은 조각 채우기(0.11.39)
  if (m?.type === "restore") { const c = checkRestore(m.captures); if (!c.ok) { reply(c); return false; } const job = queue.then(() => chrome.storage.local.set({ [STORE]: c.captures, [REV]: Date.now() })); queue = job.catch(() => {}); job.then(() => reply({ ok: true }), (e) => reply({ ok: false, error: String(e?.message || e) })); return true; }   // 백업에서 되살리기: 저장 줄에 서서 통째로 바꾼다
  return false;
});
