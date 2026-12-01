import { createArchLogger, ArchError, type Logger } from "@micro-arch/core";
import { createBackendHandler } from "./backends.js";
import type { BackendProxy } from "./types.js";
import { createApplication } from "./application.js";
import { createAssetHandler } from "./static.js";
import type { ProductionMetadata, ServerOptions } from "./types.js";

export interface ProductionOverrides {
  host?: string;
  port?: number;
  command?: "preview" | "start";
  logger?: Logger;
}
type Configuration = {
  server?: ServerOptions;
  backends?: readonly BackendProxy[];
};
export type ProductionConfigExport =
  | Configuration
  | ((context: {
      root: string;
      command: string;
      mode: string;
    }) => Configuration | Promise<Configuration>);

export async function startProduction(
  configuration: ProductionConfigExport,
  metadata: ProductionMetadata,
  directory: string,
  overrides: ProductionOverrides = {},
) {
  const logger =
    overrides.logger ?? createArchLogger({ scope: "micro-arch / Elysia" });
  const command = overrides.command ?? "start";
  const input =
    typeof configuration === "function"
      ? await configuration({ root: directory, command, mode: metadata.mode })
      : configuration;
  const host = overrides.host ?? input.server?.host ?? metadata.host;
  const port = overrides.port ?? input.server?.port ?? metadata.port;
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !host.trim()) {
    throw new ArchError("Некорректный host/port сервера");
  }
  const proxy = createBackendHandler(input.backends, logger);
  const app = await createApplication(input.server ?? {}, {
    command,
    mode: metadata.mode,
    logger,
  });
  const assets = await createAssetHandler(directory, metadata);
  app.all(
    "*",
    async ({ request }: { request: Request }) =>
      (await proxy(request)) ?? assets(request),
    {
      parse: "none",
    },
  );
  try {
    app.listen({ hostname: host, port, reusePort: false });
  } catch (cause) {
    if (app.server) {
      await app.stop(true);
    }
    throw new ArchError(`Не удалось запустить Elysia на ${host}:${port}`, 1, {
      cause,
    });
  }
  if (!metadata.silent) {
    logger.info(
      `Адрес сервера: http://${host.includes(":") ? `[${host}]` : host}:${port}${metadata.base}`,
    );
  }
  let closed = false;
  return {
    async close() {
      if (closed) {
        return;
      }
      closed = true;
      await app.stop(true);
    },
  };
}

/** Used only by the generated standalone executable; embedded preview owns its signals. */
export async function runStandalone(
  start: () => Promise<{ close(): Promise<void> }>,
) {
  const logger = createArchLogger({ scope: "micro-arch / Elysia" });
  try {
    const server = await start();
    let closing = false;
    const close = async (code: number) => {
      if (closing) {
        process.exit(code);
      }
      closing = true;
      const timeout = setTimeout(() => process.exit(code), 5000);
      timeout.unref();
      try {
        await server.close();
        process.exitCode = code;
      } catch {
        logger.error("Ошибка остановки Elysia");
        process.exitCode = 1;
      } finally {
        clearTimeout(timeout);
        process.off("SIGINT", interrupt);
        process.off("SIGTERM", terminate);
      }
    };
    const interrupt = () => {
      void close(130);
    };
    const terminate = () => {
      void close(143);
    };
    process.on("SIGINT", interrupt);
    process.on("SIGTERM", terminate);
  } catch (cause) {
    logger.error(
      cause instanceof ArchError
        ? cause.message
        : "Не удалось запустить production-сервер",
    );
    process.exitCode = 1;
  }
}
