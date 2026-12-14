import type { RsbuildPlugin, Rspack } from "@rsbuild/core";
import {
  assetAttribute,
  mainMfeBasePathAttribute,
} from "@micro-chef/runtime/internal";

const mainMfeBootstrapAsset = "__chef/main-mfe-base-path.js";
const mainMfeBootstrapSource = `window.__MAIN_MFE_BASE_PATH = document.currentScript.getAttribute("${mainMfeBasePathAttribute}");`;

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
      api.modifyHTMLTags((tags, { compilation, compiler, environment }) => {
        const base = environment.config.server.base.replace(/\/+$/, "");
        if (!compilation.getAsset(mainMfeBootstrapAsset)) {
          compilation.emitAsset(
            mainMfeBootstrapAsset,
            new compiler.webpack.sources.RawSource(mainMfeBootstrapSource),
          );
        }

        // Legacy remotes append their own mount to the page's deployment prefix.
        tags.headTags.unshift({
          tag: "script",
          attrs: {
            src: `${base}/${mainMfeBootstrapAsset}`,
            [assetAttribute]: true,
            [mainMfeBasePathAttribute]: "/",
          },
        });

        if (compilation.outputOptions.publicPath !== "auto") {
          return tags;
        }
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
            tag.attrs = { ...tag.attrs, [assetAttribute]: true };
          }
        }
        return tags;
      });
    },
  };
}
