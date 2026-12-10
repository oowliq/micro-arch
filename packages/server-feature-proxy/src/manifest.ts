import { readRemoteManifest, forwardingHeaders } from "@micro-chef/server";
import { z } from "zod";

const entrySchema = z.object({
  name: z.string().min(1),
  path: z.string().optional(),
  type: z.string().optional(),
});
const assetFiles = z.object({
  sync: z.array(z.string()),
  async: z.array(z.string()),
});
const assetsSchema = z.object({ js: assetFiles, css: assetFiles });

// Validate the shape consumed by MF 2.9.4 before pinning it for the process lifetime.
const manifestSchema = z.object({
  metaData: z
    .object({
      remoteEntry: entrySchema,
      buildInfo: z.object({ buildVersion: z.string() }),
      globalName: z.string().min(1),
      publicPath: z.string().optional(),
      getPublicPath: z.string().optional(),
      types: z
        .object({
          path: z.string(),
          name: z.string(),
          zip: z.string().optional(),
          api: z.string().optional(),
        })
        .optional(),
      ssrRemoteEntry: entrySchema.optional(),
    })
    .refine(
      (metadata) =>
        metadata.publicPath !== undefined ||
        metadata.getPublicPath !== undefined,
    ),
  shared: z.array(
    z.object({
      name: z.string(),
      version: z.string().optional(),
      referenceExports: z.array(z.string()).optional(),
      assets: assetsSchema.optional(),
    }),
  ),
  remotes: z
    .array(
      z
        .object({
          federationContainerName: z.string().min(1),
          entry: z.string().optional(),
          version: z.string().optional(),
        })
        .refine(
          (remote) =>
            remote.entry !== undefined || remote.version !== undefined,
        ),
    )
    .optional(),
  exposes: z
    .array(
      z.object({
        name: z.string(),
        path: z.string().optional(),
        assets: assetsSchema.optional(),
      }),
    )
    .optional(),
});

export class ManifestError extends Error {
  constructor(readonly status: number) {
    super("Не удалось выбрать manifest микрофронта");
  }
}

export async function loadManifest(url: string, signal: AbortSignal) {
  const response = await fetch(url, {
    signal,
    decompress: false,
    redirect: "manual",
    headers: { "x-chef-feature-proxy": "1" },
  });
  return parseManifest(response, signal);
}

export async function parseManifest(response: Response, signal?: AbortSignal) {
  if (response.status !== 200) {
    await response.body?.cancel();
    const status = response.status >= 400 ? response.status : 502;
    throw new ManifestError(status);
  }
  const encoding = response.headers.get("content-encoding");
  let content = response;
  if (response.body && encoding && encoding !== "identity") {
    if (!["gzip", "deflate", "br"].includes(encoding)) {
      await response.body.cancel();
      throw new ManifestError(502);
    }
    const format =
      encoding === "br"
        ? ("brotli" as CompressionFormat)
        : (encoding as CompressionFormat);
    content = new Response(
      response.body.pipeThrough(new DecompressionStream(format)),
    );
  }
  const body = await readRemoteManifest(content, signal);
  const manifest: unknown = JSON.parse(new TextDecoder().decode(body));
  if (!manifestSchema.safeParse(manifest).success) {
    throw new ManifestError(502);
  }
  const headers = forwardingHeaders(response.headers);
  for (const name of [
    "content-encoding",
    "content-length",
    "etag",
    "last-modified",
    "set-cookie",
  ]) {
    headers.delete(name);
  }
  headers.set("content-type", "application/json");
  headers.set("cache-control", "no-store");
  return { body, headers };
}

/** A local handler may ignore AbortSignal; release its waiter and discard late bodies. */
export function awaitManifestResponse(
  pending: Promise<Response | undefined>,
  signal: AbortSignal,
): Promise<Response | undefined> {
  return new Promise((resolve, reject) => {
    const abort = () => {
      signal.removeEventListener("abort", abort);
      reject(signal.reason);
    };
    signal.addEventListener("abort", abort, { once: true });
    pending.then(
      (response) => {
        signal.removeEventListener("abort", abort);
        if (signal.aborted) {
          void response?.body?.cancel().catch(() => {});
          return;
        }
        resolve(response);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", abort);
        reject(error);
      },
    );
    if (signal.aborted) {
      abort();
    }
  });
}
