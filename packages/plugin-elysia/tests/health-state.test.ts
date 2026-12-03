import { expect, test } from "bun:test";
import { createHealthChecks } from "../src/health";

test("stopping removes readiness but retains startup and liveness", async () => {
  const health = createHealthChecks();
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    routes: health.routes,
  });
  try {
    health.markStarted();
    health.markStopping();
    for (const [path, status] of [
      ["/health", 503],
      ["/health/readiness", 503],
      ["/health/startup", 200],
      ["/health/liveness", 200],
    ] as const) {
      const response = await fetch(new URL(path, server.url));
      expect(response.status).toBe(status);
      const head = await fetch(new URL(path, server.url), { method: "HEAD" });
      expect(head.status).toBe(status);
      expect(head.headers.get("content-length")).toBe(
        response.headers.get("content-length"),
      );
      expect(await head.text()).toBe("");
      expect(await response.json()).toEqual({
        status: status === 200 ? "ok" : "unavailable",
      });
    }
  } finally {
    await server.stop(true);
  }
});
