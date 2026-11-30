import { describe, it, expect, beforeAll } from "vitest";
import { generateKeyPair, SignJWT, exportJWK, createLocalJWKSet } from "jose";
import { makeChecker, IAP_HEADER } from "../auth.mjs";

const AUD = "/projects/1/locations/us-central1/services/report-261128";
let priv, keys, otherPriv;

beforeAll(async () => {
  const kp = await generateKeyPair("ES256");
  priv = kp.privateKey;
  const jwk = { ...(await exportJWK(kp.publicKey)), kid: "k1", alg: "ES256" };
  keys = createLocalJWKSet({ keys: [jwk] });
  otherPriv = (await generateKeyPair("ES256")).privateKey;
});

const token = (claims, key = priv) => new SignJWT(claims).setProtectedHeader({ alg: "ES256", kid: "k1" })
  .setIssuer(claims.iss ?? "https://cloud.google.com/iap").setAudience(claims.aud ?? AUD)
  .setIssuedAt().setExpirationTime("5m").sign(key);

describe("IAP 확인", () => {
  const check = () => makeChecker({ allowedEmail: "Me@Example.com", audience: AUD, keys });

  it("허용 계정은 들어온다(대소문자 무시)", async () => {
    const r = await check()({ [IAP_HEADER]: await token({ email: "me@example.com" }) });
    expect(r).toEqual({ ok: true, email: "me@example.com" });
  });
  it("다른 계정은 막는다", async () => {
    expect((await check()({ [IAP_HEADER]: await token({ email: "other@example.com" }) })).ok).toBe(false);
  });
  it("머리글이 없으면 막는다", async () => {
    expect((await check()({})).reason).toBe("no-token");
  });
  it("다른 열쇠로 서명했으면 막는다", async () => {
    expect((await check()({ [IAP_HEADER]: await token({ email: "me@example.com" }, otherPriv) })).ok).toBe(false);
  });
  it("다른 서비스용(audience) 이면 막는다", async () => {
    expect((await check()({ [IAP_HEADER]: await token({ email: "me@example.com", aud: "/projects/1/x" }) })).ok).toBe(false);
  });
  it("설정이 비면 시작하지 않는다", () => {
    expect(() => makeChecker({ allowedEmail: "", audience: AUD, keys })).toThrow();
  });
});
