import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  runtimeConfigPlaceholder,
  serializeRuntimeConfig,
} from "@micro-chef/server";
import { embedRuntimeConfig } from "../src/runtime-config";
import { createAssetHandler } from "../src/static";
import { startProduction } from "../src/production";
import { installBackendTargetResolver } from "../src/backend-target";
import type { ProductionMetadata } from "../src/types";
import { prepareStaticAssets } from "../src/static-assets";
import { gunzipSync } from "node:zlib";

const source = `globalThis.config = Object.freeze(JSON.parse(${runtimeConfigPlaceholder}));`;

test("compressed runtime JS contains startup values and never a build-time representation", async () => {
  const fixture = await assetsFixture();
  const previous = process.env.CHEF_UNIT_RUNTIME_TITLE;
  try {
    await writeFile(
      join(fixture.directory, "entry.js"),
      `${source}/*${"padding ".repeat(300)}*/`,
    );
    fixture.metadata.assets = await prepareStaticAssets(
      fixture.directory,
      fixture.metadata.files,
    );
    for (const title of ["first", "second"]) {
      process.env.CHEF_UNIT_RUNTIME_TITLE = title;
      const handle = await createAssetHandler(
        fixture.directory,
        fixture.metadata,
      );
      const response = await handle(
        new Request("http://localhost/demo/entry.js", {
          headers: { "accept-encoding": "gzip", "if-none-match": "*" },
        }),
      );
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(response.headers.get("etag")).toBeNull();
      expect(response.headers.get("content-encoding")).toBe("gzip");
      const target: { config?: Readonly<Record<string, string>> } = {};
      new Function(
        "globalThis",
        gunzipSync(new Uint8Array(await response.arrayBuffer())).toString(),
      )(target);
      expect(target.config).toEqual({ title });
    }
  } finally {
    if (previous === undefined) {
      delete process.env.CHEF_UNIT_RUNTIME_TITLE;
    } else {
      process.env.CHEF_UNIT_RUNTIME_TITLE = previous;
    }
    await fixture.close();
  }
});

async function assetsFixture() {
  const directory = await mkdtemp(join(tmpdir(), "chef runtime assets "));
  await writeFile(join(directory, "entry.js"), source);
  await writeFile(join(directory, "lazy.js"), "export const value = 1;");
  const metadata: ProductionMetadata = {
    files: ["entry.js", "lazy.js"],
    runtimeConfig: {
      variables: { title: "CHEF_UNIT_RUNTIME_TITLE" },
      assets: ["entry.js"],
    },
    base: "/demo",
    host: "127.0.0.1",
    port: 3000,
    mode: "production",
    origins: ["https://host.example.com"],
    headers: {
      "Cache-Control": "public, max-age=31536000, immutable",
      ETag: "old-build",
      "Last-Modified": "old-date",
    },
    silent: true,
  };
  return {
    directory,
    metadata,
    close: () => rm(directory, { recursive: true, force: true }),
  };
}

test("runtime serialization preserves special strings as data and rejects a missing compiler slot", () => {
  const values = { title: `雪</script>"'\\\n\u2028\u2029$&$'$$`, empty: "" };
  const script = embedRuntimeConfig(source, serializeRuntimeConfig(values));
  const target: { config?: Readonly<Record<string, string>> } = {};
  new Function("globalThis", script)(target);
  expect(target.config).toEqual(values);
  expect(Object.isFrozen(target.config)).toBe(true);
  expect(script).not.toContain("</script>");
  expect(() =>
    embedRuntimeConfig("unrelated", serializeRuntimeConfig(values)),
  ).toThrow("слот");
});

test("prepared JS snapshots env, overrides immutable caching and leaves the original build unchanged", async () => {
  const fixture = await assetsFixture();
  const previous = process.env.CHEF_UNIT_RUNTIME_TITLE;
  process.env.CHEF_UNIT_RUNTIME_TITLE = "first";
  try {
    const first = await createAssetHandler(fixture.directory, fixture.metadata);
    process.env.CHEF_UNIT_RUNTIME_TITLE = "second";
    const second = await createAssetHandler(
      fixture.directory,
      fixture.metadata,
    );
    for (const [serve, title] of [
      [first, "first"],
      [second, "second"],
    ] as const) {
      const response = await serve(
        new Request("https://app.test/demo/entry.js", {
          headers: {
            origin: "https://host.example.com",
            "If-None-Match": "old-build",
          },
        }),
      );
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(response.headers.get("etag")).toBeNull();
      expect(response.headers.get("last-modified")).toBeNull();
      expect(response.headers.get("access-control-allow-origin")).toBe(
        "https://host.example.com",
      );
      const target: { config?: Readonly<Record<string, string>> } = {};
      new Function("globalThis", await response.text())(target);
      expect(target.config).toEqual({ title });
      const head = await serve(
        new Request("https://app.test/demo/entry.js", { method: "HEAD" }),
      );
      expect(head.headers.get("cache-control")).toBe("no-store");
      expect(await head.text()).toBe("");
      expect(
        (await serve(new Request("https://app.test/demo/lazy.js"))).headers.get(
          "cache-control",
        ),
      ).toContain("immutable");
      expect(
        (await serve(new Request("https://app.test/demo/chef-runtime.json")))
          .status,
      ).toBe(404);
    }
    expect(await readFile(join(fixture.directory, "entry.js"), "utf8")).toBe(
      source,
    );
  } finally {
    if (previous === undefined) {
      delete process.env.CHEF_UNIT_RUNTIME_TITLE;
    } else {
      process.env.CHEF_UNIT_RUNTIME_TITLE = previous;
    }
    await fixture.close();
  }
});

test("failed asset preparation closes setup resources before listen without running user stop hooks", async () => {
  const fixture = await assetsFixture();
  const closed: string[] = [];
  try {
    await expect(
      startProduction(
        {
          setup(app) {
            app.onStop(() => {
              closed.push("user");
            });
            installBackendTargetResolver(
              app,
              (url) => url,
              () => {
                closed.push("resolver");
              },
            );
          },
        },
        {
          ...fixture.metadata,
          runtimeConfig: {
            assets: ["entry.js"],
            variables: { title: "CHEF_UNIT_RUNTIME_MISSING" },
          },
        },
        fixture.directory,
      ),
    ).rejects.toThrow("title");
    expect(closed).toEqual(["resolver"]);
  } finally {
    await fixture.close();
  }
});

test("startup rejects absent env, missing slots, missing files and escaping symlinks", async () => {
  const fixture = await assetsFixture();
  const outside = await mkdtemp(join(tmpdir(), "chef outside assets "));
  try {
    await expect(
      createAssetHandler(fixture.directory, {
        ...fixture.metadata,
        runtimeConfig: {
          assets: ["entry.js"],
          variables: { title: "CHEF_UNIT_RUNTIME_MISSING" },
        },
      }),
    ).rejects.toThrow("title");
    const metadata = {
      ...fixture.metadata,
      runtimeConfig: { assets: ["entry.js"], variables: {} },
    };
    await writeFile(join(fixture.directory, "entry.js"), "no slot");
    await expect(
      createAssetHandler(fixture.directory, metadata),
    ).rejects.toThrow("слот");
    await rm(join(fixture.directory, "entry.js"));
    await expect(
      createAssetHandler(fixture.directory, metadata),
    ).rejects.toThrow("Не найден JS");
    await writeFile(join(outside, "entry.js"), source);
    await symlink(
      outside,
      join(fixture.directory, "linked"),
      process.platform === "win32" ? "junction" : "dir",
    );
    await expect(
      createAssetHandler(fixture.directory, {
        ...metadata,
        files: ["linked/entry.js"],
        runtimeConfig: { variables: {}, assets: ["linked/entry.js"] },
      }),
    ).rejects.toThrow("Не найден JS");
  } finally {
    await fixture.close();
    await rm(outside, { recursive: true, force: true });
  }
});

test("runtime slot accepts alternative quoting and rejects ambiguous user literals", () => {
  const serialized = serializeRuntimeConfig({ title: "value" });
  const alternative = source.replace(
    runtimeConfigPlaceholder,
    "'__CHEF_RUNTIME_CONFIG_V1__'",
  );
  const target: { config?: Readonly<Record<string, string>> } = {};
  new Function("globalThis", embedRuntimeConfig(alternative, serialized))(
    target,
  );
  expect(target.config).toEqual({ title: "value" });
  expect(() =>
    embedRuntimeConfig(
      source + `const user = ${runtimeConfigPlaceholder};`,
      serialized,
    ),
  ).toThrow("неоднозначный");
});
