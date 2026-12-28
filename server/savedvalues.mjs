// 본인이 직접 정한 값(점검에서 직접 정한 것·설정·대표 보고 고친 값)을 버킷의 백업에서 꺼내 준다.
// 2026-12-01: 브라우저 사이트 데이터를 지우자 직접 정한 값(거래처 잇기 93건·결산 답 37개)이 사라지고,
// 빈 값이 다시 클라우드에 올라가 최신본도 비었다. 사이트는 열 때 최신본에서 빈 칸을 채우고(되살리기),
// 본인은 기록(history/)에서 고른 시점의 값을 되살릴 수 있다. 받은 자료(extension·uploads)는 돌려주지 않는다.
// 백업 하나(20MB)를 읽는 동안 다른 요청이 기다리지 않게: 압축 풀기는 따로(비동기), 읽은 뒤 차례를 양보한다(2026-12-04 느림 고침).
const yieldTurn = () => new Promise((ok) => setImmediate(ok));
import { HISTORY_NAME as NAME, LATEST, unzipJson } from "./cloudsave.mjs";
import { mediaUrl, isObj, listNames } from "./worklog.mjs";

// 기록 이름 규칙(시각 이름, 그날 「정한 값」 -edits)은 cloudsave.mjs 한 곳.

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

/** 저장할 때 적어 둔 항목별 크기(cloudsave.mjs editSizes) → 담긴 항목. 빈 묶음({}·[]·"")은 두 글자라 뺀다. 요약을 적기 전(2026-12-02) 기록은 null. */
export function hasOf(sizes) {
  let o;
  try { o = JSON.parse(sizes); } catch { return null; }
  if (!isObj(o)) return null;
  const names = (part) => Object.keys(o).filter((k) => k.startsWith(part) && o[k] !== 2).map((k) => k.slice(part.length));
  return { fixes: names("checkFixes."), settings: names("settings."), edits: names("reportEdits.").length, transfers: o.transferLog > 2 };
}

export function makeSavedValues({ bucket, token, fetchFn = globalThis.fetch }) {
  async function read(auth, name) {
    const r = await fetchFn(mediaUrl(bucket, name), { headers: { authorization: auth } });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`읽기 실패(${r.status})`);
    const v = valuesOf(await unzipJson(Buffer.from(await r.arrayBuffer())));
    await yieldTurn();
    return v;
  }

  return {
    /** name 없으면 최신본. → {status, ...값} */
    async get(name) {
      if (name && !NAME.test(name)) return { status: 400, error: "기록 이름이 아닙니다" };
      try {
        const auth = `Bearer ${await token()}`;
        const key = name || LATEST;
        const v = await read(auth, key);
        if (!v) return { status: 404, error: "없음" };
        return { status: 200, name: name || "latest", ...v };
      } catch (e) { return { status: 502, error: String(e?.message || e) }; }
    },
    /** 기록 시점 목록(최근 것부터). → {status, points:[{name, madeAt, has}]}
     *  본문은 받지 않는다: 기록 하나가 전체 백업이라 400개를 풀어 읽으면 서버 메모리를 넘긴다(2026-12-28 목록이 뜨지 않음). 저장할 때 적어 둔 요약만 한 번에 읽는다.
     *  앞 기록과 값이 같은지는 요약으로 알 수 없으므로 묶지 않고 모두 보인다. */
    async points() {
      try {
        const items = await listNames({ fetchFn, bucket, auth: `Bearer ${await token()}`, prefix: "history/", fields: "items(name,metadata(madeAt,editSizes))", what: "기록 목록 읽기" });
        const points = items.filter((it) => NAME.test(it.name)).map((it) => ({ name: it.name, madeAt: it.metadata?.madeAt ?? null, has: hasOf(it.metadata?.editSizes) }));
        // 이름 순서는 「-edits」가 그날 시각 이름보다 앞이라, 만든 시각(madeAt)으로 줄 세운다.
        points.sort((x, y) => String(y.madeAt ?? "").localeCompare(String(x.madeAt ?? "")) || y.name.localeCompare(x.name));
        return { status: 200, points };
      } catch (e) { return { status: 502, error: String(e?.message || e) }; }
    },
  };
}
