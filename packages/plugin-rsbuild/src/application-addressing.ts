import type { RsbuildPlugin, Rspack } from "@rsbuild/core";

/** Bind API resolution to the final compilation, including native publicPath overrides. */
export function createApplicationAddressingPlugin(
  publicUrl?: string,
): RsbuildPlugin {
  return {
    name: "chef:application-addressing",
    setup(api) {
      api.modifyRspackConfig((config, { rspack }) => {
        config.plugins ??= [];
        config.plugins.push({
          apply(compiler: Rspack.Compiler) {
            new rspack.DefinePlugin({
              __CHEF_SERVER_PUBLIC_URL__: JSON.stringify(publicUrl ?? null),
              __CHEF_AUTO_ASSETS__: JSON.stringify(
                compiler.options.output.publicPath === "auto",
              ),
            }).apply(compiler);
          },
        });
      });
      api.modifyHTMLTags((tags, { compilation }) => {
        if (compilation.outputOptions.publicPath !== "auto") {
          return tags;
        }
        const base = api.getNormalizedConfig().server.base.replace(/\/+$/, "");
        for (const tag of [...tags.headTags, ...tags.bodyTags]) {
          if (tag.tag !== "script" && tag.tag !== "link") {
            continue;
          }
          const value = tag.attrs?.[tag.tag === "script" ? "src" : "href"];
          if (
            typeof value !== "string" ||
            !value.startsWith(`${base}/`) ||
            value.startsWith("//")
          ) {
            continue;
          }
          const filename = value.slice(base.length + 1).split(/[?#]/, 1)[0];
          if (compilation.getAsset(filename)) {
            tag.attrs = { ...tag.attrs, "data-chef-asset": true };
          }
        }
        return tags;
      });
    },
  };
}
