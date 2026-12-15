import { getBackendTargetResolver } from "./backend-target";
import { createCompilerBridge } from "./dev-bridge";
import {
  filterServerLogger,
  type ResourceProxy,
  type DevelopmentBridge,
  type CspHeader,
  type ServerDevelopmentInput,
  type ServerUpstreamInput,
} from "@micro-chef/server";
import { ChefError } from "@micro-chef/core";
import { createBackendTransport, createBackendHandler } from "./backends";
import { createApplication } from "./application";
import { createServerLifecycle } from "./lifecycle";
import { createResponseHeaderPolicy } from "./response-headers";
import {
  createBackendWebSocketProxy,
  type BackendProxyServer,
  type BackendUpgrade,
} from "./backend-websocket";
import { createDevelopmentRemoteProxy } from "./dev-remotes";
import type {
  BackendProxy,
  ServerConfiguration,
  ServerContext,
  ServerModule,
} from "./types";
import type { Elysia } from "elysia";

type Frontend = (
  request: Request,
  server?: BackendProxyServer | null,
) => Promise<Response | null | undefined>;

/** Retain the positional /dev entry point for callers that supply their own bridge. */
export function startDevelopment(
  options: ServerConfiguration,
  context: ServerContext,
  bridge: DevelopmentBridge,
  websocketPath: string,
  backends?: readonly BackendProxy[],
  configuration?: ServerModule | ServerModule[],
  csp?: CspHeader,
  basePath = "",
  resourceProxies: readonly ResourceProxy[] = [],
  application = "",
) {
  return startDevelopmentServer(
    {
      server: options,
      context,
      bridge,
      websocketPath,
      backends,
      csp,
      base: basePath,
      resourceProxies,
      application,
    },
    configuration,
  );
}

async function serveDevelopment(
  {
    server: options,
    context,
    backends,
    csp,
    base: basePath = "",
    resourceProxies = [],
    application = "",
  }: Omit<ServerDevelopmentInput, "root" | "bridge" | "websocketPath">,
  frontend: {
    mount(app: Elysia, upgrade: BackendUpgrade): Promise<Frontend>;
    afterListen?(): Promise<void>;
    close?(): Promise<void>;
  },
  configuration?: ServerModule | ServerModule[],
) {
  context = {
    ...context,
    logger: filterServerLogger(context.logger, context.logLevel),
  };
  const responseHeaders = createResponseHeaderPolicy(options.headers, backends);
  const websockets = createBackendWebSocketProxy(context.logger);
  const remotes = createDevelopmentRemoteProxy(
    resourceProxies,
    context.logger,
    websockets.upgrade,
    application,
    basePath,
  );

  const app = await createApplication(
    configuration,
    context,
    csp,
    basePath,
    responseHeaders,
  );
  const lifecycle = createServerLifecycle(
    app,
    context.logger,
    csp,
    responseHeaders,
  );
  let closing: Promise<void> | undefined;

  const stop = async (force: boolean) => {
    const stopped = lifecycle.close(force);
    websockets.close();

    try {
      await stopped;
    } finally {
      await frontend.close?.();
    }
  };

  const close = (force = false) => {
    closing ??= stop(force);
    return closing;
  };

  try {
    const proxy = createBackendHandler(
      backends,
      context.logger,
      websockets.upgrade,
      true,
      responseHeaders,
      getBackendTargetResolver(app),
    );
    const forward = await frontend.mount(app, websockets.upgrade);
    app.all(
      "*",
      async ({ request, server }) => {
        const remote = await remotes.servers(request, server);
        if (remote !== undefined) {
          return remote ?? undefined;
        }
        const resource = await remotes.resources(request);
        if (resource) {
          return resource;
        }
        const proxied = await proxy(request, server);

        if (proxied !== undefined) {
          return proxied ?? undefined;
        }

        const remotePublic = await remotes.publicPaths(request, server);
        if (remotePublic !== undefined) {
          return remotePublic ?? undefined;
        }

        return (
          (await forward(
            responseHeaders.prepareFrontendRequest(request),
            server,
          )) ?? undefined
        );
      },
      { parse: "none" },
    );
    app.listen({
      hostname: options.host,
      port: options.port,
      reusePort: false,
      websocket: lifecycle.websocket,
    });
    await frontend.afterListen?.();
    lifecycle.markStarted();

    return { close };
  } catch (cause) {
    await close(true);

    if (cause instanceof ChefError) {
      throw cause;
    }
    throw new ChefError(
      `Не удалось запустить Elysia на ${options.host}:${options.port}`,
      1,
      { cause },
    );
  }
}

export function startDevelopmentUpstream(
  input: ServerUpstreamInput,
  configuration?: ServerModule[],
) {
  const { host, port } = input.server;
  const authority = `${host}:${port}`;
  return serveDevelopment(
    input,
    {
      async mount(_app, upgrade) {
        const forward = createBackendTransport(
          [{ from: "/", to: `http://127.0.0.1:${input.upstreamPort}` }],
          input.context.logger,
          upgrade,
          false,
        );
        return async (request, server) => {
          // The transport replaces Host. Validate it and browser origins before reaching the local tool.
          const origin = request.headers.get("origin");
          if (
            request.headers.get("host") !== authority ||
            (origin && origin !== `http://${authority}`)
          ) {
            return new Response("Недопустимый адрес разработки", {
              status: 403,
            });
          }
          return forward(request, server);
        };
      },
    },
    configuration,
  );
}

export async function startDevelopmentServer(
  input: Omit<ServerDevelopmentInput, "root">,
  configuration?: ServerModule | ServerModule[],
) {
  const frontend = createCompilerBridge(input.bridge, input.websocketPath);
  const running = await serveDevelopment(input, frontend, configuration);
  return { ...running, httpServer: frontend.httpServer };
}
