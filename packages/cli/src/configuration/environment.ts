import type { ChefConfigContext } from "./types";

/** Context available before chef.config.ts and its imports are evaluated. */
export interface EnvLoaderContext extends ChefConfigContext {
  readonly signal: AbortSignal;
}

/** Default export of chef.env.ts; returned values override the current environment. */
export type EnvLoader = (
  context: EnvLoaderContext,
) => Promise<Record<string, string>>;
