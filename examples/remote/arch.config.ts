import { defineConfig } from "@micro-arch/cli";
export default defineConfig({
  app: { scope: "admin", name: "remote" },
  server: { host: "127.0.0.1", port: 3001 },
  federation: { exposes: { "./mount": "./src/mount.ts" } },
  rsbuild: {
    configure(config) {
      config.server = {
        ...config.server,
        cors: { origin: ["http://127.0.0.1:3000"] },
      };
    },
  },
});
