import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

export const bin = resolve("packages/cli/dist/bin.js");

export async function fixture(
  config: string,
  source = 'document.body.textContent="hello";export const value=42;',
  serverConfig?: string,
) {
  const root = await mkdtemp(join(tmpdir(), "chef project "));

  await mkdir(join(root, "src"));
  await writeFile(join(root, "src/index.ts"), source);
  await writeFile(join(root, "chef.config.ts"), config);

  if (serverConfig !== undefined) {
    await writeFile(join(root, "chef.server.ts"), serverConfig);
  }

  return { root, close: () => rm(root, { recursive: true, force: true }) };
}

export function start(
  root: string,
  args: string[],
  env: Record<string, string> = {},
) {
  return startBun(root, [bin, ...args], env);
}

export function startBun(
  root: string,
  args: string[],
  env: Record<string, string | undefined>,
) {
  const p = Bun.spawn([process.execPath, "--no-env-file", ...args], {
    cwd: root,
    env: { ...process.env, ...env },
    stdout: "pipe",
    stderr: "pipe",
  });
  const out = new Response(p.stdout).text();
  const err = new Response(p.stderr).text();

  return {
    p,

    async result() {
      return { code: await p.exited, out: await out, err: await err };
    },
  };
}

export async function ready(
  port: number,
  process: ReturnType<typeof start>,
  path = "/",
  host = "127.0.0.1",
) {
  const deadline = Date.now() + 15000;

  while (Date.now() < deadline) {
    if (process.p.exitCode !== null) {
      throw new Error(JSON.stringify(await process.result()));
    }

    try {
      const r = await fetch(`http://${host}:${port}${path}`, {
        signal: AbortSignal.timeout(300),
      });

      if (r.ok) {
        return;
      }
    } catch {}

    await Bun.sleep(50);
  }

  throw new Error("Server readiness timeout");
}

export async function stop(
  proc: ReturnType<typeof start>,
  signal: "SIGINT" | "SIGTERM" = "SIGTERM",
) {
  proc.p.kill(signal);
  const timeout = setTimeout(() => proc.p.kill("SIGKILL"), 8500);

  try {
    return await proc.result();
  } finally {
    clearTimeout(timeout);
  }
}
