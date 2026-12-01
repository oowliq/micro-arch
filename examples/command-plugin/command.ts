import type { CommandContext } from "@micro-chef/cli";

export async function run(ctx: CommandContext, options: { verbose: boolean }) {
  ctx.logger.info(`Проект: ${ctx.app.name}`);

  if (options.verbose) {
    ctx.logger.info(`Корень: ${ctx.root}`);
  }
}
