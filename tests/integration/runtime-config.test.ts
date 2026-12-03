import { expect, test } from "bun:test";
import { cp, readFile, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { fixture, ready, start, stop } from "./support";

test("runtime env stays outside build and changes across dev, preview and relocated standalone", async () => {
  const project = await fixture(`export default {
    app: { scope: "demo", name: "config" }, federation: false, basePath: "/demo-config",
    runtimeConfig: { apiUrl: "CHEF_TEST_RUNTIME_API", empty: "CHEF_TEST_RUNTIME_EMPTY_VALUE" },
    security: { csp: true }, server: { host: "127.0.0.1", port: 32521 }
  };`);
  const endpoint = "/demo-config/chef-runtime.json";
  try {
    const built = await start(project.root, ["build"], {
      CHEF_TEST_RUNTIME_API: "build-value-must-not-leak",
      CHEF_TEST_RUNTIME_UNLISTED: "private-value-must-not-leak",
    }).result();
    expect(built.code, built.err).toBe(0);
    const directory = join(project.root, "dist");
    for (const entry of await readdir(directory, {
      recursive: true,
      withFileTypes: true,
    })) {
      if (entry.isFile()) {
        const contents = await readFile(
          join(entry.parentPath, entry.name),
          "utf8",
        );
        expect(contents).not.toContain("build-value-must-not-leak");
        expect(contents).not.toContain("private-value-must-not-leak");
      }
    }
    for (const mode of ["dev", "preview"] as const) {
      const running = start(project.root, [mode], {
        CHEF_TEST_RUNTIME_API: `${mode}:雪</script>`,
        CHEF_TEST_RUNTIME_EMPTY_VALUE: "",
      });
      try {
        await ready(32521, running, endpoint);
        const response = await fetch(`http://127.0.0.1:32521${endpoint}`);
        expect(response.headers.get("cache-control")).toBe("no-store");
        expect(response.headers.get("content-security-policy")).toBeTruthy();
        expect(await response.json()).toEqual({
          apiUrl: `${mode}:雪</script>`,
          empty: "",
        });
      } finally {
        await stop(running);
      }
    }
    const relocated = join(project.root, "relocated");
    await cp(directory, relocated, { recursive: true });
    await rm(join(project.root, "chef.config.ts"));
    await rm(join(project.root, "src"), { recursive: true });
    const child = Bun.spawn(
      [process.execPath, "--no-env-file", join(relocated, "server/index.js")],
      {
        cwd: relocated,
        env: {
          ...process.env,
          CHEF_TEST_RUNTIME_API: "standalone",
          CHEF_TEST_RUNTIME_EMPTY_VALUE: "",
        },
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    const out = new Response(child.stdout).text();
    const err = new Response(child.stderr).text();
    const running = {
      p: child,
      result: async () => ({
        code: await child.exited,
        out: await out,
        err: await err,
      }),
    };
    try {
      await ready(32521, running, endpoint);
      expect(
        await (await fetch(`http://127.0.0.1:32521${endpoint}`)).json(),
      ).toEqual({ apiUrl: "standalone", empty: "" });
    } finally {
      await stop(running);
    }
  } finally {
    await project.close();
  }
}, 45000);
