import type { Logger } from "./logger";

export function startStep(logger: Logger | undefined, stage: string) {
  if (!logger?.debugEnabled || !logger.debug) {
    return;
  }

  logger.debug(`Начало · ${stage}`, {
    "event.action": stage,
    "event.type": "start",
  });
  const start = performance.now();

  return (outcome: "success" | "failure", detail?: string) => {
    const elapsed = performance.now() - start;
    const status = outcome === "success" ? "Завершено" : "Ошибка";
    const summary = `${status} · ${stage} · ${elapsed.toFixed(1)} мс`;
    logger.debug?.(detail ? `${summary} · ${detail}` : summary, {
      "event.action": stage,
      "event.type": "end",
      "event.outcome": outcome,
      "event.duration": Math.round(elapsed * 1_000_000),
    });
  };
}

export async function traceStep<T>(
  logger: Logger | undefined,
  stage: string,
  run: () => T | Promise<T>,
): Promise<T> {
  const finish = startStep(logger, stage);
  try {
    const result = await run();
    finish?.("success");
    return result;
  } catch (error) {
    finish?.("failure");
    throw error;
  }
}

export function traceSkip(
  logger: Logger | undefined,
  stage: string,
  reason: string,
): void {
  if (logger?.debugEnabled) {
    logger.debug?.(`Пропуск · ${stage} · ${reason}`, {
      "event.action": stage,
      "event.reason": reason,
    });
  }
}
