// IAP 가 붙여 주는 서명된 머리글을 직접 확인해, 허용한 계정 한 개만 들여보낸다.
// IAP 를 거치지 않은 요청이나 다른 계정은 화면도 자료도 받지 못한다.
import { createRemoteJWKSet, jwtVerify } from "jose";

export const IAP_HEADER = "x-goog-iap-jwt-assertion";
const IAP_ISSUER = "https://cloud.google.com/iap";
const IAP_KEYS_URL = "https://www.gstatic.com/iap/verify/public_key-jwk";

export function makeChecker({ allowedEmail, audience, keys = createRemoteJWKSet(new URL(IAP_KEYS_URL)) }) {
  if (!allowedEmail || !audience) throw new Error("ALLOWED_EMAIL 과 IAP_AUDIENCE 가 있어야 합니다");
  const allowed = allowedEmail.trim().toLowerCase();
  return async function check(headers) {
    const token = headers[IAP_HEADER];
    if (typeof token !== "string" || !token) return { ok: false, reason: "no-token" };
    try {
      const { payload } = await jwtVerify(token, keys, { issuer: IAP_ISSUER, audience, algorithms: ["ES256"] });
      const email = String(payload.email || "").toLowerCase();
      if (email !== allowed) return { ok: false, reason: "not-allowed" };
      return { ok: true, email };
    } catch {
      return { ok: false, reason: "bad-token" };
    }
  };
}
