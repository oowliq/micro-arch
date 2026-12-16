import { ChefError } from "@micro-chef/core";
import { readRuntimeConfig, serializeRuntimeConfig } from "@micro-chef/server";
import { embedRuntimeConfig } from "./runtime-config";
import { transformDeploymentHtml } from "./deployment";
import { realpath } from "node:fs/promises";
import { extname, isAbsolute, relative, resolve, sep } from "node:path";
import type { ProductionMetadata } from "./types";
import { assetEtag, compressAsset, type AssetEncoding } from "./static-assets";
import { appendVary, assetResponse, selectEncoding } from "./static-http";
import { createResponseHeaderPolicy } from "./response-headers";
import { serverOutputDirectory } from "./artifact";

/** Only frontend files recorded by the build may be served; server code is never public. */
export async function createAssetHandler(
  directory: string,
  metadata: ProductionMetadata,
  deploymentPrefix = "",
  appPrefix = "",
  excludedAssets: readonly string[] = [],
) {
  const root = await realpath(directory);
  const files = new Set(metadata.files);
  for (const name of excludedAssets) {
    files.delete(name);
  }

  const immutable = new Set(metadata.immutableAssets);
  const base = metadata.base.replace(/\/+$/, "");
  const prefix = `${base}/`;
  const responseHeaders = createResponseHeaderPolicy(metadata.responseHeaders);
  const cacheControl = Object.entries(metadata.responseHeaders ?? {}).find(
    ([name]) => name.toLowerCase() === "cache-control",
  )?.[1].value;

  async function readAsset(name: string) {
    const path = resolve(root, name);
    let canonical: string;

    try {
      canonical = await realpath(path);
    } catch {
      return undefined;
    }

    const within = relative(root, canonical);

    if (
      isAbsolute(within) ||
      within === ".." ||
      within.startsWith(`..${sep}`)
    ) {
      return undefined;
    }

    const file = Bun.file(canonical);

    if (!(await file.exists())) {
      return undefined;
    }

    return file;
  }

  const prepared = new Map<
    string,
    { file: Blob; encodings: Partial<Record<AssetEncoding, Blob>> }
  >();

  async function prepare(name: string, file: Blob) {
    prepared.set(name, { file, encodings: await compressAsset(file) });
  }

  if (metadata.runtimeConfig) {
    const serialized = serializeRuntimeConfig(
      readRuntimeConfig(metadata.runtimeConfig.variables),
    );

    if (metadata.runtimeConfig.assets.length === 0) {
      throw new ChefError(
        "В сборке отсутствуют JS assets runtime-конфигурации",
      );
    }

    for (const name of metadata.runtimeConfig.assets) {
      const file = files.has(name) ? await readAsset(name) : undefined;
      if (!file) {
        throw new ChefError(
          "Не найден JS asset runtime-конфигурации внутри каталога сборки",
        );
      }

      await prepare(
        name,
        new Blob([embedRuntimeConfig(await file.text(), serialized)], {
          type: "text/javascript; charset=utf-8",
        }),
      );
    }
  }

  if (deploymentPrefix || appPrefix) {
    for (const name of files) {
      if (!/\.html?$/i.test(name)) {
        continue;
      }
      const file = await readAsset(name);
      if (file) {
        const response = transformDeploymentHtml(
          new Response(file),
          deploymentPrefix,
          appPrefix,
        );
        await prepare(
          name,
          new Blob([await response.arrayBuffer()], { type: file.type }),
        );
      }
    }
  }

  const validators = new Map<string, { etag: string; modified: string }>();

  return async (
    request: Request,
    mode: "file" | "spa" = "spa",
  ): Promise<Response> => {
    const url = new URL(request.url);
    const failure = (status: number, message: string) =>
      new Response(request.method === "HEAD" ? null : message, {
        status,
        headers: {
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    const missing = () => failure(404, "Не найдено");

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
      const pathname = url.pathname.replace(/\/{2,}/g, "/");
      name = decodeURIComponent(pathname.slice(prefix.length));
    } catch {
      return failure(400, "Некорректный путь");
    }

    if (
      name.includes("\\") ||
      name.includes("\0") ||
      name.split("/").some((part) => part.startsWith(".")) ||
      name.startsWith(`${serverOutputDirectory}/`)
    ) {
      return missing();
    }

    const headers = new Headers(metadata.headers);
    // Cache policy must be known before choosing a conditional 304 or a file representation.
    if (
      cacheControl != null &&
      !/\bno-store\b/i.test(headers.get("Cache-Control") ?? "")
    ) {
      headers.set("Cache-Control", cacheControl);
    }
    headers.set("X-Content-Type-Options", "nosniff");
    const origin = request.headers.get("origin");

    if (metadata.origins.length && !metadata.origins.includes("*")) {
      appendVary(headers, "Origin");
    }

    if (
      origin &&
      (metadata.origins.includes(origin) || metadata.origins.includes("*"))
    ) {
      headers.set(
        "Access-Control-Allow-Origin",
        metadata.origins.includes("*") ? "*" : origin,
      );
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
      mode === "spa" &&
      !files.has(name) &&
      navigation &&
      request.headers.get("accept")?.includes("text/html")
    ) {
      name = "index.html";
    }

    if (!files.has(name)) {
      return missing();
    }

    const preparedAsset = prepared.get(name);
    const original = preparedAsset ? undefined : await readAsset(name);
    const file = preparedAsset?.file ?? original;
    if (!file) {
      return missing();
    }

    headers.set("Content-Type", file.type);
    if (!headers.has("Cache-Control")) {
      let policy = "public, max-age=0, must-revalidate";
      if (
        /^(?:text\/html|application\/(?:json|manifest\+json))(?:;|$)/i.test(
          file.type,
        )
      ) {
        policy = "no-cache";
      } else if (immutable.has(name)) {
        policy = "public, max-age=31536000, immutable";
      }
      headers.set("Cache-Control", policy);
    }

    if (preparedAsset) {
      headers.set("Cache-Control", "no-store");
      for (const header of [
        "ETag",
        "Last-Modified",
        "Content-Length",
        "Content-Encoding",
      ]) {
        headers.delete(header);
      }
    } else {
      let validator = metadata.assets?.[name] ?? validators.get(name);
      if (!validator && original) {
        validator = {
          etag: await assetEtag(original),
          modified: new Date(original.lastModified).toUTCString(),
        };
        validators.set(name, validator);
      }
      if (validator) {
        headers.set("ETag", validator.etag);
        headers.set("Last-Modified", validator.modified);
      }
    }

    const encoded =
      preparedAsset?.encodings ?? metadata.assets?.[name]?.encodings ?? {};
    const available = (["br", "gzip"] as const).filter(
      (encoding) => encoded[encoding],
    );
    // Ranges use the uncompressed representation when the client permits it.
    const rangeRequested =
      request.method === "GET" && request.headers.has("Range");
    const identityAllowed =
      selectEncoding(request.headers.get("Accept-Encoding"), []) === "identity";
    const encoding =
      rangeRequested && identityAllowed
        ? "identity"
        : selectEncoding(request.headers.get("Accept-Encoding"), available);
    appendVary(headers, "Accept-Encoding");
    if (!encoding) {
      const response = failure(406, "Нет подходящего представления ресурса");
      response.headers.set("Vary", headers.get("Vary") ?? "Accept-Encoding");
      return response;
    }

    let body = file;
    if (encoding !== "identity") {
      const memory = preparedAsset?.encodings[encoding];
      const stored = metadata.assets?.[name]?.encodings?.[encoding];
      const compressed =
        memory ?? (stored ? await readAsset(stored.path) : undefined);
      if (!compressed) {
        return missing();
      }
      body = compressed;
      headers.set("Content-Encoding", encoding);
      if (!preparedAsset && stored) {
        headers.set("ETag", stored.etag);
      }
    } else {
      headers.delete("Content-Encoding");
    }
    const cacheable =
      !preparedAsset &&
      !/\bno-store\b/i.test(headers.get("Cache-Control") ?? "");
    responseHeaders.applyFrontend(headers);
    return assetResponse(
      responseHeaders.prepareFrontendRequest(request),
      body,
      headers,
      cacheable,
    );
  };
}
