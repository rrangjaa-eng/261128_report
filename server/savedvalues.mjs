// 본인이 직접 정한 값(점검에서 직접 정한 것·설정·대표 보고 고친 값)을 버킷의 백업에서 꺼내 준다.
// 2026-12-01: 브라우저 사이트 데이터를 지우자 직접 정한 값(거래처 잇기 93건·결산 답 37개)이 사라지고,
// 빈 값이 다시 클라우드에 올라가 최신본도 비었다. 사이트는 열 때 최신본에서 빈 칸을 채우고(되살리기),
// 본인은 기록(history/)에서 고른 시점의 값을 되살릴 수 있다. 받은 자료(extension·uploads)는 돌려주지 않는다.
// 백업 하나(20MB)를 읽는 동안 다른 요청이 기다리지 않게: 압축 풀기는 따로(비동기), 읽은 뒤 차례를 양보한다(2026-12-04 느림 고침).
const yieldTurn = () => new Promise((ok) => setImmediate(ok));
import { HISTORY_NAME as NAME, LATEST, SNAPSHOT_NAME as FIXED, unzipJson } from "./cloudsave.mjs";
import { mediaUrl, isObj, listNames } from "./worklog.mjs";

// 기록 이름 규칙(시각 이름 = 바뀌지 않아 담아 둠, 그날 「정한 값」 -edits = 그날 안에서 덮어써짐)은 cloudsave.mjs 한 곳.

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
  return { fixes, settings: Object.keys(v.settings), edits: Object.keys(v.reportEdits).length, transfers: v.transferLog.length };
}

export function makeSavedValues({ bucket, token, fetchFn = globalThis.fetch, max = 400 }) {
  const cache = new Map();   // 기록 파일은 바뀌지 않으므로 이름으로 담아 둔다(값만).

  async function read(auth, name) {
    const r = await fetchFn(mediaUrl(bucket, name), { headers: { authorization: auth } });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`읽기 실패(${r.status})`);
    const v = valuesOf(await unzipJson(Buffer.from(await r.arrayBuffer())));
    await yieldTurn();
    return v;
  }

  async function names(auth) {
    const out = (await listNames({ fetchFn, bucket, auth, prefix: "history/", what: "목록" })).map((it) => it.name).filter((n) => NAME.test(n));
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
        if (name && FIXED.test(name)) cache.set(key, v);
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
        const available = new Map(ns.filter(n => FIXED.test(n) && cache.has(n)).map(n => [n, cache.get(n)]));
        for (let i = 0; i < todo.length; i += 8) await Promise.all(todo.slice(i, i + 8).map(async (n) => {
          const v = await read(auth, n).catch(() => null);
          if (!v) { missed++; return; }
          available.set(n, v);
          if (FIXED.test(n)) cache.set(n, v);
        }));
        const points = [];
        let prev = "";
        // 이름 순서는 「-edits」가 그날 시각 이름보다 앞이라, 만든 시각(madeAt)으로 다시 줄 세운다.
        const byTime = ns.filter((n) => available.has(n)).sort((x, y) => String(available.get(x).madeAt ?? "").localeCompare(String(available.get(y).madeAt ?? "")) || x.localeCompare(y));
        for (const n of byTime) {   // 오래된 것부터 보며 값이 바뀐 시점만 남긴다
          const v = available.get(n);
          if (!v) continue;
          const { madeAt: _at, savedAt: _stamps, ...values } = v;   // 만든 때·고친 시각 말고는 모두 값(값 종류가 늘어도 빠지지 않게)
          const fp = JSON.stringify(values);
          if (fp === prev) continue;
          prev = fp;
          points.push({ name: n, madeAt: v.madeAt, counts: countsOf(v) });
        }
        return { status: 200, points: points.reverse(), ...(missed ? { warn: `기록 ${missed}곳을 읽지 못해 목록에서 빠졌습니다. 잠시 뒤 다시 보면 채워질 수 있습니다` } : {}) };
      } catch (e) { return { status: 502, error: String(e?.message || e) }; }
    },
  };
}
