import type { ReactNode } from "react";

export interface TableProps {
  label: string;
  /** Первый заголовок относится к названиям строк. */
  columns: readonly string[];
  variant?: "normal" | "boolean";
  stickyFirstColumn?: boolean;
  /** Ширина первой колонки и минимальная ширина остальных при базовом размере шрифта 16 px. Значения масштабируются в rem. */
  firstColumnWidth?: number;
  minColumnWidth?: number;
  children: ReactNode;
}

export interface TableGroupProps {
  title: string;
  /** Сводные значения в порядке колонок после первой. Обязательны в boolean. */
  values?: readonly boolean[];
  defaultExpanded?: boolean;
  children: ReactNode;
}

export interface TableRowProps {
  label: ReactNode;
  /** В boolean передаются только true и false. */
  values: readonly ReactNode[];
}
