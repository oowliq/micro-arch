import { expect, test } from "bun:test";
import { formatCommandSummary } from "../src/summary";
import { formatTable } from "../src/table";
import { version } from "../package.json";

test("summary groups proxied and direct frontends once and hides internal routes", () => {
  const output = formatCommandSummary({
    command: "dev",
    mode: "development",
    base: "/shell",
    details: [["Адрес сервера", "http://localhost:3000/shell"]],
    backends: [{ from: "/api", to: "http://localhost:8080/v1" }],
    remotes: [
      {
        name: "@demo/catalog",
        entry: "https://apps.example.com/catalog/mf-manifest.json",
      },
      {
        name: "@demo/widgets",
        entry: "https://widgets.example.com/mf-manifest.json",
      },
    ],
    resourceProxies: [
      {
        name: "@demo/catalog",
        prefix: "/shell/__chef/apps/demo-catalog/assets/",
        upstream: "https://apps.example.com/catalog/mf-manifest.json",
        server: {
          prefix: "/shell/__chef/apps/demo-catalog/server/",
          publicPath: "/catalog",
          credentials: true,
        },
      },
    ],
  });
  expect(output).toContain(`Micro Chef · v${version}`);
  expect(output).not.toContain("/__chef/");
  expect(output).toContain("Бекенды");
  expect(output.split("Фронтенды")).toHaveLength(2);
  expect(output.split("@demo/catalog")).toHaveLength(2);
  expect(output).toContain(
    "@demo/widgets → https://widgets.example.com/mf-manifest.json",
  );
  expect(output).toContain("https://apps.example.com/catalog/*");
  expect(output).toContain("/api/*");
  expect(output).toContain("http://localhost:8080/v1/*");
  expect(output).not.toContain("Ресурсы:");
  expect(output).not.toContain("API:");
  expect(output).not.toContain("Публичный путь:");
  expect(output.split("https://apps.example.com/catalog/*")).toHaveLength(2);
  expect(output).not.toContain("Cookie/Authorization");
  expect(output).not.toContain("/shell/api");
});

test("summaries redact URL credentials and query values without modifying configuration", () => {
  const upstream =
    "https://login:password@apps.example.com/catalog/mf-manifest.json?token=private#secret";
  const remote = { name: "@demo/catalog", entry: upstream };
  const output = formatCommandSummary({
    command: "build",
    mode: "production",
    base: "/",
    remotes: [remote],
    backends: [
      { from: "/api", to: "http://user:pass@api.example.com/v1?key=hidden" },
    ],
  });
  for (const secret of [
    "login",
    "password",
    "private",
    "secret",
    "user:pass",
    "hidden",
  ]) {
    expect(output).not.toContain(secret);
  }
  expect(output).toContain("apps.example.com/catalog/mf-manifest.json");
  expect(output).toContain("api.example.com/v1");
  expect(output).toContain("Фронтенды");
  expect(output).toContain("при запуске сборки");
  expect(remote.entry).toBe(upstream);
});

test("narrow output preserves complete long URLs and removes terminal controls", () => {
  const destination = `https://example.com/${"long-path/".repeat(15)}`;
  const output = formatTable(
    ["Путь", "Назначение"],
    [["/api", destination]],
    45,
  );
  expect(output).toContain(destination);
  expect(output).toContain("Назначение:");
  expect(
    formatTable([], [["name", "\u001b[31mred\u001b[0m\rspoof\tvalue"]]),
  ).not.toContain("\u001b");
  expect(formatTable([], [["name", "a\rb\tvalue"]])).not.toContain("\r");
});

test("preview does not advertise dev public mounts or credential policy", () => {
  const output = formatCommandSummary({
    command: "preview",
    mode: "production",
    base: "/",
    resourceProxies: [
      {
        name: "@demo/catalog",
        prefix: "/__chef/apps/demo-catalog/assets/",
        upstream: "https://apps.example.com/catalog/mf-manifest.json",
        server: {
          prefix: "/__chef/apps/demo-catalog/server/",
          publicPath: "/dev-only",
          credentials: false,
        },
      },
    ],
  });
  expect(output).not.toContain("/dev-only");
  expect(output).not.toContain("Cookie/Authorization");
});

test("literal backend targets retain trailing slashes in route summaries", () => {
  const output = formatCommandSummary({
    command: "dev",
    mode: "development",
    base: "/",
    backends: [{ from: "/api", to: "http://backend.example.com/v1/" }],
  });
  expect(output).toContain("http://backend.example.com/v1//*");
});

for (const target of [
  "http:login:password@backend.example.com/v1",
  "http:\\login:password@backend.example.com/v1",
  "http://login:password@backend.example.com/v1",
  "login:password@backend.example.com/v1",
]) {
  test(`summary redacts userinfo in literal target ${target.split(":")[0]}`, () => {
    const output = formatCommandSummary({
      command: "build",
      mode: "production",
      base: "/",
      backends: [{ from: "/api", to: target }],
    });
    expect(output).not.toContain("login");
    expect(output).not.toContain("password");
    expect(output).toContain("backend.example.com/v1");
  });
}
