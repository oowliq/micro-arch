import { join } from "node:path";
import { lstatSync } from "node:fs";
import { ChefError, type ExtensionExecutor } from "@micro-chef/core";
import { validateOutputDirectory } from "@micro-chef/plugin-rsbuild";
import {
  createCspHeader,
  resolveServerProvider,
  waitForServer,
} from "@micro-chef/server";
import { launch, waitForPreview } from "./process";
import type { StorybookOptions } from "./index";
import { resolveSettings, type StorybookContext } from "./settings";

export async function build(
  ctx: StorybookContext,
  extensions: ExtensionExecutor,
  options: StorybookOptions,
) {
  const output = join(ctx.root, "storybook-static");
  if (lstatSync(output, { throwIfNoEntry: false })?.isSymbolicLink()) {
    throw new ChefError(
      "Каталог storybook-static не должен быть символической ссылкой",
    );
  }
  validateOutputDirectory(ctx.root, output, ctx.config.app.entry);
  const { preview } = await resolveSettings(ctx, extensions, options);
  const child = launch(ctx, preview, ["build", output]);
  await child.exited;
  ctx.signal.throwIfAborted();
  ctx.logger.success?.(`Storybook собран в ${output}`);
}

export async function start(
  ctx: StorybookContext,
  extensions: ExtensionExecutor,
  port: number,
  options: StorybookOptions,
) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new ChefError(
      "Порт Storybook должен быть целым числом от 1 до 65535",
    );
  }
  if (ctx.config.backends?.some(({ from }) => from === "/")) {
    throw new ChefError(
      "Прокси backends с from: / перекроет Storybook. Задайте отдельный префикс",
    );
  }
  const provider = await resolveServerProvider(extensions);
  if (!provider.startDevUpstream) {
    throw new ChefError(
      "Серверный провайдер не поддерживает отдельный dev-сервер Storybook",
    );
  }
  const { config, logger } = ctx;
  const { application, preview, resourceProxies } = await resolveSettings(
    ctx,
    extensions,
    options,
  );
  const upstreamPort = findLoopbackPort();
  const child = launch(ctx, preview, ["dev", String(upstreamPort)]);
  const previewUrl = `http://127.0.0.1:${upstreamPort}/iframe.html`;
  if (logger.debugEnabled) {
    logger.debug?.(`chef:storybook · ожидание ответа от ${previewUrl}`);
  }
  await waitForPreview(child, previewUrl);
  ctx.signal.throwIfAborted();

  const host = config.dev.host === "localhost" ? "localhost" : "127.0.0.1";
  const server = await provider.startDevUpstream({
    application,
    upstreamPort,
    root: ctx.root,
    base: config.basePath,
    resourceProxies,
    backends: config.backends,
    server: { ...config.server, host, port },
    csp: createCspHeader(config.security?.csp, {
      websocketUrl: `ws://${host}:${port}`,
    }),
    context: {
      command: "dev",
      mode: ctx.mode,
      target: ctx.target,
      logger,
      options: config.server.options ?? {},
    },
  });
  ctx.onDispose(() => server.close());
  logger.info(`Storybook запущен через Elysia на http://${host}:${port}/`);
  await Promise.race([waitForServer(ctx, server), child.exited]);
}

function findLoopbackPort() {
  const listener = Bun.listen({
    hostname: "127.0.0.1",
    port: 0,
    socket: { data() {} },
  });
  const upstreamPort = listener.port;
  listener.stop(true);
  return upstreamPort;
}
