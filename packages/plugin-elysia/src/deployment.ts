import {
  deploymentMetaName,
  normalizeDeploymentPrefix,
  prefixDeploymentPath,
} from "@micro-chef/runtime/internal";
import { ChefError } from "@micro-chef/core";

export function readDeploymentPrefix(): string {
  try {
    return normalizeDeploymentPrefix(process.env.CHEF_DEPLOYMENT_PREFIX ?? "");
  } catch {
    throw new ChefError("CHEF_DEPLOYMENT_PREFIX: некорректный префикс стенда");
  }
}

export function transformDeploymentHtml(
  response: Response,
  prefix: string,
): Response {
  if (
    !prefix ||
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
    .on("script[src], link[href]", {
      element(element) {
        const attribute = element.tagName === "script" ? "src" : "href";
        const path = element.getAttribute(attribute);

        if (path?.startsWith("/") && !path.startsWith("//")) {
          element.setAttribute(attribute, prefixDeploymentPath(prefix, path));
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
