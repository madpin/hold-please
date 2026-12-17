// Custom endpoint URL and IP address validation.

const messages = {
  blocked_host: "Endpoint host is blocked",
  invalid_url: "Invalid endpoint URL",
  dns_failed: "Endpoint lookup failed",
  too_large: "Endpoint payload exceeds limit",
  timeout: "Endpoint request timed out",
  redirect: "Endpoint redirected",
  upstream: "Endpoint unavailable",
};

export class EndpointError extends Error {
  constructor(readonly code: keyof typeof messages) {
    super(messages[code]);
  }
}

function ipv4(value: string) {
  const parts = value.split(".");
  if (
    parts.length !== 4 ||
    parts.some((p) => !/^(0|[1-9][0-9]{0,2})$/.test(p) || +p > 255)
  )
    return null;
  return parts.map(Number);
}

function ipv6(value: string) {
  if (value.includes(".")) {
    const end = value.lastIndexOf(":") + 1;
    const tail = ipv4(value.slice(end));
    if (!end || !tail) return null;
    const [a, b, c, d] = tail;
    value =
      value.slice(0, end) +
      ((a << 8) | b).toString(16) +
      ":" +
      ((c << 8) | d).toString(16);
  }
  const halves = value.split("::");
  if (halves.length > 2) return null;
  const [left, right] = halves.map((h) => (h ? h.split(":") : []));
  const words = [...left, ...(right ?? [])];
  const missing = 8 - words.length;
  if (
    words.some((w) => !/^[0-9a-f]{1,4}$/i.test(w)) ||
    (right ? missing < 1 : missing !== 0)
  )
    return null;
  const bytes = new Uint8Array(16);
  const view = new DataView(bytes.buffer);
  left.forEach((w, i) => view.setUint16(2 * i, parseInt(w, 16)));
  right?.forEach((w, i) =>
    view.setUint16(2 * (8 - right.length + i), parseInt(w, 16)),
  );
  return bytes;
}

const v4Ranges = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const;
const v6Ranges = [
  ["::", 96],
  ["::ffff:0:0", 96],
  ["64:ff9b::", 96],
  ["64:ff9b:1::", 48],
  ["2002::", 16],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
  ["2001:db8::", 32],
  ["2001::", 32],
  ["100::", 64],
] as const;

function prefix(
  bytes: ArrayLike<number>,
  network: ArrayLike<number>,
  bits: number,
) {
  for (let i = 0; bits > 0; i++, bits -= 8) {
    if ((bytes[i] ^ network[i]) >> Math.max(0, 8 - bits) !== 0) return false;
  }
  return true;
}

export function addressFamily(address: string, allowPrivate = false): 4 | 6 {
  const v4 = ipv4(address);
  const bytes = v4 ?? ipv6(address);
  if (!bytes) throw new EndpointError("invalid_url");
  if (
    !allowPrivate &&
    (v4
      ? v4Ranges.some(([n, b]) => prefix(bytes, ipv4(n)!, b))
      : v6Ranges.some(([n, b]) => prefix(bytes, ipv6(n)!, b)))
  )
    throw new EndpointError("blocked_host");
  return v4 ? 4 : 6;
}

export function parseEndpointUrl(input: string, allowPrivate = false) {
  const invalid = () => new EndpointError("invalid_url");
  if (input.length > 2048 || /[\p{Cc}\s\\]/u.test(input)) throw invalid();
  const authority =
    /^https:\/\/(\[[0-9a-f:.]+\]|[a-z0-9.-]+)(?::([0-9]+))?(?=[/#]|$)/i.exec(
      input,
    );
  if (!authority || input.split("#", 1)[0].includes("?")) throw invalid();
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw invalid();
  }
  if (url.port && (+url.port <= 1024 || +url.port === 8080)) throw invalid();
  const raw = authority[1].toLowerCase();
  if (raw.startsWith("[")) addressFamily(raw.slice(1, -1), allowPrivate);
  else {
    if (url.hostname !== raw) throw invalid();
    if (ipv4(raw)) addressFamily(raw, allowPrivate);
    else {
      const labels = raw.split(".");
      if (
        raw.length > 253 ||
        !/[a-z]/.test(labels.at(-1)!) ||
        labels.some((l) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(l))
      )
        throw invalid();
      if (
        !allowPrivate &&
        /(^|\.)(localhost|local|internal|lan|home\.arpa)$/.test(raw)
      )
        throw new EndpointError("blocked_host");
    }
  }
  url.hash = "";
  return url;
}
