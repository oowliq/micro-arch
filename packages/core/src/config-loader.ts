import { pathToFileURL } from "node:url";
import { ChefError } from "./errors";

export interface ConfigContext {
  root: string;
  command: string;
  mode: string;
}

export interface ConfigLoader<TInput, TResolved> {
  load(path: string, context: ConfigContext): Promise<TInput>;
  resolve(
    input: TInput,
    overrides: Readonly<Record<string, unknown>>,
    context: ConfigContext,
  ): TResolved;
}

export async function loadConfig<T>(
  path: string,
  context: ConfigContext,
): Promise<T> {
  try {
    const mod = await import(pathToFileURL(path).href);

    return typeof mod.default === "function"
      ? await mod.default(context)
      : mod.default;
  } catch {
    // Both module evaluation and the factory may embed environment values in errors.
    throw new ChefError(`Не удалось загрузить конфигурацию: ${path}`);
  }
}
