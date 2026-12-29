// 모은 자료를 본인 GCP 버킷(비공개)에 둔다. Claude 가 읽기 전용 계정으로 직접 확인할 수 있게 하려는 것.
// 사이트가 보낸 백업(압축)을 받아 latest.json.gz 와 history/ 아래 기록으로 쓴다. 내용이 같으면 쓰지 않는다.
// 기록(사용자 승인 2026-12-02, 제안 4): 모은 자료가 바뀐 저장(수집·엑셀 올리기·되살리기)은 history/<시각>.json.gz 로 하나씩 남기고,
// 본인이 정한 값만 바뀐 저장(확인 표시·고친 값·설정)은 그날 파일 history/<날짜>-edits.json.gz 하나에 덮어쓴다(그날 마지막 것만 남음).
// 예전: 확인 표시 하나마다 전체 자료가 새 기록으로 쌓여 하루 129개(2026-12-01).
// 서버 계정의 토큰은 Cloud Run 메타데이터 서버에서 받는다(열쇠 파일 없음).
import { mergeLogs } from "./transfer-ledger.mjs";
import { mergeStamped } from "./value-sync.mjs";
import { keepSubmissions } from "./submissions.mjs";
import { SIG_LEN, mergeSources, newestAt, sigText } from "./source-merge.mjs";
import { createHash, randomUUID } from "node:crypto";
import { gunzip, gunzipSync, gzipSync } from "node:zlib";
import { promisify } from "node:util";
import { GCS_API, isObj } from "./worklog.mjs";
import { seoulIso, seoulStamp } from "./seoul.mjs";

export const LATEST = "latest.json.gz";
export const MAX_BYTES = 30 * 1024 * 1024;   // 압축 본문 한도
const KIND = "report-261128-backup";
const TOKEN_URL = "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token";
const API = GCS_API;
const gunzipAsync = promisify(gunzip);
/** 압축을 풀되 푼 크기가 max 를 넘으면 실패(code ERR_BUFFER_TOO_LARGE). */
export const unzip = (buf, max) => gunzipAsync(buf, { maxOutputLength: max });
/** 버킷에서 받은 몸(압축이면 풀어서, 200MB 까지) → JSON. 압축 풀기는 비동기(그동안 다른 요청이 기다리지 않게). */
export async function unzipJson(buf) {
  const plain = buf.length > 1 && buf[0] === 0x1f && buf[1] === 0x8b ? await unzip(buf, 200 * 1024 * 1024) : buf;
  return JSON.parse(plain.toString("utf8"));
}

/** 메타데이터 서버 토큰(만료 1분 전까지 다시 씀). */
export function metadataToken(fetchFn = globalThis.fetch) {
  let cached = null;
  return async function token() {
    if (cached && cached.until > Date.now()) return cached.value;
    const r = await fetchFn(TOKEN_URL, { headers: { "Metadata-Flavor": "Google" } });
    if (!r.ok) throw new Error(`토큰 받기 실패(${r.status})`);
    const j = await r.json();
    cached = { value: j.access_token, until: Date.now() + (Number(j.expires_in) - 60) * 1000 };
    return cached.value;
  };
}

/** 백업 본문(압축 풀린 JSON 글자) → 비교용 지문. 만든 시각은 빼고 자료만 본다. */
export function fingerprint(b) {
  // 대표 보고에서 고친 값이 있을 때만 지문에 넣는다(없으면 예전 지문과 같게).
  const d = { extension: b.extension, uploads: b.uploads };
  if (isObj(b.reportEdits) && Object.keys(b.reportEdits).length) d.reportEdits = b.reportEdits;
  // 점검에서 직접 정한 것도 같다(있을 때만).
  if (isObj(b.checkFixes) && Object.values(b.checkFixes).some((v) => isObj(v) && Object.keys(v).length)) d.checkFixes = b.checkFixes;
  // 본인이 정한 값(최소 보유현금·팀 목표·결산 답·금요일 출금 체크 등)도 같다(있을 때만). 빠지면 이 값만 바꿨을 때 「같은 자료」로 보아 저장하지 않는다.
  if (isObj(b.settings) && Object.keys(b.settings).length) d.settings = b.settings;
  // 칸마다 바뀐 시각(지움 표시 포함)과 이체 파일 기록도 같다(있을 때만). 지우기만 했을 때도 저장되게.
  if (isObj(b.savedAt) && Object.keys(b.savedAt).length) d.savedAt = b.savedAt;
  if (Array.isArray(b.transferLog) && b.transferLog.length) d.transferLog = b.transferLog;
  return createHash("sha256").update(JSON.stringify(d)).digest("hex");
}

/** 모은 자료(확장·엑셀)만 본 지문. 이것이 같으면 본인이 정한 값만 바뀐 저장이다. */
export function dataFingerprint(b) {
  return createHash("sha256").update(JSON.stringify({ extension: b.extension, uploads: b.uploads })).digest("hex");
}


/** 본인이 정한 값의 항목별 크기({"settings.minCash": 글자 수 …}). 줄어든 항목이 있는지 보는 데만 쓴다. 고친 값마다 한 칸이라 꼬리표에 적지 않는다. */
export function editSizes(b) {
  const out = {};
  for (const part of ["settings", "checkFixes", "reportEdits"]) {
    if (!isObj(b[part])) continue;
    for (const [k, v] of Object.entries(b[part])) out[`${part}.${k}`] = JSON.stringify(v ?? null).length;
  }
  if (Array.isArray(b.transferLog)) out.transferLog = JSON.stringify(b.transferLog).length;   // savedAt 은 값이 아니라 시각이라 크기를 보지 않는다
  return out;
}
/** 되돌리기 「기록 보기」 목록에 보일 담긴 항목 요약. 항목 이름은 정해진 수뿐이고, 계속 쌓이는 보고서 고친 값은 건수만 센다(2026-12-29: 고친 값마다 이름을 적다 꼬리표 한도에 가까워짐). */
export const summaryOf = (sizes) => {
  const names = (part) => Object.keys(sizes).filter((k) => k.startsWith(part) && sizes[k] !== 2).map((k) => k.slice(part.length));   // 빈 묶음({}·[]·"")은 두 글자라 뺀다
  return { fixes: names("checkFixes."), settings: names("settings."), edits: names("reportEdits.").length, transfers: sizes.transferLog > 2 };
};
/** 버킷이 파일 하나의 꼬리표(이름과 값)에 받아 주는 크기. 넘으면 저장 자체를 거절하므로, 없어도 되는 요약부터 뺀다. */
export const META_BYTES = 8192;
export const metaBytes = (meta) => Object.entries(meta).reduce((n, [k, v]) => n + Buffer.byteLength(k) + Buffer.byteLength(String(v)), 0);
/** 꼬리표를 한도 안으로: 목록에 보일 요약 → 자료별 지문 순으로 뺀다. 둘 다 없으면 읽는 쪽이 본문을 읽어 견준다. */
export function fitMeta(meta) {
  const out = { ...meta };
  for (const k of ["has", "srcSig"]) if (metaBytes(out) > META_BYTES) delete out[k];
  return out;
}
/** 앞 저장보다 없어지거나 줄어든 항목이 있나(사이트 자료를 지운 뒤의 빈 저장 등). 앞 크기를 모르면 줄었다고 본다. */
export function shrank(before, after) {
  if (!isObj(before)) return true;
  return Object.entries(before).some(([k, n]) => !(after[k] >= n));
}

/** 자료마다 가장 늦게 받은 시각({"extension/wehago_journal": "2026-…"}). 지문(srcSig) 없이 이 시각만 적힌 예전 최신본과 견줄 때 쓴다. */
export function sourceTimes(b) {
  const out = {};
  for (const side of ["extension", "uploads"]) {
    for (const [src, s] of Object.entries(isObj(b[side]) ? b[side] : {})) {
      const at = newestAt(s);
      out[`${side}/${src}`] = at;
    }
  }
  return out;
}

/** 최신본(cur)이 보낸 백업(b)보다 더 새로 받은 자료, 또는 최신본에만 있는 자료의 열쇠 목록(제안서 2차 5-2 2번, 2026-12-11). */
export function olderSources(curTimes, times) {
  if (!isObj(curTimes)) return [];
  return Object.entries(curTimes).filter(([k, at]) => !(k in times) || String(at) > String(times[k])).map(([k]) => k);
}

/** 자료마다 조각 이름·받은 시각의 짧은 지문. 최신본과 다르면 조각별로 견주어 합친다(조각 하나만 새로 받은 옛 탭 등). */
export function sourceSigs(b) {
  const out = {};
  for (const side of ["extension", "uploads"]) {
    for (const [src, s] of Object.entries(isObj(b[side]) ? b[side] : {})) {
      out[`${side}/${src}`] = createHash("sha256").update(sigText(s)).digest("hex").slice(0, SIG_LEN);
    }
  }
  return out;
}

/** 지문이 달라 조각별로 견줄 자료가 있나(최신본에만 있는 자료 포함). 지문 없는 예전 최신본은 받은 시각으로 본다. */
const syncSig = b => createHash("sha256").update(JSON.stringify([
  b.settings, b.reportEdits, b.checkFixes, b.transferLog, b.savedAt
])).digest("hex");
export function needMerge(cur, b) {
  if (!cur) return false;
  // 이전 형식은 동기화 지문이 없으므로 한 번 본문을 읽는다.
  if (!cur.syncSig || cur.syncSig !== syncSig(b)) return true;
  if (isObj(cur.srcSig)) { const sig = sourceSigs(b); return Object.entries(cur.srcSig).some(([k, v]) => sig[k] !== v); }
  return !isObj(cur.srcAt) || olderSources(cur.srcAt, sourceTimes(b)).length > 0;   // 지문도 시각도 없으면 본문을 읽어 견준다
}

/** 보낸 백업에 최신본을 합친다: 정한 값은 칸마다(value-sync.mjs), 받은 자료는 조각별로(source-merge.mjs). */
export function mergeLatest(sent, latest) {
  const out = mergeStamped(sent, latest), kept = [];
  if (JSON.stringify([out.savedAt,out.settings,out.reportEdits,out.checkFixes]) !==
      JSON.stringify([sent.savedAt,sent.settings,sent.reportEdits,sent.checkFixes])) kept.push("savedValues");
  const settings = keepSubmissions(keepSubmissions(out.settings, sent.settings), latest?.settings);
  if (settings !== out.settings) { out.settings = settings; kept.push("reportArchive"); }
  if (sent.transferLog || latest?.transferLog) {
    const {merged} = mergeLogs(sent.transferLog, latest?.transferLog);
    if (JSON.stringify(merged) !== JSON.stringify(sent.transferLog ?? [])) {
      out.transferLog = merged;
      kept.push("transferLog");
    }
  }
  const src = mergeSources(sent, latest);
  out.extension = src.extension; out.uploads = src.uploads;
  return { backup: out, kept: [...kept, ...src.kept] };
}

/** 압축 본문 → 확인된 백업. 아니면 {error}. */
export function readBody(gz) {
  if (!Buffer.isBuffer(gz) || gz.length < 2 || gz[0] !== 0x1f || gz[1] !== 0x8b) return { error: "압축(gzip) 본문이 아닙니다" };
  let b;
  try { b = JSON.parse(gunzipSync(gz, { maxOutputLength: 200 * 1024 * 1024 }).toString("utf8")); }
  catch { return { error: "본문을 풀 수 없습니다" }; }
  if (!isObj(b) || b.kind !== KIND || b.version !== 1 || typeof b.madeAt !== "string") return { error: "백업 모양이 아닙니다" };
  if (!isObj(b.extension) || !isObj(b.uploads)) return { error: "백업 모양이 아닙니다(자료)" };
  if (b.extensionSkipped) return { error: "확장 자료 없이 만든 백업은 올리지 않습니다" };
  return { backup: b };
}

/** history/ 기록 이름: 모은 자료가 바뀐 저장(시각, historyName)과 그날 정한 값(-edits, editsName). [1] = YYYY-MM. 읽는 곳(되살리기·정리·자금계획 기록)이 모두 이것을 쓴다. */
export const HISTORY_NAME = /^history\/(\d{4}-\d{2})-\d{2}(T\d{2}-\d{2}-\d{2}(?:_\d{3}(?:_[a-f0-9]{32})?)?|-edits)\.json\.gz$/;
/** 그 가운데 시각 이름(모은 자료가 바뀐 저장, 한 번 쓰면 바뀌지 않음). */
export const SNAPSHOT_NAME = /^history\/\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}(?:_\d{3}(?:_[a-f0-9]{32})?)?\.json\.gz$/;
/** 시각 → history 파일 이름(서울 시각, 2026-11-30T16-35-01). */
export function historyName(now, collision = false) {
  const stamp = seoulStamp(now), s = stamp.slice(0, 19).replace(/:/g, "-");
  const ms = stamp.slice(20, 23);
  const suffix = collision ? `_${ms}_${randomUUID().replaceAll("-", "")}` : ms === "000" ? "" : `_${ms}`;
  return `history/${s}${suffix}.json.gz`;
}

/** 본인이 정한 값만 바뀐 날의 기록 이름(서울 날짜, 하루 하나를 덮어씀). */
export function editsName(now) {
  return `history/${seoulIso(now)}-edits.json.gz`;
}

/** 최신본의 버전·메타(본문은 받지 않음). 없으면 null. */
async function latestMeta(fetchFn, b, auth) {
  const r = await fetchFn(`${API}/storage/v1/b/${b}/o/${encodeURIComponent(LATEST)}?fields=metadata,generation`, { headers: { authorization: auth } });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`지금 자료 확인 실패(${r.status})`);
  const { metadata: m = {}, generation } = await r.json();
  if (typeof generation !== "string" || !/^[1-9]\d*$/.test(generation)) throw new Error("최신 자료 버전을 확인할 수 없습니다");
  const read = (v) => { try { return v ? JSON.parse(v) : null; } catch { return null; } };
  return { generation, syncSig: m.syncSig, sha256: m.sha256 ?? null, dataSha256: m.dataSha256 ?? null, hold: m.hold ?? null, srcAt: read(m.srcAt), srcSig: read(m.srcSig) };
}

// onSaved(name, backup): 새로 저장한 뒤 부른다(이미 읽은 백업을 넘겨 다시 받거나 풀지 않게, 자금계획 기록용).
export function makeCloudSave({ bucket, token, fetchFn = globalThis.fetch, now = () => new Date(), onSaved }) {
  const b = encodeURIComponent(bucket);

  async function latestBody(auth, generation) {
    const r = await fetchFn(`${API}/storage/v1/b/${b}/o/${encodeURIComponent(LATEST)}?alt=media&ifGenerationMatch=${generation}`, { headers: { authorization: auth, "accept-encoding": "gzip" } });
    if (r.status === 412 || r.status === 404) return null;
    if (!r.ok) throw new Error(`지금 자료 읽기 실패(${r.status})`);
    return unzipJson(Buffer.from(await r.arrayBuffer()));
  }

  async function put(auth, name, gz, meta, generation) {
    const boundary = "b" + createHash("sha256").update(name + Date.now()).digest("hex").slice(0, 24);
    const head = JSON.stringify({ name, contentType: "application/json", contentEncoding: "gzip", metadata: meta });
    const body = Buffer.concat([
      Buffer.from(`--${boundary}\r\ncontent-type: application/json; charset=utf-8\r\n\r\n${head}\r\n--${boundary}\r\ncontent-type: application/json\r\n\r\n`),
      gz, Buffer.from(`\r\n--${boundary}--\r\n`)]);
    const match = SNAPSHOT_NAME.test(name) ? "0" : generation;
    const r = await fetchFn(`${API}/upload/storage/v1/b/${b}/o?uploadType=multipart${match !== undefined ? "&ifGenerationMatch=" + match : ""}`, {
      method: "POST", headers: { authorization: auth, "content-type": `multipart/related; boundary=${boundary}` }, body });
    if (match !== undefined && r.status === 412) return false;
    if (!r.ok) throw new Error(`저장 실패(${r.status})`);
    return true;
  }

  /** 압축 본문 → {status, saved, same?, name?, error?} */
  return async function save(gz) {
    if (gz.length > MAX_BYTES) return { status: 413, saved: false, error: "너무 큽니다" };
    const read = readBody(gz);
    if (read.error) return { status: 400, saved: false, error: read.error };
    const sent = read.backup;
    try {
      const auth = `Bearer ${await token()}`;
      // 여러 서버 인스턴스가 동시에 읽을 수 있다. 충돌하면 원래 요청부터 새 최신본과 다시 합친다.
      for (let i = 0; i < 4; i++) {
        const result = await saveVersion(auth, sent, gz);
        if (result) return result;
      }
      return {status:409, saved:false, error:"다른 기기가 계속 저장하고 있습니다. 다시 시도해 주세요"};
    } catch (e) {
      return { status: 502, saved: false, error: String(e?.message || e) };
    }
  };

  async function saveVersion(auth, sent, gz) {
    const cur = await latestMeta(fetchFn, b, auth);
    let sha256 = fingerprint(sent);
    if (cur?.sha256 === sha256) return {status:200, saved:false, same:true};
    let backup = sent, kept = [], before = null;
    if (needMerge(cur, sent)) {
      const latest = await latestBody(auth, cur.generation);
      if (!latest) return null;
      before = editSizes(latest);
      const combined = mergeLatest(sent, latest);
      kept = combined.kept;
      if (kept.length) {
        backup = combined.backup;
        sha256 = fingerprint(backup);
        if (cur.sha256 === sha256) return {status:200, saved:false, same:true, kept};
        gz = gzipSync(Buffer.from(JSON.stringify(backup)));
        if (gz.length > MAX_BYTES) return {status:413, saved:false, error:"합친 백업 용량을 초과했습니다"};
      }
    }
    const dataSha256 = dataFingerprint(backup);
    // 모은 자료가 그대로면 그날 「정한 값」 기록 하나에 덮어쓴다. 자료 지문이 없는 예전 최신본 뒤에는 한 번 새 기록을 남긴다.
    // 단, 정한 값 중 없어지거나 줄어든 항목이 있으면(사이트 자료를 지운 뒤의 저장 등) 덮어쓰지 않고 새 기록으로 남겨, 앞 기록이 그대로 남게 한다.
    // 앞 크기는 위에서 읽은 최신본 본문으로 잰다. 정한 값이 바뀐 저장은 늘 본문을 읽고 합친다(needMerge).
    const sameData = !!cur?.dataSha256 && cur.dataSha256 === dataSha256;
    // 줄어든 저장이 있던 날은 그날 끝까지 덮어쓰지 않는다(줄기 전 기록이 뒤 저장에 덮이지 않게).
    const timestamp = now(), day = editsName(timestamp);
    const hold = sameData && (cur.hold === day || shrank(before, editSizes(backup)));
    let name = sameData && !hold ? day : historyName(timestamp);
    const meta = fitMeta({ syncSig: syncSig(backup), sha256, dataSha256, madeAt: backup.madeAt, srcSig: JSON.stringify(sourceSigs(backup)), has: JSON.stringify(summaryOf(editSizes(backup))), ...(hold ? { hold: day } : {}) });
    // 같은 밀리초라도 이미 있는 시각 기록은 덮지 않는다. 기록이 성공해야 최신본을 바꾼다.
    if (!await put(auth, name, gz, meta)) {
      name = historyName(timestamp, true);
      if (!await put(auth, name, gz, meta)) throw new Error("기록 이름이 겹쳐 저장하지 못했습니다");
    }
    if (!await put(auth, LATEST, gz, meta, cur?.generation ?? "0")) return null;
    if (onSaved) await onSaved(name, backup);
    return { status: 200, saved: true, name, ...(kept.length ? { kept } : {}) };
  }
}

/** 최신본의 해시와 자료별 지문만 읽기: 사이트를 열 때 이 PC 자료와 먼저 견준다(web/src/cloudFresh.ts, 2026-12-28). → {status, sha256?, srcSig?, error?} */
export function makeCloudSig({ bucket, token, fetchFn = globalThis.fetch }) {
  return async function sig() {
    try {
      const m = await latestMeta(fetchFn, encodeURIComponent(bucket), `Bearer ${await token()}`);
      return m ? { status: 200, sha256: m.sha256, srcSig: m.srcSig } : { status: 404, error: "올려 둔 자료가 없습니다" };
    } catch (e) {
      return { status: 502, error: String(e?.message || e) };
    }
  };
}

/** 최신 자료 읽기(제안 2: 확장이 없는 기기에서 읽기 전용으로 보기). 버킷의 latest.json.gz 를 그대로 돌려준다.
 *  → {status, gz?, madeAt?, error?}. gz 는 gzip 압축된 백업 JSON. */
export function makeCloudRead({ bucket, token, fetchFn = globalThis.fetch }) {
  const b = encodeURIComponent(bucket);
  return async function read() {
    try {
      const r = await fetchFn(`${API}/storage/v1/b/${b}/o/${encodeURIComponent(LATEST)}?alt=media`, { headers: { authorization: `Bearer ${await token()}`, "accept-encoding": "gzip" } });
      if (r.status === 404) return { status: 404, error: "올려 둔 자료가 없습니다" };
      if (!r.ok) return { status: 502, error: `자료 읽기 실패(${r.status})` };
      let buf = Buffer.from(await r.arrayBuffer());
      // fetch 가 압축을 풀어 준 경우(보통)에는 다시 압축해 보낸다.
      if (!(buf.length > 2 && buf[0] === 0x1f && buf[1] === 0x8b)) buf = gzipSync(buf);
      return { status: 200, gz: buf };
    } catch (e) {
      return { status: 502, error: String(e?.message || e) };
    }
  };
}
