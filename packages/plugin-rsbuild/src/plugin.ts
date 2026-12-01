import { definePlugin, type Registry } from "@micro-arch/core";
import type { BuildContext } from "./config.js";
export function createRsbuildPlugin(
  registry: Registry,
  overrides: Readonly<Record<string, unknown>>,
) {
  return definePlugin({
    id: "arch:rsbuild",
    apiVersion: 1,
    setup(api) {
      const server = {
        port: { type: "number", description: "Fixed server port" },
        host: { type: "string", description: "Server host" },
      } as const;
      const output = {
        "out-dir": { type: "string", description: "Build output directory" },
      } as const;
      for (const name of ["build", "dev", "preview"] as const) {
        api.commands.register({
          name,
          description: {
            build: "Build production assets",
            dev: "Start development server",
            preview: "Preview existing build",
          }[name],
          options:
            name === "build"
              ? output
              : name === "dev"
                ? server
                : { ...server, ...output },
          load: async () => {
            const mod = await import(`./commands/${name}.js`);
            return {
              run: async (ctx, opts) =>
                mod.run({ ...ctx, registry, overrides } as BuildContext, opts),
            };
          },
        });
      }
    },
  });
}
