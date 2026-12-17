// Address range and endpoint authority tests.

import { expect, test } from "bun:test";
import { addressFamily, parseEndpointUrl } from "./ssrf";

test.each([
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const)(
  "blocks the first, middle and last address in %s/%i",
  (net, bits) => {
    const start = net.split(".").reduce((n, b) => 256 * n + +b, 0);
    const size = 2 ** (32 - bits);
    for (const offset of [0, size / 2, size - 1]) {
      const addr = [24, 16, 8, 0]
        .map((shift) => ((start + offset) >>> shift) & 255)
        .join(".");
      expect(() => addressFamily(addr)).toThrow("blocked");
    }
  },
);
test.each([
  "169.254.169.254",
  "::",
  "::1",
  "::ffff:7f00:1",
  "::FFFF:127.0.0.1",
  "0:0:0:0:0000:FFFF:0808:0808",
  "::8.8.8.8",
  "64:ff9b::808:808",
  "64:ff9b:1:abcd::1",
  "2002::1",
  "fdff::1",
  "febf::",
  "fec0::1",
  "feff::1",
  "3fff::1",
  "3fff:fff:ffff::1",
  "5f00::1",
  "2001:2::1",
  "ff02::1",
  "2001:DB8::1",
  "2001:0:1::",
  "100:0:0:0:ffff::",
])("blocks %s", (a) => {
  expect(() => addressFamily(a)).toThrow("blocked");
  expect(() => addressFamily(a, true)).not.toThrow();
});
test.each([
  "1.1.1.1",
  "8.8.8.8",
  "93.184.216.34",
  "2606:4700:4700::1111",
  "2001:3::1",
  "3ffe::1",
  "192.88.100.0",
  "172.15.255.255",
  "172.32.0.0",
  "100.63.255.255",
  "100.128.0.0",
  "192.0.1.1",
  "198.17.255.255",
  "198.20.0.0",
  "223.255.255.255",
])("allows %s", (a) => expect(() => addressFamily(a)).not.toThrow());
test.each([
  "2130706433",
  "0177.0.0.1",
  "017700000001",
  "0x7f000001",
  "0x7f.1",
  "127.1",
  "0x08.010.8.8",
  "[fe80::1%25lo0]",
  "good.example@127.0.0.1",
  "@good.example",
  "abc.",
  "a..b",
  "ab.123",
  "a_b.com",
  "é.com",
  "%61.com",
  "good.test\\@other.test",
  "ab\tc.com",
  "ab\nc.com",
  "x.com:22",
  "x.com:80",
  "x.com:8080",
  "x.com/path?",
  `x.com/${"x".repeat(2048)}`,
])("rejects malformed or disallowed authority %s", (a) =>
  expect(() => parseEndpointUrl(`https://${a}`, true)).toThrow(),
);
test.each([
  "localhost",
  "a.localhost",
  "x.local",
  "x.internal",
  "a.lan",
  "a.home.arpa",
  "[::1]",
  "[::ffff:0808:0808]",
  "127.0.0.1#@good.com",
])("private host %s requires opt-in", (a) => {
  expect(() => parseEndpointUrl(`https://${a}`)).toThrow("blocked");
  expect(() => parseEndpointUrl(`https://${a}`, true)).not.toThrow();
});
test("parses HTTPS paths, permitted ports and fragments", () => {
  expect(() => parseEndpointUrl("http://x.com")).toThrow();
  for (const port of [443, 8443])
    expect(
      parseEndpointUrl(`https://EXAMPLE.com:${port}/v1#fragment`).pathname,
    ).toBe("/v1");
});

test("rejects address spellings and parser-confusion inputs", () => {
  const bad = [
    "https://0x7f.0.0.1/",
    "https://127.0.0.1./",
    "https://127。0。0。1/",
    "https://１２７.0.0.1/",
    "https://2130706433/",
    "https://0177.0.0.1/",
    "https://127.1/",
    "https://[fe80::1%25eth0]/",
    "https://[::ffff:7f00:1]:443/",
    "https://[::FFFF:7F00:1]/",
    "https://[0000:0000:0000:0000:0000:ffff:7f00:0001]/",
    "https://[::127.0.0.1]/",
    "https://[64:ff9b::7f00:1]/",
    "https://[2002:7f00:1::]/",
    "https://good.com\\@127.0.0.1/",
    "https://good.com@127.0.0.1/",
    "https://%31%32%37.0.0.1/",
    "https://127.0.0.1%2e/",
    "https://exa\tmple.com/",
    "https://exa\nmple.com/",
    "https://example.com:0/",
    "https://example.com:65536/",
    "https://:443/",
    "https:///v1",
    "https://localhost./",
    "https://example.com//\\evil",
  ];
  for (const url of bad) expect(() => parseEndpointUrl(url), url).toThrow();
});
