import type { CommandContext } from "./session.js";
export type HookName = "beforeCommand" | "afterCommand" | "onCommandError";
export type Hook = (
  ctx: CommandContext,
  error?: unknown,
) => void | Promise<void>;
