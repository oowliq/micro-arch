import { createContext, useContext } from "react";

interface Layout {
  boolean: boolean;
  count: number;
  depth: number;
}

export const TableContext = createContext<Layout | null>(null);

export function useTableLayout() {
  const layout = useContext(TableContext);
  if (!layout) {
    throw new Error("Строки и группы должны находиться внутри Table.");
  }
  return layout;
}
