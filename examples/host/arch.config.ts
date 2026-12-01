import { defineConfig } from "@micro-arch/cli";
import { diagnostics } from "../command-plugin/plugin";
export default defineConfig({
  app: { name: "host" },
  server: { host: "127.0.0.1", port: 3000 },
  federation: {
    remotes: { remote: "remote@http://127.0.0.1:3001/mf-manifest.json" },
  },
  plugins: [diagnostics()],
});
