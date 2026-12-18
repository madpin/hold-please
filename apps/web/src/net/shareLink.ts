// Browser-local destination for a server-issued share path.
export function shareLink(origin: string, path: string) {
  return origin + path;
}
