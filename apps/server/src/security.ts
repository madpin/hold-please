// Response headers and safe error diagnostics.
const CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; media-src 'self' blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";

export function securityHeaders(publicUrl: URL): Record<string, string> {
  return {
    "Content-Security-Policy": CSP,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "autoplay=(self)",
    ...(publicUrl.protocol === "https:"
      ? { "Strict-Transport-Security": "max-age=31536000" }
      : {}),
  };
}

export function logError(cause: unknown) {
  const name =
    [TypeError, RangeError, SyntaxError, ReferenceError, URIError].find(
      (type) => cause instanceof type,
    )?.name ?? "Error";
  console.error(JSON.stringify({ event: "error", error: name }));
}

export function serverError(publicUrl: URL, cause: unknown) {
  logError(cause);
  return Response.json(
    { error: { code: "internal_error", message: "Internal server error" } },
    { status: 500, headers: securityHeaders(publicUrl) },
  );
}
