import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { Logger } from "@micro-chef/core";
import {
  createResourceProxyHandler,
  type ResourceProxy,
} from "@micro-chef/server";

export function createFederationProxy(
  remotes: readonly ResourceProxy[],
  logger: Logger,
) {
  const proxy = createResourceProxyHandler(remotes, logger);

  return (
    request: IncomingMessage,
    response: ServerResponse,
    next: () => void,
  ): void => {
    const cancelled = new AbortController();
    const cancel = () => cancelled.abort();

    response.once("close", cancel);

    const forward = async () => {
      try {
        const upstream = await proxy({
          url: new URL(request.url ?? "/", "http://chef.invalid").href,
          method: request.method ?? "GET",
          signal: cancelled.signal,
        });

        if (!upstream) {
          next();
          return;
        }

        response.statusCode = upstream.status;
        upstream.headers.forEach((value, name) => {
          response.setHeader(name, value);
        });

        if (upstream.body) {
          await pipeline(Readable.from(upstream.body), response, {
            signal: cancelled.signal,
          });
        } else {
          response.end();
        }
      } catch {
        if (!cancelled.signal.aborted) {
          logger.error("Не удалось передать ресурс микрофронта");
          response.destroy();
        }
      } finally {
        response.off("close", cancel);
      }
    };

    void forward();
  };
}
