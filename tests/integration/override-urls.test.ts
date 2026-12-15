import { expect, test } from "bun:test";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { fixture, start } from "./support";

const transformer = pathToFileURL(
  resolve("packages/transformer-override-url/dist/index.js"),
).href;

test("build applies URL overrides from mode files and the process environment", async () => {
  const project = await fixture(
    `
    import { overrideUrls } from ${JSON.stringify(transformer)};
    export default {
      app: { scope: "demo", name: "host" },
      configTransformers: [overrideUrls],
      backends: [{ from: "/api", to: "http://localhost:8080", attributes: { name: "catalog-api" } }],
      federation: {
        remotes: [
          { name: "@demo/widgets", attributes: { name: "catalog-ui" } },
          { name: "@demo/reports", attributes: { name: "reports-ui" } },
        ],
      },
    };
  `,
    'import("@demo/widgets/mount"); import("@demo/reports/mount");',
  );

  try {
    const backend = "https://api.example.com/v2";
    const entry = "https://cdn.example.com/widgets/mf-manifest.json";
    await Bun.write(
      join(project.root, ".env.staging"),
      `CHEF_OVERRIDE_URL_CATALOG_API=${backend}\n`,
    );

    const build = await start(project.root, ["build", "--mode", "staging"], {
      CHEF_OVERRIDE_URL_CATALOG_UI: entry,
      CHEF_TYPES_DISABLED: "true",
    }).result();

    expect(build.code, build.err).toBe(0);
    const server = await Bun.file(
      join(project.root, "dist/server/index.js"),
    ).text();
    const manifest = await Bun.file(
      join(project.root, "dist/mf-manifest.json"),
    ).text();
    expect(server).toContain(backend);
    expect(manifest).toContain(entry);
    expect(manifest).toContain("/demo-reports/mf-manifest.json");
    expect(manifest).not.toContain(backend);
  } finally {
    await project.close();
  }
}, 30000);
