// 거래처 계좌 저장: 서버(/api/accounts → 본인 버킷 accounts/accounts.json). PC·휴대폰이 같은 계좌를 본다.
// 동시에 고치면 서버가 409 + 최신본을 준다 → id 별로 나중에 고친 것을 남겨 합친 뒤 다시 보낸다.
// 계좌 원문은 브라우저 저장소(IndexedDB 등)에 남기지 않는다. 못 보내면 화면에 알리고 메모리에만 둔다.
import { failed } from "../failNote";
import { emptyAccounts, mergeAccounts, readAccountsFile, type AccountsFile } from "./book";

export interface AccountStore {
  load(): Promise<AccountsFile>;
  /** 고친 판을 보낸다. 실패하면 throw(화면이 알림). */
  save(next: AccountsFile): Promise<{ file: AccountsFile; merged: boolean }>;
  current(): AccountsFile;
}

/** readOnly: 읽기 전용 보기(확장 없는 기기)면 서버에 보내지 않는다(다른 PC 계좌가 바뀌지 않게, 코덱스 검토 화면 틀 H08). */
export function makeAccountStore(fetchFn: typeof fetch = (...a) => fetch(...a), readOnly: () => boolean = () => false): AccountStore {
  let file = emptyAccounts(), gen = "0", chain: Promise<unknown> = Promise.resolve();
  async function get() {
    const r = await fetchFn("/api/accounts", { headers: { accept: "application/json" } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error ?? `계좌를 못 읽음(${r.status})`);
    const v = j.data == null ? emptyAccounts() : readAccountsFile(j.data);
    if (!v) throw new Error("서버의 계좌 목록 모양이 이상합니다");
    gen = String(j.generation);
    file = v;
    return file;
  }
  async function put(v: AccountsFile, tries = 2): Promise<boolean> {
    const r = await fetchFn("/api/accounts", { method: "PUT", headers: { "content-type": "application/json", "x-report-save": "1", "x-store-generation": gen }, body: JSON.stringify(v) });
    const j = await r.json().catch(() => ({}));
    if (r.status === 409 && tries > 0) {
      const theirs = j.data == null ? emptyAccounts() : readAccountsFile(j.data);
      if (!theirs) throw new Error("서버의 계좌 목록 모양이 이상해 합치지 못했습니다");
      gen = String(j.generation);
      file = mergeAccounts(theirs, v);
      await put(file, tries - 1);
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
    load: get,
    save(next) {
      if (readOnly()) return Promise.reject(new Error("읽기 전용 보기라 계좌를 저장하지 않았습니다. 수집 확장이 있는 PC에서 고치세요"));
      const p = chain.then(async () => { const merged = await put(next); return { file, merged }; });
      chain = p.catch(() => {});
      return p;
    },
  };
}
