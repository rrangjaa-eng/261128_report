// 공통 충돌 판정. 복구는 빈 칸만 채운다. 동기화는 칸마다 수정 시각·삭제 표시를 함께 이동한다.
import { isObj } from "./worklog.mjs";

// 시각 있는 쪽이 시각 없는 쪽을 이긴다: 시각이 없으면 시각을 적기 전(2026-12-02)에 저장한 옛 값이다.
// 2026-12-28 오래 안 쓴 PC의 옛 값이 새 결산 답·보고 보관본을 덮어 「이미 있는 값 우선」을 버렸다.
export function pickSide(lv, ls, cv, cs) {
  // 값 없이 시각만 남은 칸은 언제 무엇이 바뀌었는지 알려 주지 않는다(지움은 del 로 따로 적는다).
  if (lv === undefined && !ls?.del) ls = undefined;
  if (cv === undefined && !cs?.del) cs = undefined;
  if (ls && cs) {
    if (ls.at !== cs.at) return cs.at > ls.at ? "cloud" : "local";
    if (!!ls.del !== !!cs.del) return cs.del ? "cloud" : "local";
    // 같은 밀리초에는 어느 쪽을 먼저 읽어도 동일한 값을 선택한다.
    return JSON.stringify(cv) > JSON.stringify(lv) ? "cloud" : "local";
  }
  if (ls) return "local";
  if (cs) return "cloud";
  return lv === undefined && cv !== undefined ? "cloud" : "local";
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

// 안쪽이 다시 해·지급일로 나뉘는 설정과 그 묶음 칸(「*」는 아무 이름). 묶음 통째로 한쪽을 고르면 다른 기기에서 고친 칸이 사라지므로
// 묶음 안의 칸까지 펴서 「byYear/2026/hcYouth」 꼴 주소로 견준다. 묶음 이름에는 「/」가 없다(해·지급일·정해진 이름).
const GROUPS = {
  teamTargets: ["*"], "closing-rules": ["*"], transferSplits: ["*"],
  "closing-answers": ["byYear", "byYear/*"], reportExtras: ["on"],
};
const isGroup = (key, path) => (Object.hasOwn(GROUPS,key) ? GROUPS[key] : [])
  .some(g => g === path || (g.endsWith("*") && path.startsWith(g.slice(0,-1)) && !path.slice(g.length-1).includes("/")));

/** 설정 한 개를 칸 주소 → 값으로 편다. 묶음이 없는 설정은 바깥 칸 그대로다. */
export function flatCells(key, value) {
  const out = {};
  const walk = (o, prefix) => {
    for (const [k,v] of Object.entries(o)) {
      const path = prefix + k;
      if (isObj(v) && isGroup(key,path)) walk(v, path+"/");
      else Object.defineProperty(out,path,{value:v,writable:true,enumerable:true,configurable:true});
    }
  };
  if (isObj(value)) walk(value,"");
  return out;
}

function setCell(key, obj, path, value) {
  let at = obj, from = 0;
  for (let i = path.indexOf("/"); i > 0 && isGroup(key,path.slice(0,i)); i = path.indexOf("/",from)) {
    const name = path.slice(from,i);
    if (Object.hasOwn(Object.prototype,name)) return;
    if (!isObj(at[name])) { if (value === undefined) return; at[name] = {}; }
    at = at[name]; from = i+1;
  }
  const name = path.slice(from);
  if (value === undefined) delete at[name];
  else Object.defineProperty(at,name,{value,writable:true,enumerable:true,configurable:true});
}

// 예전 기록은 묶음에만 시각이 있다. 값이 있는 칸은 그 시각을 물려받고, 묶음을 지운 표시는 칸 기록이 없을 때만 그 안의 칸을 지운 것으로 본다.
function cellStamps(key, prefix, paths, flat, stamps) {
  const mine = Object.keys(stamps).filter(p => p.startsWith(prefix)).map(p => p.slice(prefix.length));
  const out = {};
  for (const p of mine) if (!isGroup(key,p) || Object.hasOwn(flat,p) || stamps[prefix+p].del) out[prefix+p] = stamps[prefix+p];
  for (const path of paths) {
    if (out[prefix+path]) continue;
    for (let i = path.lastIndexOf("/"); i > 0; i = path.lastIndexOf("/",i-1)) {
      const group = path.slice(0,i), stamp = stamps[prefix+group];
      if (!stamp || !isGroup(key,group)) continue;
      if (flat[path] != null ? !stamp.del : stamp.del && !mine.some(p => p.startsWith(group+"/"))) out[prefix+path] = stamp;
      break;
    }
  }
  return out;
}

/** 객체인 설정 한 개를 칸마다 합친다(local 을 고치고 바뀐 칸 수를 돌려준다). stampedOnly: 클라우드 쪽은 시각 있는 칸만 받는다. */
export function mergeSetting(key, local, cloud, lt, ct, times, { restoreAt, stampedOnly } = {}) {
  const prefix = `s:${key}/`;
  if (!Object.hasOwn(GROUPS,key) && !stampedOnly) return mergeCells(local,cloud,prefix,lt,ct,times,restoreAt);
  const lf = flatCells(key,local), cf = flatCells(key,cloud), before = {...lf};
  const paths = new Set([...Object.keys(lf),...Object.keys(cf),
    ...[lt,ct].flatMap(t => Object.keys(t).filter(p => p.startsWith(prefix)).map(p => p.slice(prefix.length)))].filter(p => !isGroup(key,p)));
  const ls = cellStamps(key,prefix,paths,lf,lt), cs = cellStamps(key,prefix,paths,cf,ct);
  if (stampedOnly) for (const p of Object.keys(cf)) if (!cs[prefix+p]) delete cf[p];
  Object.assign(times,ls);
  const n = mergeCells(lf,cf,prefix,ls,cs,times,restoreAt);
  for (const p of new Set([...Object.keys(before),...Object.keys(lf)])) {
    if (JSON.stringify(before[p]) !== JSON.stringify(lf[p])) setCell(key,local,p,lf[p]);
  }
  // 칸마다 실제로 쓴 시각을 적었으므로 묶음 시각은 버린다. 남겨 두면 시각 없는 다른 칸이 그 시각을 얻는다. 묶음을 지운 표시는 비어 있는 동안만 둔다.
  const left = Object.keys(lf);
  for (const path of Object.keys(times)) {
    const p = path.slice(prefix.length);
    if (path.startsWith(prefix) && isGroup(key,p) && !Object.hasOwn(lf,p) && (!times[path].del || left.some(k => k.startsWith(p+"/")))) delete times[path];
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
// 최신본의 시각 없는 옛 설정은 가져오지 않는다(보낸 쪽이 열 때 이미 합쳤다).
export function mergeStamped(sent, latest) {
  const times = {...sent.savedAt};
  const settings = {...sent.settings}, checkFixes = {...sent.checkFixes}, reportEdits = {...sent.reportEdits};
  const incoming = latest?.savedAt ?? {};
  for (const key of Object.keys(GROUPS)) {
    const mine = settings[key], theirs = latest?.settings?.[key];
    // 양쪽 값이 다 비어도 합친다: 마지막 칸까지 지운 설정은 지움 표시만 남고, 그것을 놓치면 오래된 기기의 값이 되살아난다.
    if (mine !== undefined && mine !== null && !isObj(mine)) continue;
    const obj = structuredClone(mine ?? {});
    if (mergeSetting(key,obj,isObj(theirs) ? theirs : {},sent.savedAt ?? {},incoming,times,{stampedOnly:true})) settings[key] = obj;
  }
  for (const [path, stamp] of Object.entries(incoming)) {
    if (!isObj(stamp) || typeof stamp.at !== "string" || !stamp.at) continue;
    if (path.startsWith("p:") || path.startsWith("s:payoutChecks/")) continue;
    const match = /^(s|f):([^/]+)(?:\/(.+))?$/.exec(path);
    let target, source, key;
    if (path.startsWith("e:")) {
      target=reportEdits; source=latest.reportEdits; key=path.slice(2);
    } else if (match) {
      const [,kind,field,sub] = match;
      if (Object.hasOwn(Object.prototype,field) || (kind === "s" && sub !== undefined && Object.hasOwn(GROUPS,field))) continue;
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
