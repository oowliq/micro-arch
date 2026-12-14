import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { promisify } from "node:util";
import { brotliCompress, constants, gzip } from "node:zlib";
import { serverOutputDirectory } from "./artifact";

export type AssetEncoding = "br" | "gzip";

export interface StaticAssetMetadata {
  etag: string;
  modified: string;
  encodings?: Partial<Record<AssetEncoding, { path: string; etag: string }>>;
}

const minCompressibleBytes = 1024;
const maxCompressibleBytes = 16 * 1024 * 1024;
const compressBrotli = promisify(brotliCompress);
const compressGzip = promisify(gzip);
const compressibleType =
  /^(?:text\/|application\/(?:javascript|json|xml|wasm)|image\/svg\+xml)/;

export async function assetEtag(file: Blob): Promise<string> {
  const hash = new Bun.CryptoHasher("sha256");
  for await (const chunk of file.stream()) {
    hash.update(chunk);
  }
  return `"${hash.digest("hex")}"`;
}

/** Bound temporary memory; large files remain streamed directly from disk. */
export async function compressAsset(
  file: Blob,
): Promise<Partial<Record<AssetEncoding, Blob>>> {
  if (
    file.size < minCompressibleBytes ||
    file.size > maxCompressibleBytes ||
    !compressibleType.test(file.type)
  ) {
    return {};
  }
  const bytes = await file.arrayBuffer();
  const encodings: Partial<Record<AssetEncoding, Blob>> = {};
  const brotli = await compressBrotli(bytes, {
    params: { [constants.BROTLI_PARAM_QUALITY]: 5 },
  });
  if (brotli.byteLength < file.size) {
    encodings.br = new Blob([brotli]);
  }
  const gzipped = await compressGzip(bytes);
  if (gzipped.byteLength < file.size) {
    encodings.gzip = new Blob([gzipped]);
  }
  return encodings;
}

/** Build-only variants live outside the public file allowlist. */
export async function prepareStaticAssets(
  directory: string,
  files: readonly string[],
  runtimeAssets: readonly string[] = [],
): Promise<Record<string, StaticAssetMetadata>> {
  const assets: Record<string, StaticAssetMetadata> = Object.create(null);
  const runtime = new Set(runtimeAssets);
  let compressedDirectory: string | undefined;

  for (const name of files) {
    const file = Bun.file(join(directory, name));
    const metadata: StaticAssetMetadata = {
      etag: await assetEtag(file),
      modified: new Date(file.lastModified).toUTCString(),
    };
    assets[name] = metadata;
    if (runtime.has(name)) {
      continue;
    }
    const encodings = await compressAsset(file);
    for (const encoding of ["br", "gzip"] as const) {
      const compressed = encodings[encoding];
      if (!compressed) {
        continue;
      }
      if (!compressedDirectory) {
        const serverDirectory = join(directory, serverOutputDirectory);
        await mkdir(serverDirectory, { recursive: true });
        compressedDirectory = await mkdtemp(join(serverDirectory, "assets-"));
      }
      const etag = await assetEtag(compressed);
      const path = join(
        compressedDirectory,
        `${etag.slice(1, -1)}.${encoding}`,
      );
      await writeFile(path, new Uint8Array(await compressed.arrayBuffer()));
      metadata.encodings ??= {};
      metadata.encodings[encoding] = {
        path: relative(directory, path).replaceAll("\\", "/"),
        etag,
      };
    }
  }
  return assets;
}
