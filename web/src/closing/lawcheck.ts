// 근거 조문 확인: 우리 서버(/api/law)가 국가법령정보센터에서 받아 준다. 보내는 것은 법령 이름·조문 번호뿐.
export type ArticleRef = { law: string; jo: number; sub?: number };
export type Article = { status: number; law: string; jo: number; sub: number; title: string; mst: string;
  effective: string; text: string; hash: string; fetchedAt: string };
export type ArticleResult = ({ ok: true } & Article) | { ok: false; reason: string };

export function articleLabel(ref: ArticleRef): string {
  return `${ref.law} 제${ref.jo}조${ref.sub ? "의" + ref.sub : ""}`;
}

export async function fetchArticle(ref: ArticleRef, fetchImpl: typeof fetch = fetch): Promise<ArticleResult> {
  const q = new URLSearchParams({ law: ref.law, jo: String(ref.jo), sub: String(ref.sub ?? 0) });
  try {
    const r = await fetchImpl("/api/law?" + q);
    const body = await r.json();
    if (!r.ok || body?.status !== 200) return { ok: false, reason: body?.error || `서버 응답 ${r.status}` };
    return { ok: true, ...(body as Article) };
  } catch {
    return { ok: false, reason: "조문을 받지 못함(연결 또는 응답 오류)" };
  }
}

export function compareArticle(saved: { hash: string; effective: string } | undefined, got: { hash: string }): "처음 받음" | "그대로" | "바뀜" {
  if (!saved) return "처음 받음";
  return saved.hash === got.hash ? "그대로" : "바뀜";
}
