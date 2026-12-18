// OpenRouter PKCE and single-use callback state.
import { ApiError, exchangeOpenRouter } from "./api";

const sessionKey = "hp.v1.pkce";
export const connectedNotice = "hp.v1.openrouter-connected";
function base64url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}
export function randomToken() {
  return base64url(crypto.getRandomValues(new Uint8Array(32)));
}
export async function challenge(verifier: string) {
  return base64url(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)),
    ),
  );
}
export async function authorization(
  origin: string,
  path: string,
  storage: Pick<Storage, "setItem">,
) {
  if (!crypto.subtle)
    throw new Error(
      "OpenRouter needs a secure connection. Open hold-please over HTTPS or on localhost.",
    );
  const verifier = randomToken(),
    state = randomToken();
  const url = new URL("https://openrouter.ai/auth");
  url.search = new URLSearchParams({
    callback_url: `${origin}/llm/callback`,
    code_challenge: await challenge(verifier),
    code_challenge_method: "S256",
    state,
    key_label: "hold-please",
  }).toString();
  storage.setItem(sessionKey, JSON.stringify({ verifier, state, path }));
  return url.href;
}
export function consume(
  storage: Pick<Storage, "getItem" | "removeItem">,
  origin: string,
) {
  const raw = storage.getItem(sessionKey);
  storage.removeItem(sessionKey);
  let data: { path?: unknown; verifier?: unknown; state?: unknown } | undefined;
  try {
    data = JSON.parse(raw ?? "null");
  } catch {}
  let url: URL | null = null;
  try {
    if (typeof data?.path === "string") url = new URL(data.path, origin);
  } catch {}
  const path =
    url?.origin === origin &&
    !url.pathname.startsWith("//") &&
    url.pathname !== "/llm/callback"
      ? url.pathname + url.search + url.hash
      : "/";
  return {
    path,
    verifier: typeof data?.verifier === "string" ? data.verifier : "",
    state: typeof data?.state === "string" ? data.state : "",
  };
}
export async function finishCallback(
  query: URLSearchParams,
  session: ReturnType<typeof consume>,
) {
  if (query.has("error"))
    throw new Error(
      "OpenRouter didn’t authorize this connection. You can try again when you’re ready.",
    );
  if (!session.verifier || !session.state)
    throw new Error(
      "This connection has expired. Start a new connection in this tab.",
    );
  if (query.get("state") !== session.state)
    throw new Error(
      "This return link doesn’t match your connection request. Start again from this tab.",
    );
  const code = query.get("code");
  if (!code) throw new Error("OpenRouter didn’t return a connection code.");
  await exchangeOpenRouter(code, session.verifier);
}
export function connectionError(e: unknown, exchange = false) {
  if (e instanceof ApiError) {
    if (e.code === "blocked_url")
      return `That address isn’t allowed. ${e.message}`;
    if (e.status === 400)
      return exchange
        ? "This connection code is invalid or has expired. Try connecting again."
        : "Check the base URL, key and model, then try again.";
    if (e.status === 403)
      return "The server refused this request. Reopen hold-please on its original address.";
    if (e.status === 413)
      return "The request is too large. Try a shorter connection request.";
    if (e.status === 429)
      return e.retryAfterSec === undefined
        ? "Too many requests. Try again later."
        : `Too many requests. Try again in ${e.retryAfterSec} seconds.`;
    if (e.status === 502)
      return "The connection service is unavailable. Try again shortly.";
  }
  return e instanceof Error ? e.message : "Couldn’t complete the connection.";
}
