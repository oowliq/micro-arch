import { format, stripVTControlCharacters } from "node:util";
import { createConsola, type ConsolaReporter } from "consola";

/** Flat structured fields, compatible with ECS field names. */
export interface LogFields {
  readonly [key: string]: string | number | boolean | null | undefined | Error;
  readonly error?: Error;
}

/** Minimal contract supported by third-party command loggers. */
export interface Logger {
  readonly debugEnabled?: boolean;
  info(message: string, fields?: LogFields): void;
  warn(message: string, fields?: LogFields): void;
  error(message: string, fields?: LogFields): void;
  debug?(message: string, fields?: LogFields): void;
  success?(message: string, fields?: LogFields): void;
  raw?(message: string): void;
  child?(scope: string): Logger;
}

export interface ChefLogger extends Logger {
  debug(message: string, fields?: LogFields): void;
  success(message: string, fields?: LogFields): void;
  raw(message: string): void;
  child(scope: string): ChefLogger;
}

export interface LoggerOptions {
  scope?: string;
  service?: string;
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

export function supportsLogColor(): boolean {
  return Boolean(
    process.stdout.isTTY &&
    process.stderr.isTTY &&
    !Object.hasOwn(process.env, "NO_COLOR") &&
    !process.env.CI,
  );
}

function formatColoredMessage(message: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: Only basic SGR text styles are allowed through.
  const textStyles = /(\u001b\[(?:0|1|2|22|3[0-7]|39|9[0-7])m)/g;
  const terminalControls =
    // biome-ignore lint/suspicious/noControlCharactersInRegex: Also remove incomplete commands around style sequences.
    /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g;

  return message
    .split(textStyles)
    .map((part, index) => {
      if (index % 2 === 1) {
        return part;
      }
      return stripVTControlCharacters(part).replace(terminalControls, "");
    })
    .join("");
}

function formatErrorStack(error: Error): string {
  const causes = new Set<Error>();
  const stacks: string[] = [];
  let current: unknown = error;
  while (current instanceof Error && !causes.has(current)) {
    causes.add(current);
    stacks.push(current.stack ?? `${current.name}: ${current.message}`);
    current = current.cause;
  }
  return stripVTControlCharacters(stacks.join("\nПричина: "));
}

/** One reporter for CLI, plugins and native build-tool adapters. Console capture is owned by command lifecycles. */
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
  const color = options.color ?? supportsLogColor();
  const service =
    options.service ??
    (options.scope?.startsWith("@") ? options.scope : undefined);
  const scope = options.scope ?? (options.debug ? "micro-chef" : "");
  const reporter: ConsolaReporter = {
    log(event) {
      const level = levels[event.type] ?? levels.info;

      if (!level) {
        return;
      }

      const fields: LogFields = event.args[1] ?? {};
      const { error, ...attributes } = fields;
      const originalMessage = format(event.args[0]).trimEnd();
      const message = stripVTControlCharacters(originalMessage).trimEnd();

      if (!message) {
        return;
      }

      const write =
        event.type === "error" || event.type === "warn" ? stderr : stdout;
      const errorStack = error ? formatErrorStack(error) : undefined;
      const details = error
        ? {
            "error.type": error.name,
            "error.message": stripVTControlCharacters(error.message),
            "error.stack_trace": errorStack,
          }
        : {};

      if (process.env.NODE_ENV === "production") {
        write(
          `${JSON.stringify({
            ...attributes,
            ...details,
            "@timestamp": new Date().toISOString(),
            "ecs.version": "8.11.0",
            "log.level": event.type === "success" ? "info" : event.type,
            "log.logger": scope || "micro-chef",
            "service.name": service ?? "micro-chef",
            "service.environment": process.env.NODE_ENV,
            message,
          })}\n`,
        );
        return;
      }

      const label = color
        ? `\u001b[${level.color};1m${level.label}\u001b[0m`
        : level.label;
      const source = color && scope ? `\u001b[90m${scope}\u001b[0m` : scope;
      const lines = (
        color ? formatColoredMessage(originalMessage) : message
      ).split(/\r?\n/);
      if (errorStack) {
        lines.push(...errorStack.split(/\r?\n/));
      }
      const text = `${label}${source ? ` ${source}` : ""} › ${lines[0]}${lines
        .slice(1)
        .map((line) => `\n    ${line}`)
        .join("")}${color ? "\u001b[0m" : ""}\n`;

      write(text);
    },
  };
  const consola = createConsola({
    level: options.debug ? 4 : 3,
    reporters: [reporter],
    throttle: 0,
  });

  return {
    debugEnabled: options.debug === true,
    info: (message, fields) => consola.info(message, fields),
    warn: (message, fields) => consola.warn(message, fields),
    error: (message, fields) => consola.error(message, fields),
    debug: (message, fields) => consola.debug(message, fields),
    success: (message, fields) => consola.success(message, fields),

    raw(message) {
      stdout(`${stripVTControlCharacters(message).trimEnd()}\n`);
    },

    child(childScope) {
      return createChefLogger({
        ...options,
        stdout,
        stderr,
        color,
        service:
          service ?? (childScope.startsWith("@") ? childScope : undefined),
        scope: options.debug ? `${scope} / ${childScope}` : scope || childScope,
      });
    },
  };
}
