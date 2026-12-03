// Rspack substitutes this identifier with the publicPath of this compilation.
declare const __webpack_public_path__: string;

export type RuntimeConfig = Readonly<Record<string, string>>;

const configurations = new Map<string, Promise<RuntimeConfig>>();

function configUrl(input?: string | URL): string {
  if (
    input === undefined &&
    (typeof __webpack_public_path__ === "undefined" || !__webpack_public_path__)
  ) {
    throw new Error(
      "Не удалось определить URL runtime-конфигурации; передайте URL явно",
    );
  }

  try {
    const pageUrl = globalThis.location?.href;
    const url =
      input === undefined
        ? new URL(
            "chef-runtime.json",
            new URL(__webpack_public_path__, pageUrl),
          )
        : new URL(input, pageUrl);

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
