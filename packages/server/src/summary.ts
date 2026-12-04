import { version } from "../package.json";
import type { ServerBuildSettings } from "./types";
import { formatTable, sanitizeLogValue, styleSummaryText } from "./table";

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
    `${styleSummaryText("cyan", `◆ Micro Chef · v${version}`)}\n${styleSummaryText("green", `└─ ${titles[settings.command]}`)}`,
    formatTable(
      [],
      details.map(([label, value]) => [`${label}:`, value]),
    ),
  ];
  const backends = settings.backends ?? [];
  const proxies = settings.resourceProxies ?? [];
  const routeTitle =
    settings.command === "build"
      ? "Прокси при запуске сборки"
      : "Прокси сервера";

  if (backends.length) {
    sections.push(
      `${styleSummaryText("cyan", `── ${routeTitle} · Backend`)}\n${formatTable(
        ["Локальный путь", "Назначение", "Протокол"],
        backends.map(({ from, to }) => [
          `${from.replace(/\/$/, "")}/*`,
          formatDestination(`${to}/*`),
          "HTTP/WS",
        ]),
      )}`,
    );
  }

  for (const proxy of proxies) {
    const upstream = formatDestination(`${new URL(".", proxy.upstream).href}*`);
    const routes = [["Ресурсы · GET/HEAD", `${proxy.prefix}*`, upstream]];
    if (proxy.server) {
      routes.push([
        "API · HTTP/WS",
        `${proxy.server.prefix.replace(/\/$/, "")}/*`,
        upstream,
      ]);
      if (settings.command === "dev" && proxy.server.publicPath) {
        routes.push([
          "Публичный · HTTP/WS",
          `${proxy.server.publicPath}/*`,
          upstream,
        ]);
      }
    }
    const table = formatTable(
      ["Трафик", "Локальный путь", "Назначение"],
      routes,
    );
    sections.push(
      `${styleSummaryText("cyan", `── ${routeTitle} · ${proxy.name}`)}\n${table}`,
    );
  }

  const directRemotes = (settings.remotes ?? []).filter(
    (remote) => !proxies.some((proxy) => proxy.name === remote.name),
  );
  if (directRemotes.length) {
    sections.push(
      `${styleSummaryText("cyan", "── Микрофронты · прямой доступ")}\n${formatTable(
        ["Имя", "Manifest"],
        directRemotes.map(({ name, entry }) => [
          name,
          formatDestination(entry),
        ]),
      )}`,
    );
  }
  return sections.join("\n\n");
}
