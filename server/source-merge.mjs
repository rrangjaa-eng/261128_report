// 받은 자료(확장이 모은 것·올린 엑셀)를 두 기기 사이에서 조각별로 합치는 규칙 한 벌.
// 서버 저장(cloudsave.mjs), 사이트를 열 때(web/src/cloudFresh.ts), 확장에 채울 때(extension/src/background.js)가 함께 쓴다.
import { isObj } from "./worklog.mjs";

const partsOf = (s) => (isObj(s?.parts) ? s.parts : {});
/** 견줄 시각: 백업에서 되돌린 조각은 되돌린 때(put), 나머지는 받은 때(at). 화면에 보이는 받은 때는 at 그대로다. */
export const stamp = (p) => String(p?.put || p?.at || "");
/** 자료의 가장 늦은 시각: 조각들의 시각과, 확장이 자료를 통째로 바꾼 시각(at, 조각이 0개여도 남음 — 코덱스 검토 서버 H03) 가운데 늦은 것. */
export const newestAt = (s) => [String(s?.at ?? ""), ...Object.values(partsOf(s)).map(stamp)].sort().at(-1) ?? "";

/** 지문으로 쓰는 해시(sha256 16진수) 앞 글자 수. */
export const SIG_LEN = 12;
/** 자료 하나의 지문 글자(조각 이름·시각·통째로 받은 때·뺀 기록). 서버와 사이트가 같은 글자를 해시해 견준다. */
export function sigText(s) {
  const sorted = (o) => Object.entries(isObj(o) ? o : {}).sort(([a], [b]) => (a < b ? -1 : 1));
  return JSON.stringify([sorted(partsOf(s)).map(([k, p]) => [k, p?.at ?? "", ...(p?.put ? [p.put] : [])]), s?.at ?? "", sorted(s?.removed)]);
}

/** 한 자리에 여러 해(앞 세 해까지, 확장 keepsYear)를 두는 자료. 받는 것은 그해 조각뿐이라, 통째로 받은 때(at)가 다른 해 조각까지 새로 받았다는 뜻이 아니다. */
const MANY_YEARS = new Set(["wehago_card", "wehago_journal_prev", "wehago_trial_balance_prev", "wehago_bs", "wehago_surplus", "wehago_payroll", "wehago_staff", "wehago_biz_income", "wehago_other_income", "wehago_wht_filings"]);
/** 올해 자리에서 작년 자리로 옮겨 두는 자료(확장 yearSave 와 같은 짝). */
const MOVED = [["wehago_journal", "wehago_journal_prev", "위하고 작년 분개장"], ["wehago_trial_balance", "wehago_trial_balance_prev", "위하고 작년 말 시산표"]];
const byYear = (name) => MANY_YEARS.has(name) || MOVED.some(([cur]) => cur === name);
/** 조각 열쇠에 적힌 해(없으면 0). 확장(auto-lib cardYearOf)과 사이트(profile.ts)도 이것을 쓴다. */
export const partYear = (k) => +(/(?:^|&)(?:start_date|ac_start_date|dt_from|year)=(\d{4})/.exec(k)?.[1] ?? 0);
/** 새해에도 남겨 둘 예전 해인가: 가장 늦은 해(last)의 앞 세 해. 1월에 작년 보고를 내면 그 보고의 재작년이 3년 전이다(사용자 2026-12-27). 해마다 받는 자료 모두 이 규칙 하나. */
export const keepsYear = (y, last) => !!y && y < last && y >= last - 3;
/** 백업에서 되돌린 자료인가(조각마다 put = at): 없는 조각은 받은 적이 없는 것이 아니라 되돌리며 뺀 것이다. */
const isBack = (s) => { const ps = Object.values(partsOf(s)); return !!s?.at && !!ps.length && ps.every((p) => p.put === s.at); };
/** 조각 열쇠의 기간 [첫날, 끝날]. 날짜가 없으면 그해 전체로 본다. */
const span = (k) => [/(?:start_date|ac_start_date|dt_from)=(\d{8})/.exec(k)?.[1] ?? "", /(?:end_date|search_date|dt_to)=(\d{8})/.exec(k)?.[1] ?? "99999999"];
/** 조각 k 의 기간을 모두 덮는 같은 해 조각을 가장 늦게 받은 때(덮는 조각이 없으면 undefined: 받은 때가 적히지 않은 조각의 빈 글과 견줘도 「받았다」가 되지 않게). 한 달만 조회한 조각은 그해 전체를 다시 받은 것이 아니다(2026-12-29: 한 달 조회 하나 때문에 다른 PC가 늦게 받은 작년 장부 전체를 버렸다). */
const gotSpan = (s, k) => { const y = partYear(k), [a, b] = span(k); return Object.entries(partsOf(s)).filter(([q]) => partYear(q) === y && span(q)[0] <= a && span(q)[1] >= b).map(([, p]) => stamp(p)).sort().at(-1); };
/** 자료 by 를 따라 조각을 뺄 때 적는 시각(got = 합친 결과): 되돌린 때나 그해를 다시 받은 때가 조각보다 늦으면 그때(합친 뒤에는 그 까닭을 알 수 없어, 늦은 기록으로 알아본다). */
const goneAt = (name, by, k, p, got) => (by?.removed?.[k] > stamp(p) ? by.removed[k] : byYear(name) ? [stamp(p), isBack(by) ? by.at : "", ...(partYear(k) ? [gotSpan(by, k) ?? "", gotSpan(got, k) ?? ""] : [])].sort().at(-1) : stamp(p));
/**
 * 버리는 쪽(s)이 조각 k 의 해를 그 조각(p)보다 늦게 받은 적이 없는가 → 그러면 버리지 못한다(2026-12-29: 작년 카드 조각이 없거나 옛것인 PC가 1월에 올해 것을 받자 클라우드의 작년 12월 사용분이 사라질 뻔함).
 * 앞 세 해보다 오래된 해와 백업으로 되돌린 자료는 전처럼 버린다. 뺀 기록에 적힌 조각은 일부러 뺀 것이다(기록이 이 조각보다 앞서면 이 조각은 모르고 뺀 것).
 * 카드는 뺀 기록이 그 조각의 시각 그대로면 따르지 않는다: 확장 0.11.45 까지는 올해 것을 받으면 작년 조각을 뺐다. 카드의 조각을 일부러 빼는 것은 같은 해를 다시 받을 때와 되돌릴 때(더 늦은 시각으로 적힘)뿐이다.
 */
function neverGot(name, s, k, p, last) {
  const y = MANY_YEARS.has(name) ? partYear(k) : 0, removed = isObj(s?.removed) && Object.hasOwn(s.removed, k) ? s.removed[k] : null;
  if (!y || (y !== last && !keepsYear(y, last)) || isBack(s)) return false;
  if (gotSpan(s, k) >= stamp(p)) return false;
  return removed === null || removed < stamp(p) || (name === "wehago_card" && removed === stamp(p));
}

/**
 * 같은 자료 둘을 조각별로 합친다: 최신본 조각이 더 늦은 것이면 그것을. 한쪽에만 있는 조각은 다른 쪽이 일부러 뺀 것이 아니면 남긴다.
 * 뺀 조각은 removed{조각: 뺀 조각의 시각(stamp)}으로 적는다 — 뺀 기록에 있는 조각은, 뺀 쪽이 자료를 통째로 받은 때(at)보다
 * 늦게 다른 PC가 받은 것만 남긴다(자료를 통째로 늦게 받은 쪽의 조각 모음을 따른다). 그보다 앞서 받은 같은 조각은 되살리지 않는다(두 번 세지 않게).
 * 「언제나 뺌」이면 뺀 기록이 그 PC에 남는 동안 다른 PC가 새로 받은 조각이 저장마다 생겼다 없어진다(검토 2026-12-17).
 * 뺀 기록이 없으면 통째로 받은 때를 본다: 통째로 받은 쪽에 없고 그보다 앞서 받은 조각은 버린다. 통째로 받은 적 없는 쪽(at 없음)은
 * 조각 하나만 새로 조회했을 수 있으므로, 통째로 받은 쪽의 조각을 버리지 못한다(2026-12-28 카드 엑셀 조각이 빠졌다).
 * 둘 다 통째로 받았으면 늦게 받은 쪽의 조각 모음을 따른다: 앞서 받은 쪽에 없다고 버리지 않는다. 해가 바뀔 때 작년 자리로 옮긴 조각은
 * 받은 때가 한 해 전이라 앞선 최신본의 at 보다 이를 수 있다(2026-12-28 검토, 거래처별 초기이월).
 * 둘 다 at 이 없는 예전 자료만 보낸 쪽의 가장 늦은 시각을 통째로 받은 때로 본다.
 */
export function mergeSource(sent, latest, name = "") {
  const sp = partsOf(sent), lp = partsOf(latest), last = Math.max(0, ...Object.keys(sp).map(partYear), ...Object.keys(lp).map(partYear));
  const sr = isObj(sent?.removed) ? sent.removed : null, lr = isObj(latest?.removed) ? latest.removed : null;
  const sentAt = String(sent?.at || newestAt(sent)), latestAt = String(latest?.at || newestAt(latest));
  // 어느 쪽이 보냈든 이전에 뺀 바로 그 조각은 버린다. 뺀 뒤에 다시 받은 조각만 남긴다.
  const deleted = (removed, at, k, p) => !!removed && Object.hasOwn(removed, k) && (removed[k] === stamp(p) || (!at && !p.put) || stamp(p) <= at);
  const dropLatest = (k, b) => sr ? deleted(sr, sentAt, k, b) : (sent?.at || !latest?.at) && !(latest?.at > sent?.at) && stamp(b) <= sentAt;
  const dropSent = (k, a) => deleted(lr, latestAt, k, a) || (!!latest?.at && (!sent?.at || (!lr && sent.at <= latest.at)) && stamp(a) <= latest.at);
  // 여기서 뺀 조각도 뺀 기록에 적는다: 사이트가 합친 것을 서버가 다시 합칠 때 되살아나지 않게.
  const parts = {}, gone = {};
  let kept = 0;
  for (const k of [...Object.keys(lp), ...Object.keys(sp).filter((k) => !Object.hasOwn(lp, k))]) {
    const a = Object.hasOwn(sp, k) ? sp[k] : undefined, b = Object.hasOwn(lp, k) ? lp[k] : undefined;
    if (a && !b && dropSent(k, a) && !neverGot(name, latest, k, a, last)) { gone[k] = [latest, a]; continue; }
    if (b && !a && dropLatest(k, b) && !neverGot(name, sent, k, b, last)) { gone[k] = [sent, b]; continue; }
    if (b && (!a || stamp(b) > stamp(a))) { parts[k] = b; kept++; }
    else if (a) parts[k] = a;
  }
  const source = { ...sent, parts };
  const removed = { ...lr };   // 같은 조각을 양쪽이 뺐으면 늦은 기록(앞선 기록을 남기면 그 사이에 받은 조각이 다음에 합칠 때 되살아난다)
  for (const [k, at] of Object.entries(sr ?? {})) if (!(removed[k] > at)) removed[k] = at;
  for (const [k, [by, p]] of Object.entries(gone)) { const at = goneAt(name, by, k, p, source); if (!(removed[k] > at)) removed[k] = at; }
  for (const k of Object.keys(parts)) delete removed[k];
  if (Object.keys(removed).length) source.removed = removed;
  else delete source.removed;
  if (latest?.at && latest.at > (sent?.at ?? "")) source.at = latest.at;
  return { source, kept };
}

/** 올린 엑셀 한 종류를 파일마다 합친다: 양쪽 파일을 모두 두고 같은 이름은 늦게 올린 것. 지운 파일은 removed{이름: 지운 때}보다 앞서 올린 것만 뺀다. */
export function mergeUploaded(sent, latest) {
  const sp = partsOf(sent), lp = partsOf(latest), removed = { ...latest?.removed };
  for (const [k, at] of Object.entries(sent?.removed ?? {})) if (!(removed[k] > at)) removed[k] = at;
  const parts = {};
  let kept = 0;
  for (const k of new Set([...Object.keys(lp), ...Object.keys(sp)])) {
    const a = Object.hasOwn(sp, k) ? sp[k] : undefined, b = Object.hasOwn(lp, k) ? lp[k] : undefined;
    const fromLatest = !!b && (!a || stamp(b) > stamp(a)), p = fromLatest ? b : a;
    if (Object.hasOwn(removed, k) && stamp(p) <= removed[k]) continue;
    delete removed[k];
    parts[k] = p;
    if (fromLatest) kept++;
  }
  const { removed: _, ...rest } = sent;
  return { source: { ...rest, parts, ...(Object.keys(removed).length ? { removed } : {}) }, kept };
}

/**
 * 해가 바뀐 뒤: 새해 것을 먼저 받은 PC는 자기가 갖고 있던 작년 것만 작년 자리로 옮겼다. 다른 PC의 올해 자리에 더 늦게 받은 작년 것이 있으면
 * 합칠 때 버리지 않고 작년 자리에 둔다(2026-12-29 재검토: 12월 말에 다른 PC에서 받은 분개장이 사라질 뻔함).
 */
function movePrevYear(ext, sides) {
  for (const [cur, prev, label] of MOVED) {
    const now = ext[cur], last = Math.max(0, ...Object.keys(partsOf(now)).map(partYear));
    if (!last) continue;
    for (const [i, s] of sides.entries()) for (const [k, p] of Object.entries(partsOf(s[cur]))) {
      const y = partYear(k), at = stamp(p);
      if (Object.hasOwn(now.parts, k) || !keepsYear(y, last) || now.removed?.[k] > at || isBack(sides[1 - i][cur])) continue;
      if ([ext, ...sides].some((x) => Object.values(partsOf(x[prev])).some((q) => q.put >= at))) continue;   // 그 뒤에 작년 자리를 백업으로 되돌렸으면 되돌린 그대로
      const to = ext[prev] ?? { label, parts: {} };
      if (to.removed?.[k] >= at || [to, ...sides.map((x) => x[prev])].some((x) => gotSpan(x, k) >= at)) continue;
      const { [k]: _, ...removed } = to.removed ?? {};
      ext[prev] = { ...to, parts: { ...to.parts, [k]: p } };
      if (Object.keys(removed).length) ext[prev].removed = removed; else delete ext[prev].removed;
    }
  }
}

/** 초기이월 목록의 기수(열쇠의 gisu). 없으면 0. */
const gisuOf = (s) => Math.max(0, ...Object.keys(partsOf(s)).map((k) => +(/(?:^|&)gisu=(\d+)/.exec(k)?.[1] ?? 0)));
/**
 * 초기이월은 목록과 계정별 거래처 값이 한 묶음이다. 거래처 값의 열쇠에는 기수가 없어 조각별로만 합치면 앞 기수의 거래처 값이 새 기수에 섞인다.
 * 두 쪽의 기수가 다르면 거래처 값은 고른 목록의 쪽을 따르고, 작년 자리에는 바로 앞 기수 묶음 가운데 늦게 받은 것을 통째로 둔다.
 */
function mergeOpenings(ext, sides) {
  const [O, T, OP, TP] = ["wehago_opening", "wehago_opening_trade", "wehago_opening_prev", "wehago_opening_trade_prev"], g = gisuOf(ext[O]);
  if (!g) return;
  /** 자료의 조각을 이 모음으로 바꾸고, 빠진 조각은 뺀 기록에 적는다. */
  const put = (name, parts, label) => {
    const was = ext[name], removed = { ...was?.removed };
    for (const s of [was, ...sides.map((x) => x[name])]) for (const [k, p] of Object.entries(partsOf(s))) if (!(removed[k] > stamp(p))) removed[k] = stamp(p);
    for (const k of Object.keys(parts)) delete removed[k];
    ext[name] = { label, ...was, parts };
    if (Object.keys(removed).length) ext[name].removed = removed; else delete ext[name].removed;
  };
  const same = sides.filter((s) => gisuOf(s[O]) === g);
  if (same.length === 1 && sides.every((s) => gisuOf(s[O]))) put(T, partsOf(same[0][T]), "위하고 거래처별초기이월(계정별 거래처)");
  // 되돌리며 비운 작년 자리는 그대로 둔다.
  const emptied = sides.map((s) => s[OP]).filter((s) => s?.at && !Object.keys(partsOf(s)).length).map((s) => s.at).sort().at(-1) ?? "";
  const packs = sides.flatMap((s) => [[s[OP], s[TP]], [s[O], s[T]]]).filter(([o]) => gisuOf(o) === g - 1 && newest(o) > emptied);
  const best = packs.reduce((m, x) => (!m || later(x, m) ? x : m), null);
  if (!best || (gisuOf(ext[OP]) === g - 1 && packs.length < 2)) return;
  put(OP, partsOf(best[0]), "위하고 작년 거래처별초기이월");
  put(TP, partsOf(best[1]), "위하고 작년 거래처별초기이월(계정별 거래처)");
}
const newest = (s) => Object.values(partsOf(s)).map(stamp).sort().at(-1) ?? "";
const later = ([o, t], [mo, mt]) => (newest(o) === newest(mo) ? newest(t) > newest(mt) : newest(o) > newest(mo));

/** 한 기기의 자료 전체({extension, uploads})에 최신본을 합친다. 한쪽에만 있는 자료는 남긴다(그 자료를 아직 받지 않은 PC가 지우지 않게).
 *  자료 순서는 최신본을 따른다(같은 내용이면 지문도 같게). kept: 보낸 것과 달라진 자료 이름. */
export function mergeSources(sent, latest) {
  const out = { extension: {}, uploads: {}, kept: [] }, names = new Set();
  for (const side of ["extension", "uploads"]) {
    const S = isObj(sent?.[side]) ? sent[side] : {}, L = isObj(latest?.[side]) ? latest[side] : {};
    for (const src of new Set([...Object.keys(L), ...Object.keys(S)])) {
      if (!Object.hasOwn(L, src)) { out[side][src] = S[src]; continue; }
      if (!Object.hasOwn(S, src)) { out[side][src] = L[src]; names.add(src); continue; }
      const { source, kept } = (side === "uploads" ? mergeUploaded : mergeSource)(S[src], L[src], src);
      out[side][src] = source;
      // 옛 확장의 평소 조회는 삭제 표시와 같은 번호의 조각을 함께 보낼 수 있다. 실제로 빠진 조각이 있어도 달라진 자료다.
      if (kept || sigText(source) !== sigText(S[src])) names.add(src);
    }
    if (side === "extension") {
      movePrevYear(out.extension, [S, L]);
      mergeOpenings(out.extension, [S, L]);
      for (const src of Object.keys(out.extension)) if (out.extension[src] !== S[src] && sigText(out.extension[src]) !== sigText(S[src])) names.add(src);
    }
  }
  out.kept = [...names];
  return out;
}

/** 백업(target)으로 되돌린 자료: 조각마다 되돌린 때(put)를 적고, 지금(current) 있으나 백업에 없는 조각은 뺀 기록으로 남긴다.
 *  그래야 되돌리기 전의 최신본과 다시 견주어도 되돌린 그대로다. 받은 때(at)는 화면에 보이므로 바꾸지 않는다. */
export function restoredSources(target, current, at, side) {
  const out = {};
  for (const src of new Set([...Object.keys(target), ...Object.keys(current)])) {
    const t = Object.hasOwn(target, src) ? target[src] : null, c = Object.hasOwn(current, src) ? current[src] : null;
    const parts = Object.fromEntries(Object.entries(partsOf(t)).map(([k, p]) => [k, { ...p, put: at }]));
    const removed = { ...c?.removed, ...t?.removed };
    // 되돌린 때로 적는다. 조각의 시각보다 늦은 기록이라, 새해 받기가 작년 조각을 자리만 비운 기록(조각의 시각 그대로)과 구분된다.
    for (const k of Object.keys(partsOf(c))) removed[k] = at;
    for (const k of Object.keys(parts)) delete removed[k];
    const { removed: _, ...rest } = t ?? c;
    out[src] = { ...rest, ...(side === "extension" ? { at } : {}), parts, ...(Object.keys(removed).length ? { removed } : {}) };
  }
  return out;
}
