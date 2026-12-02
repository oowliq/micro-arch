import { defineServerConfig } from "@micro-chef/cli/server";

export default defineServerConfig({
  configure(app) {
    return app.get("/api/health", () => ({ status: "ok" }));
  },
});
