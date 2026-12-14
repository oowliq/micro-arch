import { createKubb, type UserConfig } from "kubb";
import { adapterOas } from "@kubb/adapter-oas";
import { pluginTs } from "@kubb/plugin-ts";
import { pluginFetch } from "@kubb/plugin-fetch";
import type { CommandContext } from "@micro-chef/core";
import type { BackendProxy } from "@micro-chef/server";

const generationTimeoutMs = 30_000;

export async function generateBackend(
  target: { backend: BackendProxy; schema: string; output: string },
  generators: { faker: boolean; reactQuery: boolean; msw: boolean },
  context: CommandContext,
): Promise<void> {
  const baseURL = target.backend.from === "/" ? "" : target.backend.from;
  const plugins: NonNullable<UserConfig["plugins"]> = [
    pluginTs(),
    pluginFetch({ baseURL }),
  ];

  if (generators.faker) {
    const { pluginFaker } = await import("@kubb/plugin-faker");

    plugins.push(pluginFaker());
  }

  if (generators.reactQuery) {
    const { pluginReactQuery } = await import("@kubb/plugin-react-query");

    plugins.push(pluginReactQuery({ client: "fetch", hooks: true }));
  }

  if (generators.msw) {
    const { pluginMsw } = await import("@kubb/plugin-msw");

    plugins.push(
      pluginMsw({
        baseURL,
        handlers: true,
        parser: generators.faker ? "faker" : "data",
      }),
    );
  }

  const adapter = adapterOas({ integerType: "number" });
  const kubb = createKubb(
    {
      root: context.root,
      input: target.schema,
      output: { path: target.output, clean: false, format: false, lint: false },
      adapter: {
        ...adapter,
        async parse(source, options) {
          const parsed = await adapter.parse(source, options);

          // Spec servers must neither override the proxy nor enter the client runtime.
          return {
            ...parsed,
            node: {
              ...parsed.node,
              meta: { ...parsed.node.meta, baseURL, servers: [] },
              operations: parsed.node.operations.map((operation) => ({
                ...operation,
                servers: [],
              })),
            },
          };
        },
      },
      // Remote specifications may reference their own host, but not local project files.
      security: {
        read: false,
        net: { public: false, allow: [new URL(target.schema).host] },
      },
      plugins,
    },
    {
      signal: AbortSignal.any([
        context.signal,
        AbortSignal.timeout(generationTimeoutMs),
      ]),
    },
  );

  try {
    const generated = await kubb.generate({ lockfile: false });

    if (!generated.success) {
      throw new Error("Kubb generation failed");
    }
  } finally {
    kubb.dispose();
  }
}
