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

/** 설정 값이 「없음」인지(없거나 빈 객체·빈 목록). */
export const emptyValue = v => v === undefined || v === null || (isObj(v) && !Object.keys(v).length) || (Array.isArray(v) && !v.length);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// 안쪽이 다시 해·지급일로 나뉘는 설정과 그 묶음 칸(「*」는 아무 이름). 묶음 통째로 한쪽을 고르면 다른 기기에서 고친 칸이 사라지므로
// 묶음 안의 칸까지 펴서 「byYear/2026/hcYouth」 꼴 주소로 견준다. 묶음 이름에는 「/」가 없다(해·지급일·정해진 이름).
const GROUPS = {
  teamTargets: ["*"], "closing-rules": ["*"], transferSplits: ["*"],
  "closing-answers": ["byYear", "byYear/*"], reportExtras: ["on", "order"],
};
// 본인이 줄을 하나씩 넣고 지우는 목록(""는 설정 자체가 목록). 줄 하나가 칸 하나이고 주소는 줄의 id 다(「manualOut/<id>」, 「watchNotes/subsidy/<id>」).
// 통째로 견주면 두 기기에서 한 줄씩 넣었을 때 한쪽이 사라진다(2026-12-28). 새 목록이 빠지면 backup/lists.test.ts 가 막는다.
const LISTS = { manualOut: [""], watchNotes: ["*"], reportExtras: ["dates"] };
const listed = (table, key, path) => (Object.hasOwn(table,key) ? table[key] : [])
  .some(g => g === path || (g.endsWith("*") && path.startsWith(g.slice(0,-1)) && path && !path.slice(g.length-1).includes("/")));
const isGroup = (key, path) => listed(GROUPS,key,path);
const isList = (key, path) => listed(LISTS,key,path);
const isBox = (key, path) => isGroup(key,path) || isList(key,path);

/** 목록의 줄마다 id 를 붙인다. id 없는 줄(예전에 넣은 것)은 내용이 id 라 어느 기기에서나 같고, 고친 뒤에도 처음 id 를 지닌다. */
export function withIds(list) {
  const rows = list.filter(isObj), own = r => typeof r.id === "string" && r.id !== "";
  const taken = new Set(rows.filter(own).map(r => r.id)), used = new Set();
  return rows.map(r => {
    const base = own(r) ? r.id : Object.values(r).join("|");
    let id = base;
    for (let n = 2; used.has(id) || (!own(r) && taken.has(id)); n++) id = `${base}#${n}`;
    used.add(id);
    return id === r.id ? r : {...r,id};
  });
}

/** 설정 한 개를 칸 주소 → 값으로 편다. 묶음도 목록도 없는 설정은 바깥 칸 그대로다. */
export function flatCells(key, value) {
  const out = {};
  const put = (path, v) => Object.defineProperty(out,path,{value:v,writable:true,enumerable:true,configurable:true});
  const rows = (list, prefix) => { for (const r of withIds(list)) put(prefix+r.id,r); };
  const walk = (o, prefix) => {
    for (const [k,v] of Object.entries(o)) {
      const path = prefix + k;
      if (isObj(v) && isGroup(key,path)) walk(v, path+"/");
      else if (Array.isArray(v) && isList(key,path)) rows(v, path+"/");
      else put(path,v);
    }
  };
  if (isObj(value)) walk(value,"");
  else if (Array.isArray(value) && isList(key,"")) rows(value,"");
  return out;
}

/** 이 설정을 안쪽 칸마다 따로 볼지: 양쪽이 객체(줄마다 견주는 목록이면 목록)이거나 한쪽만 있을 때. */
export function cellMode(key, a, b) {
  const box = isList(key,"") ? Array.isArray : isObj, ok = x => x === undefined || x === null || box(x);
  return (box(a) || box(b)) && ok(a) && ok(b);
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

/** 설정 한 개에서 원하는 칸만 남긴 사본(지난 기록에서 고른 칸만 되돌리기). 목록은 줄마다 가린다. */
export function keepCells(key, value, want) {
  const cells = flatCells(key,value), lists = new Map();
  let out = structuredClone(value);
  for (const p of Object.keys(cells)) {
    const list = listOf(key,p);
    if (list === undefined) { if (!want(p)) setCell(key,out,p,undefined); continue; }
    if (!lists.has(list)) lists.set(list,[]);
    if (want(p)) lists.get(list).push(cells[p]);
  }
  for (const [list,rows] of lists) if (list) setCell(key,out,list,rows); else out = rows;
  return out;
}

/** 칸을 바로 담은 묶음·목록들의 주소(안쪽부터, 설정 자체가 목록이면 끝에 ""). */
function boxesOf(key, path) {
  const out = [];
  for (let i = path.lastIndexOf("/"); i > 0; i = path.lastIndexOf("/",i-1)) if (isBox(key,path.slice(0,i))) out.push(path.slice(0,i));
  return isList(key,"") ? [...out,""] : out;
}
const listOf = (key, path) => boxesOf(key,path).find(p => isList(key,p));
/** 묶음 주소 → 시각을 적는 이름. */
const stampPath = (key, path) => path ? `s:${key}/${path}` : `s:${key}`;

// 예전 기록은 묶음·목록에만 시각이 있다. 값이 있는 칸은 그 시각을 물려받고, 묶음을 지운 표시는 칸 기록이 없을 때만 그 안의 칸을 지운 것으로 본다.
// 목록은 그 시각에 통째로 적은 것이므로, 거기 없는 줄은 그때 없앤 줄이다.
function cellStamps(key, prefix, paths, flat, stamps) {
  const mine = Object.keys(stamps).filter(p => p.startsWith(prefix)).map(p => p.slice(prefix.length));
  const out = {};
  for (const p of mine) if (!isBox(key,p) || Object.hasOwn(flat,p) || stamps[prefix+p].del) out[prefix+p] = stamps[prefix+p];
  for (const path of paths) {
    const own = out[prefix+path], has = flat[path] != null, box = boxesOf(key,path).find(p => stamps[stampPath(key,p)]);
    if (box === undefined) continue;
    const stamp = stamps[stampPath(key,box)];
    // 목록 시각이 줄의 시각보다 늦으면 그 뒤에 예전 코드(배포 전부터 열린 탭)가 목록을 통째로 다시 적은 것이라 늦은 쪽을 쓴다.
    if (own && !(isList(key,box) && stamp.at > own.at)) continue;
    if (isList(key,box)) { if (!has) out[prefix+path] = {at:stamp.at,del:true}; else if (!stamp.del) out[prefix+path] = stamp; }
    else if (has ? !stamp.del : stamp.del && !mine.some(p => p.startsWith(box+"/"))) out[prefix+path] = stamp;
  }
  return out;
}

/** 시각이 적힌 목록들의 주소(설정 자체가 목록이면 ""). */
const stampedLists = (key, stamps) => Object.keys(stamps).filter(p => p === `s:${key}` || p.startsWith(`s:${key}/`)).map(p => p.slice(key.length+3)).filter(p => isList(key,p));

const keepStamped = (cells, prefix, stamps) => Object.fromEntries(Object.entries(cells).filter(([p]) => stamps[prefix+p]));

function mergeInner(key, local, cloud, lt, ct, times, { restoreAt, stampedOnly }) {
  const prefix = `s:${key}/`;
  const lf = flatCells(key,local), before = {...lf};
  let cf = flatCells(key,cloud);
  const paths = new Set([...Object.keys(lf),...Object.keys(cf),
    ...[lt,ct].flatMap(t => Object.keys(t).filter(p => p.startsWith(prefix)).map(p => p.slice(prefix.length)))].filter(p => !isBox(key,p)));
  const ls = cellStamps(key,prefix,paths,lf,lt), cs = cellStamps(key,prefix,paths,cf,ct);
  if (stampedOnly) cf = keepStamped(cf,prefix,cs);
  Object.assign(times,ls);
  let changed = mergeCells(lf,cf,prefix,ls,cs,times,restoreAt) > 0;
  let value = local ?? (isList(key,"") ? [] : {});
  // 줄이 하나도 없는 목록도 시각이 있으면 본다: 언제 비웠는지를 놓치면 오래된 기기의 줄이 되살아난다.
  const lists = new Set([lt,ct].flatMap(t => stampedLists(key,t)));
  for (const p of new Set([...Object.keys(before),...Object.keys(cf),...Object.keys(lf)])) {
    const list = listOf(key,p);
    if (list !== undefined) lists.add(list);
    else if (!same(before[p],lf[p])) setCell(key,value,p,lf[p]);
  }
  for (const list of lists) {
    const mine = Object.keys(lf).filter(p => listOf(key,p) === list);
    // 최신본의 차례를 따르고 이쪽에만 있는 줄은 뒤에 둔다. 기기마다 차례가 다르면 열 때마다 서로 다시 올린다.
    const order = restoreAt ? mine : [...Object.keys(cf).filter(p => listOf(key,p) === list && Object.hasOwn(lf,p)), ...mine.filter(p => !Object.hasOwn(cf,p))];
    const rows = order.map(p => lf[p]);
    if (!same(rows,Object.keys(before).filter(p => listOf(key,p) === list).map(p => before[p]))) {
      changed = true;
      if (list) setCell(key,value,list,rows); else value = rows;
    }
    // 목록의 옛 시각은 남긴다: 아직 못 만난 기기에만 있는 줄이 그때 이미 없앤 줄인지 가린다. 줄마다의 시각은 위에서 적었다.
    const at = stampPath(key,list), a = lt[at], b = ct[at];
    if (!restoreAt && b && (!a || b.at > a.at)) times[at] = b;
    if (rows.length && times[at]?.del) times[at] = {at:times[at].at};
  }
  // 칸마다 실제로 쓴 시각을 적었으므로 묶음 시각은 버린다. 남겨 두면 시각 없는 다른 칸이 그 시각을 얻는다. 묶음을 지운 표시는 비어 있는 동안만 둔다.
  const left = Object.keys(lf);
  for (const path of Object.keys(times)) {
    const p = path.slice(prefix.length);
    if (path.startsWith(prefix) && isGroup(key,p) && !Object.hasOwn(lf,p) && (!times[path].del || left.some(k => k.startsWith(p+"/")))) delete times[path];
  }
  return { value, changed };
}

/** 설정 한 개를 합친다: 브라우저(saved.ts)와 서버(mergeStamped)가 함께 쓰는 규칙 한 벌. times 에 이긴 쪽의 시각을 적고 합친 값과 바뀌었는지를 돌려준다(값이 없어졌으면 undefined).
 *  restoreAt: 「직접 정한 값 되살리기」 — 지금 있는 칸은 두고 빈 칸만 채워 이 시각을 적는다. stampedOnly: 클라우드 쪽은 시각 있는 칸만 받는다. */
export function mergeSetting(key, localRaw, cloudRaw, lt, ct, times, { restoreAt, stampedOnly = false } = {}) {
  const local = emptyValue(localRaw) ? undefined : localRaw, cloud = emptyValue(cloudRaw) ? undefined : cloudRaw;
  const at = `s:${key}`, ls = lt[at], cs = ct[at];
  if (key === EST_LOG) {
    const value = mergeEstLog(local,cloud,ls,cs,!!restoreAt), changed = !same(local ?? [],value);
    if (restoreAt) { if (changed) times[at] = {at:restoreAt}; }
    else if (cs && (!ls || cs.at > ls.at)) times[at] = cs;
    return { value, changed };
  }
  if (key === "payoutChecks" && !restoreAt) {
    const value = mergePayouts(local,cloud,lt,ct,times), changed = !same(local ?? {},value);
    return { value: Object.keys(value).length ? value : undefined, changed };
  }
  // 값이 둘 다 없어도 지움 표시나 목록을 비운 시각이 있으면 칸마다 본다: 놓치면 오래된 기기의 값이 되살아난다.
  if (cellMode(key,local,cloud) || (local === undefined && cloud === undefined && (stampedLists(key,ct).length || Object.keys(ct).some(p => p.startsWith(at+"/") && ct[p].del)))) {
    const out = mergeInner(key,structuredClone(local),cloud,lt,ct,times,{restoreAt,stampedOnly});
    if (key === "payoutChecks" && out.changed) {
      const before = payoutMembers(local);
      for (const id of Object.keys(payoutMembers(out.value))) if (!before[id]) times["p:"+id] = {at:restoreAt};
    }
    return out;
  }
  if (restoreAt) {
    if (local !== undefined || cloud === undefined) return { value: local, changed: false };
    times[at] = {at:restoreAt};
    return { value: cloud, changed: true };
  }
  if ((stampedOnly && !cs) || pickSide(local,ls,cloud,cs) !== "cloud") return { value: local, changed: false };
  if (cs) times[at] = cs; else delete times[at];
  return { value: cloud, changed: !same(local,cloud) };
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
  const lt = sent.savedAt ?? {}, times = {...lt};
  const ct = Object.fromEntries(Object.entries(latest?.savedAt ?? {}).filter(([,s]) => isObj(s) && typeof s.at === "string" && s.at));
  const settings = {...sent.settings}, checkFixes = {...sent.checkFixes}, reportEdits = {...sent.reportEdits};
  /** 양쪽 값과 최신본의 시각에 나오는 이름 모두. 객체의 타고난 이름은 뺀다. */
  const names = (kind, a, b) => [...new Set([...Object.keys(a ?? {}),...Object.keys(b ?? {}),
    ...Object.keys(ct).filter(p => p.startsWith(kind)).map(p => p.slice(kind.length).split("/")[0])])].filter(k => !Object.hasOwn(Object.prototype,k));
  for (const key of new Set([...names("s:",settings,latest?.settings),...(Object.keys(ct).some(p => p.startsWith("p:")) ? ["payoutChecks"] : [])])) {
    const { value, changed } = mergeSetting(key,settings[key],latest?.settings?.[key],lt,ct,times,{stampedOnly:true});
    if (!changed) continue;
    if (value === undefined) delete settings[key]; else settings[key] = value;
  }
  const cells = (local, cloud, prefix) => {
    const out = {...local}, theirs = keepStamped(isObj(cloud) ? cloud : {},prefix,ct);
    return mergeCells(out,theirs,prefix,lt,ct,times) ? out : null;
  };
  for (const kind of names("f:",checkFixes,latest?.checkFixes)) {
    const mine = checkFixes[kind];
    if (mine !== undefined && mine !== null && !isObj(mine)) continue;
    const out = cells(mine,latest?.checkFixes?.[kind],`f:${kind}/`);
    if (out) checkFixes[kind] = out;
  }
  const edits = cells(reportEdits,latest?.reportEdits,"e:") ?? reportEdits;
  const out = {...sent};
  for (const [k,v] of Object.entries({settings,checkFixes,reportEdits:edits,savedAt:times})) {
    if (Object.keys(v).length || sent[k]) out[k]=v;
  }
  return out;
}
