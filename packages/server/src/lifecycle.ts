import type { CommandContext } from "@micro-chef/core";
import type { ServerHandle } from "./types";

/** The command owns shutdown; providers own only their resources. */
export async function waitForServer(
  context: Pick<CommandContext, "signal" | "onDispose">,
  server: ServerHandle,
): Promise<void> {
  if (context.signal.aborted) {
    return;
  }

  await new Promise<void>((resolve, reject) => {
    const abort = () => resolve();

    context.signal.addEventListener("abort", abort, { once: true });
    context.onDispose(() => context.signal.removeEventListener("abort", abort));
    const unsubscribe = server.onError?.(reject);

    if (unsubscribe) {
      context.onDispose(unsubscribe);
    }
  });
}
