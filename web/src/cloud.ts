// 모은 자료를 본인 구글 클라우드 버킷에 둔다(서버 /api/save, 본인 로그인만).
// Claude 가 읽기 전용 계정으로 직접 확인하려는 것. 내용은 「백업 파일 받기」와 같다(계좌는 은행·끝 4자리만, 거래처계좌.csv 는 안 올림).
import type { Captures } from "./localstore";
import { makeBackup } from "./backup/format";

export type CloudResult = { ok: true; saved: boolean; at: string } | { ok: false; error: string };

type Post = (body: Blob) => Promise<{ status: number; json: () => Promise<unknown> }>;

const defaultPost: Post = (body) => fetch("/api/save", {
  method: "POST", body, headers: { "content-type": "application/gzip", "x-report-save": "1" }, credentials: "same-origin",
});

async function gzip(text: string): Promise<Blob> {
  const s = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Response(s).blob();
}

const count = (c: Captures) => Object.values(c).reduce((n, s) => n + Object.keys(s.parts).length, 0);

/** 확장에서 자료를 받았을 때만 올린다(확장이 없는 기기에서 빈 자료로 덮지 않게). */
export async function saveToCloud(a: { extension: Captures; uploads: Captures; now: Date; post?: Post; reportEdits?: Record<string, unknown>; checkFixes?: Record<string, unknown>; settings?: Record<string, unknown> }): Promise<CloudResult | null> {
  if (count(a.extension) + count(a.uploads) === 0) return null;
  const body = await gzip(JSON.stringify(makeBackup({ extension: a.extension, uploads: a.uploads, now: a.now, reportEdits: a.reportEdits, checkFixes: a.checkFixes, settings: a.settings })));
  try {
    const r = await (a.post ?? defaultPost)(body);
    const j = (await r.json().catch(() => ({}))) as { saved?: boolean; error?: string };
    if (r.status !== 200) return { ok: false, error: j.error || `응답 ${r.status}` };
    return { ok: true, saved: !!j.saved, at: a.now.toISOString() };
  } catch (e) {
    return { ok: false, error: String((e as Error).message ?? e) };
  }
}

/** 첫 화면 한 줄. */
export function cloudLine(r: CloudResult | null, timeText: string): string {
  if (!r) return "";
  if (!r.ok) return `내 구글 클라우드에 올리지 못했습니다(${r.error}). 자료는 이 PC에 그대로 있습니다.`;
  return r.saved ? `내 구글 클라우드에 올렸습니다(${timeText}).` : `내 구글 클라우드 자료와 같습니다(${timeText} 확인).`;
}
