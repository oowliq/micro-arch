import type {
  BackendProxy,
  ServerHeaders,
  CspHeader,
} from "@micro-chef/server";
import { ChefError } from "@micro-chef/core";
import { updateResponseHeaders } from "./response";
import { appendVary } from "./static-http";

export type ResponseHeaderPolicy = ReturnType<
  typeof createResponseHeaderPolicy
>;

type HeaderOperations = Map<string, string | null>;

function applyOperations(headers: Headers, operations: HeaderOperations): void {
  for (const [name, value] of operations) {
    if (value === null) {
      headers.delete(name);
    } else if (name === "vary") {
      appendVary(headers, value);
    } else if (
      name !== "cache-control" ||
      !/\bno-store\b/i.test(headers.get(name) ?? "")
    ) {
      headers.set(name, value);
    }
  }
}

export function createResponseHeaderPolicy(
  headers: ServerHeaders = {},
  backends: readonly BackendProxy[] = [],
) {
  const enabled =
    Object.keys(headers).length > 0 ||
    backends.some((backend) => Object.keys(backend.headers ?? {}).length > 0);
  const common = new Map<string, string | null>();
  const inherited = new Map<string, string | null>();
  const backendHeaders = new WeakMap<BackendProxy, HeaderOperations>();
  const selectedHeaders = new WeakMap<Request, HeaderOperations>();

  for (const [name, { value, inherit }] of Object.entries(headers)) {
    common.set(name.toLowerCase(), value);
    if (inherit) {
      inherited.set(name.toLowerCase(), value);
    }
  }

  const noStore = /\bno-store\b/i.test(common.get("cache-control") ?? "");
  const removeEtag = noStore || common.get("etag") === null;
  const removeModified = noStore || common.get("last-modified") === null;

  return {
    enabled,

    validateCsp(csp?: CspHeader): void {
      if (!csp) {
        return;
      }
      const name = csp.name.toLowerCase();
      if (
        common.get(name) === null ||
        backends.some((backend) =>
          Object.entries(backend.headers ?? {}).some(
            ([key, value]) => key.toLowerCase() === name && value === null,
          ),
        )
      ) {
        throw new ChefError(
          "Удаление управляемого CSP через headers конфликтует с security.csp; отключите security.csp",
        );
      }
    },

    prepareFrontendRequest(request: Request): Request {
      if (
        (!removeEtag && !removeModified) ||
        (request.method !== "GET" && request.method !== "HEAD")
      ) {
        return request;
      }
      const prepared = new Request(request);
      if (removeEtag) {
        prepared.headers.delete("If-None-Match");
      }
      // If-None-Match takes precedence; removing it must not activate a stale date condition.
      if (
        removeModified ||
        (removeEtag && request.headers.has("If-None-Match"))
      ) {
        prepared.headers.delete("If-Modified-Since");
      }
      const ifRange = request.headers.get("If-Range");
      const rangeValidator =
        ifRange?.startsWith('"') || ifRange?.startsWith("W/")
          ? "etag"
          : "last-modified";
      if (ifRange && common.get(rangeValidator) === null) {
        prepared.headers.delete("Range");
        prepared.headers.delete("If-Range");
      }
      return prepared;
    },

    applyFrontend(headers: Headers): void {
      applyOperations(headers, common);
    },

    selectBackend(request: Request, backend: BackendProxy): void {
      if (!enabled) {
        return;
      }

      let selected = backendHeaders.get(backend);
      if (!selected) {
        selected = new Map(inherited);
        for (const [name, value] of Object.entries(backend.headers ?? {})) {
          selected.set(name.toLowerCase(), value);
        }
        backendHeaders.set(backend, selected);
      }
      // Route prefixes alone cannot distinguish proxy responses from explicit user routes.
      selectedHeaders.set(request, selected);
    },

    apply(request: Request, response: Response): Response {
      if (!enabled) {
        return response;
      }

      const selected = selectedHeaders.get(request) ?? common;
      return updateResponseHeaders(response, (responseHeaders) => {
        applyOperations(responseHeaders, selected);
      });
    },
  };
}
