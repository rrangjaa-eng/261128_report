// 회사 서류 보관(사용자 요청 2026-12-28): 본인 버킷 docs/<종류>/<서울 시각>-<임의 글자>.<확장자>.
// 올릴 때마다 새 파일로 더하고, 있던 파일은 덮어쓰거나 지우지 않는다. 원래 이름·날짜는 파일의 메타데이터에 함께 넣어 따로 목록을 두지 않는다.
// 서버는 서류 내용이나 이름을 기록(로그)에 쓰지 않고, 버킷 밖으로 보내지 않는다.
import { randomBytes } from "node:crypto";
import { DOC_KINDS, DOC_MAX } from "./doc-kinds.mjs";
import { seoulStamp } from "./seoul.mjs";
import { GCS_API, listNames, mediaUrl } from "./worklog.mjs";

const DIR = "docs/";
const TYPES = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg" };
const ID = new RegExp(`^(${DOC_KINDS.join("|")})/[0-9T-]+-[0-9a-f]{12}\\.(${Object.keys(TYPES).join("|")})$`);

/** 파일 이름이 아니라 앞머리 글자로 가린다(이름만 pdf 인 웹 문서가 사이트 안에서 열리지 않게). */
function extOf(b) {
  if (b.subarray(0, 1024).includes("%PDF-")) return "pdf";
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  return b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) ? "jpg" : null;
}
const goodDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d;

export function makeDocStore({ bucket, token, fetchFn = globalThis.fetch, now = () => new Date() }) {
  const auth = async () => `Bearer ${await token()}`;
  const guard = (run) => async (...a) => { try { return await run(...a); } catch (e) { return { status: 502, error: String(e?.message || e) }; } };
  return {
    max: DOC_MAX,
    /** → {status, docs: [{id, kind, name, date, at, size}]} 새것이 먼저 */
    list: guard(async () => {
      const xs = await listNames({ fetchFn, bucket, auth: await auth(), prefix: DIR, fields: "items(name,size,metadata)", what: "서류 목록 읽기" });
      const docs = xs.flatMap((x) => {
        const id = x.name.slice(DIR.length), m = x.metadata ?? {};
        return ID.test(id) ? [{ id, kind: id.split("/")[0], name: m.title ?? "", date: m.date ?? "", at: m.at ?? "", size: Number(x.size) }] : [];
      });
      return { status: 200, docs: docs.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.id.localeCompare(b.id))) };
    }),
    /** 새 파일로 더한다. body: Buffer → {status, id} */
    add: guard(async ({ kind, name, date, body }) => {
      const title = String(name ?? "").trim().slice(0, 200);
      if (!DOC_KINDS.includes(kind)) return { status: 400, error: "모르는 서류 종류입니다" };
      if (!title) return { status: 400, error: "파일 이름이 없습니다" };
      if (!goodDay(date)) return { status: 400, error: "날짜가 올바르지 않습니다" };
      if (body.length > DOC_MAX) return { status: 413, error: "너무 큽니다" };
      const ext = extOf(body);
      if (!ext) return { status: 415, error: "PDF, PNG, JPG 파일만 올릴 수 있습니다" };
      const t = now(), id = `${kind}/${seoulStamp(t).slice(0, 23).replace(/[:.]/g, "-")}-${randomBytes(6).toString("hex")}.${ext}`;
      // 메타데이터와 파일을 한 번에 보낸다(둘 중 하나만 남는 일이 없게).
      const mark = `doc${randomBytes(16).toString("hex")}`;
      const meta = JSON.stringify({ name: DIR + id, metadata: { title, date, at: t.toISOString() } });
      const data = Buffer.concat([
        Buffer.from(`--${mark}\r\ncontent-type: application/json; charset=utf-8\r\n\r\n${meta}\r\n--${mark}\r\ncontent-type: ${TYPES[ext]}\r\n\r\n`), body, Buffer.from(`\r\n--${mark}--`)]);
      const r = await fetchFn(`${GCS_API}/upload/storage/v1/b/${encodeURIComponent(bucket)}/o?uploadType=multipart&ifGenerationMatch=0`, {
        method: "POST", headers: { authorization: await auth(), "content-type": `multipart/related; boundary=${mark}` }, body: data });
      if (!r.ok) throw new Error(`서류 저장 실패(${r.status})`);
      return { status: 200, id };
    }),
    /** id: list 가 준 것 → {status, type, name, body} */
    file: guard(async (id) => {
      if (!ID.test(id)) return { status: 404, error: "없는 서류입니다" };
      const headers = { authorization: await auth() }, url = mediaUrl(bucket, DIR + id);
      const [m, r] = await Promise.all([fetchFn(url.replace("?alt=media", "?fields=metadata"), { headers }), fetchFn(url, { headers })]);
      if (r.status === 404) return { status: 404, error: "없는 서류입니다" };
      if (!r.ok || !m.ok) throw new Error(`서류 읽기 실패(${r.ok ? m.status : r.status})`);
      const ext = id.split(".").pop();
      return { status: 200, type: TYPES[ext], name: (await m.json()).metadata?.title || `document.${ext}`, body: Buffer.from(await r.arrayBuffer()) };
    }),
  };
}
