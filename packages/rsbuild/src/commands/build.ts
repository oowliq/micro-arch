import { createBackend } from '../backend.js';
import type { BuildContext } from '../config.js';
export async function run(ctx: BuildContext) {
  const backend = await createBackend(ctx);
  ctx.onDispose(() => backend.close());
  ctx.signal.throwIfAborted();
  await backend.build();
}
