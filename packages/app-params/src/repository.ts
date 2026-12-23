import { ChefError } from "@micro-chef/core";
import { parseDocument } from "yaml";

function repositoryEndpoint(repository: string): string {
  const url = URL.parse(repository);
  if (
    url?.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new ChefError(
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
    throw new ChefError(
      "Укажите путь GitLab с группой и названием репозитория",
    );
  }
  return `${url.origin}/api/v4/projects/${encodeURIComponent(path)}/repository`;
}

export async function createReader(repository: string, branch: string) {
  const endpoint = repositoryEndpoint(repository);
  const token = process.env.GL_TOKEN?.trim() ?? "";
  if (!token) {
    throw new ChefError("Для чтения app-params задайте GL_TOKEN в окружении");
  }

  let ref = branch;

  function diagnostic(message: string, hint = "") {
    const fallback =
      ref === branch ? "" : ` (запрос ветки ${branch} вернул HTTP 404)`;
    return new ChefError(`${message} · ветка ${ref}${fallback}${hint}`);
  }

  async function request(url: URL, path: string, required: boolean) {
    let response: Response;
    try {
      response = await fetch(url, {
        headers: { "PRIVATE-TOKEN": token },
        redirect: "error",
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      throw diagnostic(`Не удалось загрузить ${path} из GitLab`);
    }

    if (!response.ok) {
      await response.body?.cancel();
      if (!required && response.status === 404) {
        return undefined;
      }
      const hint =
        response.status === 404
          ? " · проверьте обязательный файл в этой ветке и доступ к репозиторию"
          : "";
      throw diagnostic(
        `GitLab не отдал ${path} (HTTP ${response.status})`,
        hint,
      );
    }

    return response;
  }

  if (branch !== "develop") {
    const url = new URL(`${endpoint}/branches/${encodeURIComponent(branch)}`);
    const response = await request(url, "сведения о ветке", false);
    if (response) {
      await response.body?.cancel();
    } else {
      ref = "develop";
    }
  }

  return async function read(path: string, required = false): Promise<unknown> {
    const url = new URL(`${endpoint}/files/${encodeURIComponent(path)}/raw`);
    url.searchParams.set("ref", ref);
    const response = await request(url, path, required);
    if (!response) {
      return undefined;
    }

    const source = await response.text().catch(() => {
      throw diagnostic(`Не удалось прочитать ответ GitLab для ${path}`);
    });
    try {
      const document = parseDocument(source);
      if (document.errors.length) {
        throw new Error();
      }
      return document.toJS();
    } catch {
      throw diagnostic(`Не удалось разобрать YAML в ${path}`);
    }
  };
}
