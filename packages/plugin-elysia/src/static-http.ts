import type { AssetEncoding } from "./static-assets";

export function appendVary(headers: Headers, value: string): void {
  const fields = (headers.get("Vary") ?? "")
    .toLowerCase()
    .split(",")
    .map((field) => field.trim());
  if (fields.includes("*")) {
    return;
  }
  for (const name of value.split(",").map((field) => field.trim())) {
    if (name === "*") {
      headers.set("Vary", "*");
      return;
    }
    if (name && !fields.includes(name.toLowerCase())) {
      headers.append("Vary", name);
      fields.push(name.toLowerCase());
    }
  }
}

/** Prefer Brotli on equal quality, but never send an explicitly refused encoding. */
export function selectEncoding(
  accept: string | null,
  available: readonly AssetEncoding[],
): AssetEncoding | "identity" | undefined {
  const qualities = new Map<string, number>();
  for (const entry of (accept ?? "").toLowerCase().split(",")) {
    const [name, ...parameters] = entry.trim().split(";");
    const quality = parameters
      .find((parameter) => parameter.trim().startsWith("q="))
      ?.trim()
      .slice(2);
    const value = quality === undefined ? 1 : Number(quality);
    qualities.set(
      name.trim(),
      Number.isFinite(value) && value >= 0 && value <= 1 ? value : 0,
    );
  }

  let selected: AssetEncoding | undefined;
  let best = 0;
  for (const encoding of available) {
    const quality = qualities.get(encoding) ?? qualities.get("*") ?? 0;
    if (quality > best) {
      best = quality;
      selected = encoding;
    }
  }
  const identity = qualities.get("identity");
  if (identity !== undefined && identity > best) {
    return "identity";
  }
  if (
    !selected &&
    identity !== 0 &&
    (identity !== undefined || qualities.get("*") !== 0)
  ) {
    return "identity";
  }
  return selected;
}

function isNotModified(request: Request, headers: Headers): boolean {
  const etag = headers.get("ETag");
  const condition = request.headers.get("If-None-Match");
  if (condition !== null) {
    return (
      condition.trim() === "*" ||
      (etag !== null &&
        (condition.match(/(?:W\/)?"[^"]*"/g) ?? []).some(
          (tag) => tag.replace(/^W\//, "") === etag.replace(/^W\//, ""),
        ))
    );
  }
  const since = request.headers.get("If-Modified-Since");
  const modified = headers.get("Last-Modified");
  return (
    since !== null &&
    modified !== null &&
    Date.parse(modified) <= Date.parse(since)
  );
}

function requestRange(
  request: Request,
  headers: Headers,
  size: number,
): { start: number; end: number } | "unsatisfiable" | undefined {
  const value = request.headers.get("Range");
  if (request.method !== "GET" || !value) {
    return undefined;
  }
  const validator = request.headers.get("If-Range");
  if (
    validator &&
    (validator.startsWith("W/") ||
      (validator !== headers.get("ETag") &&
        validator !== headers.get("Last-Modified")))
  ) {
    return undefined;
  }
  const match = /^bytes=(\d*)-(\d*)$/.exec(value.trim());
  if (!match || (!match[1] && !match[2])) {
    return undefined;
  }
  const start = match[1]
    ? Number(match[1])
    : Math.max(0, size - Number(match[2]));
  const end =
    match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start >= size ||
    start > end
  ) {
    return "unsatisfiable";
  }
  return { start, end };
}

/** Conditional requests and ranges apply to the selected representation's bytes. */
export function assetResponse(
  request: Request,
  body: Blob,
  headers: Headers,
  allowNotModified = true,
): Response {
  headers.set("Content-Length", String(body.size));
  headers.set("Accept-Ranges", "bytes");

  if (
    allowNotModified &&
    !/\bno-store\b/i.test(headers.get("Cache-Control") ?? "") &&
    isNotModified(request, headers)
  ) {
    headers.delete("Content-Length");
    return new Response(null, { status: 304, headers });
  }

  const range = requestRange(request, headers, body.size);
  if (range === "unsatisfiable") {
    headers.set("Content-Range", `bytes */${body.size}`);
    headers.set("Content-Length", "0");
    headers.set("Cache-Control", "no-store");
    return new Response(null, { status: 416, headers });
  }
  if (range) {
    headers.set(
      "Content-Range",
      `bytes ${range.start}-${range.end}/${body.size}`,
    );
    headers.set("Content-Length", String(range.end - range.start + 1));
    return new Response(body.slice(range.start, range.end + 1), {
      status: 206,
      headers,
    });
  }

  return new Response(request.method === "HEAD" ? null : body, { headers });
}
