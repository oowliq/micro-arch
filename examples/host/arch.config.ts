import { defineConfig } from "@micro-arch/cli";
import { diagnostics } from "../command-plugin/plugin";
export default defineConfig({
  app: { scope: "admin", name: "host" },
  server: {
    host: "127.0.0.1",
    port: 3000,
    configure(app) {
      return app.get("/api/health", () => ({ status: "ok" }));
    },
  },
  federation: {
    shared: {
      react: { singleton: true, requiredVersion: "^19.3.1" },
      "react-dom": { singleton: true, requiredVersion: "^19.3.1" },
    },
    remotes: [
      {
        name: "@admin/remote",
        entry: "http://127.0.0.1:3001/admin/remote/mf-manifest.json",
      },
    ],
  },
  plugins: [diagnostics()],
  rsbuild: {
    async configure(config) {
      const { pluginReact } = await import("@rsbuild/plugin-react");
      config.plugins = [...(config.plugins ?? []), pluginReact()];
    },
  },
});
