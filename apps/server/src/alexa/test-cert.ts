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
