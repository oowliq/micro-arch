import { expect, test } from "bun:test";
import { Elysia } from "elysia";
import { createApplication } from "../src/application";

const context = {
  command: "dev" as const,
  mode: "development",
  options: {},
  logger: { info() {}, warn() {}, error() {} },
};
const settings = {
  path: "/demo/chef-runtime.json",
  variables: {
    title: "CHEF_TEST_RUNTIME_TITLE",
    empty: "CHEF_TEST_RUNTIME_EMPTY",
  },
  origins: ["https://host.example.com"],
};

test("runtime endpoint snapshots only declared env and supports CORS, HEAD and no-store", async () => {
  const previous = {
    title: process.env.CHEF_TEST_RUNTIME_TITLE,
    empty: process.env.CHEF_TEST_RUNTIME_EMPTY,
  };
  process.env.CHEF_TEST_RUNTIME_TITLE = "runtime value";
  process.env.CHEF_TEST_RUNTIME_EMPTY = "";
  try {
    const app = await createApplication(
      undefined,
      context,
      undefined,
      settings,
    );
    process.env.CHEF_TEST_RUNTIME_TITLE = "changed after start";
    const response = await app.handle(
      new Request("http://localhost/demo/chef-runtime.json", {
        headers: { origin: "https://host.example.com" },
      }),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("access-control-allow-origin")).toBe(
      "https://host.example.com",
    );
    expect(await response.json()).toEqual({
      title: "runtime value",
      empty: "",
    });
    const head = await app.handle(
      new Request("http://localhost/demo/chef-runtime.json", {
        method: "HEAD",
      }),
    );
    expect(head.status).toBe(200);
    expect(await head.text()).toBe("");
    const options = await app.handle(
      new Request("http://localhost/demo/chef-runtime.json", {
        method: "OPTIONS",
      }),
    );
    expect(options.status).toBe(204);
    const post = await app.handle(
      new Request("http://localhost/demo/chef-runtime.json", {
        method: "POST",
      }),
    );
    expect(post.status).toBe(405);
    const outside = await app.handle(
      new Request("http://localhost/chef-runtime.json"),
    );
    expect(outside.status).toBe(404);
  } finally {
    for (const [key, value] of [
      ["CHEF_TEST_RUNTIME_TITLE", previous.title],
      ["CHEF_TEST_RUNTIME_EMPTY", previous.empty],
    ] as const) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
});

test("runtime config fails before listen on missing env and route collisions", async () => {
  delete process.env.CHEF_TEST_RUNTIME_MISSING;
  await expect(
    createApplication(undefined, context, undefined, {
      path: settings.path,
      variables: { required: "CHEF_TEST_RUNTIME_MISSING" },
    }),
  ).rejects.toThrow("required");
  for (const path of [settings.path, `${settings.path}/`]) {
    await expect(
      createApplication(
        {
          configure(app) {
            return app.get(path, () => "collision");
          },
        },
        context,
        undefined,
        { path: settings.path, variables: {} },
      ),
    ).rejects.toThrow("chef-runtime.json");
  }
});

test("runtime config remains outside the user instance prefix", async () => {
  const app = await createApplication(
    {
      configure() {
        return new Elysia({ prefix: "/api" });
      },
    },
    context,
    undefined,
    { path: settings.path, variables: {} },
  );
  expect(
    (await app.handle(new Request(`http://localhost${settings.path}`))).status,
  ).toBe(200);
  expect(
    (await app.handle(new Request(`http://localhost/api${settings.path}`)))
      .status,
  ).toBe(404);
});

test("strict Elysia routes may use a distinct trailing-slash URL", async () => {
  const app = await createApplication(
    {
      configure() {
        return new Elysia({ strictPath: true }).get(
          `${settings.path}/`,
          () => "separate",
        );
      },
    },
    context,
    undefined,
    { path: settings.path, variables: {} },
  );
  expect(
    await (
      await app.handle(new Request(`http://localhost${settings.path}`))
    ).json(),
  ).toEqual({});
  expect(
    await (
      await app.handle(new Request(`http://localhost${settings.path}/`))
    ).text(),
  ).toBe("separate");
});
