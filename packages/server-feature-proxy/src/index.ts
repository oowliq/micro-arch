import { ChefError } from "@micro-chef/core";
import { normalizeDeploymentPrefix } from "@micro-chef/runtime/internal";
import {
  installBackendTargetResolver,
  installRequestProxy,
} from "@micro-chef/plugin-elysia/proxy";
import type { ServerModule } from "@micro-chef/plugin-elysia/server";
import { createFeatureProxy } from "./proxy";
import { createFeatureBackends } from "./backends";
import { readKubernetesDns } from "./kubernetes";

const featureProxyModule: ServerModule = {
  async setup(app, context) {
    let deployment: string;
    try {
      deployment = normalizeDeploymentPrefix(
        process.env.CHEF_DEPLOYMENT_PREFIX ?? "",
      );
    } catch {
      throw new ChefError("Некорректный CHEF_DEPLOYMENT_PREFIX");
    }
    if (!deployment) {
      return;
    }
    if (context.target === "kubernetes") {
      const backends = createFeatureBackends(
        deployment,
        await readKubernetesDns(),
      );
      installBackendTargetResolver(app, backends.resolve);
      app.onStop(() => backends.close());
    }
    const proxy = createFeatureProxy(
      deployment,
      context.logger,
      process.env.CHEF_APP_PREFIX ?? "",
    );
    installRequestProxy(app, proxy.handle);
    app.onStop(() => proxy.close());
  },
};

export default featureProxyModule;
