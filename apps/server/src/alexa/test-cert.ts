// Ephemeral RSA certificates for request verification tests.
import { generateKeyPairSync, sign } from "node:crypto";

function der(tag: number, ...parts: Buffer[]) {
  const body = Buffer.concat(parts),
    length = body.length;
  const bytes =
    length < 128
      ? [length]
      : length < 256
        ? [0x81, length]
        : [0x82, length >> 8, length & 255];
  return Buffer.concat([Buffer.from([tag, ...bytes]), body]);
}
const seq = (...p: Buffer[]) => der(0x30, ...p);
const hex = (s: string) => Buffer.from(s, "hex");
const oid = (s: string) => der(6, hex(s));
const algorithm = seq(oid("2a864886f70d01010b"), der(5));
const name = (cn: string) =>
  seq(der(0x31, seq(oid("550403"), der(12, Buffer.from(cn)))));
const date = (v: number) =>
  der(
    24,
    Buffer.from(
      new Date(v)
        .toISOString()
        .replace(/[-:]/g, "")
        .replace("T", "")
        .replace(/\.\d+Z/, "Z"),
    ),
  );
const key = () => generateKeyPairSync("rsa", { modulusLength: 2048 });
export function testAuthority(now: number) {
  const ca = key(),
    leaf = key();
  function cert(isCA: boolean, from: number, to: number, san: boolean) {
    const extensions = [
      seq(
        oid("551d13"),
        hex("0101ff"),
        der(4, isCA ? seq(hex("0101ff")) : seq()),
      ),
    ];
    if (!isCA && san)
      extensions.push(
        seq(
          oid("551d11"),
          der(4, seq(der(0x82, Buffer.from("echo-api.amazon.com")))),
        ),
      );
    const tbs = seq(
      der(0xa0, hex("020102")),
      der(2, hex(isCA ? "01" : "02")),
      algorithm,
      name("Test CA"),
      seq(date(from), date(to)),
      name(isCA ? "Test CA" : "echo-api.amazon.com"),
      (isCA ? ca : leaf).publicKey.export({ format: "der", type: "spki" }),
      der(0xa3, seq(...extensions)),
    );
    const signed = seq(
      tbs,
      algorithm,
      der(3, Buffer.from([0]), sign("sha256", tbs, ca.privateKey)),
    );
    return (
      "-----BEGIN CERTIFICATE-----\n" +
      signed
        .toString("base64")
        .match(/.{1,64}/g)
        ?.join("\n") +
      "\n-----END CERTIFICATE-----"
    );
  }
  return {
    root: cert(true, now - 86400000, now + 86400000, true),
    leaf: (from = now - 60000, to = now + 60000, san = true) =>
      cert(false, from, to, san),
    sign: (body: string, algorithm = "sha256") =>
      sign(algorithm, Buffer.from(body), leaf.privateKey).toString("base64"),
  };
}

// A root, an intermediate and a leaf with distinct names, for chain tests.
export function testHierarchy(now: number) {
  const keys = { root: key(), other: key(), mid: key(), leaf: key() };
  type Name = "Test Root" | "Other Root" | "Test Mid" | "echo-api.amazon.com";
  function issue(
    subject: Name,
    subjectKey: ReturnType<typeof key>,
    issuer: Name,
    issuerKey: ReturnType<typeof key>,
    isCA: boolean,
    serial: string,
  ) {
    const extensions = [
      seq(
        oid("551d13"),
        hex("0101ff"),
        der(4, isCA ? seq(hex("0101ff")) : seq()),
      ),
    ];
    if (!isCA)
      extensions.push(
        seq(
          oid("551d11"),
          der(4, seq(der(0x82, Buffer.from("echo-api.amazon.com")))),
        ),
      );
    const tbs = seq(
      der(0xa0, hex("020102")),
      der(2, hex(serial)),
      algorithm,
      name(issuer),
      seq(date(now - 86400000), date(now + 86400000)),
      name(subject),
      subjectKey.publicKey.export({ format: "der", type: "spki" }),
      der(0xa3, seq(...extensions)),
    );
    const signed = seq(
      tbs,
      algorithm,
      der(3, Buffer.from([0]), sign("sha256", tbs, issuerKey.privateKey)),
    );
    return (
      "-----BEGIN CERTIFICATE-----\n" +
      signed
        .toString("base64")
        .match(/.{1,64}/g)
        ?.join("\n") +
      "\n-----END CERTIFICATE-----"
    );
  }
  const { root, other, mid, leaf } = keys;
  return {
    root: issue("Test Root", root, "Test Root", root, true, "11"),
    // The root's name and key, signed by a different authority (a cross-sign).
    crossSigned: issue("Test Root", root, "Other Root", other, true, "12"),
    intermediate: issue("Test Mid", mid, "Test Root", root, true, "13"),
    unknownIntermediate: issue(
      "Test Mid",
      mid,
      "Other Root",
      other,
      true,
      "14",
    ),
    leaf: (issuer: "Test Mid" | "Test Root" = "Test Mid") =>
      issue(
        "echo-api.amazon.com",
        leaf,
        issuer,
        issuer === "Test Mid" ? mid : root,
        false,
        "15",
      ),
    sign: (body: string) =>
      sign("sha256", Buffer.from(body), leaf.privateKey).toString("base64"),
  };
}
