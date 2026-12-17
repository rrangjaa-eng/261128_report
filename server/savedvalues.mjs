// 본인이 직접 정한 값(점검에서 직접 정한 것·설정·대표 보고 고친 값)을 버킷의 백업에서 꺼내 준다.
// 2026-12-01: 브라우저 사이트 데이터를 지우자 직접 정한 값(거래처 잇기 93건·결산 답 37개)이 사라지고,
// 빈 값이 다시 클라우드에 올라가 최신본도 비었다. 사이트는 열 때 최신본에서 빈 칸을 채우고(되살리기),
// 본인은 기록(history/)에서 고른 시점의 값을 되살릴 수 있다. 받은 자료(extension·uploads)는 돌려주지 않는다.
import { gunzip } from "node:zlib";
import { promisify } from "node:util";

const gunzipAsync = promisify(gunzip);
// 백업 하나(20MB)를 읽는 동안 다른 요청이 기다리지 않게: 압축 풀기는 따로(비동기), 읽은 뒤 차례를 양보한다(2026-12-04 느림 고침).
const yieldTurn = () => new Promise((ok) => setImmediate(ok));
import { LATEST } from "./cloudsave.mjs";

const API = "https://storage.googleapis.com";
// 시각 이름(모은 자료가 바뀐 저장)과 그날 「정한 값」 기록(<날짜>-edits, cloudsave.mjs editsName — 그날 안에서는 덮어써짐).
const NAME = /^history\/\d{4}-\d{2}-\d{2}(T\d{2}-\d{2}-\d{2}|-edits)\.json\.gz$/;
const FIXED = /T\d{2}-\d{2}-\d{2}\.json\.gz$/;   // 바뀌지 않는 기록만 담아 둔다
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);

/** 백업 → 본인이 정한 값만. */
export function valuesOf(b) {
  return {
    madeAt: typeof b?.madeAt === "string" ? b.madeAt : null,
    checkFixes: isObj(b?.checkFixes) ? b.checkFixes : {},
    settings: isObj(b?.settings) ? b.settings : {},
    reportEdits: isObj(b?.reportEdits) ? b.reportEdits : {},
    // 칸마다 바뀐 시각·이체 파일 기록(2026-12-02). 예전 파일에는 없으므로 빈 것.
    savedAt: isObj(b?.savedAt) ? b.savedAt : {},
    transferLog: Array.isArray(b?.transferLog) ? b.transferLog : [],
  };
}

/** 값 → 건수 요약(목록에 보이는 것). */
export function countsOf(v) {
  const fixes = {};
  for (const [k, m] of Object.entries(v.checkFixes)) if (isObj(m)) fixes[k] = Object.keys(m).length;
  return { fixes, settings: Object.keys(v.settings), edits: Object.keys(v.reportEdits).length };
}

export function makeSavedValues({ bucket, token, fetchFn = globalThis.fetch, max = 400 }) {
  const b = encodeURIComponent(bucket);
  const cache = new Map();   // 기록 파일은 바뀌지 않으므로 이름으로 담아 둔다(값만).

  async function read(auth, name) {
    const r = await fetchFn(`${API}/storage/v1/b/${b}/o/${encodeURIComponent(name)}?alt=media`, { headers: { authorization: auth } });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`읽기 실패(${r.status})`);
    let buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > 1 && buf[0] === 0x1f && buf[1] === 0x8b) buf = await gunzipAsync(buf, { maxOutputLength: 200 * 1024 * 1024 });
    const v = valuesOf(JSON.parse(buf.toString("utf8")));
    await yieldTurn();
    return v;
  }

  async function names(auth) {
    const out = [];
    let page = "";
    do {
      const r = await fetchFn(`${API}/storage/v1/b/${b}/o?prefix=history%2F&fields=items(name),nextPageToken${page ? `&pageToken=${encodeURIComponent(page)}` : ""}`, { headers: { authorization: auth } });
      if (!r.ok) throw new Error(`목록 실패(${r.status})`);
      const j = await r.json();
      for (const it of j.items ?? []) if (NAME.test(it.name)) out.push(it.name);
      page = j.nextPageToken ?? "";
    } while (page);
    return out.sort().reverse().slice(0, max);
  }

  return {
    /** name 없으면 최신본. → {status, ...값} */
    async get(name) {
      if (name && !NAME.test(name)) return { status: 400, error: "기록 이름이 아닙니다" };
      try {
        const auth = `Bearer ${await token()}`;
        const key = name || LATEST;
        const v = name && FIXED.test(name) && cache.has(key) ? cache.get(key) : await read(auth, key);
        if (!v) return { status: 404, error: "없음" };
        if (name) cache.set(key, v);
        return { status: 200, name: name || "latest", ...v };
      } catch (e) { return { status: 502, error: String(e?.message || e) }; }
    },
    /** 기록 시점 목록(최근 것부터). 바로 앞 시점과 값이 같으면 하나로 묶는다. → {status, points:[{name, madeAt, counts}]} */
    async points() {
      try {
        const auth = `Bearer ${await token()}`;
        const ns = await names(auth);
        const todo = ns.filter((n) => !cache.has(n) || !FIXED.test(n));
        // 못 읽은 기록은 목록에서 빠지므로 그 수를 알린다(조용히 빠지지 않게, 사후 검토 2026-12-17).
        let missed = 0;
        for (let i = 0; i < todo.length; i += 8) await Promise.all(todo.slice(i, i + 8).map(async (n) => { const v = await read(auth, n).catch(() => { missed++; return null; }); if (v) cache.set(n, v); }));
        const points = [];
        let prev = "";
        // 이름 순서는 「-edits」가 그날 시각 이름보다 앞이라, 만든 시각(madeAt)으로 다시 줄 세운다.
        const byTime = ns.filter((n) => cache.has(n)).sort((x, y) => String(cache.get(x).madeAt ?? "").localeCompare(String(cache.get(y).madeAt ?? "")) || x.localeCompare(y));
        for (const n of byTime) {   // 오래된 것부터 보며 값이 바뀐 시점만 남긴다
          const v = cache.get(n);
          if (!v) continue;
          const fp = JSON.stringify([v.checkFixes, v.settings, v.reportEdits]);
          if (fp === prev) continue;
          prev = fp;
          points.push({ name: n, madeAt: v.madeAt, counts: countsOf(v) });
        }
        return { status: 200, points: points.reverse(), ...(missed ? { warn: `기록 ${missed}곳을 읽지 못해 목록에서 빠졌습니다. 잠시 뒤 다시 보면 채워질 수 있습니다` } : {}) };
      } catch (e) { return { status: 502, error: String(e?.message || e) }; }
    },
  };
}
