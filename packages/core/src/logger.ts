import { format, stripVTControlCharacters } from "node:util";
import { createConsola, type ConsolaReporter } from "consola";

/** Minimal contract supported by third-party command loggers. */
export interface Logger {
  info(message: string): void;
  warn(message: string): void;
  error(message: string): void;
  debug?(message: string): void;
  success?(message: string): void;
  raw?(message: string): void;
  child?(scope: string): Logger;
}

export interface ChefLogger extends Logger {
  debug(message: string): void;
  success(message: string): void;
  raw(message: string): void;
  child(scope: string): ChefLogger;
}

export interface LoggerOptions {
  scope?: string;
  debug?: boolean;
  color?: boolean;
  stdout?: (text: string) => void;
  stderr?: (text: string) => void;
}

const levels: Record<string, { label: string; color: number }> = {
  info: { label: "INFO", color: 36 },
  success: { label: "SUCCESS", color: 32 },
  warn: { label: "WARN", color: 33 },
  error: { label: "ERROR", color: 31 },
  debug: { label: "DEBUG", color: 90 },
};

/** One reporter for CLI, plugins and native build-tool adapters. No global interception. */
export function createChefLogger(options: LoggerOptions = {}): ChefLogger {
  const stdout =
    options.stdout ??
    ((text) => {
      process.stdout.write(text);
    });
  const stderr =
    options.stderr ??
    ((text) => {
      process.stderr.write(text);
    });
  const color =
    options.color ??
    Boolean(
      process.stdout.isTTY &&
      process.stderr.isTTY &&
      !Object.hasOwn(process.env, "NO_COLOR") &&
      !process.env.CI,
    );
  const scope = options.scope ?? (options.debug ? "micro-chef" : "");
  const reporter: ConsolaReporter = {
    log(event) {
      const level = levels[event.type] ?? levels.info;

      if (!level) {
        return;
      }

      const message = stripVTControlCharacters(format(...event.args)).trimEnd();

      if (!message) {
        return;
      }

      const label = color
        ? `\u001b[${level.color};1m${level.label}\u001b[0m`
        : level.label;
      const source = color && scope ? `\u001b[90m${scope}\u001b[0m` : scope;
      const lines = message.split(/\r?\n/);
      const text = `${label}${source ? ` ${source}` : ""} › ${lines[0]}${lines
        .slice(1)
        .map((line) => `\n    ${line}`)
        .join("")}\n`;

      (event.type === "error" || event.type === "warn" ? stderr : stdout)(text);
    },
  };
  const consola = createConsola({
    level: options.debug ? 4 : 3,
    reporters: [reporter],
    throttle: 0,
  });

  return {
    info: (message) => consola.info(message),
    warn: (message) => consola.warn(message),
    error: (message) => consola.error(message),
    debug: (message) => consola.debug(message),
    success: (message) => consola.success(message),

    raw(message) {
      stdout(`${stripVTControlCharacters(message).trimEnd()}\n`);
    },

    child(childScope) {
      return createChefLogger({
        ...options,
        stdout,
        stderr,
        color,
        scope: options.debug ? `${scope} / ${childScope}` : scope || childScope,
      });
    },
  };
}
