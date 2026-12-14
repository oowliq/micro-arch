import type { CommandContext } from "./session";

export type OptionDefinition = {
  type: "string" | "boolean" | "number";
  description?: string;
  required?: boolean;
  default?: string | boolean | number;
};

export type OptionDefinitions = Record<string, OptionDefinition>;

type Value<T extends OptionDefinition> = {
  string: string;
  number: number;
  boolean: boolean;
}[T["type"]];

export type Options<D extends OptionDefinitions> = {
  readonly [K in keyof D]: D[K] extends
    { required: true } | { default: unknown }
    ? Value<D[K]>
    : Value<D[K]> | undefined;
};

export type CommandHandler<T = unknown> = (
  ctx: CommandContext<T>,
  options: Readonly<Record<string, unknown>>,
) => Promise<void>;

export interface CommandDefinition<
  D extends OptionDefinitions = OptionDefinitions,
  T = unknown,
> {
  name: string;
  aliases?: readonly string[];
  description: string;
  options: D;
  load: () => Promise<{
    run: (ctx: CommandContext<T>, options: Options<D>) => Promise<void>;
  }>;
}

/** Default reservations for callers using Core without the CLI. */
export const globalFlags = new Set([
  "root",
  "config",
  "mode",
  "target",
  "help",
  "version",
  "debug",
  "project",
]);
