// 근거 조문 확인: 먼저 사이트 서버(/api/law, 등록한 사이트 주소로)에 묻고, 못 받으면 확장(이 PC)에 묻는다.
// 어느 쪽이든 보내는 것은 법령 이름·조문 번호(와 OC)뿐.
import { askWith, needsLogin, whyFailed } from "../askServer";
/** 서버가 법령 사이트에 여러 번 물을 수 있어 넉넉히 기다린다. */
const askLaw = askWith(90_000);
export type ArticleRef = { law: string; jo: number; sub?: number };
export type Article = { status: number; law: string; jo: number; sub: number; title: string; mst: string;
  effective: string; text: string; hash: string; fetchedAt: string };
export type ArticleResult = ({ ok: true } & Article) | { ok: false; reason: string };
export type Ask = (msg: unknown) => Promise<{ ok: true; value: unknown } | { ok: false; error: string }>;

export function articleLabel(ref: ArticleRef): string {
  return `${ref.law} 제${ref.jo}조${ref.sub ? "의" + ref.sub : ""}`;
}

async function lawOc(fetchImpl: typeof fetch) {
  const r = await fetchImpl("/api/law-oc");
  return r.ok ? String((await r.json())?.oc ?? "") : "";
}

export async function fetchArticle(ref: ArticleRef, deps: { ask: Ask; fetchImpl?: typeof fetch }): Promise<ArticleResult> {
  const fetchImpl = deps.fetchImpl ?? askLaw;
  const sub = ref.sub ?? 0;
  let reason = "조문을 받지 못함(연결 또는 응답 오류)";
  try {
    const r = await fetchImpl("/api/law?" + new URLSearchParams({ law: ref.law, jo: String(ref.jo), sub: String(sub) }));
    const body = await r.json();
    if (r.ok && body?.status === 200) return { ok: true, ...(body as Article) };
    reason = body?.error || `서버 응답 ${r.status}`;
  } catch (e) { if (needsLogin(e)) reason = whyFailed(e); }   // 확장으로
  // 서버가 못 받으면 확장이 이 PC 에서(PC IP 를 등록한 경우)
  try {
    const oc = await lawOc(fetchImpl);
    if (!oc) return { ok: false, reason };
    const a = await deps.ask({ type: "law", law: ref.law, jo: ref.jo, sub, oc });
    const body = a.ok ? (a.value as Partial<Article> | undefined) : undefined;
    if (body?.status === 200) return { ok: true, ...(body as Article) };
  } catch { /* 서버 이유를 보인다 */ }
  return { ok: false, reason };
}

/** 위 조문을 번호로 부르는 시행령·시행규칙 조문(server/lawwatch.mjs delegated). none: 없는 아래 법령(예: 상법 시행규칙). */
export type Delegated = { law: string; jo: number; sub: number; title: string; effective: string; text: string };
export type DelegatedResult = { ok: true; items: Delegated[]; none: string[]; cut: boolean; hash: string } | { ok: false; reason: string };

export async function fetchDelegated(ref: ArticleRef, deps: { ask: Ask; fetchImpl?: typeof fetch }): Promise<DelegatedResult> {
  const fetchImpl = deps.fetchImpl ?? askLaw;
  const sub = ref.sub ?? 0;
  type Body = { status?: number; error?: string; items?: Delegated[]; none?: string[]; cut?: boolean; hash?: string };
  const good = (b: Body | undefined): DelegatedResult | null =>
    b?.status === 200 && Array.isArray(b.items) ? { ok: true, items: b.items, none: b.none ?? [], cut: !!b.cut, hash: String(b.hash ?? "") } : null;
  let reason = "시행령·시행규칙을 받지 못함(연결 또는 응답 오류)";
  try {
    const r = await fetchImpl("/api/law-delegated?" + new URLSearchParams({ law: ref.law, jo: String(ref.jo), sub: String(sub) }));
    const body = (await r.json()) as Body;
    const g = r.ok ? good(body) : null;
    if (g) return g;
    reason = body?.error || `서버 응답 ${r.status}`;
  } catch (e) { if (needsLogin(e)) reason = whyFailed(e); }   // 확장으로
  try {
    const oc = await lawOc(fetchImpl);
    if (!oc) return { ok: false, reason };
    const a = await deps.ask({ type: "law-delegated", law: ref.law, jo: ref.jo, sub, oc });
    const g = a.ok ? good(a.value as Body) : null;
    if (g) return g;
  } catch { /* 서버 이유를 보인다 */ }
  return { ok: false, reason };
}

export function compareArticle(saved: { hash: string; effective: string } | undefined, got: { hash: string }): "처음 받음" | "그대로" | "바뀜" {
  if (!saved) return "처음 받음";
  return saved.hash === got.hash ? "그대로" : "바뀜";
}
