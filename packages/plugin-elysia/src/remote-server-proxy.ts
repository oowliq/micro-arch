import { ChefError, type Logger } from "@micro-chef/core";
import type { ResourceProxy } from "@micro-chef/server";
import type { ProductionMetadata } from "./types";
import { createBackendTransport } from "./backends";
import type { BackendUpgrade, BackendProxyServer } from "./backend-websocket";

// biome-ignore lint/suspicious/noControlCharactersInRegex: Reject path characters normalized by downstream servers.
const invalidSegmentCharacters = /[\\/\u0000-\u001f\u007f]/;

/** API transport has its own routes and credential policy, separate from assets. */
export function createRemoteServerProxy(
  remotes: readonly ResourceProxy[] = [],
  logger: Logger,
  upgrade?: BackendUpgrade,
  mount: "internal" | "public" = "internal",
) {
  const mappings: RemoteServerRoute[] = [];
  for (const { server, upstream } of remotes) {
    const path = mount === "public" ? server?.publicPath : server?.prefix;
    if (!server || !path) {
      continue;
    }
    mappings.push({
      from: path.replace(/\/$/, ""),
      to: new URL(".", upstream).href.replace(/\/$/, ""),
      credentials: server.credentials,
    });
  }
  return createRemoteServerHandler(mappings, logger, upgrade);
}

/** A build resolves serverProxy: {} for standalone, but preview uses the dev default. */
export function resolvePreviewProxies({
  remotes,
  resourceProxies,
}: Pick<ProductionMetadata, "remotes" | "resourceProxies">) {
  const options = new Map(
    remotes?.map(({ name, serverProxy }) => [name, serverProxy]),
  );
  return resourceProxies?.map((proxy) => {
    const serverProxy = options.get(proxy.name);
    if (
      !proxy.server ||
      !serverProxy ||
      serverProxy.credentials !== undefined
    ) {
      return proxy;
    }
    return { ...proxy, server: { ...proxy.server, credentials: true } };
  });
}

/** Legacy remotes use their original public URLs instead of Chef's internal paths. */
export function createPreviewRemoteProxy(
  metadata: Pick<ProductionMetadata, "remotes" | "resourceProxies">,
  logger: Logger,
  upgrade: BackendUpgrade,
  localFile: (request: Request) => Promise<Response>,
) {
  const proxies = new Map(
    metadata.resourceProxies?.map((proxy) => [proxy.name, proxy]),
  );
  const routes = new Map<string, RemoteServerRoute>();
  for (const { name } of metadata.remotes ?? []) {
    const proxy = proxies.get(name);
    if (!proxy) {
      continue;
    }

    const directory = new URL(".", proxy.upstream);
    const from =
      directory.pathname.slice(0, -1) || `/${name.slice(1).replace("/", "-")}`;
    const to = directory.href.slice(0, -1);
    const credentials = proxy.server?.credentials ?? true;
    const existing = routes.get(from);
    if (
      existing &&
      (existing.to !== to || existing.credentials !== credentials)
    ) {
      throw new ChefError(
        `Конфликт настроек прокси remote для пути ${from} в preview`,
      );
    }
    routes.set(from, { from, to, credentials });
  }

  if (!routes.size) {
    return undefined;
  }
  return createRemoteServerHandler(
    [...routes.values()],
    logger,
    upgrade,
    localFile,
  );
}

interface RemoteServerRoute {
  from: string;
  to: string;
  credentials: boolean;
}

function createRemoteServerHandler(
  mappings: readonly RemoteServerRoute[],
  logger: Logger,
  upgrade?: BackendUpgrade,
  localFile?: (request: Request) => Promise<Response>,
) {
  const routes = mappings
    .map(({ from, to, credentials }) => ({
      prefix: from,
      forward: createBackendTransport(
        [{ from, to }],
        logger,
        upgrade,
        credentials,
      ),
    }))
    .sort((left, right) => right.prefix.length - left.prefix.length);

  return async (request: Request, server?: BackendProxyServer | null) => {
    const pathname = new URL(request.url).pathname;
    const route = routes.find(
      ({ prefix }) => pathname === prefix || pathname.startsWith(`${prefix}/`),
    );
    if (!route) {
      return undefined;
    }
    try {
      for (const segment of pathname.slice(route.prefix.length).split("/")) {
        const decoded = decodeURIComponent(segment);
        if (
          decoded === "." ||
          decoded === ".." ||
          invalidSegmentCharacters.test(decoded)
        ) {
          throw new Error();
        }
      }
    } catch {
      return new Response("Некорректный путь сервера микрофронта", {
        status: 400,
      });
    }

    if (
      localFile &&
      !request.headers.has("upgrade") &&
      (request.method === "GET" || request.method === "HEAD")
    ) {
      const file = await localFile(request);
      if (file.status !== 404) {
        return file;
      }
    }
    return route.forward(request, server);
  };
}
