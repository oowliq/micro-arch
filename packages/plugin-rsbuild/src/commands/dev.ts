import { waitForServer } from "@micro-chef/server";
import { createBackend } from "../backend";
import type { BuildContext } from "../config";

export async function run(ctx: BuildContext) {
  const backend = await createBackend(ctx);

  ctx.onDispose(() => backend.close());
  ctx.signal.throwIfAborted();
  const server = await backend.startDev();

  await waitForServer(ctx, server);
}
