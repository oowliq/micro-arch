import { defineServer } from "@micro-chef/cli/server";

export default defineServer({
  routes(app) {
    return app.get("/api/health", () => ({ status: "ok" }));
  },
});
