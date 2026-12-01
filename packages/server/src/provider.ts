import {
  ArchError,
  extensionPoint,
  type ExtensionExecutor,
} from "@micro-arch/core";
import type { ServerProvider } from "./types";

export const serverProviderPoint = extensionPoint<
  readonly ServerProvider[],
  void
>("arch:server:provider");

export async function resolveServerProvider(
  extensions: ExtensionExecutor,
): Promise<ServerProvider> {
  const providers = await extensions.apply(serverProviderPoint, [], undefined);

  if (providers.length === 0) {
    throw new ArchError(
      "Серверный провайдер не зарегистрирован. Подключите серверный Arch-плагин.",
    );
  }

  if (providers.length !== 1) {
    throw new ArchError(
      `Зарегистрировано несколько серверных провайдеров: ${providers.map((provider) => provider.id).join(", ")}`,
    );
  }

  return providers[0];
}
