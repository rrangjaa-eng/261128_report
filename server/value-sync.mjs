// 공통 충돌 판정. 복구는 빈 칸만 채운다. 동기화는 칸마다 수정 시각·삭제 표시를 함께 이동한다.
import { isObj } from "./worklog.mjs";

export function pickSide(lv, ls, cv, cs) {
  if (ls && cs) {
    if (ls.at !== cs.at) return cs.at > ls.at ? "cloud" : "local";
    if (!!ls.del !== !!cs.del) return cs.del ? "cloud" : "local";
    // 같은 밀리초에는 어느 쪽을 먼저 읽어도 동일한 값을 선택한다.
    return JSON.stringify(cv) > JSON.stringify(lv) ? "cloud" : "local";
  }
  if (ls) return "local";
  return lv === undefined && (cs || cv !== undefined) ? "cloud" : "local";
}

export function mergeCells(local, cloud, prefix, lt, ct, times, restoreAt) {
  let n = 0;
  const deleted = restoreAt ? [] : Object.keys(ct).filter(p => ct[p].del && p.startsWith(prefix)).map(p => p.slice(prefix.length));
  for (const k of new Set([...Object.keys(local), ...Object.keys(cloud), ...deleted])) {
    const path = prefix + k;
    const lv = Object.hasOwn(local,k) ? local[k] ?? undefined : undefined;
    const cv = Object.hasOwn(cloud,k) ? cloud[k] ?? undefined : undefined;
    const cs = ct[path];
    if (restoreAt) {
      if (lv !== undefined || cv === undefined) continue;
      times[path] = {at:restoreAt};
    } else {
      if (pickSide(lv, lt[path], cv, cs) !== "cloud") continue;
      if (cs) times[path] = cs; else delete times[path];
    }
    if (JSON.stringify(lv) === JSON.stringify(cv)) continue;
    if (cv === undefined) delete local[k];
    else Object.defineProperty(local,k,{value:cv,writable:true,enumerable:true,configurable:true});
    n++;
  }
  return n;
}

// 같은 날이라도 지급 한 건마다 별도 시각을 쓴다. 날짜 단위 시각은 구버전과 호환하기 위해 유지한다.
export function payoutMembers(checks) {
  const out = {};
  for (const [day, group] of Object.entries(checks ?? {})) {
    if (!/^\d{8}$/.test(day)) continue;
    for (const kind of ["off","add"]) {
      if (!Array.isArray(group?.[kind])) continue;
      for (const key of group[kind]) if (typeof key === "string" && key) out[day+"/"+kind+"/"+key] = true;
    }
  }
  return out;
}

export function mergePayouts(local, cloud, lt, ct, times) {
  const a = payoutMembers(local), b = payoutMembers(cloud);
  const days = new Set([...Object.keys(local ?? {}), ...Object.keys(cloud ?? {})]);
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  const detailedDays = new Map([[lt,new Set()], [ct,new Set()]]);
  for (const stamps of [lt,ct]) for (const p of Object.keys(stamps)) {
    if (/^p:\d{8}\/(off|add)\/.+/.test(p)) {
      keys.add(p.slice(2));
      detailedDays.get(stamps).add(p.slice(2,10));
    }
    if (/^s:payoutChecks\/\d{8}$/.test(p)) days.add(p.slice(-8));
  }
  const result = {};
  for (const day of days) {
    const path = "s:payoutChecks/"+day;
    if (ct[path] && (!lt[path] || ct[path].at > lt[path].at)) times[path] = ct[path];
  }
  for (const key of [...keys].sort()) {
    const day = key.slice(0,8), kind = key.slice(9,12), id = key.slice(13);
    const path = "p:"+key, group = "s:payoutChecks/"+day;
    // 개별 변경을 기록하는 기기의 날짜 삭제는 다른 기기의 줄을 삭제할 권한이 없다.
    const stamp = (stamps, value) => stamps[path] ??
      (value || (stamps[group]?.del && !detailedDays.get(stamps).has(day)) ? stamps[group] : undefined);
    const ls = stamp(lt,a[key]), cs = stamp(ct,b[key]);
    const useCloud = pickSide(a[key],ls,b[key],cs) === "cloud";
    const winner = useCloud ? cs : ls;
    if (winner) times[path] = winner;
    if ((useCloud ? b : a)[key] && !winner?.del) (result[day] ??= {off:[],add:[]})[kind].push(id);
  }
  // 구버전이 보는 날짜 표시도 병합 결과와 일치시킨다.
  for (const day of days) {
    const path = "s:payoutChecks/" + day;
    const stamp = times[path];
    if (stamp) times[path] = result[day] ? { at: stamp.at } : { at: stamp.at, del: true };
  }
  return result;
}

// 법인세 연말 추정 기록은 한 달에 한 줄이고 지우지 않는다. 목록 통째로 한쪽을 고르면 다른 기기의 달이 사라지므로 달마다 합친다.
// 같은 달은 나중 날 것, 같은 날이면 나중에 저장한 쪽(ls·cs = 양쪽 목록의 고친 시각). keepLocal(지난 시점 되살리기)이면 지금 있는 달은 그대로 두고 없는 달만 채운다.
export const EST_LOG = "closing-estlog";
export function mergeEstLog(local, cloud, ls, cs, keepLocal = false) {
  const months = new Map();
  for (const [list, stamp] of [[local, ls], [cloud, cs]]) for (const e of Array.isArray(list) ? list : []) {
    if (!isObj(e)) continue;
    const id = e.year + "/" + e.month, old = months.get(id);
    const item = { e, rank: [String(e.day ?? ""), stamp?.at ?? "", JSON.stringify(e)] };
    const i = old ? item.rank.findIndex((x, n) => x !== old.rank[n]) : 0;
    if (!old || (!(keepLocal && list === cloud) && i >= 0 && item.rank[i] > old.rank[i])) months.set(id, item);
  }
  return [...months.values()].map(x => x.e).sort((a, b) => a.year - b.year || String(a.month).localeCompare(String(b.month)));
}

// 서버는 전송된 본문을 바탕으로 최신본에만 있거나 더 최근인 변경을 보존한다.
// 시각 없는 옛 설정은 기존 업로드 의미를 유지한다.
export function mergeStamped(sent, latest) {
  const times = {...sent.savedAt};
  const settings = {...sent.settings}, checkFixes = {...sent.checkFixes}, reportEdits = {...sent.reportEdits};
  const incoming = latest?.savedAt ?? {};
  for (const [path, stamp] of Object.entries(incoming)) {
    if (!isObj(stamp) || typeof stamp.at !== "string" || !stamp.at) continue;
    if (path.startsWith("p:") || path.startsWith("s:payoutChecks/")) continue;
    const match = /^(s|f):([^/]+)(?:\/(.+))?$/.exec(path);
    let target, source, key;
    if (path.startsWith("e:")) {
      target=reportEdits; source=latest.reportEdits; key=path.slice(2);
    } else if (match) {
      const [,kind,field,sub] = match;
      if (Object.hasOwn(Object.prototype,field)) continue;
      const dst = kind === "s" ? settings : checkFixes;
      const src = kind === "s" ? latest.settings : latest.checkFixes;
      if (sub === undefined) { target=dst; source=src; key=field; }
      else {
        if (dst[field] === sent[kind === "s" ? "settings" : "checkFixes"]?.[field]) dst[field] = {...dst[field]};
        target=dst[field]; source=src?.[field]; key=sub;
      }
    } else continue;
    if (!isObj(target) || Object.hasOwn(Object.prototype,key)) continue;
    const cv = source && Object.hasOwn(source,key) ? source[key] : undefined;
    if (cv === undefined && !stamp.del) continue;
    if (pickSide(target[key],times[path],cv,stamp) !== "cloud") continue;
    times[path] = stamp;
    if (stamp.del) delete target[key]; else target[key] = cv;
  }
  if (settings.payoutChecks || latest?.settings?.payoutChecks || Object.keys(incoming).some(p=>p.startsWith("p:") || p.startsWith("s:payoutChecks/"))) {
    const checks = mergePayouts(settings.payoutChecks,latest?.settings?.payoutChecks,sent.savedAt ?? {},incoming,times);
    if (Object.keys(checks).length) settings.payoutChecks=checks; else delete settings.payoutChecks;
  }
  if (Array.isArray(settings[EST_LOG]) || Array.isArray(latest?.settings?.[EST_LOG])) {
    settings[EST_LOG] = mergeEstLog(sent.settings?.[EST_LOG], latest?.settings?.[EST_LOG], sent.savedAt?.["s:" + EST_LOG], incoming["s:" + EST_LOG]);
  }
  const out = {...sent};
  for (const [k,v] of Object.entries({settings,checkFixes,reportEdits,savedAt:times})) {
    if (Object.keys(v).length || sent[k]) out[k]=v;
  }
  return out;
}
