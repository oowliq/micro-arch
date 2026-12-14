import {
  definePlugin,
  type CommandContext,
  type ResolvedChefConfig,
} from "../src/index";

async function typedHandler(
  ctx: CommandContext<ResolvedChefConfig>,
  options: { verbose: boolean },
) {
  const port: number = ctx.config.server.port;

  ctx.logger.info(String(port) + String(options.verbose));
}

definePlugin({
  id: "typed",
  apiVersion: 1,

  setup(api) {
    api.commands.register({
      name: "typed",
      description: "typed",
      options: { verbose: { type: "boolean", default: false } },
      load: async () => ({ run: typedHandler }),
    });
  },
});

const envLoader: import("../src/index").EnvLoader = async ({
  mode,
  command,
  root,
  signal,
}) => {
  signal.throwIfAborted();
  return { MODE: mode, COMMAND: command, ROOT: root };
};
void envLoader;

// @ts-expect-error EnvLoader only accepts string values.
const invalidEnvLoader: import("../src/index").EnvLoader = async () => ({
  PORT: 3000,
});
void invalidEnvLoader;

const attributedConfig: import("../src/index").ChefConfig = {
  attributes: { channel: "beta" },
  rsbuild: {
    configure(_config, context) {
      const channel: string | undefined = context.config.attributes?.channel;
      void channel;
    },
  },
  dev: { host: "localhost", port: 3001 },
  app: { scope: "test", name: "typed", attributes: { team: "catalog" } },
  backends: [
    {
      from: "/api",
      to: "http://localhost:8080",
      attributes: { service: "catalog" },
    },
  ],
  federation: {
    remotes: [
      {
        name: "@test/widgets",
        entry: "/widgets/mf-manifest.json",
        attributes: { region: "eu" },
      },
    ],
  },
};
void attributedConfig;

const invalidAttributes: import("../src/index").ChefConfig = {
  // @ts-expect-error Global attribute values must be strings.
  attributes: { enabled: true },
  app: {
    // @ts-expect-error App attribute values must be strings.
    attributes: { enabled: true },
  },
  backends: [
    {
      from: "/api",
      to: "http://localhost:8080",
      // @ts-expect-error Backend attribute values must be strings.
      attributes: { port: 8080 },
    },
  ],
  federation: {
    remotes: [
      {
        name: "@test/widgets",
        entry: "/widgets/mf-manifest.json",
        // @ts-expect-error Remote attribute values must be strings.
        attributes: { labels: ["catalog"] },
      },
    ],
  },
};
void invalidAttributes;
