import { format } from "node:util";
import type { Logger } from "./logger";

// Preview bundles its own Core copy; the sink marker must survive that boundary.
const consoleSink = Symbol.for("micro-chef.console.sink");

type ConsoleMethod = ((...args: unknown[]) => void) & {
  [consoleSink]?: (...args: unknown[]) => void;
};

const methods = ["log", "info", "warn", "error", "debug"] as const;

/** Capture process-wide console output for a command; dispose nested captures in LIFO order. */
export function captureConsole(logger: Logger): () => void {
  const originals = methods.map((method) => {
    const original: ConsoleMethod = console[method];
    return { method, original, sink: original[consoleSink] ?? original };
  });
  let forwarding = false;
  let restored = false;

  for (const { method, sink } of originals) {
    const captured = (...args: unknown[]) => {
      // A custom Logger may itself use console. Preserve that sink without recursion.
      if (forwarding) {
        sink.apply(console, args);
        return;
      }
      if (args.length === 0) {
        return;
      }

      forwarding = true;
      try {
        const error = args.find((argument) => argument instanceof Error);
        const message = format(
          ...args.map((argument) =>
            argument instanceof Error
              ? `${argument.name}: ${argument.message}`
              : argument,
          ),
        );
        const level = method === "log" ? "info" : method;
        logger[level]?.(message, error ? { error } : undefined);
      } finally {
        forwarding = false;
      }
    };
    console[method] = Object.assign(captured, { [consoleSink]: sink });
  }

  return () => {
    if (restored) {
      return;
    }
    restored = true;
    for (const { method, original } of originals) {
      console[method] = original;
    }
  };
}
