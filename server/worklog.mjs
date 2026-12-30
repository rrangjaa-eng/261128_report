// 업무일지(사용자 요청 2026-11-30): 본인 버킷 worklog/worklog.json 에 둔다. PC·휴대폰에서 같은 일지를 쓰려는 것.
// 두 기기에서 동시에 고쳐도 덮어쓰지 않게, 읽을 때 받은 판 번호(generation)가 그대로일 때만 쓴다(아니면 409 + 지금 판).
// 쓸 때마다 worklog/history/<서울 시각>.json 에 사본을 남긴다(잘못 지워도 되살릴 수 있게). 외부 서비스로는 보내지 않는다.
import { seoulFileStamp } from "./seoul.mjs";
export const WORKLOG = "worklog/worklog.json";
// 한도: 한 해 약 1MB씩 늘어 5MB 는 몇 해 안에 찬다(연도 넘어갈 때 점검 #31) → 30MB(백업 압축 본문 한도와 같은 크기, Cloud Run 요청 한도 32MB 안).
// 사이트 web/src/worklog/importFile.ts IMPORT_MAX 가 이 값을 그대로 쓴다.
export const WORKLOG_MAX = 30 * 1024 * 1024;
/** 구글 클라우드 버킷 주소. 버킷을 읽고 쓰는 서버 파일이 모두 이것을 쓴다(중복 계산 묶음 12-다). */
export const GCS_API = "https://storage.googleapis.com";
const API = GCS_API;
export const mediaUrl = (bucket, name) => `${API}/storage/v1/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(name)}?alt=media`;

/** 배열이 아닌 객체인지(서버·planrow 가 함께 씀). */
export const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);

/** 버킷 목록(prefix 아래)을 쪽을 넘기며 모두 읽는다. fields 는 주소에 그대로 넣는 꼴(예: "items(name)"). → [{name, …}] */
export async function listNames({ fetchFn = globalThis.fetch, bucket, auth, prefix, fields = "items(name)", what = "목록" }) {
  const out = [];
  let page = "";
  do {
    const r = await fetchFn(`${API}/storage/v1/b/${encodeURIComponent(bucket)}/o?prefix=${encodeURIComponent(prefix)}&fields=${fields},nextPageToken${page ? `&pageToken=${encodeURIComponent(page)}` : ""}`, { headers: { authorization: auth } });
    if (!r.ok) throw new Error(`${what} 실패(${r.status})`);
    const j = await r.json();
    out.push(...(j.items ?? []));
    page = j.nextPageToken ?? "";
  } while (page);
  return out;
}

/** 버킷 JSON 칸의 사본 이름 「<칸>/history/<서울 시각>.json」(업무일지·계좌). */
export const jsonHistoryName = (dir, now) => `${dir}/history/${seoulFileStamp(now)}.json`;
/** 일지 모양인지(서버는 모양만 본다. 칸 검사는 화면에서). 화면 readWorklog 도 이 함수로 겉모양을 본다(중복 계산 묶음 11). */
export function goodWorklog(v) {
  return isObj(v) && v.version === 1 && Array.isArray(v.entries) && Array.isArray(v.cases) && Array.isArray(v.reports)
    && (v.todos === undefined || Array.isArray(v.todos)) && (v.checks === undefined || isObj(v.checks)) && (v.events === undefined || Array.isArray(v.events)) && (v.dismissed === undefined || Array.isArray(v.dismissed)) && (v.routines === undefined || Array.isArray(v.routines)) && (v.months === undefined || isObj(v.months)) && (v.dayOff === undefined || isObj(v.dayOff));
}

export const worklogHistoryName = (now) => jsonHistoryName("worklog", now);

export function makeWorklogStore({ bucket, token, fetchFn, now }) {
  return makeJsonStore({ bucket, token, fetchFn, now, name: WORKLOG, max: WORKLOG_MAX, valid: goodWorklog, historyName: worklogHistoryName, what: "일지" });
}

/** 메일·드라이브 초안 칸(업무일지 2단계). 사이트는 읽기만 하고, 쓰기는 Claude 예약 작업이 한다. 칸 모양은 화면 worklog/inbox.ts 가 검사한다. */
export const INBOX = "worklog/inbox.json";
export function makeInboxRead({ bucket, token, fetchFn }) {
  const { get } = makeJsonStore({ bucket, token, fetchFn, name: INBOX, what: "메일·드라이브 초안" });
  return { get };
}

/** 버킷의 JSON 파일 하나를 판 번호로 지키며 읽고 쓰는 칸(업무일지·거래처 계좌가 함께 씀). */
export function makeJsonStore({ bucket, token, fetchFn = globalThis.fetch, now = () => new Date(), name: FILE, max, valid, historyName, what }) {
  const b = encodeURIComponent(bucket);

  async function read(auth) {
    const r = await fetchFn(mediaUrl(bucket, FILE), { headers: { authorization: auth } });
    if (r.status === 404) return { data: null, generation: "0" };
    if (!r.ok) throw new Error(`${what} 읽기 실패(${r.status})`);
    const generation = r.headers.get("x-goog-generation") || "0";
    return { data: JSON.parse(await r.text()), generation };
  }
  async function put(auth, name, text, ifGen) {
    const q = `uploadType=media&name=${encodeURIComponent(name)}${ifGen !== undefined ? `&ifGenerationMatch=${encodeURIComponent(ifGen)}` : ""}`;
    const r = await fetchFn(`${API}/upload/storage/v1/b/${b}/o?${q}`, {
      method: "POST", headers: { authorization: auth, "content-type": "application/json; charset=utf-8" }, body: text });
    if (r.status === 412) return { conflict: true };
    if (!r.ok) throw new Error(`${what} 저장 실패(${r.status})`);
    const j = await r.json().catch(() => ({}));
    return { generation: String(j.generation ?? "") };
  }

  return {
    max,
    /** → {status, data, generation} */
    async get() {
      try {
        const auth = `Bearer ${await token()}`;
        const r = await read(auth);
        return { status: 200, ...r };
      } catch (e) { return { status: 502, error: String(e?.message || e) }; }
    },
    /** body: 글자(JSON), ifGen: 읽을 때 받은 판 번호. → {status, generation} | 409 {data, generation} */
    async put(body, ifGen) {
      if (Buffer.byteLength(body) > max) return { status: 413, error: "너무 큽니다" };
      if (!/^\d+$/.test(String(ifGen ?? ""))) return { status: 400, error: "판 번호가 없습니다" };
      let v;
      try { v = JSON.parse(body); } catch { return { status: 400, error: "JSON 이 아닙니다" }; }
      if (!valid(v)) return { status: 400, error: `${what} 모양이 아닙니다` };
      const text = JSON.stringify(v);
      try {
        const auth = `Bearer ${await token()}`;
        const w = await put(auth, FILE, text, ifGen);
        if (w.conflict) { const cur = await read(auth); return { status: 409, error: "다른 기기에서 먼저 고쳤습니다", ...cur }; }
        if (!historyName) return { status: 200, generation: w.generation };   // 사본을 남기지 않는 칸
        // 본 파일은 이미 바뀌었다: 사본(history)만 못 남겨도 저장 성공과 새 판 번호를 돌려준다(실패로 알리면 다시 보내다 판 번호가 어긋난다).
        const copy = await put(auth, historyName(now()), text).then(() => null, (e) => String(e?.message || e));
        return { status: 200, generation: w.generation, ...(copy ? { warn: `저장했지만 사본을 남기지 못했습니다(${copy})` } : {}) };
      } catch (e) { return { status: 502, error: String(e?.message || e) }; }
    },
  };
}
