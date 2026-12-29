// fromCalc.ts 의 buildOwn이 돌려주는 모양. fromCalc.ts 에서 옮겨 왔고, "./fromCalc" 에서도 그대로 가져올 수 있다.
import type { ReportModel } from "./model";

/** 점검에서 직접 고칠 때 고를 수 있는 것들(화면의 고르기 창이 씀). */
/** 고르는 창에 보일 표 한 장(원자료 그대로). */
export interface FixTable { heads: string[]; rows: (string | number)[][]; more?: number }
/** 고칠 건(잇는 쪽)의 근거: 어느 자료의 무엇을(from) 어느 자료의 무엇에(to) 잇는지, 그 건의 원자료. 열쇠는 "종류|열쇠"(_fix 와 같음). */
export interface FixSubject { title?: string; from: string; to: string; facts: [string, string][]; table?: FixTable;
  /** 근거 서랍의 탭(2026-12-08 「근거를 누르면 화면에서」): 탭마다 제목·한 줄 설명·표. 있으면 facts 는 「계산」 탭, table 은 쓰지 않는다. */
  sections?: { title: string; note?: string; table: FixTable }[];
  /** 확인함으로 저장할 때 함께 적는 지금 값(금액). 이 값이 바뀌면 다시 나온다. */
  sig?: string }
/** 고를 후보 한 개: 값(v), 한 줄 이름(label), 비교할 근거(sub). */
export interface FixOption { v: string; label: string; sub?: string; name?: string }
export interface FixOptions {
  /** 직접 정한 것의 대상·값을 읽히는 글로 바꿀 때 쓰는 지금 자료의 이름(calc/fixtext.ts). */
  look: import("../calc/fixtext").FixLook;
  trades: FixOption[];
  projects: FixOption[];
  plans: Record<string, FixOption[]>;
  vouchers: Record<string, FixOption[]>;
  subjects: Record<string, FixSubject>;
  /** 금액 다름 요청(pay:q<quo_num>) → 요청서 금액·장부(원장) 금액. 「이 금액으로 확인함」 창이 저장할 때 같이 적는다. */
  amounts?: Record<string, { request: number; ledger: number }>;
  /** 인트라넷 거래처 이름 → 계좌가 일치한 거래처코드 후보(calc/tradehints.ts). 고르기 창 맨 위에 보인다. 거래처 계좌를 못 읽었으면 없음. */
  tradeHints?: Record<string, FixOption[]>;
}
export interface OwnData { model: ReportModel; missing: string[]; fixOptions: FixOptions;
  /** 금액 없이 저장된 예전 확인함(중복 의심 전표·못 찾은 요청) → 지금 금액. 화면이 한 번 적어 저장한다(calc/fixes.ts stampSeen). */
  seenNow: Record<string, string>;
  /** 이번에 시스템이 스스로 끝낸 프로젝트 차이(gap:코드) → 그때 금액. 아직 적지 않은 것만. 화면이 한 번 적어 저장한다(calc/fixes.ts stampSettled). */
  settledNow: Record<string, string> }
