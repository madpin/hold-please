// Client address selection behind Cloudflare and trusted proxies, and the rate-limit key derived from it.

import { isIP } from "node:net";
import { CLOUDFLARE_RANGES } from "./cloudflare-ips";

type Parsed = { v6: boolean; value: bigint };
type Range = Parsed & { bits: number };
export type ClientSource = "cloudflare" | "forwarded" | "socket" | "unknown";

function parseV4(text: string) {
  return text
    .split(".")
    .reduce((value, octet) => (value << 8n) | BigInt(Number(octet)), 0n);
}

function parseIP(text: string | undefined): Parsed | null {
  // isIP accepts zone ids such as fe80::1%eth0; they never name a remote client.
  if (!text || text.includes("%") || !isIP(text)) return null;
  if (!text.includes(":")) return { v6: false, value: parseV4(text) };
  let address = text;
  const dot = address.lastIndexOf(".");
  if (dot !== -1) {
    const split = address.lastIndexOf(":");
    const v4 = parseV4(address.slice(split + 1));
    const high = (v4 >> 16n).toString(16);
    const low = (v4 & 0xffffn).toString(16);
    address = `${address.slice(0, split + 1)}${high}:${low}`;
  }
  const [head = "", tail, extra] = address.split("::");
  if (extra !== undefined) return null;
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const missing = 8 - left.length - right.length;
  if (tail === undefined ? missing !== 0 : missing < 1) return null;
  const fill = Array<string>(tail === undefined ? 0 : missing).fill("0");
  let value = 0n;
  for (const group of [...left, ...fill, ...right]) {
    value = (value << 16n) | BigInt(`0x${group}`);
  }
  // ::ffff:a.b.c.d is the same client as a.b.c.d.
  if (value >> 32n === 0xffffn) {
    return { v6: false, value: value & 0xffffffffn };
  }
  return { v6: true, value };
}

const ranges: Range[] = CLOUDFLARE_RANGES.map((cidr) => {
  const [address, bits] = cidr.split("/");
  const parsed = parseIP(address);
  if (!parsed) throw new Error(`Invalid Cloudflare range ${cidr}`);
  return { ...parsed, bits: Number(bits) };
});

export function isCloudflareAddress(address: string | undefined) {
  const parsed = parseIP(address);
  if (!parsed) return false;
  const width = parsed.v6 ? 128n : 32n;
  return ranges.some((range) => {
    if (range.v6 !== parsed.v6) return false;
    const shift = width - BigInt(range.bits);
    return parsed.value >> shift === range.value >> shift;
  });
}

// IPv4 keys are the address; IPv6 clients are keyed by their /64, since one subscriber controls a whole /64.
function rateKey(address: Parsed) {
  if (!address.v6) {
    return [24n, 16n, 8n, 0n]
      .map((shift) => (address.value >> shift) & 0xffn)
      .join(".");
  }
  const groups = [112n, 96n, 80n, 64n].map((shift) =>
    ((address.value >> shift) & 0xffffn).toString(16),
  );
  return `${groups.join(":")}::/64`;
}

export type ClientRequest = {
  forwardedFor?: string | null;
  cfConnectingIP?: string | null;
  socket?: string;
};

/**
 * Chooses the client address. A valid CF-Connecting-IP counts only when the nearest peer
 * (the last X-Forwarded-For entry, which the trusted proxy appended itself, or else the socket)
 * is a Cloudflare edge address. Otherwise the entry `hops` from the right of X-Forwarded-For
 * is used, and the socket address when that is missing or invalid.
 */
export function resolveClient(
  { forwardedFor, cfConnectingIP, socket }: ClientRequest,
  hops: number,
): { key: string; source: ClientSource } {
  const forwarded = hops > 0 ? forwardedFor?.split(",") : undefined;
  const peer = forwarded?.at(-1)?.trim() || socket;
  if (isCloudflareAddress(peer)) {
    const address = parseIP(cfConnectingIP?.trim());
    if (address) return { key: rateKey(address), source: "cloudflare" };
  }
  const hop = parseIP(forwarded?.at(-hops)?.trim());
  if (hop) return { key: rateKey(hop), source: "forwarded" };
  const direct = parseIP(socket);
  if (direct) return { key: rateKey(direct), source: "socket" };
  return socket
    ? { key: socket, source: "socket" }
    : { key: "unknown", source: "unknown" };
}
