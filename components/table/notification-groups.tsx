import { useState } from "react";
import { Table } from "./table";
import styles from "./notification-groups.module.scss";

const categories = [
  {
    title: "Фильтрация по IP/MAC-адресам",
    items: [
      "Попытка входа с нового устройства",
      "Успешная авторизация",
      "Неуспешная авторизация",
    ],
    selected: 0,
  },
  {
    title: "Бухгалтерия и учёт",
    items: [
      "Счёт на оплату",
      "Поступление платежа",
      "Новый акт",
      "Сверка расчётов",
      "Срок сдачи отчёта",
    ],
    selected: 5,
  },
  {
    title: "Продажи",
    items: ["Новый заказ", "Оплата заказа", "Возврат товара"],
    selected: 3,
  },
  {
    title: "Кредиты",
    items: ["Выдача кредита", "Дата платежа", "Изменение ставки", "Погашение"],
    selected: 1,
  },
  {
    title: "Депозиты",
    items: ["Начисление процентов", "Окончание срока депозита"],
    selected: 0,
  },
];

function NotificationGroup({
  title,
  items,
  selected,
  defaultExpanded,
}: (typeof categories)[number] & { defaultExpanded: boolean }) {
  const [enabled, setEnabled] = useState(() =>
    items.map((_, index) => index < selected),
  );
  const count = enabled.filter(Boolean).length;
  const all = count === items.length;

  return (
    <Table.Group
      title={title}
      defaultExpanded={defaultExpanded}
      values={[
        <input
          key="push"
          className={styles.checkbox}
          aria-label={`Все уведомления — ${title}`}
          type="checkbox"
          checked={all}
          ref={(input) => {
            if (input) {
              input.indeterminate = count > 0 && !all;
            }
          }}
          onChange={() => setEnabled(items.map(() => !all))}
        />,
      ]}
      extra={`${count} из ${items.length}`}
    >
      {items.map((item, index) => (
        <Table.Row
          key={item}
          label={item}
          values={[
            <input
              key="push"
              className={styles.checkbox}
              aria-label={item}
              type="checkbox"
              checked={enabled[index]}
              onChange={() =>
                setEnabled((current) =>
                  current.map((value, i) => (i === index ? !value : value)),
                )
              }
            />,
          ]}
        />
      ))}
    </Table.Group>
  );
}

export function NotificationGroups() {
  return categories.map((category, index) => (
    <NotificationGroup
      key={category.title}
      {...category}
      defaultExpanded={index === 0}
    />
  ));
}
