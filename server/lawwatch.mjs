// 국가법령정보센터 Open API 로 조문 받기. 보내는 것은 법령 이름·조문 번호(와 OC)뿐 — 회사 자료는 절대 안 보낸다.
// 센터는 OC 에 등록한 IP 또는 도메인에서 온 요청만 받는다. 사이트 서버(Cloud Run)는 IP 가 고정이 아니므로
// 등록한 사이트 주소를 Referer 로 실어 보낸다(referer). 확장(이 PC)도 같은 코드를 쓴다(PC IP 를 등록한 경우).
// ※ 작성 때 law.go.kr 접속이 막혀 실제 응답 모양은 확인 못 함 — 응답 읽기는 너그럽게 짰다.
const sha256 = async (s) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))]
  .map((b) => b.toString(16).padStart(2, "0")).join("");

const BASE = "https://www.law.go.kr/DRF/";
// 법률마다 시행령·시행규칙도 받는다(사용자 2026-12-02: 모든 조문은 시행령까지 대조). 없는 것(상법 시행규칙 등)은 검색에서 못 찾음으로 끝난다.
export const BASE_LAWS = ["법인세법", "조세특례제한법", "소득세법", "상법", "지방세법", "국민건강보험법", "노인장기요양보험법", "농어촌특별세법"];
export const LAWS = BASE_LAWS.flatMap((l) => [l, `${l} 시행령`, `${l} 시행규칙`]);
/** 아래 법령: 법률 → 시행령·시행규칙, 시행령 → 시행규칙. */
export function lowerLaws(law) {
  const base = law.replace(/ (시행령|시행규칙)$/, "");
  if (law.endsWith(" 시행규칙")) return [];
  if (law.endsWith(" 시행령")) return [`${base} 시행규칙`];
  return [`${base} 시행령`, `${base} 시행규칙`];
}
/** 아래 법령 글이 위 조문을 부르는 모양: 시행령·시행규칙은 법률을 「법 제29조의8」, 시행령을 「영 제26조의8」로 부른다.
 *  「같은 법 제○조」(바로 앞에 적은 다른 법)와 「소득세법 제○조」처럼 이름이 붙은 것은 뺀다. */
export function citeRe(level, jo, sub) {
  return new RegExp(`(?<![가-힣」])(?<!같은\\s?)${level}\\s*제${jo}조${sub ? `의${sub}` : ""}(?!\\d|의\\d)`);
}
const MAX_DELEGATED = 40;

const SEARCH_PAGES = 10;
const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const squash = (s) => String(s ?? "").replace(/\s/g, "");

// 응답 JSON 안의 모든 객체.
function* walk(o) {
  if (Array.isArray(o)) for (const v of o) yield* walk(v);
  else if (o && typeof o === "object") { yield o; for (const v of Object.values(o)) yield* walk(v); }
}

// 조문 글: 조문단위 안의 조문내용·항내용·호내용·목내용만 (부칙·개정문·제개정이유 등은 뺌).
// 조문단위가 여럿이면 조문번호·조문가지번호가 요청과 같은 것만. 번호가 없으면 그대로 받는다.
const ARTICLE_KEYS = new Set(["조문내용", "항내용", "호내용", "목내용"]);
function texts(o, jo, sub) {
  const units = [];
  for (const d of walk(o)) if (d["조문단위"] !== undefined) units.push(...[d["조문단위"]].flat());
  // 글 머리 "제7조의4(" 또는 "제55조(" 로도 맞춘다(가지번호 칸이 없거나 이름이 다를 때).
  const head = new RegExp(`^\\s*제${jo}조${sub ? `의${sub}` : ""}(?![의\\d])`);
  const byNo = (u) => Number(u["조문번호"]) === jo && Number(u["조문가지번호"] ?? 0) === sub;
  const byHead = (u) => typeof u["조문내용"] === "string" && head.test(u["조문내용"]);
  const objs = units.filter((u) => u && typeof u === "object");
  let mine = objs.filter((u) => u["조문번호"] === undefined || byNo(u));
  if (!mine.some((u) => u["조문내용"] !== undefined)) mine = objs.filter(byHead);
  else if (objs.some(byHead)) mine = mine.filter((u) => u["조문번호"] === undefined || byHead(u) || !u["조문내용"]);
  return mine.map(unitText).filter(Boolean).join("\n");
}

/** 조문단위 하나의 글(조문·항·호·목 내용). */
function unitText(u) {
  const out = [];
  for (const d of walk(u)) for (const [k, v] of Object.entries(d)) {
    if (!ARTICLE_KEYS.has(k)) continue;
    if (typeof v === "string") out.push(v);
    else if (Array.isArray(v) && v.every((x) => typeof x === "string")) out.push(v.join(" "));
  }
  return out.map((x) => x.trim()).filter(Boolean).join("\n");
}

// 못 찾았을 때 알릴 것: 받은 칸 이름(값 없이, 3단계까지)과 센터가 준 안내 글(result·msg·message).
function describe(o) {
  const names = new Set(), notes = [];
  const go = (v, depth) => {
    if (Array.isArray(v)) { v.slice(0, 3).forEach((x) => go(x, depth)); return; }
    if (!v || typeof v !== "object" || depth > 3) return;
    for (const [k, x] of Object.entries(v)) {
      names.add(k);
      if (/^(result|msg|message|error|오류)/i.test(k) && typeof x === "string") notes.push(x.slice(0, 120));
      go(x, depth + 1);
    }
  };
  go(o, 1);
  return `${notes.length ? `센터 안내: ${notes.join(" / ")} · ` : ""}받은 칸: ${[...names].slice(0, 15).join(", ") || "없음"}`;
}

// 오늘(ymd) 시행 중인 것 = 시행일자 ≤ 오늘 중 가장 늦은 것. 없으면 가장 이른 것.
function inForce(cands, ymd) {
  const ok = cands.filter((c) => c.effective && c.effective <= ymd);
  if (ok.length) return ok.reduce((a, b) => (b.effective > a.effective ? b : a));
  return cands.reduce((a, b) => ((b.effective || "99999999") < (a.effective || "99999999") ? b : a), cands[0]);
}

export function makeLawProxy({ oc, fetchImpl = fetch, now = () => Date.now(), ttlMs = 12 * 3600e3, referer = "" }) {
  const cache = new Map(), whole = new Map();
  const getJson = async (path, params) => {
    const r = await fetchImpl(BASE + path + "?" + new URLSearchParams({ OC: oc, target: "law", type: "JSON", ...params }),
      referer ? { headers: { Referer: referer } } : {});
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r.json();
  };
  // 시행일은 한국 날짜로 비교한다.
  const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date(now())).replace(/-/g, "");

  /** 법령 이름 → 오늘 시행 중인 판(MST·시행일). 못 찾으면 { error } (status 403·404). */
  async function findLaw(law) {
    // 검색은 이름에 그 글자가 들어간 법령을 모두 준다(「상법」 → 통상법·해상법·상법 시행령 …).
    // 이름이 꼭 같은 것이 첫 쪽에 없을 수 있으므로 쪽을 넘기며 찾는다(한 쪽 100건, 최대 SEARCH_PAGES 쪽).
    const cands = [];
    let found;
    for (let page = 1; page <= SEARCH_PAGES; page++) {
      found = await getJson("lawSearch.do", { query: law, display: "100", page: String(page) });
      let items = 0, total = NaN;
      for (const d of walk(found)) {
        if (d["totalCnt"] !== undefined) total = Number(d["totalCnt"]);
        if (d["법령명한글"] === undefined && d["법령명"] === undefined) continue;
        items++;
        const mst = d["법령일련번호"] ?? d["MST"];
        if (squash(d["법령명한글"] ?? d["법령명"]) === squash(law) && mst)
          cands.push({ mst: String(mst), effective: String(d["시행일자"] ?? "") });
      }
      if (cands.length || items < 100 || (Number.isFinite(total) && page * 100 >= total)) break;
    }
    if (!cands.length && [...walk(found)].some((d) => /검증에\s*실패/.test(String(d.result ?? d.msg ?? ""))))
      return { status: 403, error: "법령정보센터가 이 요청을 허용하지 않음 — open.law.go.kr 에서 이 OC 에 사이트 주소(도메인)나 이 PC 의 공인 IP 를 등록해 주세요 (" + describe(found) + ")" };
    if (!cands.length) return { status: 404, error: `법령 검색에서 '${law}'을 찾지 못함 (${describe(found)})` };
    return { pick: inForce(cands, today()) };
  }

  async function lookup({ law, jo, sub = 0 }) {
    if (!LAWS.includes(law) || !isInt(jo, 1, 9999) || !isInt(sub, 0, 99)) return { status: 400, error: "허용되지 않은 조문 요청" };
    if (!oc) return { status: 503, error: "LAW_OC 없음" };
    const key = `${law}|${jo}|${sub}`;
    const hit = cache.get(key);
    if (hit && now() - hit.at < ttlMs) return hit.result;
    let result;
    try {
      const f = await findLaw(law);
      if (!f.pick) return f;
      const pick = f.pick;
      const JO = String(jo).padStart(4, "0") + String(sub).padStart(2, "0");
      const art = await getJson("lawService.do", { MST: pick.mst, JO });
      const text = texts(art, jo, sub);
      if (!text) return { status: 404, error: `조문 받기에서 글을 찾지 못함 (MST ${pick.mst}, JO ${JO} · ${describe(art)})` };
      result = { status: 200, law, jo, sub, title: `제${jo}조${sub ? "의" + sub : ""}`, mst: pick.mst,
        effective: pick.effective, text, hash: await sha256(text),
        fetchedAt: new Date(now()).toISOString() };
    } catch {
      return { status: 502, error: "법령정보센터 응답을 읽지 못함" };
    }
    cache.set(key, { at: now(), result });
    return result;
  }

  /** 법령 전체의 조문들(조문여부가 「전문」인 장·절 제목은 뺌). 없는 법령(상법 시행규칙 등)은 null. */
  async function articlesOf(law) {
    const hit = whole.get(law);
    if (hit && now() - hit.at < ttlMs) return hit.result;
    const f = await findLaw(law);
    let result;
    if (f.status === 404) result = null;
    else if (!f.pick) throw Object.assign(new Error(f.error), { result: f });
    else {
      const all = await getJson("lawService.do", { MST: f.pick.mst });
      const units = [];
      for (const d of walk(all)) if (d["조문단위"] !== undefined) units.push(...[d["조문단위"]].flat());
      const arts = [];
      for (const u of units) {
        if (!u || typeof u !== "object" || u["조문여부"] === "전문") continue;
        const text = unitText(u);
        const m = /^\s*제(\d+)조(?:의(\d+))?/.exec(String(u["조문내용"] ?? ""));
        const jo = Number(u["조문번호"] ?? m?.[1]), sub = Number(u["조문가지번호"] ?? m?.[2] ?? 0);
        if (text && Number.isInteger(jo) && jo > 0) arts.push({ jo, sub: Number.isInteger(sub) ? sub : 0, text });
      }
      result = { mst: f.pick.mst, effective: f.pick.effective, arts };
    }
    whole.set(law, { at: now(), result });
    return result;
  }

  /**
   * 위 조문을 번호로 부르는 아래 법령 조문들(사용자 2026-12-02: 모든 조문은 시행령까지 대조).
   * 법률 제N조 → 시행령에서 「법 제N조」를 부르는 조문, 시행규칙에서 「법 제N조」나 그 시행령 조문(「영 제M조」)을 부르는 조문.
   * 시행령 제N조 → 시행규칙에서 「영 제N조」를 부르는 조문. 이름이 아니라 조문 번호로만 잇는다.
   */
  lookup.delegated = async function delegated({ law, jo, sub = 0 }) {
    if (!LAWS.includes(law) || !isInt(jo, 1, 9999) || !isInt(sub, 0, 99)) return { status: 400, error: "허용되지 않은 조문 요청" };
    if (!oc) return { status: 503, error: "LAW_OC 없음" };
    const isAct = !/ (시행령|시행규칙)$/.test(law);
    const items = [], none = [];
    try {
      let decreeHits = isAct ? [] : [{ jo, sub }];
      for (const lower of lowerLaws(law)) {
        const got = await articlesOf(lower);
        if (!got) { none.push(lower); continue; }
        const res = [];
        if (lower.endsWith(" 시행령")) res.push(citeRe("법", jo, sub));
        else {
          if (isAct) res.push(citeRe("법", jo, sub));
          for (const h of decreeHits) res.push(citeRe("영", h.jo, h.sub));
        }
        const hits = got.arts.filter((a) => res.some((re) => re.test(a.text)));
        if (lower.endsWith(" 시행령")) decreeHits = hits;
        for (const a of hits) items.push({ law: lower, jo: a.jo, sub: a.sub, title: `제${a.jo}조${a.sub ? "의" + a.sub : ""}`,
          mst: got.mst, effective: got.effective, text: a.text });
      }
    } catch (e) {
      return e?.result ?? { status: 502, error: "법령정보센터 응답을 읽지 못함" };
    }
    const cut = items.length > MAX_DELEGATED;
    const kept = items.slice(0, MAX_DELEGATED);
    return { status: 200, law, jo, sub, items: kept, none, cut,
      hash: await sha256(kept.map((a) => `${a.law} ${a.title}\n${a.text}`).join("\n\n")), fetchedAt: new Date(now()).toISOString() };
  };
  return lookup;
}

// OC 마다 하나(캐시 공유). 서비스 워커가 잠들면 캐시는 사라진다 — 괜찮다.
const byOc = new Map();
export function lawForOc(oc) {
  const k = String(oc ?? "");
  if (!byOc.has(k)) byOc.set(k, makeLawProxy({ oc: k }));
  return byOc.get(k);
}
