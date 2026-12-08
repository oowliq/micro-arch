import { defineConfig } from "@micro-chef/cli";
import { diagnostics } from "../command-plugin/plugin";

export default defineConfig({
  app: { scope: "admin", name: "host" },
  dev: { host: "127.0.0.1", port: 3000 },
  server: {
    host: "127.0.0.1",
    port: 3000,
  },
  federation: {
    shared: {
      react: { singleton: true, requiredVersion: "^19.3.1" },
      "react-dom": { singleton: true, requiredVersion: "^19.3.1" },
    },
    remotes: [
      {
        name: "@admin/remote",
        entry: "http://127.0.0.1:3001/mf-manifest.json",
      },
    ],
  },
  plugins: [diagnostics()],
});
