import { defaultHmrPath } from "./hmr";
import { ChefError } from "@micro-chef/core";
import { createCspHeader, cspSchema, type CspHeader } from "@micro-chef/server";
import type { BuildContext, RsbuildConfig } from "./config";

function cspHeaders(headers: Record<string, string | string[]> = {}) {
  return Object.entries(headers).filter(([name]) =>
    /^content-security-policy(?:-report-only)?$/i.test(name),
  );
}

/** Native hooks may change unrelated headers, but must preserve the managed policy. */
export function validateCspHeaders(
  headers: Record<string, string | string[]> | undefined,
  expected: CspHeader | undefined,
): void {
  if (!expected) {
    return;
  }

  const policies = cspHeaders(headers);

  if (
    policies.length !== 1 ||
    policies[0]?.[0].toLowerCase() !== expected.name.toLowerCase() ||
    policies[0]?.[1] !== expected.value
  ) {
    throw new ChefError(
      "Нативный плагин изменил управляемый CSP; настройте security.csp в chef.config.ts",
    );
  }
}

function getHmrWebSocketUrl(
  config: RsbuildConfig,
  context: BuildContext,
): string {
  const client = config.dev?.client;
  const serverHost =
    typeof config.server?.host === "string"
      ? config.server.host
      : context.config.dev.host;
  const host = client?.host || serverHost;
  const serverPort = config.server?.port ?? context.config.dev.port;
  const port =
    client?.port === "<port>" ? serverPort : client?.port || serverPort;
  const protocol = client?.protocol ?? (config.server?.https ? "wss" : "ws");
  const hostname =
    host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
  let url: URL;

  try {
    url = new URL(`${protocol}://${hostname}:${port}`);
  } catch {
    throw new ChefError(
      "Невозможно определить адрес HMR для CSP; проверьте dev.client или задайте security.csp.directives.connectSrc",
    );
  }

  // CSP separates directives/policies before decoding source paths.
  url.pathname = (client?.path || defaultHmrPath)
    .replaceAll(";", "%3B")
    .replaceAll(",", "%2C");

  if (
    !cspSchema.safeParse({ directives: { connectSrc: [url.href] } }).success
  ) {
    throw new ChefError(
      "Адрес HMR содержит недопустимые для CSP символы; проверьте dev.client",
    );
  }

  return url.href;
}

export function configureCsp(
  config: RsbuildConfig,
  context: BuildContext,
  previousHeader?: CspHeader,
): CspHeader | undefined {
  const csp = context.config.security?.csp;

  if (!csp) {
    return undefined;
  }

  if (previousHeader) {
    validateCspHeaders(config.server?.headers, previousHeader);
  } else if (cspHeaders(config.server?.headers).length) {
    throw new ChefError(
      "Конфликт CSP: используйте security.csp вместо ручного Content-Security-Policy в rsbuild.configure",
    );
  }

  let development: { websocketUrl?: string } | undefined;

  if (context.command === "dev") {
    development = {};

    if (csp === true || csp.directives?.connectSrc === undefined) {
      development.websocketUrl = getHmrWebSocketUrl(config, context);
    }
  }

  const header = createCspHeader(csp, development);

  if (header) {
    config.server = {
      ...config.server,
      headers: { ...config.server?.headers, [header.name]: header.value },
    };
  }

  return header;
}
