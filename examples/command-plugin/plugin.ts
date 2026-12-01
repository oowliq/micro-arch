import { definePlugin } from "@micro-arch/cli";
export function diagnostics() {
  return definePlugin({
    id: "example:diagnostics",
    apiVersion: 1,
    setup(api) {
      api.commands.register({
        name: "diagnostics",
        description: "Display project identity without starting the bundler",
        options: { verbose: { type: "boolean", default: false } },
        load: () => import("./command"),
      });
    },
  });
}
