import {
  createContext,
  useContext,
  useState,
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type ReactNode,
} from "react";
import "./table.scss";

export interface TableProps {
  label: string;
  /** Первый заголовок относится к названиям строк. */
  columns: readonly string[];
  variant?: "normal" | "boolean";
  stickyFirstColumn?: boolean;
  /** Ширина первой колонки и минимальная ширина остальных в пикселях. */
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

interface Layout {
  boolean: boolean;
  count: number;
  depth: number;
}

const TableContext = createContext<Layout | null>(null);

function useLayout() {
  const layout = useContext(TableContext);
  if (!layout) {
    throw new Error("Строки и группы должны находиться внутри Table.");
  }
  return layout;
}

function TableViewport({
  sticky,
  children,
}: {
  sticky: boolean;
  children: ReactNode;
}) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const sliderRef = useRef<HTMLInputElement>(null);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    const slider = sliderRef.current;
    const table = viewport?.querySelector("table");
    const first = table?.tHead?.rows[0]?.cells[0];
    if (!viewport || !slider || !table || !first) {
      return;
    }

    const measure = () => {
      const overflow = viewport.scrollWidth - viewport.clientWidth;
      const available =
        viewport.clientWidth -
        first.offsetWidth -
        (table.querySelector<HTMLElement>(".st-toggle-column")?.offsetWidth ??
          0);
      slider.hidden = overflow <= 0;
      slider.max = String(overflow);
      slider.valueAsNumber = viewport.scrollLeft;
      slider.style.setProperty("--start", `${first.offsetWidth + 16}px`);
      slider.style.setProperty(
        "--thumb",
        `${(100 * available) / (available + overflow)}%`,
      );
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    observer.observe(table);
    observer.observe(first);
    return () => observer.disconnect();
  }, [sticky]);

  return (
    <>
      <div
        className="st-viewport"
        ref={viewportRef}
        onScroll={(event) => {
          if (sliderRef.current) {
            sliderRef.current.valueAsNumber = event.currentTarget.scrollLeft;
          }
        }}
      >
        {children}
      </div>
      {sticky && (
        <input
          hidden
          ref={sliderRef}
          className="st-scrollbar"
          type="range"
          aria-label="Горизонтальная прокрутка таблицы"
          defaultValue={0}
          onInput={(event) => {
            if (viewportRef.current) {
              viewportRef.current.scrollLeft =
                event.currentTarget.valueAsNumber;
            }
          }}
        />
      )}
    </>
  );
}

function TableRoot({
  label,
  columns,
  variant = "normal",
  stickyFirstColumn = false,
  firstColumnWidth,
  minColumnWidth,
  children,
}: TableProps) {
  const boolean = variant === "boolean";
  const count = columns.length - 1;
  if (count < 1) {
    throw new Error(
      "Нужны заголовки первой колонки и хотя бы одной колонки данных.",
    );
  }
  const style = {
    "--first-width":
      firstColumnWidth === undefined
        ? boolean
          ? "33.333cqi"
          : "19cqi"
        : `${firstColumnWidth}px`,
    "--data-width": `${(minColumnWidth ?? (boolean ? 128 : 200)) * count}px`,
  } as CSSProperties;

  return (
    <TableContext.Provider value={{ boolean, count, depth: 0 }}>
      <div
        className="spectrum-table"
        data-variant={variant}
        data-sticky={stickyFirstColumn}
        style={style}
      >
        <TableViewport sticky={stickyFirstColumn}>
          <table aria-label={label}>
            <colgroup>
              <col className="st-first" />
              <col span={count} />
              {boolean && <col className="st-toggle-column" />}
            </colgroup>
            <thead>
              <tr>
                {columns.map((title) => (
                  <th key={title} scope="col">
                    {title}
                  </th>
                ))}
                {boolean && <th scope="col" aria-label="Раскрытие групп" />}
              </tr>
            </thead>
            <tbody>{children}</tbody>
          </table>
        </TableViewport>
      </div>
    </TableContext.Provider>
  );
}

function Cells({ values }: { values: readonly ReactNode[] }) {
  const { count, boolean } = useLayout();
  if (values.length !== count) {
    throw new Error(
      "Количество значений строки должно совпадать с количеством колонок после первой.",
    );
  }
  return values.map((value, index) => {
    if (boolean && typeof value !== "boolean") {
      throw new TypeError(
        "В варианте boolean значения должны быть true или false.",
      );
    }
    return (
      <td key={index}>
        {boolean ? (
          <svg role="img" aria-label={value ? "Да" : "Нет"} viewBox="0 0 24 24">
            <path d={value ? "M4 12l7 6 9-12" : "M4 12h16"} />
          </svg>
        ) : (
          value
        )}
      </td>
    );
  });
}

function TableRow({ label, values }: TableRowProps) {
  const { boolean, depth } = useLayout();
  return (
    <tr className="st-data" data-depth={depth}>
      <th scope="row">{label}</th>
      <Cells values={values} />
      {boolean && <td />}
    </tr>
  );
}

function TableGroup({
  title,
  values,
  defaultExpanded = false,
  children,
}: TableGroupProps) {
  const layout = useLayout();
  const { boolean, depth, count } = layout;
  const [expanded, setExpanded] = useState(defaultExpanded);
  if (depth > 1) {
    throw new Error("В группе разрешён только один уровень подгрупп.");
  }
  if (boolean && !values) {
    throw new Error("В группе boolean укажите сводные значения values.");
  }
  const toggle = (
    <button
      type="button"
      aria-expanded={expanded}
      aria-label={title}
      onClick={() => setExpanded(!expanded)}
    >
      {!boolean && title}
      <svg aria-hidden="true" viewBox="0 0 24 24">
        <path d="M4 8l8 9 8-9" />
      </svg>
    </button>
  );

  return (
    <>
      <tr className="st-group" data-depth={depth}>
        {boolean ? (
          <>
            <th scope="row">{title}</th>
            <Cells values={values ?? []} />
            <td className="st-toggle">{toggle}</td>
          </>
        ) : (
          <th colSpan={count + 1}>{toggle}</th>
        )}
      </tr>
      {expanded && (
        <TableContext.Provider value={{ ...layout, depth: depth + 1 }}>
          {children}
        </TableContext.Provider>
      )}
    </>
  );
}

export const Table = Object.assign(TableRoot, {
  Group: TableGroup,
  Row: TableRow,
});
