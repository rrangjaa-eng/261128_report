// 회사 서류 주고받기(server/docs.mjs, 본인 버킷 docs/). 파일은 이 브라우저에 남기지 않는다.
import { DOC_MAX, type DocKind } from "../../../server/doc-kinds.mjs";
import { askServer, askWith } from "../askServer";
import { sizeText, type DocFile } from "./sheet";

/** 파일 크기 한도(글). */
export const MAX_TEXT = sizeText(DOC_MAX);

async function answer(r: Response): Promise<Record<string, unknown>> {
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(j?.error ?? `서버 답 ${r.status}`);
  if (!j) throw new Error("서버 답을 읽지 못했습니다. 사이트를 새로고침해 주세요");
  return j;
}
export async function listDocs(fetchFn: typeof fetch = askServer): Promise<DocFile[]> {
  const j = await answer(await fetchFn("/api/docs", { headers: { accept: "application/json" } }));
  if (!Array.isArray(j.docs)) throw new Error("서버의 서류 목록 모양이 이상합니다");
  return j.docs as DocFile[];
}
export async function sendDoc(d: { kind: DocKind; date: string; file: File }, fetchFn: typeof fetch = askWith(300_000)): Promise<void> {
  const q = new URLSearchParams({ kind: d.kind, date: d.date, name: d.file.name });
  await answer(await fetchFn(`/api/docs?${q}`, { method: "POST", headers: { "x-report-save": "1", "content-type": "application/octet-stream" }, body: d.file }));
}
/** 보냈는데 답을 못 받았나(시간 초과·끊김). 올라갔을 수 있어 그대로 다시 올리면 같은 서류가 둘이 된다. */
export const maybeSent = (e: unknown): boolean => e instanceof TypeError || (e as Error)?.name === "TimeoutError";
/** 보내기 전 확인(없으면 null). 내용까지 보는 것은 서버. */
export function checkFile(f: Pick<File, "name" | "size">): string | null {
  if (!/\.(pdf|png|jpe?g)$/i.test(f.name)) return "PDF, PNG, JPG 파일만 올릴 수 있습니다.";
  if (!f.size) return "빈 파일입니다.";
  return f.size > DOC_MAX ? `${MAX_TEXT}보다 큰 파일은 올릴 수 없습니다.` : null;
}
