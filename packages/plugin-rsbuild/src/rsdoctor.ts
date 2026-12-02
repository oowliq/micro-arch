import { join } from "node:path";
import type { RsbuildPlugin } from "@rsbuild/core";

export async function createRsdoctorPlugin(
  root: string,
): Promise<RsbuildPlugin> {
  const { RsdoctorRspackPlugin } = await import("@rsdoctor/core");
  const reportDirectory = join(root, ".rsdoctor");

  return {
    name: "chef:rsdoctor",

    setup(api) {
      api.modifyRspackConfig((config) => {
        config.plugins ??= [];
        config.plugins.push(
          new RsdoctorRspackPlugin({
            disableClientServer: true,
            output: {
              mode: "brief",
              reportDir: reportDirectory,
              options: { type: ["html"] },
            },
          }),
        );
      });

      api.onAfterBuild(() => {
        api.logger.info(
          `Отчёт Rsdoctor: ${join(reportDirectory, "rsdoctor-report.html")}`,
        );
      });
    },
  };
}
