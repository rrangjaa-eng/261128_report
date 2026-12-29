// 거래처 계좌 저장: 서버(/api/accounts → 본인 버킷 accounts/accounts.json). PC·휴대폰이 같은 계좌를 본다.
// 저장은 「고친 판」이 아니라 「고치는 일」(change)을 받는다. 앞 저장이 끝난 뒤의 최신 판에 적용하므로 연달아 고쳐도 앞 고침이 덮이지 않는다.
// 다른 기기가 먼저 고쳤으면 서버가 409 + 최신본을 준다 → 그 최신본에 같은 일을 다시 적용해 보낸다.
// 계좌 원문은 브라우저 저장소(IndexedDB 등)에 남기지 않는다. 못 보내면 화면에 알리고 메모리에만 둔다.
import { failed } from "../failNote";
import { inTime, whyFailed } from "../inTime";
import { emptyAccounts, readAccountsFile, type AccountsFile } from "./book";

export interface AccountStore {
  load(): Promise<AccountsFile>;
  /** 최신 판에 change 를 적용해 보낸다(다른 기기와 겹치면 다시 부를 수 있음). 실패하면 throw(화면이 알림). merged = 다른 기기 고침 위에 적용함. */
  save(change: (cur: AccountsFile) => AccountsFile): Promise<{ file: AccountsFile; merged: boolean }>;
  current(): AccountsFile;
}

/** readOnly: 읽기 전용 보기(확장 없는 기기)면 서버에 보내지 않는다(다른 PC 계좌가 바뀌지 않게, 코덱스 검토 화면 틀 H08). */
export function makeAccountStore(rawFetch: typeof fetch = (...a) => fetch(...a), readOnly: () => boolean = () => false): AccountStore {
  const fetchFn = inTime(rawFetch);
  let file = emptyAccounts(), gen = "0", chain: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(run: () => Promise<T>): Promise<T> => {
    const p = chain.then(run).catch((e) => { throw (e as Error)?.name === "TimeoutError" ? new Error(whyFailed(e)) : e; });
    chain = p.catch(() => {});
    return p;
  };
  async function get() {
    const r = await fetchFn("/api/accounts", { headers: { accept: "application/json" } });
    const j = await r.json().catch((e) => { if (r.ok) throw e; return {}; });   // 도중에 끊긴 답을 「계좌 없음」으로 읽지 않는다
    if (!r.ok) throw new Error(j.error ?? `계좌를 못 읽음(${r.status})`);
    const v = j.data == null ? emptyAccounts() : readAccountsFile(j.data);
    if (!v) throw new Error("서버의 계좌 목록 모양이 이상합니다");
    gen = String(j.generation);
    file = v;
    return file;
  }
  async function put(change: (cur: AccountsFile) => AccountsFile, tries = 2): Promise<boolean> {
    const v = change(file);
    const r = await fetchFn("/api/accounts", { method: "PUT", headers: { "content-type": "application/json", "x-report-save": "1", "x-store-generation": gen }, body: JSON.stringify(v) });
    const j = await r.json().catch(() => ({}));
    if (r.status === 409 && tries > 0) {
      const theirs = j.data == null ? emptyAccounts() : readAccountsFile(j.data);
      if (!theirs) throw new Error("서버의 계좌 목록 모양이 이상해 합치지 못했습니다");
      gen = String(j.generation);
      file = theirs;
      await put(change, tries - 1);
      return true;
    }
    if (!r.ok) throw new Error(j.error ?? `저장 실패(${r.status})`);
    gen = String(j.generation);
    file = v;
    if (j.warn) failed("거래처 계좌 사본")(new Error(j.warn));
    return false;
  }
  return {
    current: () => file,
    load: () => inTurn(get),   // 저장과 차례를 지킨다(늦게 온 옛 읽기가 방금 저장한 판을 되돌리지 않게)
    save(change) {
      if (readOnly()) return Promise.reject(new Error("읽기 전용 보기라 계좌를 저장하지 않았습니다. 수집 확장이 있는 PC에서 고치세요"));
      return inTurn(async () => { const merged = await put(change); return { file, merged }; });
    },
  };
}
