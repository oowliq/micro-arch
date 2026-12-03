import { appUrl } from "./app-url";

export type RuntimeConfig = Readonly<Record<string, string>>;

const configurations = new Map<string, Promise<RuntimeConfig>>();

function configUrl(input?: string | URL): string {
  if (input === undefined) {
    return appUrl("/chef-runtime.json");
  }

  try {
    const pageUrl = globalThis.location?.href;
    const url = new URL(input, pageUrl);

    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.hash
    ) {
      throw new Error();
    }

    return url.href;
  } catch {
    throw new Error("Некорректный URL runtime-конфигурации");
  }
}

async function fetchConfig(url: string): Promise<RuntimeConfig> {
  try {
    const response = await fetch(url, { cache: "no-store" });

    if (!response.ok) {
      throw new Error();
    }

    const values: unknown = await response.json();

    if (
      values === null ||
      typeof values !== "object" ||
      Array.isArray(values)
    ) {
      throw new Error();
    }

    const config: Record<string, string> = {};

    for (const [key, value] of Object.entries(values)) {
      if (
        ["__proto__", "constructor", "prototype"].includes(key) ||
        typeof value !== "string"
      ) {
        throw new Error();
      }

      config[key] = value;
    }

    return Object.freeze(config);
  } catch {
    // Neither response bodies nor URLs (which may contain credentials in a query) belong in diagnostics.
    throw new Error(
      "Не удалось загрузить runtime-конфигурацию: проверьте доступность endpoint и формат словаря строк",
    );
  }
}

/** Load once per URL; failed requests can be retried. No HTML bootstrap is required. */
export async function loadRuntimeConfig(
  url?: string | URL,
): Promise<RuntimeConfig> {
  const address = configUrl(url);
  let pending = configurations.get(address);

  if (!pending) {
    pending = fetchConfig(address).catch((error: unknown) => {
      configurations.delete(address);
      throw error;
    });
    configurations.set(address, pending);
  }

  return pending;
}
