import { forwardingHeaders } from "@micro-chef/server";
import { authRouteCookie } from "./auth-routes";

export function upstreamHeaders(request: Request, hopHeader: string): Headers {
  const headers = forwardingHeaders(request.headers);
  const cookies = headers.get("cookie");
  if (cookies) {
    const forwarded = cookies
      .split(";")
      .filter((cookie) => cookie.split("=", 1)[0].trim() !== authRouteCookie)
      .join(";")
      .trim();
    if (forwarded) {
      headers.set("cookie", forwarded);
    } else {
      headers.delete("cookie");
    }
  }
  for (const name of [
    "host",
    "content-length",
    "forwarded",
    "x-forwarded-host",
    "x-forwarded-proto",
    "x-forwarded-for",
  ]) {
    headers.delete(name);
  }
  headers.set(hopHeader, "1");
  return headers;
}

function isWithinPath(path: string, mount: string): boolean {
  return (
    mount === "/" ||
    path === mount ||
    path.startsWith(`${mount.replace(/\/$/, "")}/`)
  );
}

/** Preserve every cookie attribute, including extension attributes unknown to Bun. */
export function downstreamResponse(
  response: Response,
  target: string,
  publicMount: string,
  cookieMount = publicMount,
): Response {
  const targetUrl = new URL(target);
  const targetMount = targetUrl.pathname.replace(/\/$/, "") || "/";
  const headers = forwardingHeaders(response.headers);
  const cookies = headers.getSetCookie();
  headers.delete("set-cookie");
  for (const cookie of cookies) {
    const path = Bun.Cookie.parse(cookie).path;
    let paths = [path];
    if (path.startsWith("/") && !isWithinPath(cookieMount, path)) {
      if (isWithinPath(targetMount, path)) {
        paths = [cookieMount];
      } else if (isWithinPath(path, targetMount)) {
        const suffix = path.slice(targetMount.length);
        // Login before manifest and source-bound API must see the same scoped cookie.
        paths = [...new Set([cookieMount + suffix, publicMount + suffix])];
      }
    }
    for (const rewritten of paths) {
      headers.append(
        "set-cookie",
        rewritten === path
          ? cookie
          : cookie.replace(
              /(;\s*path\s*=\s*)[^;]*/gi,
              (_attribute, prefix: string) => `${prefix}${rewritten}`,
            ),
      );
    }
  }
  const location = headers.get("location");
  if (
    location?.startsWith("/") ||
    location?.startsWith("http:") ||
    location?.startsWith("https:")
  ) {
    const redirect = new URL(location, target);
    if (
      redirect.origin === targetUrl.origin &&
      isWithinPath(redirect.pathname, targetMount)
    ) {
      redirect.pathname =
        publicMount + redirect.pathname.slice(targetMount.length);
      headers.set("location", redirect.href);
    }
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
