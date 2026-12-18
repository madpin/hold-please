// Playback tokens and signed MP3 stream URLs.
import { createHmac, hkdfSync, timingSafeEqual } from "node:crypto";
import { SCENE_ID } from "../scenes";
export function streamSigner(secret: string) {
  const key = Buffer.from(
    hkdfSync(
      "sha256",
      Buffer.from(secret, "base64"),
      "",
      "hold-please/alexa-stream/v1",
      32,
    ),
  );
  const sign = (id: string, seed: string) =>
    createHmac("sha256", key).update(`${id}.${seed}`).digest("base64url");
  return {
    sign,
    valid(id: string, seed: string | undefined, sig: string | undefined) {
      if (
        !SCENE_ID.test(id) ||
        !seed ||
        !/^\d{1,10}$/.test(seed) ||
        !sig ||
        !/^[\w-]{43}$/.test(sig)
      )
        return false;
      return timingSafeEqual(Buffer.from(sig), Buffer.from(sign(id, seed)));
    },
  };
}
export function parseToken(token?: unknown) {
  if (typeof token !== "string" || token.length > 100) return null;
  const parts = token.split(".");
  const [version, id, seed, n, retry] = parts;
  if (
    parts.length !== 5 ||
    version !== "hp1" ||
    !SCENE_ID.test(id) ||
    ![seed, n].every(
      (v) => /^(0|[1-9]\d{0,9})$/.test(v) && Number(v) <= 0xffffffff,
    ) ||
    !/^[01]$/.test(retry)
  )
    return null;
  return { id, seed: Number(seed), n: Number(n), retry: Number(retry) };
}
