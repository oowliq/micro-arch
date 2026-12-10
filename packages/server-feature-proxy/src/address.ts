/** Ingress must replace these headers with the public request authority. */
export function requestOrigin(request: Request): string {
  const url = new URL(request.url);
  const host = request.headers.get("x-forwarded-host") ?? url.host;
  const protocol =
    request.headers.get("x-forwarded-proto") ?? url.protocol.slice(0, -1);
  if (
    !host ||
    /[\s,/@\\?#]/.test(host) ||
    !["http", "https"].includes(protocol)
  ) {
    throw new Error("Некорректный внешний адрес запроса");
  }
  const origin = new URL(`${protocol}://${host}`);
  if (origin.username || origin.password || origin.pathname !== "/") {
    throw new Error("Некорректный внешний адрес запроса");
  }
  return origin.origin;
}

export function withoutDeployment(path: string, prefix: string): string {
  if (path === prefix) {
    return "";
  }
  return path.startsWith(`${prefix}/`) ? path.slice(prefix.length) : path;
}
