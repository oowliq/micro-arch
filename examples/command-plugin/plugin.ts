import { definePlugin } from "@micro-chef/cli";

export function diagnostics() {
  return definePlugin({
    id: "example:diagnostics",
    apiVersion: 1,

    setup(api) {
      api.commands.register({
        name: "diagnostics",
        description: "Показать сведения о проекте без запуска сборщика",
        options: { verbose: { type: "boolean", default: false } },
        load: () => import("./command"),
      });
    },
  });
}
