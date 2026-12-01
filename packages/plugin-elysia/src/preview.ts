import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { ArchError } from "@micro-arch/core";
import type {
  ProductionOverrides,
  ServerHandle,
  ServerPreviewInput,
} from "@micro-arch/server";

export async function startPreview({
  outputDirectory,
  overrides,
  signal,
}: ServerPreviewInput): Promise<ServerHandle> {
  const entry = join(outputDirectory, "server/index.js");

  if (!(await Bun.file(entry).exists())) {
    throw new ArchError(
      "Готовый сервер не найден. Сначала выполните arch build.",
      1,
    );
  }

  const artifact = (await import(pathToFileURL(entry).href)) as {
    start(options: ProductionOverrides): Promise<ServerHandle>;
  };

  signal.throwIfAborted();

  return artifact.start(overrides);
}
