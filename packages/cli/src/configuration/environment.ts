/** Context available before chef.config.ts and its imports are evaluated. */
export interface EnvLoaderContext {
  readonly mode: string;
  readonly command: string;
  readonly root: string;
  readonly signal: AbortSignal;
}

/** Default export of chef.env.ts; returned values override the current environment. */
export type EnvLoader = (
  context: EnvLoaderContext,
) => Promise<Record<string, string>>;
