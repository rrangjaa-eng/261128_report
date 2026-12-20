// 모은 자료를 본인 GCP 버킷(비공개)에 둔다. Claude 가 읽기 전용 계정으로 직접 확인할 수 있게 하려는 것.
// 사이트가 보낸 백업(압축)을 받아 latest.json.gz 와 history/ 아래 기록으로 쓴다. 내용이 같으면 쓰지 않는다.
// 기록(사용자 승인 2026-12-02, 제안 4): 모은 자료가 바뀐 저장(수집·엑셀 올리기·되살리기)은 history/<시각>.json.gz 로 하나씩 남기고,
// 본인이 정한 값만 바뀐 저장(확인 표시·고친 값·설정)은 그날 파일 history/<날짜>-edits.json.gz 하나에 덮어쓴다(그날 마지막 것만 남음).
// 예전: 확인 표시 하나마다 전체 자료가 새 기록으로 쌓여 하루 129개(2026-12-01).
// 서버 계정의 토큰은 Cloud Run 메타데이터 서버에서 받는다(열쇠 파일 없음).
import { mergeLogs } from "./transfer-ledger.mjs";
import { mergeStamped } from "./value-sync.mjs";
import { keepSubmissions } from "./submissions.mjs";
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
/** 버킷에서 받은 몸(압축이면 풀어서, 200MB 까지) → JSON. 압축 풀기는 비동기(그동안 다른 요청이 기다리지 않게). */
export async function unzipJson(buf) {
  const plain = buf.length > 1 && buf[0] === 0x1f && buf[1] === 0x8b ? await gunzipAsync(buf, { maxOutputLength: 200 * 1024 * 1024 }) : buf;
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


/** 본인이 정한 값의 항목별 크기({"settings.minCash": 글자 수 …}). 줄어든 항목이 있는지 보는 데만 쓴다(값은 담지 않음). */
export function editSizes(b) {
  const out = {};
  for (const part of ["settings", "checkFixes", "reportEdits"]) {
    if (!isObj(b[part])) continue;
    for (const [k, v] of Object.entries(b[part])) out[`${part}.${k}`] = JSON.stringify(v ?? null).length;
  }
  if (Array.isArray(b.transferLog)) out.transferLog = JSON.stringify(b.transferLog).length;   // savedAt 은 값이 아니라 시각이라 크기를 보지 않는다
  return out;
}
/** 앞 저장보다 없어지거나 줄어든 항목이 있나(사이트 자료를 지운 뒤의 빈 저장 등). 앞 크기를 모르면 줄었다고 본다. */
export function shrank(before, after) {
  if (!isObj(before)) return true;
  return Object.entries(before).some(([k, n]) => !(after[k] >= n));
}

/** 자료의 가장 늦은 시각: 조각들의 받은 시각과, 확장이 자료를 통째로 바꾼 시각(at, 조각이 0개여도 남음 — 코덱스 검토 서버 H03) 가운데 늦은 것. */
const newestAt = (s) => [String(s?.at ?? ""), ...Object.values(isObj(s?.parts) ? s.parts : {}).map((p) => String(p?.at ?? ""))].sort().at(-1) ?? "";

/** 자료마다 가장 늦게 받은 시각({"extension/wehago_journal": "2026-…"}). 최신본 메타에 두어, 옛 자료를 가진 탭의 저장을 알아본다. */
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
      const parts = Object.entries(isObj(s?.parts) ? s.parts : {}).map(([k, p]) => `${k}=${p?.at ?? ""}`).sort().join("\n");
      out[`${side}/${src}`] = createHash("sha256").update(JSON.stringify([parts, s?.at, s?.removed])).digest("hex").slice(0, 12);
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
  return olderSources(cur.srcAt, sourceTimes(b)).length > 0;
}

/**
 * 같은 자료 둘을 조각별로 합친다: 최신본 조각이 더 늦게 받은 것이면 그것을. 보낸 쪽에 없는 조각은 보낸 쪽이 일부러 뺀 것이 아니면 남긴다.
 * 뺀 조각은 확장이 removed{조각: 뺀 조각의 받은 시각}으로 적는다 — 뺀 기록에 있는 조각은, 보낸 쪽이 자료를 통째로 받은 때(at)보다
 * 늦게 다른 PC가 받은 것만 남긴다(자료를 통째로 늦게 받은 쪽의 조각 모음을 따른다). 그보다 앞서 받은 같은 조각은 되살리지 않는다(두 번 세지 않게).
 * 「언제나 뺌」이면 뺀 기록이 그 PC에 남는 동안 다른 PC가 새로 받은 조각이 저장마다 생겼다 없어진다(검토 2026-12-17).
 * removed 가 없는 예전 자료만 보낸 쪽의 가장 늦은 시각보다 뒤에 받은 것을 남긴다.
 */
export function mergeSource(sent, latest) {
  const sp = isObj(sent?.parts) ? sent.parts : {}, lp = isObj(latest?.parts) ? latest.parts : {};
  const sr = isObj(sent?.removed) ? sent.removed : null;
  const lr = isObj(latest?.removed) ? latest.removed : null;
  const sentAt = String(sent?.at || newestAt(sent)), latestAt = String(latest?.at || newestAt(latest));
  // 어느 쪽이 보냈든 이전에 뺀 바로 그 조각은 버린다. 뺀 뒤에 다시 받은 조각만 남긴다.
  const deleted = (removed, at, k, p) => removed && Object.hasOwn(removed, k)
    && (removed[k] === p.at || !at || String(p.at ?? "") <= at);
  const parts = {};
  let kept = 0;
  for (const k of [...Object.keys(lp), ...Object.keys(sp).filter((k) => !(k in lp))]) {
    const a = sp[k], b = lp[k];
    if (a && !b && deleted(lr, latestAt, k, a)) continue;
    if (b && !a && (sr ? deleted(sr, sentAt, k, b) : String(b.at ?? "") <= sentAt)) continue;
    if (b && (!a || String(b.at ?? "") > String(a.at ?? ""))) { parts[k] = b; kept++; }
    else if (a) parts[k] = a;
  }
  const source = { ...sent, parts };
  const removed = latestAt > sentAt ? { ...sr, ...lr } : { ...lr, ...sr };
  for (const k of Object.keys(parts)) delete removed[k];
  if (Object.keys(removed).length) source.removed = removed;
  else delete source.removed;
  if (latest?.at && latest.at > (sent?.at ?? "")) source.at = latest.at;
  return { source, kept };
}

/** 보낸 백업에 최신본을 조각별로 합친다. 최신본에만 있는 자료는 남긴다(그 자료를 아직 받지 않은 PC가 지우지 않게). 자료 순서는 최신본을 따른다(같은 내용이면 지문도 같게). */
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
  for (const side of ["extension", "uploads"]) {
    const S = isObj(sent[side]) ? sent[side] : {}, L = isObj(latest?.[side]) ? latest[side] : {};
    const m = {};
    for (const src of [...Object.keys(L), ...Object.keys(S).filter((k) => !(k in L))]) {
      if (!(src in S)) { m[src] = L[src]; kept.push(src); continue; }
      if (!(src in L)) { m[src] = S[src]; continue; }
      const r = mergeSource(S[src], L[src]);
      m[src] = r.source;
      // 옛 확장의 평소 조회는 삭제 표시와 같은 번호의 조각을 함께 보낼 수 있다.
      // 삭제 시각이 양쪽에서 같아도 실제로 빠진 조각이 있으면 병합한 본문을 저장한다.
      const dropped = Object.keys(S[src]?.parts ?? {}).some(k => !Object.hasOwn(r.source.parts, k));
      if (r.kept || dropped || JSON.stringify(r.source.removed) !== JSON.stringify(S[src].removed) || r.source.at !== S[src].at) kept.push(src);
    }
    out[side] = m;
  }
  return { backup: out, kept };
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

// onSaved(name, backup): 새로 저장한 뒤 부른다(이미 읽은 백업을 넘겨 다시 받거나 풀지 않게, 자금계획 기록용).
export function makeCloudSave({ bucket, token, fetchFn = globalThis.fetch, now = () => new Date(), onSaved }) {
  const b = encodeURIComponent(bucket);

  async function current(auth) {
    const r = await fetchFn(`${API}/storage/v1/b/${b}/o/${encodeURIComponent(LATEST)}?fields=metadata,generation`, { headers: { authorization: auth } });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`지금 자료 확인 실패(${r.status})`);
    const {metadata: m = {}, generation} = await r.json();
    if (typeof generation !== "string" || !/^[1-9]\d*$/.test(generation)) throw new Error("최신 자료 버전을 확인할 수 없습니다");
    let sizes = null;
    try { sizes = m.editSizes ? JSON.parse(m.editSizes) : null; } catch { sizes = null; }
    let srcAt = null, srcSig = null;
    try { srcAt = m.srcAt ? JSON.parse(m.srcAt) : null; } catch { srcAt = null; }
    try { srcSig = m.srcSig ? JSON.parse(m.srcSig) : null; } catch { srcSig = null; }
    return { generation, syncSig: m.syncSig, sha256: m.sha256 ?? null, dataSha256: m.dataSha256 ?? null, editSizes: sizes, hold: m.hold ?? null, srcAt, srcSig };
  }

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
    const cur = await current(auth);
    let sha256 = fingerprint(sent);
    if (cur?.sha256 === sha256) return {status:200, saved:false, same:true};
    let backup = sent, kept = [];
    if (needMerge(cur, sent)) {
      const latest = await latestBody(auth, cur.generation);
      if (!latest) return null;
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
    const sizes = editSizes(backup);
    const sameData = !!cur?.dataSha256 && cur.dataSha256 === dataSha256;
    // 줄어든 저장이 있던 날은 그날 끝까지 덮어쓰지 않는다(줄기 전 기록이 뒤 저장에 덮이지 않게).
    const timestamp = now(), day = editsName(timestamp);
    const hold = sameData && (cur.hold === day || shrank(cur.editSizes, sizes));
    let name = sameData && !hold ? day : historyName(timestamp);
    const meta = { syncSig: syncSig(backup), sha256, dataSha256, madeAt: backup.madeAt, editSizes: JSON.stringify(sizes), srcAt: JSON.stringify(sourceTimes(backup)), srcSig: JSON.stringify(sourceSigs(backup)), ...(hold ? { hold: day } : {}) };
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
