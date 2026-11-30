// 근거 조문 확인: 법령정보센터는 등록한 IP 에서만 받으므로 확장이 이 PC 에서 받는다.
// 서버(/api/law-oc)에서는 OC 만 받고, 확장에 보내는 것은 법령 이름·조문 번호·OC 뿐.
export type ArticleRef = { law: string; jo: number; sub?: number };
export type Article = { status: number; law: string; jo: number; sub: number; title: string; mst: string;
  effective: string; text: string; hash: string; fetchedAt: string };
export type ArticleResult = ({ ok: true } & Article) | { ok: false; reason: string };
export type Ask = (msg: unknown) => Promise<{ ok: true; value: unknown } | { ok: false; error: string }>;

export function articleLabel(ref: ArticleRef): string {
  return `${ref.law} 제${ref.jo}조${ref.sub ? "의" + ref.sub : ""}`;
}

export async function fetchArticle(ref: ArticleRef, deps: { ask: Ask; fetchImpl?: typeof fetch }): Promise<ArticleResult> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  let oc: string;
  try {
    const r = await fetchImpl("/api/law-oc");
    oc = r.ok ? String((await r.json())?.oc ?? "") : "";
  } catch { return { ok: false, reason: "사이트 서버에 연결하지 못함" }; }
  if (!oc) return { ok: false, reason: "서버에 법령정보센터 아이디(LAW_OC)가 없음" };
  const a = await deps.ask({ type: "law", law: ref.law, jo: ref.jo, sub: ref.sub ?? 0, oc });
  if (!a.ok) return { ok: false, reason: "조문은 확장 프로그램(0.6.1 이상)이 이 PC 에서 받습니다 — 확장을 켜 주세요" };
  const body = a.value as Partial<Article> & { error?: string } | undefined;
  if (!body || typeof body.status !== "number") return { ok: false, reason: "확장 프로그램을 0.6.1 으로 바꿔 주세요(지금 것은 조문 받기를 모름)" };
  if (body.status !== 200) return { ok: false, reason: body.error || `확장 응답 ${body.status}` };
  return { ok: true, ...(body as Article) };
}

export function compareArticle(saved: { hash: string; effective: string } | undefined, got: { hash: string }): "처음 받음" | "그대로" | "바뀜" {
  if (!saved) return "처음 받음";
  return saved.hash === got.hash ? "그대로" : "바뀜";
}
