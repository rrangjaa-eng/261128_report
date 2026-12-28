// 사이트를 열 때 이 PC의 받은 자료와 내 구글 클라우드 최신본을 견주어, 어느 PC에서든 늦게 받은 조각으로 보이게 한다(2026-12-28).
// 먼저 지문(/api/latest-sig)만 견주고, 다를 때만 본문(/api/latest)을 받는다. 합치는 규칙은 서버 저장과 같은 한 벌(server/source-merge.mjs).
import { loadCloudView, sha256, type CloudView } from "./cloud";
import type { Captures } from "./localstore";
import { SIG_LEN, mergeSources, sigText } from "../../server/source-merge.mjs";
import { isObj } from "../../server/worklog.mjs";

export interface Sig { status: number; sha256?: string | null; srcSig?: Record<string, string> | null }
interface Mine { extension: Captures; uploads: Captures }
/** same = 이 PC 자료가 이미 최신, merged = 최신본의 조각을 더함, none = 견줄 최신본 없음, failed = 확인 못 함(이 PC 자료 그대로).
 *  fill = 이 PC 확장에 채울 자료(달라진 것만). */
export interface Fresh extends Mine { state: "same" | "merged" | "none" | "failed"; fill: Captures; error?: string }

const askSig = async (): Promise<Sig> => {
  const r = await fetch("/api/latest-sig", { credentials: "same-origin" });
  return r.status === 200 ? { ...(await r.json() as object), status: 200 } : { status: r.status };
};

function within<T>(p: Promise<T>, ms: number): Promise<T> {
  let t: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<never>((_, no) => { t = setTimeout(() => no(new Error("답이 늦음")), ms); })]).finally(() => clearTimeout(t));
}

async function differs(mine: Mine, srcSig: Sig["srcSig"]): Promise<boolean> {
  if (!isObj(srcSig)) return true;
  for (const [key, sig] of Object.entries(srcSig)) {
    const cut = key.indexOf("/"), side = key.slice(0, cut) as keyof Mine, src = key.slice(cut + 1);
    if (!Object.hasOwn(mine[side] ?? {}, src) || (await sha256(sigText(mine[side][src]))).slice(0, SIG_LEN) !== sig) return true;
  }
  return false;
}

/** 부르면 지문 읽기를 바로 시작하고(이 PC 자료를 읽는 동안 함께), 돌려준 함수에 이 PC 자료를 넣으면 견준 결과를 준다. */
export function makeCloudFresh(o: { sig?: () => Promise<Sig>; body?: () => Promise<CloudView>; onBody?: () => void; sigMs?: number; bodyMs?: number } = {}) {
  let held: { sha: string; data: Mine } | null = null;   // 같은 최신본의 본문을 두 번 받지 않게
  async function latest(sha: string): Promise<Mine> {
    if (held && sha && held.sha === sha) return held.data;
    o.onBody?.();
    const v = await within((o.body ?? loadCloudView)(), o.bodyMs ?? 60_000);
    if (!v.ok) throw new Error(v.error);
    held = { sha, data: { extension: v.backup.extension, uploads: v.backup.uploads } };
    return held.data;
  }
  return () => {
    const asked = within((o.sig ?? askSig)(), o.sigMs ?? 5_000).catch((e: unknown) => ({ status: 0, error: String((e as Error)?.message ?? e) }) as Sig & { error?: string });
    return async (mine: Mine): Promise<Fresh> => {
      const keep = (state: Fresh["state"], error?: string): Fresh => ({ ...mine, state, fill: {}, ...(error ? { error } : {}) });
      const s: Sig & { error?: string } = await asked;
      if (s.status === 404 || s.status === 503) return keep("none");
      if (s.status !== 200) return keep("failed", s.error ?? `응답 ${s.status}`);
      try {
        if (!(await differs(mine, s.srcSig))) return keep("same");
        const { extension, uploads, kept } = mergeSources(mine, await latest(String(s.sha256 ?? "")));
        if (!kept.length) return keep("same");
        return { state: "merged", extension, uploads, fill: Object.fromEntries(Object.entries(extension).filter(([k]) => kept.includes(k))) };
      } catch (e) { return keep("failed", String((e as Error)?.message ?? e)); }
    };
  };
}
