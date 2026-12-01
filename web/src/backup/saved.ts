// 본인이 직접 정한 값(점검에서 직접 정한 것·설정·대표 보고 고친 값)을 클라우드(본인 버킷)에서 되살린다.
// 2026-12-01 사용자 「거래처 연결 다 해놨었는데 초기화」: 브라우저 사이트 데이터를 지우자 이 값이 사라졌고,
// 사이트가 빈 값을 다시 올려 최신본도 비었다. 그래서
//  ① 사이트를 열 때 클라우드 최신본에서 이 브라우저에 없는 값을 채운다(이 브라우저 값이 있으면 그것이 우선).
//  ② 「엑셀 올리기·백업」에서 지난 기록 시점을 골라 그때 값을 더한다(지금 값은 지우지 않음).
import type { Backend } from "../localstore";
import { FIXES_KEY, FIX_KINDS, readFixes } from "../calc/fixes";
import { EDITS_KEY, readEdits } from "../report/edits";
import { SETTINGS_KEYS, type SettingKey } from "./settings";

export interface SavedValues { madeAt: string | null; checkFixes: Record<string, unknown>; settings: Record<string, unknown>; reportEdits: Record<string, unknown> }
export interface SavedPoint { name: string; madeAt: string | null; counts: { fixes: Record<string, number>; settings: string[]; edits: number } }
export interface MergeResult { fixes: number; settings: string[]; edits: number }

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const empty = (v: unknown) => v === undefined || v === null || (isObj(v) && !Object.keys(v).length) || (Array.isArray(v) && !v.length);

/** 클라우드 값을 이 브라우저 저장소에 더한다. 같은 열쇠는 이 브라우저 값을 그대로 둔다(지우지 않음). */
export async function mergeSaved(b: Backend, v: SavedValues): Promise<MergeResult> {
  const out: MergeResult = { fixes: 0, settings: [], edits: 0 };
  // 점검에서 직접 정한 것: 종류마다 건별로 더함
  const cur = readFixes(await b.get(FIXES_KEY).catch(() => null)), add = readFixes(v.checkFixes);
  for (const k of FIX_KINDS) for (const [key, x] of Object.entries(add[k])) if (!(key in cur[k])) { (cur[k] as Record<string, unknown>)[key] = x; out.fixes++; }
  if (out.fixes) await b.set(FIXES_KEY, cur);
  // 설정: 이 브라우저에 없거나 빈 것만
  for (const k of Object.keys(SETTINGS_KEYS) as SettingKey[]) {
    if (!Object.hasOwn(v.settings, k) || empty(v.settings[k])) continue;
    if (!empty(await b.get(k).catch(() => undefined))) continue;
    await b.set(k, v.settings[k]); out.settings.push(SETTINGS_KEYS[k]);
  }
  // 대표 보고 고친 값: 칸마다 더함
  const ce = readEdits(await b.get(EDITS_KEY).catch(() => null)) as Record<string, unknown>, ae = readEdits(v.reportEdits) as Record<string, unknown>;
  for (const [key, x] of Object.entries(ae)) if (!(key in ce)) { ce[key] = x; out.edits++; }
  if (out.edits) await b.set(EDITS_KEY, ce);
  return out;
}

export const mergedAny = (r: MergeResult) => r.fixes + r.settings.length + r.edits > 0;

/** 서버에서 값 받기(name 없으면 최신본). 서버가 없거나 실패하면 null. */
export async function fetchSaved(name = "", fetchFn: typeof fetch = fetch): Promise<SavedValues | null> {
  try {
    const r = await fetchFn(`/api/saved-values${name ? `?name=${encodeURIComponent(name)}` : ""}`, { headers: { accept: "application/json" } });
    if (!r.ok) return null;
    const j = await r.json();
    return { madeAt: typeof j.madeAt === "string" ? j.madeAt : null, checkFixes: isObj(j.checkFixes) ? j.checkFixes : {}, settings: isObj(j.settings) ? j.settings : {}, reportEdits: isObj(j.reportEdits) ? j.reportEdits : {} };
  } catch { return null; }
}

export async function fetchPoints(fetchFn: typeof fetch = fetch): Promise<SavedPoint[] | string> {
  try {
    const r = await fetchFn("/api/saved-points", { headers: { accept: "application/json" } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return String(j.error ?? r.status);
    return Array.isArray(j.points) ? j.points : [];
  } catch (e) { return String((e as Error).message ?? e); }
}

const FIX_NAME: Record<string, string> = { trades: "거래처 잇기", projects: "프로젝트 잇기", payDates: "지급요청일", planPairs: "자금계획 짝", vouchers: "출금 전표 짝", seen: "확인함" };
/** 목록 한 줄 설명: 「거래처 잇기 93 · 확인함 7 · 결산 질문 답」 */
export function describePoint(p: SavedPoint): string {
  const f = Object.entries(p.counts.fixes).filter(([, n]) => n > 0).map(([k, n]) => `${FIX_NAME[k] ?? k} ${n}건`);
  const s = p.counts.settings.map((k) => SETTINGS_KEYS[k as SettingKey] ?? k);
  return [...f, ...s, ...(p.counts.edits ? [`대표 보고 고친 값 ${p.counts.edits}칸`] : [])].join(" · ") || "직접 정한 값 없음";
}
