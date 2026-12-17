// 자금계획 줄 기록(사용자 결정 2026-12-04 「1번」): 위하고 자금계획은 입출금이 끝난 줄이 목록에서 없어지고, 기록(history/)은 오래되면 지워진다.
// 그래서 모을 때마다 자금계획 줄을 원전표 열쇠(거래처코드-원전표일자+순번, 비고 rmk_fplan)로 따라가며
// 「예정일·금액이 바뀐 때만」 한 줄씩 남긴 작은 파일 planlog/planlog.json 을 버킷에 두고 지우지 않는다.
// 자료는 지금 버킷에 있는 것(history/ 시각 기록)만 쓴다. 위하고에서 더 받지 않는다(사용자 2026-12-04).
// 줄 하나: { t: 거래처코드, tn: 거래처, f: 자금항목 코드, io: 입금/지급, h: [[받은 시각, 예정일 YYYYMMDD, 금액], …], x?: 없어진 것을 처음 본 시각 }
// 받은 시각 = 그 수집에서 자금계획 조각을 받은 시각(저장 시각 아님). at = 넣은 것 중 가장 늦은 받은 시각, last = 마지막으로 본 history 이름.
// 없어짐은 그 줄의 마지막 예정월을 그 수집이 실제로 받았을 때만 적는다(그 달·그 자금항목을 안 받았으면 모름으로 둔다).
import { gunzip } from "node:zlib";
import { promisify } from "node:util";

const gunzipAsync = promisify(gunzip);
// 백업 하나를 풀고 읽는 데 서버 CPU 가 0.17초쯤 든다(실제 20MB, 2026-12-04 잼). 216개를 한 요청에 몰아 하면
// 그동안 다른 화면 요청이 기다려 사이트 전체가 느려졌다 → 파일마다 차례를 양보하고, 한 요청은 budgetMs 안에서만 채운다.
const yieldTurn = () => new Promise((ok) => setImmediate(ok));

export const PLANLOG = "planlog/planlog.json";
const API = "https://storage.googleapis.com";
const FIXED = /^history\/\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.json\.gz$/;   // 모은 자료가 바뀐 저장만(-edits 는 자료가 같음)
const ORIGIN = /-\s*(\d{10})\s*-\s*(\d{8})(\d{2})\s*-/;

const str = (v) => (v === null || v === undefined ? "" : String(v).trim());
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
/** 거래처코드 비교용(web/src/calc/keys.ts tradeKey 와 같음). */
export const tradeKey = (v) => { const s = str(v); return /^\d+$/.test(s) ? s.replace(/^0+/, "") : s; };
const monthOfKey = (k) => { const ym = (new URLSearchParams(k).get("date") ?? "").replace(/\D/g, "").slice(0, 6); return /^\d{6}$/.test(ym) ? ym : ""; };
const fitemOfKey = (k) => str(new URLSearchParams(k).get("cd_fitem"));
/** 금액 읽기(web/src/calc/money.ts parseAmount 와 같음, planlogParity.test 가 막음): 세 자리 쉼표·괄호 음수만, 못 읽으면 null. */
const AMOUNT_BODY = /^(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?$/;
export function parseAmount(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v + 0 : null;
  if (typeof v !== "string") return null;
  let s = v.trim(), neg = false;
  if (s.startsWith("(") && s.endsWith(")")) { neg = true; s = s.slice(1, -1).trim(); }
  else if (s.startsWith("-")) { neg = true; s = s.slice(1).trim(); }
  if (!AMOUNT_BODY.test(s)) return null;
  const n = Number(s.replace(/,/g, ""));
  if (!Number.isFinite(n)) return null;
  return neg ? -n + 0 : n + 0;
}
const okDate = (d) => /^\d{8}$/.test(d) && +d.slice(4, 6) >= 1 && +d.slice(4, 6) <= 12 && +d.slice(6) >= 1 && +d.slice(6) <= 31;
/** 예정일: date 칸이 있으면 그것, 없으면 계획월 + da_fplan(일). da_fplan 이 8자리면 그대로(cashflow.ts parsePlan 과 같음). */
function dueOf(r, ym) {
  const d = str(r.date).replace(/\D/g, "");
  if (d) return okDate(d) ? d : null;
  const f = str(r.da_fplan).replace(/\D/g, "");
  if (/^\d{1,2}$/.test(str(r.da_fplan)) && ym) { const x = ym + f.padStart(2, "0"); return okDate(x) ? x : null; }
  return okDate(f) ? f : null;
}
/** 달력에 있는 날짜인지(web/src/calc/journal.ts normDate 와 같음: 2월 31일 같은 날도 막음). */
const realDate = (d) => { if (!/^\d{8}$/.test(d)) return false; const y = +d.slice(0, 4), m = +d.slice(4, 6), dd = +d.slice(6); const t = new Date(Date.UTC(y, m - 1, dd)); return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === dd; };
/** 원전표 열쇠 "거래처코드-YYYYMMDDNN"(비고의 거래처코드가 그 줄 cd_trade 와 같고 원전표 날짜가 달력에 있을 때만, keys.ts planOriginKey 와 같음 — planlogParity.test). */
export function lineKey(r) {
  const m = ORIGIN.exec(str(r.rmk_fplan));
  if (!m || !tradeKey(r.cd_trade) || tradeKey(m[1]) !== tradeKey(r.cd_trade) || !realDate(m[2])) return null;
  return `${tradeKey(r.cd_trade)}-${m[2]}${m[3]}`;
}

/** 백업 → 이번 수집의 자금계획 줄과 받은 범위. 같은 열쇠가 여러 조각에 있으면 늦게 받은 조각 것. 한 조각 안에 같은 열쇠가 또 있으면 #2, #3… */
export function extractPlan(b) {
  const ext = isObj(b?.extension) ? b.extension : {};
  const list = isObj(ext.wehago_plan?.parts) ? ext.wehago_plan.parts : {};
  const det = isObj(ext.wehago_plan_detail?.parts) ? ext.wehago_plan_detail.parts : {};
  // 받은 달: 자금계획 목록 조각이 있는 달(줄이 0이어도 조각은 있다). 그 달 목록의 자금항목 중 상세 조각이 없는 항목은 못 받은 것.
  const months = {};
  for (const [k, p] of Object.entries(list)) {
    const ym = monthOfKey(k);
    if (!ym) continue;
    const m = months[ym] ?? (months[ym] = { items: {}, got: {} });
    for (const r of Array.isArray(p?.rows) ? p.rows : []) if (str(r.cd_fitem)) m.items[str(r.cd_fitem)] = str(r.yn_inout);
  }
  const lines = {};
  let noKey = 0;
  const parts = Object.entries(det).sort((a, b) => String(b[1]?.at ?? "").localeCompare(String(a[1]?.at ?? "")));
  for (const [k, p] of parts) {
    const ym = monthOfKey(k), fi = fitemOfKey(k);
    if (ym && fi && months[ym]) months[ym].got[fi] = true;
    const inPart = {};
    for (const r of Array.isArray(p?.rows) ? p.rows : []) {
      const base = lineKey(r), d = dueOf(r, ym), a = parseAmount(r.mn_fplan);
      if (!base || !d || a === null) { noKey++; continue; }
      if (a === 0) continue;
      const n = (inPart[base] = (inPart[base] ?? 0) + 1);
      const key = n > 1 ? `${base}#${n}` : base;
      if (lines[key]) continue;   // 늦게 받은 조각이 먼저
      const f = str(r.cd_fitem) || fi;
      lines[key] = { t: tradeKey(r.cd_trade), tn: str(r.nm_trade), f, io: str(r.yn_inout) || months[ym]?.items[f] || "", d, a };
    }
  }
  // 이 자금계획을 받은 시각: 조각마다 받은 시각(at) 중 가장 늦은 것. 사이트를 여러 기기에서 쓰면 예전 자료를 가진 기기가
  // 나중에 저장하기도 한다(실제 2026-12-01: 저장 시각은 늦은데 자금계획은 하루 전 것) → 저장 시각이 아니라 이 시각으로 줄 세운다.
  const ats = [...Object.values(list), ...Object.values(det)].map((p) => String(p?.at ?? "")).filter(Boolean).sort();
  return { months, lines, noKey, at: ats[ats.length - 1] ?? "" };
}

/** 그 줄의 마지막 예정월·자금항목을 이번 수집이 받았나. */
function covered(snap, ym, f) {
  const m = snap.months[ym];
  if (!m) return false;
  return !(f in m.items) || !!m.got[f];
}

/** 기록에 이번 수집을 더한다(제자리에서 고침). at = 모은 시각(ISO). */
export function mergeSnap(log, snap, at) {
  for (const [key, v] of Object.entries(snap.lines)) {
    const L = log.lines[key];
    if (!L) { log.lines[key] = { t: v.t, tn: v.tn, f: v.f, io: v.io, h: [[at, v.d, v.a]] }; continue; }
    if (v.tn) L.tn = v.tn;
    if (v.io) L.io = v.io;
    L.f = v.f || L.f;
    const last = L.h[L.h.length - 1];
    if (L.x || last[1] !== v.d || last[2] !== v.a) L.h.push([at, v.d, v.a]);
    delete L.x;
  }
  for (const [key, L] of Object.entries(log.lines)) {
    if (L.x || key in snap.lines) continue;
    const last = L.h[L.h.length - 1];
    if (covered(snap, last[1].slice(0, 6), L.f)) L.x = at;
  }
  log.at = at;
  return log;
}

export const emptyLog = () => ({ version: 1, from: null, at: null, last: "", lines: {} });

export function makePlanLog({ bucket, token, fetchFn = globalThis.fetch, max = 100, budgetMs = 4000, now = () => Date.now() }) {
  const b = encodeURIComponent(bucket);
  const obj = (name) => `${API}/storage/v1/b/${b}/o/${encodeURIComponent(name)}`;
  let running = null;   // 한 번에 하나만 채운다(같은 서버 안)

  async function readLog(auth) {
    const r = await fetchFn(`${obj(PLANLOG)}?alt=media`, { headers: { authorization: auth } });
    if (r.status === 404) return { log: emptyLog(), generation: "0" };
    if (!r.ok) throw new Error(`자금계획 기록 읽기 실패(${r.status})`);
    const log = JSON.parse(await r.text());
    if (!isObj(log) || log.version !== 1 || !isObj(log.lines)) throw new Error("자금계획 기록 모양이 아닙니다");
    return { log, generation: r.headers.get("x-goog-generation") || "0" };
  }
  async function writeLog(auth, log, ifGen) {
    const q = `uploadType=media&name=${encodeURIComponent(PLANLOG)}&ifGenerationMatch=${encodeURIComponent(ifGen)}`;
    const r = await fetchFn(`${API}/upload/storage/v1/b/${b}/o?${q}`, { method: "POST", headers: { authorization: auth, "content-type": "application/json; charset=utf-8" }, body: JSON.stringify(log) });
    if (r.status === 412) return false;
    if (!r.ok) throw new Error(`자금계획 기록 저장 실패(${r.status})`);
    return true;
  }
  async function names(auth, after) {
    const out = [];
    let page = "";
    do {
      const r = await fetchFn(`${API}/storage/v1/b/${b}/o?prefix=history%2F&fields=items(name),nextPageToken${page ? `&pageToken=${encodeURIComponent(page)}` : ""}`, { headers: { authorization: auth } });
      if (!r.ok) throw new Error(`기록 목록 실패(${r.status})`);
      const j = await r.json();
      for (const it of j.items ?? []) if (FIXED.test(it.name) && it.name > after) out.push(it.name);
      page = j.nextPageToken ?? "";
    } while (page);
    return out.sort();
  }
  /** 백업 하나 읽기. 잠깐의 실패(연결·5xx·408·429)와 권한 실패(401·403 — 권한을 고치면 다시 읽어야 함)는 transient 로 던져 다음에 같은 기록부터 다시 읽는다.
   *  그 밖의 실패(압축·모양이 망가짐, 너무 큼, 다른 4xx)는 다시 읽어도 같으므로 transient 없이 던진다 → 건너뛴 기록으로 남긴다(사후 검토 2026-12-17). */
  async function readBackup(auth, name) {
    const again = (e) => Object.assign(e, { transient: true });
    let r;
    try { r = await fetchFn(`${obj(name)}?alt=media`, { headers: { authorization: auth } }); } catch (e) { throw again(new Error(`기록 읽기 연결 실패(${e?.message || e})`)); }
    if (r.status === 404) return null;
    if (!r.ok) { const e = new Error(`기록 읽기 실패(${r.status})`); throw r.status >= 500 || [401, 403, 408, 429].includes(r.status) ? again(e) : e; }
    let buf;
    try { buf = Buffer.from(await r.arrayBuffer()); } catch (e) { throw again(new Error(`기록 받기 끊김(${e?.message || e})`)); }
    if (buf.length > 1 && buf[0] === 0x1f && buf[1] === 0x8b) buf = await gunzipAsync(buf, { maxOutputLength: 200 * 1024 * 1024 });
    return JSON.parse(buf.toString("utf8"));
  }

  /** 백업 하나를 기록에 넣는다(자금계획을 받지 않은 수집, 이미 넣은 것보다 새 자금계획이 아닌 저장(다른 기기의 예전 자료 등)은 넘긴다). */
  function add(log, name, bk) {
    log.last = name;
    if (!bk) return;
    const snap = extractPlan(bk);
    if (!snap.at || snap.at <= (log.at ?? "")) return;
    if (!log.from) log.from = snap.at;
    mergeSnap(log, snap, snap.at);
  }

  /** 아직 넣지 않은 기록(history/ 시각 이름 순)을 차례로 넣고 저장. → {log, more}. 한 번에 max 개·budgetMs 안에서만(남으면 다음에 이어서). */
  const n0 = (todo) => todo[0].replace(/^history\//, "").replace(/\.json(\.gz)?$/, "");
  /** 건너뛴 백업 기록은 최근 것만 둔다(끝없이 늘지 않게). */
  const SKIP_KEEP = 50;
  async function catchUp() {
    const auth = `Bearer ${await token()}`;
    for (let tries = 0; tries < 3; tries++) {
      const { log, generation } = await readLog(auth);
      const all = await names(auth, log.last ?? ""), todo = all.slice(0, max);
      if (!todo.length) return { log, more: false };
      const start = now();
      let done = 0;
      let failed = null;
      for (const n of todo) {
        if (done && now() - start > budgetMs) break;
        // 잠깐의 읽기 실패는 그 기록을 건너뛰지 않는다: 여기서 멈추고 다음 읽기 때 같은 기록부터 다시 시도.
        // 망가진 백업은 다시 읽어도 같으므로 건너뛴 것으로 기록(log.skipped)에 남기고 다음으로 간다 — 하나 때문에 기록이 영원히 멈추지 않게.
        let bk;
        try { bk = await readBackup(auth, n); }
        catch (e) {
          if (e?.transient) { failed = e; break; }
          log.skipped = [...(log.skipped ?? []), { name: n, why: String(e?.message || e).slice(0, 200) }].slice(-SKIP_KEEP);
          bk = null;
        }
        add(log, n, bk);
        done++;
        await yieldTurn();
      }
      // 하나도 더 못 채웠으면(잠깐의 실패) 이미 채운 기록을 알림과 함께 돌려준다 — 화면이 기록을 못 보지 않게. 다음 읽기 때 이어 채운다.
      if (!done) return { log, more: false, warn: `자금계획 기록을 ${n0(todo)}부터 더 채우지 못했습니다(${failed?.message ?? failed}). 다음에 열 때 이어서 채웁니다` };
      if (await writeLog(auth, log, generation)) return { log, more: all.length > done, ...(failed ? { warn: `자금계획 기록을 끝까지 채우지 못했습니다(${failed.message}). 다음에 열 때 이어서 채웁니다` } : {}) };
    }
    throw new Error("자금계획 기록을 다른 곳에서 같이 고치고 있습니다");
  }

  /** 방금 저장한 백업(이미 읽은 것)을 바로 넣는다. 기록이 이 저장 바로 앞까지 채워져 있을 때만(아니면 다음 읽기 때 차례로 채운다). 버킷에서 다시 받지 않는다. */
  async function addSaved(name, bk) {
    const auth = `Bearer ${await token()}`;
    for (let tries = 0; tries < 3; tries++) {
      const { log, generation } = await readLog(auth);
      if (generation === "0") return;   // 아직 한 번도 채우지 않음 → 화면이 처음 열 때 채운다
      const left = await names(auth, log.last ?? "");
      if (left.length !== 1 || left[0] !== name) return;
      add(log, name, bk);
      if (await writeLog(auth, log, generation)) return;
    }
  }

  // 한 번에 하나만 고친다(같은 서버 안).
  let chain = Promise.resolve();
  const serial = (fn) => { const p = chain.then(fn, fn); chain = p.catch(() => {}); return p; };
  const once = () => (running ??= serial(catchUp).finally(() => { running = null; }));

  return {
    /** 기록을 최신으로 채운 뒤 돌려준다. 한 번에 다 못 채웠으면 more(화면이 다시 부른다). → {status, log, more} */
    async get() {
      try {
        const r = await once();
        // 건너뛴 백업은 기록에만 두지 않고 화면 알림으로 보인다(검토 2026-12-17).
        const n = r.log?.skipped?.length ?? 0;
        const skip = n ? `읽지 못해 건너뛴 백업 ${n}개(${r.log.skipped.at(-1).name} 등: ${r.log.skipped.at(-1).why})는 자금계획 기록에서 빠졌습니다` : "";
        const warn = [r.warn, skip].filter(Boolean).join(". ");
        return { status: 200, ...r, ...(warn ? { warn } : {}) };
      }
      catch (e) { return { status: 502, error: String(e?.message || e) }; }
    },
    /** 이미 읽어 넣은 마지막 기록 이름(기록 정리 historyprune.mjs 가 이것보다 뒤는 지우지 않음). 채우지 않고 읽기만. */
    async last() { const { log } = await readLog(`Bearer ${await token()}`); return log.last ?? ""; },
    /** 새 기록을 남긴 저장 뒤에 부른다(name: 그 기록 이름, bk: 저장한 백업). 실패해도 저장은 그대로. */
    async after(name, bk) { try { await serial(() => addSaved(name, bk)); } catch (e) { console.error("자금계획 기록", e); } },
  };
}
