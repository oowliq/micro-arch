import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { ArchError } from "@micro-arch/core";
import type { BuildContext } from "../config.js";
import type { ProductionOverrides } from "@micro-arch/plugin-elysia/production";

export async function run(ctx: BuildContext) {
  const entry = join(ctx.config.output.dir, "server/index.js");
  if (!(await Bun.file(entry).exists())) {
    throw new ArchError(
      "Готовый сервер не найден. Сначала выполните arch build.",
      1,
    );
  }
  const artifact = (await import(pathToFileURL(entry).href)) as {
    start(options: ProductionOverrides): Promise<{ close(): Promise<void> }>;
  };
  ctx.signal.throwIfAborted();
  const server = await artifact.start({
    command: "preview",
    logger: ctx.logger,
    ...(typeof ctx.overrides.host === "string"
      ? { host: ctx.overrides.host }
      : {}),
    ...(typeof ctx.overrides.port === "number"
      ? { port: ctx.overrides.port }
      : {}),
  });
  ctx.onDispose(() => server.close());
  if (ctx.signal.aborted) {
    return;
  }
  await new Promise<void>((resolve) => {
    const abort = () => resolve();
    ctx.signal.addEventListener("abort", abort, { once: true });
    ctx.onDispose(() => ctx.signal.removeEventListener("abort", abort));
  });
}
