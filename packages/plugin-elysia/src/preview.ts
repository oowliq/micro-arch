import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { ChefError } from "@micro-chef/core";
import { serverOutputDirectory } from "./artifact";
import type {
  ProductionOverrides,
  ServerHandle,
  ServerPreviewInput,
} from "@micro-chef/server";

export async function startPreview({
  outputDirectory,
  overrides,
  signal,
}: ServerPreviewInput): Promise<ServerHandle> {
  const entry = join(outputDirectory, serverOutputDirectory, "index.js");

  if (!(await Bun.file(entry).exists())) {
    throw new ChefError(
      "Готовый сервер не найден. Сначала выполните chef build.",
      1,
    );
  }

  const artifact = (await import(pathToFileURL(entry).href)) as {
    start(options: ProductionOverrides): Promise<ServerHandle>;
  };

  signal.throwIfAborted();

  return artifact.start(overrides);
}
