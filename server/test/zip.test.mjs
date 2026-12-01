import { describe, it, expect } from "vitest";
import { inflateRawSync } from "node:zlib";
import { execFileSync } from "node:child_process";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeZip, crc32, assertNoSecrets, zipFileName } from "../../scripts/zip-extension.mjs";

// 중앙 디렉터리를 직접 읽는다.
function parse(buf) {
  const eocd = buf.length - 22;
  expect(buf.readUInt32LE(eocd)).toBe(0x06054b50);
  const n = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = {};
  for (let i = 0; i < n; i++) {
    expect(buf.readUInt32LE(p)).toBe(0x02014b50);
    const method = buf.readUInt16LE(p + 10), crc = buf.readUInt32LE(p + 16), csize = buf.readUInt32LE(p + 20), size = buf.readUInt32LE(p + 24);
    const nl = buf.readUInt16LE(p + 28), off = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nl);
    const lnl = buf.readUInt16LE(off + 26);
    const data = inflateRawSync(buf.subarray(off + 30 + lnl, off + 30 + lnl + csize));
    expect(method).toBe(8); expect(data.length).toBe(size); expect(crc32(data)).toBe(crc);
    out[name] = data; p += 46 + nl;
  }
  return out;
}

const entries = [
  { name: "manifest.json", data: Buffer.from('{"version":"1"}') },
  { name: "sub/폴더 파일.js", data: Buffer.from("x".repeat(5000)) },
  { name: "empty.txt", data: Buffer.alloc(0) },
];

describe("zip 작성기", () => {
  it("crc32 표준값", () => { expect(crc32(Buffer.from("123456789"))).toBe(0xcbf43926); });
  it("중앙 디렉터리를 읽으면 이름·내용이 그대로", () => {
    const got = parse(makeZip(entries));
    expect(Object.keys(got)).toEqual(entries.map((e) => e.name));
    for (const e of entries) expect(got[e.name].equals(e.data)).toBe(true);
  });
  it("unzip -t 가 통과한다", async () => {
    const d = await mkdtemp(join(tmpdir(), "zip-"));
    try {
      await writeFile(join(d, "a.zip"), makeZip(entries));
      let out;
      try { out = execFileSync("unzip", ["-t", join(d, "a.zip")], { encoding: "utf8" }); } catch (e) { if (e.code === "ENOENT") return; throw e; }
      expect(out).toContain("No errors detected");
    } finally { await rm(d, { recursive: true }); }
  });
  it("개인 키·환경 변수 파일이면 실패", () => {
    for (const name of ["a.pem", "x/.env", ".env.local", "id_rsa"]) expect(() => assertNoSecrets([{ name, data: Buffer.from("") }])).toThrow();
    expect(() => assertNoSecrets([{ name: "k.js", data: Buffer.from("-----BEGIN PRIVATE KEY-----") }])).toThrow();
    expect(() => assertNoSecrets(entries)).not.toThrow();
  });
  it("이름 규칙", () => { expect(zipFileName("0.9.11")).toBe("report-extension-0.9.11.zip"); });
});
