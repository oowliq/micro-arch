import type { CommandContext } from "./session";

export interface ExtensionPoint<T, C = unknown> {
  readonly id: string;
  readonly __type?: (value: T, context: C) => T;
}

export const extensionPoint = <T, C = unknown>(
  id: string,
): ExtensionPoint<T, C> => ({ id });

export type Contributor<T, C> = (value: T, context: C) => T | Promise<T>;

export interface ExtensionExecutor {
  apply<T, C>(point: ExtensionPoint<T, C>, value: T, context: C): Promise<T>;
}

export function typeGenerationPoint<Config = unknown>(stage: string) {
  return extensionPoint<void, CommandContext<Config>>(`chef:types:${stage}`);
}
