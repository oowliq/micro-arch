import type { CommandContext } from "@micro-arch/cli";

export async function run(ctx: CommandContext, options: { verbose: boolean }) {
  ctx.logger.info(`Проект: ${ctx.app.name}`);

  if (options.verbose) {
    ctx.logger.info(`Корень: ${ctx.root}`);
  }
}
