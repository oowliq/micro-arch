import { realpath } from "node:fs/promises";
import { extname, isAbsolute, relative, resolve, sep } from "node:path";
import type { ProductionMetadata } from "./types.js";

/** Only frontend files recorded by the build may be served; server code is never public. */
export async function createAssetHandler(
  directory: string,
  metadata: ProductionMetadata,
) {
  const root = await realpath(directory);
  const files = new Set(metadata.files);
  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    const missing = () => new Response("Не найдено", { status: 404 });
    if (url.pathname === "/" && metadata.base !== "/") {
      return Response.redirect(new URL(metadata.base, url), 302);
    }
    if (!["GET", "HEAD", "OPTIONS"].includes(request.method)) {
      return missing();
    }
    if (!url.pathname.startsWith(metadata.base)) {
      return missing();
    }
    let name: string;
    try {
      name = decodeURIComponent(url.pathname.slice(metadata.base.length));
    } catch {
      return new Response("Некорректный путь", { status: 400 });
    }
    if (
      name.includes("\\") ||
      name.includes("\0") ||
      name.split("/").some((part) => part.startsWith(".")) ||
      name.startsWith("server/")
    ) {
      return missing();
    }
    const headers = new Headers(metadata.headers);
    const origin = request.headers.get("origin");
    if (
      origin &&
      (metadata.origins.includes(origin) || metadata.origins.includes("*"))
    ) {
      headers.set(
        "Access-Control-Allow-Origin",
        metadata.origins.includes("*") ? "*" : origin,
      );
      headers.append("Vary", "Origin");
    }
    if (request.method === "OPTIONS") {
      headers.set("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
      return new Response(null, { status: 204, headers });
    }
    if (!name || name.endsWith("/")) {
      name += "index.html";
    }
    if (
      !files.has(name) &&
      !extname(name) &&
      request.headers.get("accept")?.includes("text/html")
    ) {
      name = "index.html";
    }
    if (!files.has(name)) {
      return missing();
    }
    const path = resolve(root, name);
    let canonical: string;
    try {
      canonical = await realpath(path);
    } catch {
      return missing();
    }
    const within = relative(root, canonical);
    if (
      isAbsolute(within) ||
      within === ".." ||
      within.startsWith(`..${sep}`)
    ) {
      return missing();
    }
    const file = Bun.file(canonical);
    if (!(await file.exists())) {
      return missing();
    }
    headers.set("Content-Type", file.type);
    headers.set(
      "Cache-Control",
      name.endsWith(".html") || name.endsWith(".json")
        ? "no-cache"
        : "public, max-age=0, must-revalidate",
    );
    return new Response(request.method === "HEAD" ? null : file, { headers });
  };
}
