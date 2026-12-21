import { useLayoutEffect, useRef, type ReactNode } from "react";
import { useTableLayout } from "./table-context";
import styles from "./table-viewport.module.scss";

export function TableViewport({
  sticky,
  children,
}: {
  sticky: boolean;
  children: ReactNode;
}) {
  const { boolean } = useTableLayout();
  const viewportRef = useRef<HTMLDivElement>(null);
  const sliderRef = useRef<HTMLInputElement>(null);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    const slider = sliderRef.current;
    const table = viewport?.querySelector("table");
    const cells = table?.tHead?.rows[0]?.cells;
    const first = cells?.[0];
    const toggle = boolean && cells ? cells[cells.length - 1] : undefined;
    if (!viewport || !slider || !table || !first) {
      return;
    }

    const measure = () => {
      const overflow = viewport.scrollWidth - viewport.clientWidth;
      const toggleWidth = toggle?.offsetWidth ?? 0;
      const available = Math.max(
        0,
        viewport.clientWidth - first.offsetWidth - toggleWidth,
      );
      slider.hidden = overflow <= 0 || available === 0;
      if (slider.hidden) {
        return;
      }

      slider.max = String(overflow);
      slider.valueAsNumber = viewport.scrollLeft;
      slider.style.setProperty(
        "--first-share",
        `${(100 * first.offsetWidth) / viewport.clientWidth}%`,
      );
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
  }, [sticky, boolean]);

  return (
    <div className={styles.wrapper} data-sticky={sticky}>
      <div
        className={styles.viewport}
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
          className={styles.scrollbar}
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
    </div>
  );
}
