import type { ReactNode } from 'react'

export interface TableProps {
  /** Доступное название таблицы */
  label: string
  /** Первый заголовок относится к названиям строк */
  columns: readonly string[]
  /** В обычном режиме ячейки принимают ReactNode, в boolean — только true и false */
  variant?: 'normal' | 'boolean'
  /** Закрепить первую колонку при горизонтальной прокрутке */
  stickyFirstColumn?: boolean
  /** Ширина первой колонки числом при базовом размере шрифта 16 px или в процентах от ширины контейнера */
  firstColumnWidth?: number | `${number}%`
  /** Минимальная ширина каждой колонки данных после первой. Число переводится в rem */
  minColumnWidth?: number
  /** Строки и группы таблицы */
  children: ReactNode
}

export interface TableGroupProps {
  /** Заголовок группы и доступное название кнопки раскрытия */
  title: string
  /** Ячейки заголовка в порядке колонок после первой. В boolean сводные значения обязательны */
  values?: readonly ReactNode[]
  /** Содержимое перед кнопкой раскрытия, например счётчик выбранных строк */
  extra?: ReactNode
  /** Раскрыть группу при первом отображении */
  defaultExpanded?: boolean
  /** Строки или подгруппы */
  children: ReactNode
}

export interface TableRowProps {
  /** Содержимое первой колонки */
  label: ReactNode
  /** Ячейки после первой колонки. В boolean передаются только true и false */
  values: readonly ReactNode[]
}
