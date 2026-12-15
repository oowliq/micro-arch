import { traceStep } from "@micro-chef/core";
import { resolveServerProvider, waitForServer } from "@micro-chef/server";
import type { BuildContext } from "../config";

export async function run(ctx: BuildContext) {
  const provider = await resolveServerProvider(ctx.extensions);

  ctx.signal.throwIfAborted();
  const server = await traceStep(
    ctx.logger,
    `Запуск preview · ${provider.id}`,
    () =>
      provider.preview({
        signal: ctx.signal,
        outputDirectory: ctx.config.output.dir,
        overrides: {
          command: "preview",
          logger: ctx.logger,
          ...(typeof ctx.overrides.host === "string"
            ? { host: ctx.overrides.host }
            : {}),
          ...(typeof ctx.overrides.port === "number"
            ? { port: ctx.overrides.port }
            : {}),
        },
      }),
  );

  ctx.onDispose(() => server.close());
  await waitForServer(ctx, server);
}
