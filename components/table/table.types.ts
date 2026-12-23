import type { ReactNode } from "react";

export interface TableProps {
  label: string;
  /** Первый заголовок относится к названиям строк. */
  columns: readonly string[];
  variant?: "normal" | "boolean";
  stickyFirstColumn?: boolean;
  /** Желаемая ширина первой колонки числом или в процентах от ширины контейнера. */
  firstColumnWidth?: number | `${number}%`;
  /** Числовые значения ширины задаются при базовом размере шрифта 16 px и масштабируются в rem. */
  minColumnWidth?: number;
  children: ReactNode;
}

export interface TableGroupProps {
  title: string;
  /** Ячейки заголовка после названия группы. В boolean обязательны и принимают только true и false. */
  values?: readonly ReactNode[];
  /** Дополнительное содержимое перед кнопкой раскрытия, например счётчик. */
  extra?: ReactNode;
  defaultExpanded?: boolean;
  children: ReactNode;
}

export interface TableRowProps {
  label: ReactNode;
  /** В boolean передаются только true и false. */
  values: readonly ReactNode[];
}
