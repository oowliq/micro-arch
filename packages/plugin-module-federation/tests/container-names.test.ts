import { expect, test } from "bun:test";
import { federationContainerName } from "@micro-chef/runtime/internal";
import { resolveFederationContainers } from "../src/remotes";

test("container names preserve the legacy identity, replacing every hyphen", () => {
  expect(federationContainerName("@demo/layout")).toBe("demo_layout");
  expect(federationContainerName("@my-team/my-long-app")).toBe(
    "my_team_my_long_app",
  );
  expect(federationContainerName("@my_team/my_app")).toBe("my_team_my_app");
  expect(federationContainerName("@123/my-app")).toBe("_123_my_app");
});

test("application and remote identities use the same normalization without changing entries", () => {
  expect(
    resolveFederationContainers("@my-team/layout", [
      "@my-team/my-app",
      {
        name: "@other/custom",
        entry: "https://apps.test/custom/mf-manifest.json?v=2",
      },
    ]),
  ).toEqual({
    name: "my_team_layout",
    remotes: {
      "@my-team/my-app": "my_team_my_app@/my-team-my-app/mf-manifest.json",
      "@other/custom":
        "other_custom@https://apps.test/custom/mf-manifest.json?v=2",
    },
  });
});

test("different scoped names cannot share a container, including the current app", () => {
  for (const [app, remotes] of [
    ["@demo/shell", ["@demo/my-app", "@demo/my_app"]],
    ["@demo/my-app", ["@demo/my_app"]],
    ["@demo/shell", ["@my-team/widgets", "@my_team/widgets"]],
    ["@demo/shell", ["@my/team_widgets", "@my_team/widgets"]],
  ] as const) {
    expect(() => resolveFederationContainers(app, remotes)).toThrow(
      /имя контейнера/,
    );
  }
  expect(resolveFederationContainers("@demo/layout", ["@demo/layout"])).toEqual(
    {
      name: "demo_layout",
      remotes: { "@demo/layout": "demo_layout@/demo-layout/mf-manifest.json" },
    },
  );
});
