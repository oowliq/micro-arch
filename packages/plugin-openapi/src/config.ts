import type { BackendProxy } from "@micro-chef/server";

export interface OpenApiOptions {
  /** Absolute HTTP(S) schema URL; undefined skips this backend. */
  schema: (
    backend: BackendProxy,
  ) => string | undefined | Promise<string | undefined>;
  /** A shared parent directory, or the exact directory for each backend. */
  outputDir: string | ((backend: BackendProxy) => string);
}
