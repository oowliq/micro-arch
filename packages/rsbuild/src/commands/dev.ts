import { serve } from './serve.js';
import type { BuildContext } from '../config.js';
export async function run(ctx: BuildContext) {
  await serve(ctx, 'startDev');
}
