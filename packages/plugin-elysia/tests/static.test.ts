import { expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAssetHandler } from "../src/static";

const files = ["index.html", "mf-manifest.json", "app.js"];

async function staticFixture(headers: Record<string, string>) {
  const directory = await mkdtemp(join(tmpdir(), "chef static headers "));
  await Promise.all(
    files.map((name) => writeFile(join(directory, name), "content")),
  );
  const handle = await createAssetHandler(directory, {
    base: "/app",
    host: "127.0.0.1",
    port: 3000,
    mode: "production",
    origins: [],
    headers,
    silent: true,
    files,
  });

  return {
    handle,
    close: () => rm(directory, { recursive: true, force: true }),
  };
}

test("static responses preserve explicit Cache-Control regardless of casing", async () => {
  for (const header of ["Cache-Control", "cache-control", "cAcHe-CoNtRoL"]) {
    const fixture = await staticFixture({ [header]: "no-store" });
    try {
      for (const method of ["GET", "HEAD"]) {
        for (const path of [
          "/app/",
          "/app/nested/route",
          "/app/mf-manifest.json",
          "/app/app.js",
        ]) {
          const response = await fixture.handle(
            new Request(`http://localhost${path}`, {
              method,
              headers: { accept: "text/html" },
            }),
          );
          expect(response.status).toBe(200);
          expect(response.headers.get("cache-control")).toBe("no-store");
        }
      }
    } finally {
      await fixture.close();
    }
  }
});

test("static responses retain default cache policies when none is configured", async () => {
  const fixture = await staticFixture({});
  try {
    for (const [file, policy] of [
      ["index.html", "no-cache"],
      ["mf-manifest.json", "no-cache"],
      ["app.js", "public, max-age=0, must-revalidate"],
    ]) {
      const response = await fixture.handle(
        new Request(`http://localhost/app/${file}`),
      );
      expect(response.headers.get("cache-control")).toBe(policy);
    }
  } finally {
    await fixture.close();
  }
});
