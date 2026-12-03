import type { Logger } from "@micro-chef/core";
import type { ResourceProxy } from "@micro-chef/server";
import { createBackendTransport } from "./backends";
import type {
  BackendUpgrade,
  BackendWebSocketServer,
} from "./backend-websocket";

// biome-ignore lint/suspicious/noControlCharactersInRegex: Reject path characters normalized by downstream servers.
const invalidSegmentCharacters = /[\\/\u0000-\u001f\u007f]/;

/** API transport has its own routes and credential policy, separate from assets. */
export function createRemoteServerProxy(
  remotes: readonly ResourceProxy[] = [],
  logger: Logger,
  upgrade?: BackendUpgrade,
  mount: "internal" | "public" = "internal",
) {
  const routes = remotes
    .flatMap((remote) => {
      const path =
        mount === "public" ? remote.server?.publicPath : remote.server?.prefix;
      if (!remote.server || !path) {
        return [];
      }
      const prefix = path.replace(/\/$/, "");
      const target = new URL(".", remote.upstream).href.replace(/\/$/, "");
      return [
        {
          prefix,
          forward: createBackendTransport(
            [{ from: prefix, to: target }],
            logger,
            upgrade,
            remote.server.credentials,
          ),
        },
      ];
    })
    .sort((left, right) => right.prefix.length - left.prefix.length);

  return async (request: Request, server?: BackendWebSocketServer | null) => {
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
    return route.forward(request, server);
  };
}
