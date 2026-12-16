import type { ServerModule } from "@micro-chef/plugin-elysia/server";

const entryPoint = {
  excludeAssets(command) {
    const enabled = process.env.CHEF_ENABLE_ENTRY_POINT?.toLowerCase();
    if (command !== "start" || enabled === "true" || enabled === "1") {
      return [];
    }

    return ["index.html", "@mf-types.d.ts", "@mf-types.zip"];
  },
} satisfies ServerModule;

export default entryPoint;
