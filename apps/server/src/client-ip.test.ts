// Client address selection and Cloudflare range tests.

import { describe, expect, test } from "bun:test";
import { isCloudflareAddress, resolveClient } from "./client-ip";

const CF_EDGE = "162.158.1.1";

describe("isCloudflareAddress", () => {
  test("matches range boundaries exactly", () => {
    expect(isCloudflareAddress("173.245.48.0")).toBe(true);
    expect(isCloudflareAddress("173.245.63.255")).toBe(true);
    expect(isCloudflareAddress("173.245.64.0")).toBe(false);
    expect(isCloudflareAddress("173.245.47.255")).toBe(false);
  });

  test("handles IPv6 and IPv4-mapped peers", () => {
    expect(isCloudflareAddress("2606:4700::1")).toBe(true);
    expect(isCloudflareAddress("2a06:98c7:ffff::1")).toBe(true);
    expect(isCloudflareAddress("2a06:98c8::1")).toBe(false);
    expect(isCloudflareAddress("2001:db8::1")).toBe(false);
    expect(isCloudflareAddress("::ffff:173.245.48.1")).toBe(true);
    expect(isCloudflareAddress("::ffff:192.0.2.1")).toBe(false);
  });

  test("rejects zone ids, garbage and missing values", () => {
    expect(isCloudflareAddress("2606:4700::1%eth0")).toBe(false);
    for (const value of [undefined, "", "cloudflare", "173.245.48.0/20"])
      expect(isCloudflareAddress(value)).toBe(false);
  });
});

describe("resolveClient", () => {
  const chain = "203.0.113.9, 198.51.100.7, 192.0.2.10";
  const socket = "10.0.0.2";

  test("selects the entry hops from the right, then the socket", () => {
    const pick = (hops: number) =>
      resolveClient({ forwardedFor: chain, socket }, hops);
    expect(pick(0)).toEqual({ key: socket, source: "socket" });
    expect(pick(1)).toEqual({ key: "192.0.2.10", source: "forwarded" });
    expect(pick(2)).toEqual({ key: "198.51.100.7", source: "forwarded" });
    expect(pick(3)).toEqual({ key: "203.0.113.9", source: "forwarded" });
    expect(pick(4)).toEqual({ key: socket, source: "socket" });
  });

  test("ignores a spoofed X-Forwarded-For prefix", () => {
    expect(
      resolveClient({ forwardedFor: "6.6.6.6, 198.51.100.7", socket }, 1),
    ).toEqual({ key: "198.51.100.7", source: "forwarded" });
  });

  test("ignores CF-Connecting-IP from a non-Cloudflare peer", () => {
    const spoofed = { cfConnectingIP: "9.9.9.9", socket };
    expect(
      resolveClient({ ...spoofed, forwardedFor: "198.51.100.7" }, 1),
    ).toEqual({ key: "198.51.100.7", source: "forwarded" });
    expect(
      resolveClient(
        { ...spoofed, forwardedFor: "203.0.113.5, 198.51.100.7" },
        2,
      ),
    ).toEqual({ key: "203.0.113.5", source: "forwarded" });
    expect(resolveClient({ ...spoofed, socket: "192.0.2.1" }, 0)).toEqual({
      key: "192.0.2.1",
      source: "socket",
    });
  });

  test("believes CF-Connecting-IP from a Cloudflare peer", () => {
    const forwardedFor = `6.6.6.6, 203.0.113.5, ${CF_EDGE}`;
    expect(
      resolveClient({ forwardedFor, cfConnectingIP: "203.0.113.5", socket }, 2),
    ).toEqual({ key: "203.0.113.5", source: "cloudflare" });
    // Traefik may replace X-Forwarded-For with the edge address alone.
    expect(
      resolveClient(
        { forwardedFor: CF_EDGE, cfConnectingIP: " 203.0.113.5 ", socket },
        2,
      ),
    ).toEqual({ key: "203.0.113.5", source: "cloudflare" });
    // With no proxy hops the socket itself is the peer.
    expect(
      resolveClient(
        {
          forwardedFor: "6.6.6.6",
          cfConnectingIP: "203.0.113.5",
          socket: "172.64.0.1",
        },
        0,
      ),
    ).toEqual({ key: "203.0.113.5", source: "cloudflare" });
  });

  test("falls back when a Cloudflare peer sends an invalid or no CF-Connecting-IP", () => {
    const forwardedFor = `203.0.113.5, ${CF_EDGE}`;
    for (const cfConnectingIP of [
      undefined,
      null,
      "",
      "not-an-ip",
      "203.0.113.5, 6.6.6.6",
      "fe80::1%eth0",
    ]) {
      expect(
        resolveClient({ forwardedFor, cfConnectingIP, socket }, 2),
      ).toEqual({ key: "203.0.113.5", source: "forwarded" });
    }
    const edgeOnly = { forwardedFor: CF_EDGE, cfConnectingIP: "bad", socket };
    expect(resolveClient(edgeOnly, 2)).toEqual({
      key: socket,
      source: "socket",
    });
  });

  test("accepts an IPv6 Cloudflare peer", () => {
    expect(
      resolveClient(
        { forwardedFor: "2606:4700::1", cfConnectingIP: "203.0.113.5" },
        1,
      ),
    ).toEqual({ key: "203.0.113.5", source: "cloudflare" });
  });

  test("keys IPv6 clients by their /64", () => {
    const key = (address: string) =>
      resolveClient({ forwardedFor: address }, 1).key;
    expect(key("2001:db8:1:2:aaaa::1")).toBe("2001:db8:1:2::/64");
    expect(key("2001:db8:1:2:ffff:ffff:ffff:ffff")).toBe(
      key("2001:db8:1:2::1"),
    );
    expect(key("2001:db8:1:3::1")).not.toBe(key("2001:db8:1:2::1"));
    expect(
      resolveClient(
        { forwardedFor: CF_EDGE, cfConnectingIP: "2001:DB8:1:2::99" },
        1,
      ),
    ).toEqual({ key: "2001:db8:1:2::/64", source: "cloudflare" });
  });

  test("treats IPv4-mapped IPv6 as the IPv4 address", () => {
    const key = (address: string) =>
      resolveClient({ forwardedFor: address }, 1).key;
    expect(key("::ffff:203.0.113.5")).toBe("203.0.113.5");
    expect(key("::ffff:cb00:7105")).toBe("203.0.113.5");
    expect(resolveClient({ socket: "::ffff:192.0.2.1" }, 0)).toEqual({
      key: "192.0.2.1",
      source: "socket",
    });
  });

  test("rejects zone ids in forwarded entries", () => {
    const zoned = resolveClient({ forwardedFor: "fe80::1%eth0", socket }, 1);
    expect(zoned).toEqual({ key: socket, source: "socket" });
  });

  test("handles missing headers and empty entries", () => {
    expect(resolveClient({ socket: "192.0.2.1" }, 1)).toEqual({
      key: "192.0.2.1",
      source: "socket",
    });
    expect(resolveClient({}, 2)).toEqual({ key: "unknown", source: "unknown" });
    expect(resolveClient({ forwardedFor: "", socket }, 1)).toEqual({
      key: socket,
      source: "socket",
    });
    expect(
      resolveClient({ forwardedFor: "203.0.113.5, , ", socket }, 1),
    ).toEqual({ key: socket, source: "socket" });
    expect(
      resolveClient({ forwardedFor: "203.0.113.5,,192.0.2.10", socket }, 2),
    ).toEqual({ key: socket, source: "socket" });
    // An empty last entry leaves the socket as the peer.
    expect(
      resolveClient(
        {
          forwardedFor: "6.6.6.6,",
          cfConnectingIP: "203.0.113.5",
          socket: CF_EDGE,
        },
        1,
      ),
    ).toEqual({ key: "203.0.113.5", source: "cloudflare" });
  });
});
