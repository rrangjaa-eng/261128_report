/** 사이트가 기대하는 확장 버전. 빌드 때 extension/manifest.json 의 version 을 읽어 넣는다(vite.config.ts define). */
export const EXPECTED_EXT_VERSION: string = __EXPECTED_EXT_VERSION__;

/** 클라우드 최신본을 채우고(merge) 되돌린 때(put)를 지키는 첫 확장 판. */
export const FILL_EXT_VERSION = "0.11.39";

/** 설치된 확장이 기대 버전보다 낮으면 true. 버전 값이 아예 없는 아주 옛 확장은 낮은 것으로 보고, 그 밖에 읽을 수 없는 값은 낮다고 단정하지 않는다(안내 안 띄움). */
export function isOlder(installed: unknown, expected: string): boolean {
  if (installed === undefined || installed === null || installed === "") return true;
  const a = parse(installed), b = parse(expected);
  if (!a || !b) return false;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d) return d < 0;
  }
  return false;
}

function parse(v: unknown): number[] | null {
  return typeof v === "string" && /^\d+(\.\d+)*$/.test(v.trim()) ? v.trim().split(".").map(Number) : null;
}

/** 사이트에서 내려받는 확장 zip 의 이름과 주소. scripts/zip-extension.mjs 의 zipFileName 과 같아야 한다(extversion.test.ts 가 비교). */
export const extZipName = (version: string): string => `report-extension-${version}.zip`;
export const EXT_ZIP_URL = `/download/${extZipName(EXPECTED_EXT_VERSION)}`;
