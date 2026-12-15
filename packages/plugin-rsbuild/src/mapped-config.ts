import { fileURLToPath } from "node:url";
import type { BuildContext, RsbuildConfig } from "./config";

/** Translate the public Chef settings; native plugins are applied in a later phase. */
export async function createMappedConfig(
  context: Pick<BuildContext, "command" | "root" | "config" | "mode">,
): Promise<RsbuildConfig> {
  const [{ RspackManifestPlugin }, { plugins, source }] = await Promise.all([
    import("rspack-manifest-plugin"),
    createComponentConfig(),
  ]);
  const mode =
    context.mode === "development" || context.mode === "production"
      ? context.mode
      : context.command === "dev"
        ? "development"
        : "production";
  const address =
    context.command === "dev" ? context.config.dev : context.config.server;
  const config: RsbuildConfig = {
    mode,
    root: context.root,
    tools: {
      rspack: {
        plugins: [new RspackManifestPlugin({})],
        output: {
          uniqueName: `@${context.config.app.scope}/${context.config.app.name}`,
        },
      },
    },
    // Resolve chunks from their entry URL, including behind a same-origin proxy.
    dev: { assetPrefix: "auto" },
    source: {
      entry: { index: context.config.app.entry },
      ...source,
    },
    output: {
      distPath: { root: context.config.output.dir },
      assetPrefix: context.config.output.assetPrefix,
    },
    server: {
      base: context.config.basePath || "/",
      port: address.port,
      host: address.host,
      strictPort: true,
      cors: { origin: [] },
    },
    plugins,
  };

  if (
    context.command === "dev" &&
    mode === "development" &&
    process.env.CHEF_REACT_SCAN === "1"
  ) {
    const scanAsset = "static/js/react-scan.js";

    config.output = {
      ...config.output,
      copy: [
        {
          from: fileURLToPath(
            import.meta.resolve("react-scan/dist/auto.global.js"),
          ),
          to: scanAsset,
        },
      ],
    };
    // Install the DevTools hook before React or federation can load a renderer.
    config.html = {
      tags: [
        {
          tag: "script",
          attrs: { src: scanAsset },
          head: true,
          append: false,
          publicPath: `${context.config.basePath}/`,
        },
      ],
    };
  }

  return config;
}

/** Settings shared by the application and isolated component previews. */
export async function createComponentConfig() {
  const [{ pluginReact }, { pluginSass }, { pluginTypedCSSModules }] =
    await Promise.all([
      import("@rsbuild/plugin-react"),
      import("@rsbuild/plugin-sass"),
      import("@rsbuild/plugin-typed-css-modules"),
    ]);
  const publicVariables: Record<string, string> = {};

  for (const [key, value] of Object.entries(process.env)) {
    if (key.startsWith("PUBLIC_") && value !== undefined) {
      const serialized = JSON.stringify(value);

      publicVariables[`import.meta.env.${key}`] = serialized;
      publicVariables[`process.env.${key}`] = serialized;
    }
  }

  return {
    source: { define: publicVariables },
    plugins: [pluginReact(), pluginSass(), pluginTypedCSSModules()],
  };
}
