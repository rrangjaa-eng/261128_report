import { describe, it, expect } from "vitest";
import { gzipSync, gunzipSync } from "node:zlib";
import { LATEST, makeCloudSave, mergeLatest } from "../cloudsave.mjs";
import { mergeStamped } from "../value-sync.mjs";

const at = "2026-12-01T00:00:00.000Z";
const record = id => ({ madeAt: at, payDate: "20261204", file: "same.xlsx", items: [{ sig: id, tradeName: id, amount: 100 }] });
const backup = id => ({ kind: "report-261128-backup", version: 1, madeAt: at, extension: {}, uploads: {}, transferLog: [record(id)] });
const ids = b => b.transferLog.map(e => e.items[0].sig);

// 두 Cloud Run 인스턴스가 같은 객체를 동시에 갱신하는 조건. 세대 번호를 숫자로 바꾸면 정밀도가 깨진다.
function bucket(rejectAll = false) {
  let version = 9007199254740993n, body, metadata;
  const attempts = [], saved = [];
  async function fetchFn(url, init) {
    const match = new URL(url).searchParams.get("ifGenerationMatch");
    if (init.method === "POST") {
      const parts = init.body.toString("latin1").split("\r\n\r\n");
      const meta = JSON.parse(parts[1].split("\r\n--")[0]);
      if (meta.name !== LATEST) return {ok:true,status:200};
      attempts.push(match);
      if (rejectAll || (match !== null && match !== (body ? String(version) : "0"))) return {ok:false,status:412};
      body = Buffer.from(parts.slice(2).join("\r\n\r\n").split("\r\n--")[0],"latin1");
      metadata = meta.metadata;
      version++;
      return {ok:true,status:200};
    }
    if (!body) return {ok:false,status:404};
    if (url.includes("alt=media")) {
      if (match && match !== String(version)) return {ok:false,status:412};
      return {ok:true,status:200,arrayBuffer:async () => body};
    }
    const data = {metadata,generation:String(version)};
    return {ok:true,status:200,json:async () => data};
  }
  const send = (id, extras={}) => makeCloudSave({ bucket:"mock", token: async () => "mock", fetchFn, onSaved: async (_, b)=>saved.push(ids(b)) })(gzipSync(JSON.stringify({...backup(id),...extras})));
  return {send,attempts,saved,read:()=>JSON.parse(gunzipSync(body))};
}

describe("서버의 이력 합치기와 조건부 저장",()=>{
  it.each([["a","b"],["b","a"]])("같은 이름·시각, 지급 내용만 다른 두 PC %s → %s",async (a,b)=>{
    const g=bucket();
    await g.send(a); await g.send(b); await g.send(a);
    expect(ids(g.read())).toEqual(["a","b"]);
    expect(g.saved).toHaveLength(2);
  });
  it("동시에 최초 저장해도 한쪽이 다시 읽고 저장한다",async()=>{
    const g=bucket();
    const results=await Promise.all([g.send("a"),g.send("b")]);
    expect(results.every(x=>x.saved)).toBe(true);
    expect(ids(g.read())).toEqual(["a","b"]);
    expect(g.attempts).toEqual(["0","0","9007199254740994"]);
    expect(g.saved).toHaveLength(2);
  });
  it("계속 충돌하면 성공으로 알리지 않고 멈춘다",async()=>{
    const g=bucket(true);
    const result=await g.send("a");
    expect(result.status).toBe(409);
    expect(g.attempts).toHaveLength(4);
    expect(g.saved).toEqual([]);
  });
  it("기기마다 바꾼 설정·삭제와 이력은 함께 남고 예전 값이 되살아나지 않는다",()=>{
    const a={...backup("a"), settings:{teamTargets:{A:7}},savedAt:{"s:teamTargets/A":{at},"e:x":{at,del:true}}};
    const b={...backup("b"), settings:{teamTargets:{B:3}},reportEdits:{x:5},savedAt:{"s:teamTargets/B":{at},"e:x":{at:"2026-01-01"}}};
    for(const [x,y] of [[a,b],[b,a]]) {
      const result=mergeLatest(x,y).backup;
      expect(result.settings.teamTargets).toEqual({A:7,B:3});
      expect(result.reportEdits?.x).toBeUndefined();
      expect(result.savedAt["e:x"]).toEqual({at,del:true});
    }
  });
});

it("같은 시각 변경한 일반 설정은 저장 순서와 무관하게 같은 쪽으로 수렴한다",async()=>{
  const results=[];
  for(const order of [[1,2],[2,1]]) {
    const g=bucket();
    for(const cash of order) await g.send("a",{settings:{minCash:cash},savedAt:{"s:minCash":{at}}});
    results.push(g.read().settings.minCash);
  }
  expect(results[0]).toBe(results[1]);
});

it("최신본 버전을 못 읽으면 조건 없는 쓰기로 대체하지 않는다", async () => {
  let writes = 0;
  const save = makeCloudSave({
    bucket: "mock", token: async () => "mock",
    fetchFn: async (_, options) => {
      if (options.method === "POST") writes++;
      return { ok:true, status:200, json:async () => ({metadata:{}}) };
    },
  });
  const result = await save(gzipSync(JSON.stringify(backup("a"))));
  expect(result.status).toBe(502);
  expect(writes).toBe(0);
});

it("한 기기가 지급 제외를 해제한 뒤에도 다른 기기의 제외와 삭제 표시를 양방향으로 유지한다", () => {
  const a = {...backup("a"),savedAt:{
    "p:20261204/off/A":{at,del:true}, "s:payoutChecks/20261204":{at,del:true},
  }};
  const b = {...backup("b"),settings:{payoutChecks:{"20261204":{off:["B"],add:[]}}},savedAt:{
    "p:20261204/off/B":{at:"2026-11-30"}, "s:payoutChecks/20261204":{at:"2026-11-30"},
  }};
  for (const [x,y] of [[a,b],[b,a]]) {
    const result = mergeLatest(x,y).backup;
    expect(result.settings.payoutChecks).toEqual(b.settings.payoutChecks);
    expect(result.savedAt["s:payoutChecks/20261204"].del).not.toBe(true);
    expect(result.savedAt["p:20261204/off/A"].del).toBe(true);
  }
});

// 2026-12-28 오래 안 쓴 PC가 연 때 최신본의 새 답·보관본이 옛것으로 바뀐 사고.
it("시각 없는 옛 값을 보내도 최신본의 시각 있는 값이 남는다(해 안의 칸까지)", () => {
  const old = {...backup("a"), settings:{minCash:1,"closing-answers":{byYear:{"2026":{p:"옛",q:"옛만"}}}}};
  const latest = {...backup("b"), settings:{minCash:2,"closing-answers":{byYear:{"2026":{p:"새",r:"새만",noStamp:"x"}}}},
    savedAt:{"s:minCash":{at},"s:closing-answers/byYear/2026/p":{at},"s:closing-answers/byYear/2026/r":{at}}};
  const r = mergeLatest(old,latest).backup;
  expect(r.settings).toEqual({minCash:2,"closing-answers":{byYear:{"2026":{p:"새",q:"옛만",r:"새만"}}}});
  expect(r.savedAt).toEqual(latest.savedAt);
  expect(old.settings["closing-answers"].byYear["2026"]).toEqual({p:"옛",q:"옛만"});
});
it("해 안의 칸 이름이 이상해도 공용 객체를 건드리지 않는다", () => {
  const latest = {...backup("b"), settings:{teamTargets:JSON.parse('{"__proto__":{"polluted":1}}')}, savedAt:{"s:teamTargets/__proto__/polluted":{at},"s:teamTargets/constructor/polluted":{at}}};
  mergeLatest({...backup("a"),settings:{teamTargets:{}}},latest);
  expect({}.polluted).toBeUndefined();
});

// 빈 설정은 백업에 담기지 않으므로, 마지막 칸까지 지우면 최신본에는 지움 표시만 남는다.
describe("값은 없고 지움 표시만 남은 묶인 설정",()=>{
  const del = {at:"2026-12-28T01:00:00.000Z",del:true};
  const paths = ["s:transferSplits/20261228/x","s:closing-answers/byYear/2026/a","s:teamTargets/2026/t","s:closing-rules/2026/r","s:reportExtras/on/z"];
  const stamps = Object.fromEntries(paths.map(p=>[p,del]));
  it.each([["빈 설정",{settings:{},savedAt:{}}],["설정 칸이 아예 없음",{}]])("보낸 쪽도 비었으면(%s) 지움 표시를 그대로 남긴다",(_,sent)=>{
    const out = mergeStamped(sent,{savedAt:stamps});
    expect(out.savedAt).toEqual(stamps);
    expect(out.settings ?? {}).toEqual({});
  });
  it("그 뒤 오래된 PC가 지운 값을 올려도 되살아나지 않는다",()=>{
    const latest = mergeStamped({settings:{},savedAt:{}},{savedAt:stamps});
    const old = {settings:{transferSplits:{"20261228":{x:[1]}}},savedAt:{"s:transferSplits/20261228/x":{at:"2026-12-01T00:00:00.000Z"}}};
    const out = mergeStamped(old,latest);
    expect(out.settings.transferSplits["20261228"]?.x).toBeUndefined();
    expect(out.savedAt["s:transferSplits/20261228/x"]).toEqual(del);
  });
});
