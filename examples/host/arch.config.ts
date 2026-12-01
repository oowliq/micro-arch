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
    remotes: [
      {
        name: "@admin/remote",
        entry: "http://127.0.0.1:3001/admin/remote/mf-manifest.json",
      },
    ],
  },
  plugins: [diagnostics()],
});
