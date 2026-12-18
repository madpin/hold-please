// Opt-in browser diagnostics for production builds.
export const debugEnabled =
  import.meta.env.DEV ||
  new URLSearchParams(location.search).get("debug") === "1";
