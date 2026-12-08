import {
  deploymentMetaName,
  mainMfeBasePathAttribute,
  normalizeDeploymentPrefix,
  prefixDeploymentPath,
} from "@micro-chef/runtime/internal";
import { ChefError } from "@micro-chef/core";

export function readDeploymentPrefix(): string {
  return readPrefix("CHEF_DEPLOYMENT_PREFIX");
}

export function readAppPrefix(): string {
  return readPrefix("CHEF_APP_PREFIX");
}

function readPrefix(name: string): string {
  try {
    return normalizeDeploymentPrefix(process.env[name] ?? "");
  } catch {
    throw new ChefError(`${name}: некорректный префикс стенда или приложения`);
  }
}

export function transformDeploymentHtml(
  response: Response,
  prefix: string,
  appPrefix = "",
): Response {
  if (
    (!prefix && !appPrefix) ||
    response.headers
      .get("content-type")
      ?.split(";", 1)[0]
      .trim()
      .toLowerCase() !== "text/html"
  ) {
    return response;
  }

  const headers = new Headers(response.headers);
  let body = response.body;
  const encoding = headers.get("Content-Encoding");

  if (body && encoding && encoding !== "identity") {
    if (encoding !== "gzip" && encoding !== "deflate" && encoding !== "br") {
      throw new ChefError(
        "Неподдерживаемое сжатие HTML при подготовке префикса стенда",
      );
    }

    // Bun supports Brotli, but TypeScript's DOM declaration omits it.
    const format =
      encoding === "br" ? ("brotli" as CompressionFormat) : encoding;

    body = body.pipeThrough(new DecompressionStream(format));
  }

  headers.set("Cache-Control", "no-store");
  for (const name of [
    "Content-Encoding",
    "Content-Length",
    "ETag",
    "Last-Modified",
  ]) {
    headers.delete(name);
  }

  return new HTMLRewriter()
    .on(`meta[name="${deploymentMetaName}"]`, {
      element(element) {
        element.setAttribute("content", prefix);
      },
    })
    .on(`script[${mainMfeBasePathAttribute}]`, {
      element(element) {
        const base = element.getAttribute(mainMfeBasePathAttribute) ?? "";
        element.setAttribute(
          mainMfeBasePathAttribute,
          `${prefix}${appPrefix}${base.replace(/\/+$/, "")}` || "/",
        );
      },
    })
    .on("script[data-chef-asset][src], link[data-chef-asset][href]", {
      element(element) {
        const attribute = element.tagName === "script" ? "src" : "href";
        const path = element.getAttribute(attribute);

        if (path?.startsWith("/") && !path.startsWith("//")) {
          element.setAttribute(
            attribute,
            prefixDeploymentPath(`${prefix}${appPrefix}`, path),
          );
        }
      },
    })
    .transform(
      new Response(body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      }),
    );
}
