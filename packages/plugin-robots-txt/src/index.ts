import { definePlugin, traceSkip } from "@micro-chef/core";
import {
  rsbuildConfigPoint,
  rsbuildPluginId,
} from "@micro-chef/plugin-rsbuild";
import type { RsbuildPlugin } from "@rsbuild/core";

const robotsTxt: RsbuildPlugin = {
  name: "chef:robots-txt",
  setup(api) {
    api.processAssets({ stage: "additional" }, ({ compilation, sources }) => {
      const rules = new sources.RawSource("User-agent: *\nDisallow: /");
      compilation.emitAsset("robots.txt", rules);
    });
  },
};

export function createRobotsTxtPlugin() {
  return definePlugin({
    id: robotsTxt.name,
    apiVersion: 1,
    requires: [rsbuildPluginId],

    setup(api) {
      api.extensions.contribute(rsbuildConfigPoint, (config, context) => {
        if (context.command !== "build") {
          traceSkip(context.logger, robotsTxt.name, "только для build");
          return config;
        }

        return { ...config, plugins: [...(config.plugins ?? []), robotsTxt] };
      });
    },
  });
}
