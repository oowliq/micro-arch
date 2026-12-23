import { parseDocument } from "yaml";

function filesEndpoint(repository: string): string {
  const url = URL.parse(repository);
  if (
    url?.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error(
      "Укажите HTTPS-адрес проекта GitLab без учётных данных, параметров и фрагмента",
    );
  }

  const path = url.pathname
    .slice(1)
    .replace(/\/$/, "")
    .replace(/\.git$/, "");
  const segments = path.split("/");
  if (
    segments.length < 2 ||
    segments.some((segment) => !/^[\w][\w.-]*$/.test(segment))
  ) {
    throw new Error("Укажите путь GitLab с группой и названием репозитория");
  }
  return `${url.origin}/api/v4/projects/${encodeURIComponent(path)}/repository/files`;
}

export function createReader(repository: string, branch: string) {
  const endpoint = filesEndpoint(repository);
  const token = process.env.GL_TOKEN?.trim();
  if (!token) {
    throw new Error("Для чтения app-params задайте GL_TOKEN в окружении");
  }

  return async function read(path: string, required = false): Promise<unknown> {
    const url = new URL(`${endpoint}/${encodeURIComponent(path)}/raw`);
    url.searchParams.set("ref", branch);

    let response: Response;
    try {
      response = await fetch(url, {
        headers: { "PRIVATE-TOKEN": token },
        redirect: "error",
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      throw new Error(`Не удалось загрузить ${path} из GitLab`);
    }

    if (!response.ok) {
      await response.body?.cancel();
      if (!required && response.status === 404) {
        return undefined;
      }
      throw new Error(`GitLab не отдал ${path} (HTTP ${response.status})`);
    }

    const source = await response.text().catch(() => {
      throw new Error(`Не удалось прочитать ответ GitLab для ${path}`);
    });
    try {
      const document = parseDocument(source);
      if (document.errors.length) {
        throw new Error();
      }
      return document.toJS();
    } catch {
      throw new Error(`Не удалось разобрать YAML в ${path}`);
    }
  };
}
