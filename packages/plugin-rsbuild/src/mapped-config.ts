import type { BuildContext, RsbuildConfig } from "./config.js";

/** Translate the public Arch settings; native plugins are applied in a later phase. */
export async function createMappedConfig(
  context: BuildContext,
): Promise<RsbuildConfig> {
  const [{ loadEnv }, { pluginReact }] = await Promise.all([
    import("@rsbuild/core"),
    import("@rsbuild/plugin-react"),
  ]);
  const environment = loadEnv({
    cwd: context.root,
    mode: context.mode,
    prefixes: ["PUBLIC_"],
    processEnv: Object.fromEntries(
      Object.entries(process.env).filter(
        (entry): entry is [string, string] => entry[1] !== undefined,
      ),
    ),
  });
  const mode =
    context.mode === "development" || context.mode === "production"
      ? context.mode
      : context.command === "dev"
        ? "development"
        : "production";
  const config: RsbuildConfig = {
    mode,
    root: context.root,
    tools: {
      rspack: {
        output: {
          uniqueName: `@${context.config.app.scope}/${context.config.app.name}`,
        },
      },
    },
    // Resolve chunks from their entry URL, including behind a same-origin proxy.
    dev: { assetPrefix: "auto" },
    source: {
      entry: { index: context.config.app.entry },
      define: environment.publicVars,
    },
    output: {
      distPath: { root: context.config.output.dir },
      assetPrefix: context.config.output.assetPrefix,
    },
    server: {
      base: `/${context.config.app.scope}/${context.config.app.name}/`,
      port: context.config.server.port,
      host: context.config.server.host,
      strictPort: true,
      cors: { origin: [] },
    },
    plugins: [pluginReact()],
  };
  return config;
}
