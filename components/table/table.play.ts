import type { StoryObj } from "@storybook/react";
import { expect, fireEvent, waitFor, within } from "storybook/test";
import type { Table } from "./table";

type TablePlay = NonNullable<StoryObj<typeof Table>["play"]>;

export const playPlayground: TablePlay = async ({
  canvas,
  userEvent,
  step,
}) => {
  const parent = canvas.getByRole("button", { name: "Активы" });
  const subgroup = canvas.getByRole("button", { name: /^Прямые зарубежные/ });

  await step("Разделитель остаётся внутри белой части строки", async () => {
    const code = canvas.getByRole("rowheader", { name: "DSF" });
    const name = canvas.getByRole("cell", {
      name: "Зарубежные внутригрупповые долговые инструменты",
    });
    const rem = parseFloat(
      getComputedStyle(code.ownerDocument.documentElement).fontSize,
    );
    await expect(code.getBoundingClientRect().height).toBeGreaterThanOrEqual(
      5 * rem - 0.5,
    );
    await expect(
      parseFloat(getComputedStyle(code).borderLeftWidth),
    ).toBeCloseTo(rem, 0);
    await expect(
      parseFloat(getComputedStyle(name).borderRightWidth),
    ).toBeCloseTo(rem, 0);
    for (const cell of [code, name]) {
      const style = getComputedStyle(cell);
      await expect(style.borderBottomWidth).toBe("0px");
      await expect(style.boxShadow).toContain("inset");
    }
  });

  await step("Подгруппа сворачивается независимо от соседней", async () => {
    await expect(subgroup).toHaveAttribute("aria-expanded", "true");
    await expect(canvas.getByText("CEA")).toBeVisible();
    await userEvent.click(subgroup);
    await expect(subgroup).toHaveAttribute("aria-expanded", "false");
    await expect(canvas.queryByText("CEA")).not.toBeInTheDocument();
    await expect(canvas.getByText("FSA")).toBeVisible();
    await userEvent.click(subgroup);
    await expect(canvas.getByText("CEA")).toBeVisible();
  });

  await step("Родитель скрывает подгруппы и все их строки", async () => {
    await userEvent.click(parent);
    await expect(parent).toHaveAttribute("aria-expanded", "false");
    await expect(subgroup).not.toBeInTheDocument();
    await expect(canvas.queryByText("FSA")).not.toBeInTheDocument();
    await userEvent.click(parent);
    await expect(canvas.getByText("FSA")).toBeVisible();
  });

  await step("Закрытая группа раскрывается с клавиатуры", async () => {
    const group = canvas.getByRole("button", { name: "Обязательства" });
    await expect(group).toHaveAttribute("aria-expanded", "false");
    group.focus();
    await userEvent.keyboard("{Enter}");
    await expect(canvas.getByText("Долгосрочные обязательства")).toBeVisible();
    await userEvent.keyboard(" ");
    await expect(canvas.queryByText("LIA")).not.toBeInTheDocument();
  });
};

export const playBooleanTable: TablePlay = async ({
  canvas,
  userEvent,
  step,
}) => {
  const requests = canvas.getByRole("button", { name: "Заявки" });
  const contracts = canvas.getByRole("button", { name: "Договоры" });

  await step("Группы и строки показывают права в порядке колонок", async () => {
    for (const name of [/^Договоры/, /^Заявки/, /^Заявка на выезд к клиенту/]) {
      const row = within(canvas.getByRole("row", { name }));
      const marks = row
        .getAllByRole("img")
        .map((icon) => icon.getAttribute("aria-label"));
      await expect(marks).toEqual([
        "Да",
        "Нет",
        "Нет",
        "Да",
        "Нет",
        "Нет",
        "Да",
        "Нет",
        "Да",
      ]);
    }
  });

  await step("Сводные права остаются в свёрнутой группе", async () => {
    await userEvent.click(requests);
    await expect(
      canvas.queryByText("Заявка на выезд к клиенту"),
    ).not.toBeInTheDocument();
    await expect(
      within(canvas.getByRole("row", { name: /^Заявки/ })).getAllByRole("img"),
    ).toHaveLength(9);
    await userEvent.click(requests);
    await userEvent.click(contracts);
    await expect(requests).not.toBeInTheDocument();
    await expect(
      canvas.getByText("Формирование выписки за период"),
    ).toBeVisible();
    await userEvent.click(contracts);
    await expect(canvas.getByText("Заявка на выезд к клиенту")).toBeVisible();
  });
};

export const playCentered: TablePlay = async ({ canvas, step, args }) => {
  const table = canvas.getByRole("table");
  const viewport = table.parentElement;
  if (!viewport) {
    throw new Error("У таблицы нет контейнера прокрутки.");
  }
  const first = canvas.getByRole("columnheader", { name: "Наименование" });
  const second = canvas.getByRole("columnheader", { name: "Просмотр" });
  const row = canvas.getByRole("rowheader", {
    name: "Заявка на выезд к клиенту",
  });
  const toggle = canvas.getByRole("button", { name: "Договоры" });
  const maxScroll = viewport.scrollWidth - viewport.clientWidth;

  await step(
    "Таблица не схлопывается и прокручивается внутри контейнера",
    async () => {
      await expect(viewport.clientWidth).toBeGreaterThan(0);
      await expect(maxScroll).toBeGreaterThan(0);
      await expect(viewport.scrollHeight).toBe(viewport.clientHeight);
    },
  );

  const left = (element: HTMLElement) => element.getBoundingClientRect().left;
  viewport.scrollLeft = 0;
  if (!args.stickyFirstColumn) {
    await step(
      "Без фиксации первая колонка прокручивается вместе с данными",
      async () => {
        await expect(canvas.queryByRole("slider")).not.toBeInTheDocument();
        const initial = left(first);
        try {
          viewport.scrollLeft = maxScroll;
          await expect(left(first)).toBeCloseTo(initial - maxScroll, 0);
        } finally {
          viewport.scrollLeft = 0;
        }
      },
    );
    return;
  }

  const slider = canvas.getByRole("slider", {
    name: "Горизонтальная прокрутка таблицы",
  });
  const pinned = [first, row, toggle].map((element) => ({
    element,
    start: left(element),
  }));
  const secondStart = left(second);

  try {
    await step("Полоса начинается справа от закреплённой колонки", async () => {
      await expect(left(slider)).toBeGreaterThanOrEqual(
        first.getBoundingClientRect().right,
      );
      await expect(slider).toHaveAttribute("max", String(maxScroll));
    });

    await step("Ползунок двигает только незакреплённые колонки", async () => {
      await fireEvent.input(slider, { target: { value: String(maxScroll) } });
      await expect(viewport.scrollLeft).toBeCloseTo(maxScroll, 0);
      await expect(left(second)).toBeCloseTo(secondStart - maxScroll, 0);
      // scrollWidth округляется до целого, а координаты sticky-ячеек дробные.
      for (const { element, start } of pinned) {
        await expect(Math.abs(left(element) - start)).toBeLessThan(1);
      }
    });

    await step("Права не просвечивают под названиями и стрелками", async () => {
      viewport.scrollLeft = Math.floor(maxScroll / 2);
      const group = canvas.getByRole("rowheader", { name: "Договоры" });
      for (const header of [first, group, row]) {
        const cells = header.closest("tr")?.cells;
        if (!cells) {
          throw new Error("Не найдена строка закреплённой ячейки.");
        }
        // Даже иконка с собственным z-index должна оставаться внутри слоя ячейки.
        const moving = getComputedStyle(cells[1]);
        await expect(moving.zIndex).not.toBe("auto");
        for (const fixed of [header, cells[cells.length - 1]]) {
          const style = getComputedStyle(fixed);
          await expect(style.position).toBe("sticky");
          await expect(Number(style.zIndex)).toBeGreaterThan(
            Number(moving.zIndex),
          );
          await expect(style.backgroundColor).not.toMatch(
            /^rgba\(|transparent/,
          );
        }
      }
    });

    await step("Прокрутка таблицы обновляет ползунок", async () => {
      viewport.scrollLeft = Math.floor(maxScroll / 3);
      await waitFor(() =>
        expect(slider).toHaveValue(String(viewport.scrollLeft)),
      );
    });
  } finally {
    viewport.scrollLeft = 0;
  }
};

export const playFlat: TablePlay = async ({ canvas, step, args }) => {
  const table = within(canvas.getByRole("table", { name: args.label }));
  await step("Заголовки и значения идут в заданном порядке", async () => {
    await expect(
      table.getAllByRole("columnheader").map((cell) => cell.textContent),
    ).toEqual(["Код", "Название", "Статус"]);
    const rows = table.getAllByRole("row").slice(1);
    await expect(
      rows.map((row) => Array.from(row.children, (cell) => cell.textContent)),
    ).toEqual([
      ["001", "Договор", "Подписан"],
      ["002", "Заявка", "В работе"],
      ["003", "Выписка", "Готова"],
    ]);
  });
  await step("У обычных строк нет стрелок и индикаторов прав", async () => {
    await expect(table.queryByRole("button")).not.toBeInTheDocument();
    await expect(table.queryByRole("img")).not.toBeInTheDocument();
  });
};

export const playNotifications: TablePlay = async ({
  canvas,
  userEvent,
  step,
}) => {
  const title = "Фильтрация по IP/MAC-адресам";
  const group = within(canvas.getByRole("row", { name: /^Фильтрация/ }));
  const toggle = group.getByRole("button", { name: title });
  const all = group.getByRole("checkbox");
  const item = () =>
    canvas.getByRole("checkbox", { name: "Успешная авторизация" });

  await step(
    "Чекбоксы группы и строк выровнены под заголовком «Пуш»",
    async () => {
      const column = canvas
        .getByRole("columnheader", { name: "Пуш" })
        .getBoundingClientRect();
      const checkbox = all.getBoundingClientRect();
      const counter = group.getByText("0 из 3").getBoundingClientRect();
      await expect(checkbox.left).toBeCloseTo(
        item().getBoundingClientRect().left,
        0,
      );
      await expect(checkbox.left).toBeGreaterThanOrEqual(column.left);
      await expect(checkbox.right).toBeLessThanOrEqual(column.right);
      await expect(checkbox.right).toBeLessThan(counter.left);
      await expect(counter.right).toBeLessThan(
        toggle.getBoundingClientRect().left,
      );
      await expect(all).not.toBeChecked();
    },
  );

  await step(
    "Выбор одной строки меняет счётчик и состояние группы",
    async () => {
      await userEvent.click(item());
      await expect(all).toBePartiallyChecked();
      await expect(group.getByText("1 из 3")).toBeVisible();
      await expect(canvas.getByText("1 из 4")).toBeVisible();
    },
  );

  await step(
    "Чекбокс группы выбирает все строки и не сворачивает их",
    async () => {
      await userEvent.click(all);
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      await expect(group.getByText("3 из 3")).toBeVisible();
      await expect(all).toBeChecked();
      for (const name of [
        "Попытка входа с нового устройства",
        "Успешная авторизация",
        "Неуспешная авторизация",
      ]) {
        await expect(canvas.getByRole("checkbox", { name })).toBeChecked();
      }
    },
  );

  await step("В свёрнутой группе можно снять выбор с клавиатуры", async () => {
    await userEvent.click(toggle);
    await expect(group.getByText("3 из 3")).toBeVisible();
    all.focus();
    await userEvent.keyboard(" ");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(group.getByText("0 из 3")).toBeVisible();
    await userEvent.click(toggle);
    await expect(item()).not.toBeChecked();
  });
};
