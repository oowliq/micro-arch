import { defineConfig } from "@micro-arch/cli";
export default defineConfig({
  app: { scope: "admin", name: "remote" },
  server: { host: "127.0.0.1", port: 3001 },
  federation: {
    exposes: { "./Counter": "./src/Counter.tsx" },
    shared: {
      react: { singleton: true, requiredVersion: "^19.3.1" },
      "react-dom": { singleton: true, requiredVersion: "^19.3.1" },
    },
  },
  rsbuild: {
    async configure(config) {
      const { pluginReact } = await import("@rsbuild/plugin-react");
      config.plugins = [...(config.plugins ?? []), pluginReact()];
      config.server = {
        ...config.server,
        cors: { origin: ["http://127.0.0.1:3000"] },
      };
    },
  },
});
