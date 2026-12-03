import { transformDeploymentHtml } from "./deployment";
import { realpath } from "node:fs/promises";
import { extname, isAbsolute, relative, resolve, sep } from "node:path";
import type { ProductionMetadata } from "./types";

/** Only frontend files recorded by the build may be served; server code is never public. */
export async function createAssetHandler(
  directory: string,
  metadata: ProductionMetadata,
  deploymentPrefix = "",
  appPrefix = "",
) {
  const root = await realpath(directory);
  const files = new Set(metadata.files);
  const base = metadata.base.replace(/\/+$/, "");
  const prefix = `${base}/`;

  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    const missing = () => new Response("Не найдено", { status: 404 });

    if (url.pathname === "/" && base !== "") {
      return Response.redirect(
        new URL(`${deploymentPrefix}${appPrefix}${base}`, url),
        302,
      );
    }

    if (!["GET", "HEAD", "OPTIONS"].includes(request.method)) {
      return missing();
    }

    if (url.pathname !== base && !url.pathname.startsWith(prefix)) {
      return missing();
    }

    let name: string;

    try {
      name = decodeURIComponent(
        url.pathname === base ? "" : url.pathname.slice(prefix.length),
      );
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

    const navigation = !extname(name);

    if (!name || name.endsWith("/")) {
      name += "index.html";
    }

    if (
      !files.has(name) &&
      navigation &&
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
    if (!headers.has("Cache-Control")) {
      headers.set(
        "Cache-Control",
        name.endsWith(".html") || name.endsWith(".json")
          ? "no-cache"
          : "public, max-age=0, must-revalidate",
      );
    }

    const response = new Response(request.method === "HEAD" ? null : file, {
      headers,
    });

    return transformDeploymentHtml(response, deploymentPrefix, appPrefix);
  };
}
