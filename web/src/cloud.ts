// 모은 자료를 본인 구글 클라우드 버킷에 둔다(서버 /api/save, 본인 로그인만).
// Claude 가 읽기 전용 계정으로 직접 확인하려는 것. 내용은 「백업 파일 받기」와 같다(계좌는 은행·끝 4자리만, 거래처계좌.csv 는 안 올림).
import { inTime, whyFailed } from "./inTime";
import { BACKUP_KEYS } from "./backup/snapshot";
import { DEVICE_KEYS } from "./backup/settings";
import { changeStored, UPLOADS, type Backend, type Captures } from "./localstore";
import { makeBackup, readBackup, type Backup } from "./backup/format";
import { SAVED_AT_KEY, type SavedAt } from "./backup/savedAt";
import { TRANSFER_KEY, type LogEntry } from "./transfer/history";

export type CloudResult = { ok: true; saved: boolean; at: string } | { ok: false; error: string };

type Post = (body: Blob) => Promise<{ status: number; json: () => Promise<unknown> }>;

/** 자료 전체를 보내고 서버가 합치기까지 기다리므로 3분. */
const defaultPost: Post = (body) => inTime(fetch, 180_000)("/api/save", {
  method: "POST", body, headers: { "content-type": "application/gzip", "x-report-save": "1" }, credentials: "same-origin",
});

async function gzip(text: string): Promise<Blob> {
  const s = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Response(s).blob();
}

/** 받은 조각 수(줄 수 아님). */
const partCount = (c: Captures) => Object.values(c).reduce((n, s) => n + Object.keys(s.parts).length, 0);

const SENT_KEY = "report.cloudSentSig";
const readSent = () => { try { return localStorage.getItem(SENT_KEY) ?? ""; } catch { return ""; } };
const writeSent = (v: string) => { try { localStorage.setItem(SENT_KEY, v); } catch { /* 저장 못 해도 다음에 그냥 올린다 */ } };
/** 이 브라우저에는 지문의 SHA-256 해시만 남긴다(올린 엑셀·직접 정한 값 원문이 localStorage 에 남지 않게, 코덱스 검토 화면 틀 M11). */
export async function sha256(text: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
/** 받은 자료의 지문(전체 교체 시각·삭제 기록·조각 열쇠·받은 시각·줄 수). 내용 전체를 글로 바꾸지 않는다. */
const partsSig = (c: Captures) => Object.keys(c).sort().map((s) => [s, c[s].at, c[s].removed, Object.keys(c[s].parts).sort().map((k) => [k, c[s].parts[k].at, c[s].parts[k].rows.length, ...(c[s].parts[k].put ? [c[s].parts[k].put] : [])])]);

/** 확장에서 자료를 받았을 때만 올린다(확장이 없는 기기에서 빈 자료로 덮지 않게). */
let lastSentSig = "";
let lastSent: { extension: Captures; small: string } | null = null;
export async function saveToCloud(a: { extension: Captures; uploads: Captures; now: Date; post?: Post; reportEdits?: Record<string, unknown>; checkFixes?: Record<string, unknown>; settings?: Record<string, unknown>; savedAt?: SavedAt; transferLog?: LogEntry[] }): Promise<CloudResult | null> {
  // 빈 기기는 건너뛰되 정상 재수집으로 마지막 조각을 뺀 사실은 보낸다.
  if (partCount(a.extension) + partCount(a.uploads) === 0 &&
      !Object.values(a.extension).some(s => s.at && Object.keys(s.removed ?? {}).length)) return null;
  // 확장에서 받은 자료(20MB 남짓)가 같은 객체이고 올린 파일·직접 정한 값도 같으면 큰 글로 바꾸지도 않는다(2026-12-04: 열 때·화면 옮길 때 0.65초씩 듦).
  const small = JSON.stringify([a.uploads, a.reportEdits ?? null, a.checkFixes ?? null, a.settings ?? null, a.savedAt ?? null, a.transferLog ?? null]);
  if (!a.post && lastSent && lastSent.extension === a.extension && lastSent.small === small) return { ok: true, saved: false, at: a.now.toISOString() };
  // 사이트를 새로 열어도: 조각마다 받은 시각·줄 수와 위 값들이 이 브라우저에서 마지막으로 올려 성공한 것과 같으면 다시 만들지도 보내지도 않는다
  // (확장이 다시 모으면 그 조각의 받은 시각이 바뀌어 올린다). 2026-12-04: 열 때마다 20MB 를 글로 바꾸고 압축해 보내느라 0.55초.
  const quick = a.post ? "" : await sha256(JSON.stringify([partsSig(a.extension), small]));
  if (quick && readSent() === quick) { lastSent = { extension: a.extension, small }; return { ok: true, saved: false, at: a.now.toISOString() }; }
  const json = JSON.stringify(makeBackup({ extension: a.extension, uploads: a.uploads, now: a.now, reportEdits: a.reportEdits, checkFixes: a.checkFixes, settings: a.settings, savedAt: a.savedAt, transferLog: a.transferLog }));
  // 바로 앞에 올려 성공한 것과 내용(만든 시각 빼고)이 같으면 다시 보내지 않는다. 예전: 화면을 열 때마다 같은 백업 전체를 3번 보냄(2026-12-02 점검 24).
  const sig = json.replace(/"madeAt":"[^"]*"/, "");
  if (!a.post && sig === lastSentSig) return { ok: true, saved: false, at: a.now.toISOString() };
  const body = await gzip(json);
  try {
    const r = await (a.post ?? defaultPost)(body);
    const j = (await r.json().catch(() => null)) as { saved?: boolean; same?: boolean; error?: string } | null;
    if (r.status !== 200) return { ok: false, error: j?.error || `응답 ${r.status}` };
    if (!j || j.error || !(j.saved === true || (j.saved === false && j.same === true))) {
      return { ok: false, error: "저장 결과를 확인할 수 없습니다" };
    }
    if (!a.post) { lastSentSig = sig; lastSent = { extension: a.extension, small }; writeSent(quick); }
    return { ok: true, saved: !!j.saved, at: a.now.toISOString() };
  } catch (e) {
    return { ok: false, error: whyFailed(e) };
  }
}

/** 첫 화면 한 줄. */
export function cloudLine(r: CloudResult | null, timeText: string): string {
  if (!r) return "";
  if (!r.ok) return `내 구글 클라우드에 올리지 못했습니다(${r.error}). 자료는 이 PC에 그대로 있습니다.`;
  return r.saved ? `내 구글 클라우드에 올렸습니다(${timeText}).` : `내 구글 클라우드 자료와 같습니다(${timeText} 확인).`;
}

/** 올려 둔 최신 자료를 읽는다(제안 2: 확장이 없는 기기의 읽기 전용 보기). 서버 /api/latest, 본인 로그인만. */
export type CloudView = { ok: true; backup: Backup } | { ok: false; error: string };
export async function loadCloudView(get: () => Promise<{ status: number; text: () => Promise<string> }> = () => fetch("/api/latest", { credentials: "same-origin" })): Promise<CloudView> {
  try {
    const r = await get();
    if (r.status !== 200) return { ok: false, error: r.status === 404 ? "올려 둔 자료가 없습니다" : `응답 ${r.status}` };
    const b = readBackup(await r.text());
    return b.ok ? { ok: true, backup: b.backup } : { ok: false, error: b.error };
  } catch (e) {
    return { ok: false, error: String((e as Error).message ?? e) };
  }
}

/** 읽기 전용 보기에서 저장소 값 대신 쓸 것: 백업에 든 본인이 정한 값(설정·대표 보고 고친 값·점검에서 정한 것). */
export function viewValues(b: Backup, keys: { edits: string; fixes: string }): Map<string, unknown> {
  // 백업에서 지워진 설정이 이 기기의 예전 값으로 채워지지 않도록 빈 키도 명시한다.
  const m = new Map<string, unknown>(BACKUP_KEYS.map(k => [k, b.settings?.[k]]));
  m.set(UPLOADS, b.uploads);
  m.set(SAVED_AT_KEY, b.savedAt);
  if (b.reportEdits) m.set(keys.edits, b.reportEdits);
  if (b.checkFixes) m.set(keys.fixes, b.checkFixes);
  if (b.transferLog) m.set(TRANSFER_KEY, b.transferLog);
  return m;
}

/** 읽기 전용 저장소: 백업 대상은 백업 값만, 쓰기는 메모리에만(이 기기 저장소도 클라우드도 바꾸지 않는다).
 *  이 기기만의 열쇠(DEVICE_KEYS: 못 보낸 일지 등)는 보기에서도 이 기기에 읽고 쓴다(메모리에만 두면 창을 닫을 때 사라진다). */
export function viewBackend<B extends Backend>(disk: B): B & { viewOnly(values: Map<string, unknown>): void; isView(): boolean } {
  let mem: Map<string, unknown> | null = null;
  const local = (k: string) => !mem || Object.hasOwn(DEVICE_KEYS, k);
  const overlay: Backend = {
    get: async (k: string) => (mem?.has(k) ? structuredClone(mem.get(k)) : disk.get(k)),
    set: async (k: string, v: unknown) => { if (local(k)) await disk.set(k, v); else mem!.set(k, structuredClone(v)); },
  };
  return { ...disk, ...overlay,
    atomic: (keys: string[], change: Parameters<NonNullable<Backend["atomic"]>>[1]) => changeStored(keys.every(local) ? disk : overlay, keys, change),
    viewOnly(values: Map<string, unknown>) { mem = new Map(values); },
    isView: () => mem !== null,
  };
}
