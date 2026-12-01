import { createBackend } from "../backend.js";
import type { BuildContext } from "../config.js";
export async function serve(ctx: BuildContext, kind: "startDev" | "preview") {
  const backend = await createBackend(ctx);
  ctx.onDispose(() => backend.close());
  ctx.signal.throwIfAborted();
  const result = await backend[kind]();
  if (ctx.signal.aborted) {
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const abort = () => resolve();
    ctx.signal.addEventListener("abort", abort, { once: true });
    ctx.onDispose(() => {
      ctx.signal.removeEventListener("abort", abort);
    });
    // Surface HTTP server errors as command failures after successful startup.
    const server = result.server.httpServer;
    const error = (e: Error) => reject(e);
    server?.on("error", error);
    ctx.onDispose(() => {
      server?.off("error", error);
    });
  });
}
