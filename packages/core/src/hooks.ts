import type { CommandContext } from "./session";

export type HookName = "beforeCommand" | "afterCommand" | "onCommandError";

export type Hook = (
  ctx: CommandContext,
  error?: unknown,
) => void | Promise<void>;
