import {
  definePlugin,
  type CommandContext,
  type ResolvedArchConfig,
} from "../src/index";

async function typedHandler(
  ctx: CommandContext<ResolvedArchConfig>,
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
