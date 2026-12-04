import { version } from "../package.json";
import type { ServerBuildSettings } from "./types";
import { sanitizeLogValue, styleSummaryText } from "./table";

/** Hide authentication and opaque URL parameters, including in literal backend targets. */
export function formatDestination(value: string): string {
  const destination = sanitizeLogValue(value);
  try {
    const url = new URL(destination);
    if (url.protocol === "http:" || url.protocol === "https:") {
      url.username = "";
      url.password = "";
      return url.href.replace(/[?#].*$/, " [параметры скрыты]");
    }
  } catch {
    // Backend targets may be literal strings; formatting must not validate them.
  }
  return destination
    .replace(/[^/\\\s?#]*@/g, "[скрыто]@")
    .replace(/[?#].*$/, " [параметры скрыты]");
}

export interface CommandSummary extends Pick<
  ServerBuildSettings,
  | "mode"
  | "base"
  | "backends"
  | "resourceProxies"
  | "remotes"
  | "application"
  | "target"
> {
  command: "build" | "dev" | "preview" | "start";
  details?: readonly (readonly [string, string])[];
}

const titles = {
  build: "BUILD · Сборка приложения",
  dev: "DEV · Сервер разработки готов",
  preview: "PREVIEW · Предпросмотр сборки готов",
  start: "START · Сервер приложения готов",
};

function formatDetail(label: string, value: string): string {
  const text = /^https?:\/\//.test(value)
    ? styleSummaryText("green", value)
    : sanitizeLogValue(value);
  return `${styleSummaryText("dim", `${label}:`)} ${text}`;
}

function formatConnection(source: string, destination: string): string {
  return `${styleSummaryText("cyan", source)} ${styleSummaryText("dim", "→")} ${formatDestination(destination)}`;
}

export function formatCommandSummary(settings: CommandSummary): string {
  if (process.env.NODE_ENV === "production") {
    return titles[settings.command].replace(" · ", ": ");
  }
  const details: (readonly [string, string])[] = [];
  if (settings.application) {
    details.push(["Приложение", settings.application]);
  }
  details.push(["Режим", settings.mode]);
  if (settings.command === "build" && settings.target) {
    details.push(["Target", settings.target]);
  }
  if (settings.base && settings.base !== "/") {
    details.push(["Базовый путь", settings.base]);
  }
  details.push(...(settings.details ?? []));

  const sections = [
    `${styleSummaryText("bold", `◆ Micro Chef · v${version}`)}\n${styleSummaryText("dim", titles[settings.command])}`,
    details.map(([label, value]) => formatDetail(label, value)).join("\n"),
  ];
  const backends = settings.backends ?? [];
  const proxies = settings.resourceProxies ?? [];
  if (settings.command === "build" && (backends.length || proxies.length)) {
    sections.push(styleSummaryText("dim", "Прокси при запуске сборки"));
  }

  if (backends.length) {
    const routes = backends.map(({ from, to }) =>
      formatConnection(`${from.replace(/\/$/, "")}/*`, `${to}/*`),
    );
    sections.push([styleSummaryText("bold", "Backend"), ...routes].join("\n"));
  }

  for (const proxy of proxies) {
    const upstream = `${new URL(".", proxy.upstream).href}*`;
    const routes = [formatDetail("Ресурсы", `${proxy.prefix}*`)];
    if (proxy.server) {
      routes.push(
        formatDetail("API", `${proxy.server.prefix.replace(/\/$/, "")}/*`),
      );
      if (settings.command === "dev" && proxy.server.publicPath) {
        routes.push(
          formatDetail("Публичный путь", `${proxy.server.publicPath}/*`),
        );
      }
    }
    sections.push(
      [
        formatConnection(proxy.name, upstream),
        ...routes.map((route) => `  ${route}`),
      ].join("\n"),
    );
  }

  const directRemotes = (settings.remotes ?? []).filter(
    (remote) => !proxies.some((proxy) => proxy.name === remote.name),
  );
  if (directRemotes.length) {
    const connections = directRemotes.map(({ name, entry }) =>
      formatConnection(name, entry),
    );
    sections.push(
      [
        styleSummaryText("bold", "Микрофронты · прямой доступ"),
        ...connections,
      ].join("\n"),
    );
  }
  return sections.join("\n\n");
}
