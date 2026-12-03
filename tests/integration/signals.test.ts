// OS-sent POSIX signals are not console events on Windows. The portable
// handler tests live in packages/cli/tests/signals.test.ts.
import { test, expect } from "bun:test";
import { fixture, start, stop } from "./support";

async function running(mode: "stall" | "cleanup-fail") {
  const cleanupCode =
    mode === "stall"
      ? "await new Promise(() => {});"
      : "throw new Error('cleanup');";
  const f = await fixture(
    `
export default {
  app: { scope: "test", name: "signals" },
  plugins: [
    {
      id: "signals",
      apiVersion: 1,
      setup(api) {
        api.commands.register({
          name: "wait",
          description: "wait",
          options: {},
          load: async () => ({
            run: async (ctx) => {
              const timer = setInterval(() => {}, 100);
              ctx.onDispose(() => clearInterval(timer));
              ctx.onDispose(async () => {
                ${cleanupCode};
              });
              await Bun.write(ctx.root + "/ready", "yes");
              await new Promise((resolve) =>
                ctx.signal.addEventListener("abort", resolve, { once: true }),
              );
            },
          }),
        });
      },
    },
  ],
};
`,
  );
  const p = start(f.root, ["wait"]);
  const deadline = Date.now() + 5000;

  while (!(await Bun.file(`${f.root}/ready`).exists())) {
    if (p.p.exitCode !== null || Date.now() > deadline) {
      p.p.kill("SIGKILL");
      await f.close();

      throw new Error("Signal fixture did not become ready");
    }

    await Bun.sleep(20);
  }

  return { f, p };
}

test.skipIf(process.platform === "win32")(
  "second signal ends stalled cleanup promptly",
  async () => {
    const { f, p } = await running("stall");

    try {
      p.p.kill("SIGINT");
      await Bun.sleep(100);
      const then = Date.now();
      const result = await stop(p, "SIGTERM");

      expect(result.code).toBe(130);
      expect(Date.now() - then).toBeLessThan(2000);
    } finally {
      if (p.p.exitCode === null) {
        p.p.kill("SIGKILL");
      }

      await f.close();
    }
  },
  10000,
);
test.skipIf(process.platform === "win32")(
  "shutdown timeout bounds a stuck disposer",
  async () => {
    const { f, p } = await running("stall");

    try {
      const then = Date.now();
      const result = await stop(p);

      expect(result.code).toBe(143);
      expect(Date.now() - then).toBeGreaterThan(6500);
      expect(Date.now() - then).toBeLessThan(8200);
    } finally {
      if (p.p.exitCode === null) {
        p.p.kill("SIGKILL");
      }

      await f.close();
    }
  },
  10000,
);
