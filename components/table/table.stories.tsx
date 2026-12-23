import type { Meta, StoryObj } from "@storybook/react";
import {
  playPlayground,
  playBooleanTable,
  playBooleanSummary,
  playCentered,
  playFlat,
  playNotifications,
} from "./table.play";
import { Table } from "./table";
import { NotificationGroups } from "./notification-groups";
import styles from "./notification-groups.module.scss";

const meta = {
  title: "Components/Table",
  component: Table,
  parameters: { layout: "padded" },
  argTypes: {
    children: { control: false },
    columns: { control: false },
    variant: { control: false },
    stickyFirstColumn: { control: "boolean" },
    firstColumnWidth: {
      control: { type: "range", min: 140, max: 600, step: 4 },
    },
    minColumnWidth: { control: { type: "range", min: 80, max: 400, step: 4 } },
  },
} satisfies Meta<typeof Table>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Playground: Story = {
  play: playPlayground,
  name: "Обычная таблица",
  args: {
    label: "Назначения платежей",
    columns: ["Код", "Назначение платежа"],
    variant: "normal",
    stickyFirstColumn: false,
    firstColumnWidth: 240,
    minColumnWidth: 400,
    children: (
      <>
        <Table.Group title="Товары, услуги, доходы и поступления">
          <Table.Row label="GDS" values={["Оплата товаров"]} />
          <Table.Row label="SRV" values={["Оплата услуг"]} />
          <Table.Row label="INC" values={["Прочие поступления"]} />
        </Table.Group>
        <Table.Group title="Активы" defaultExpanded>
          <Table.Group
            title="Прямые зарубежные инвестиции — приобретение и погашение резидентами акций и ценных бумаг (с долей свыше 10%)"
            defaultExpanded
          >
            <Table.Row
              label="CEA"
              values={[
                "Взносы резидентов за рубежом в уставный капитал компании, средства на слияние или поглощение компаний и увеличение капитала существующих компаний",
              ]}
            />
            <Table.Row
              label="DSF"
              values={["Зарубежные внутригрупповые долговые инструменты"]}
            />
            <Table.Row label="REL" values={["Обратные акции"]} />
            <Table.Row label="RDL" values={["Обратные долговые инструменты"]} />
          </Table.Group>
          <Table.Group
            title="Портфельные инвестиции — приобретение и погашение резидентами акций и ценных бумаг (с долей ниже 10%)"
            defaultExpanded
          >
            <Table.Row
              label="FSA"
              values={["Акции, кроме акций иностранных инвестиционных фондов"]}
            />
            <Table.Row
              label="FIA"
              values={["Акции иностранных инвестиционных фондов"]}
            />
            <Table.Row
              label="DSA"
              values={[
                "Приобретение и продажа долговых ценных бумаг зарубежных компаний",
              ]}
            />
            <Table.Row
              label="DLA"
              values={[
                "Приобретение и продажа долговых ценных бумаг зарубежных компаний сроком более года",
              ]}
            />
            <Table.Row
              label="FDA"
              values={["Зарубежные производные финансовые инструменты"]}
            />
          </Table.Group>
          <Table.Group title="Погашение кредитов и переводы резидентами ссуд и депозитов за рубеж">
            <Table.Row
              label="DLF"
              values={["Зарубежные внутригрупповые долговые инструменты"]}
            />
            <Table.Row
              label="AFA"
              values={["Поступления или платежи с личного счёта резидента"]}
            />
            <Table.Row
              label="SLA"
              values={[
                "Выборка кредита либо погашение краткосрочной ссуды нерезидентом",
              ]}
            />
            <Table.Row
              label="LEA"
              values={["Лизинг по соглашению между нерезидентом и резидентом"]}
            />
          </Table.Group>
        </Table.Group>
        <Table.Group title="Обязательства">
          <Table.Row label="LIA" values={["Долгосрочные обязательства"]} />
          <Table.Row label="LIB" values={["Краткосрочные обязательства"]} />
        </Table.Group>
        <Table.Group title="Прочее">
          <Table.Row label="OTH" values={["Прочие операции"]} />
        </Table.Group>
      </>
    ),
  },
};

const permissions = [
  true,
  false,
  false,
  true,
  false,
  false,
  true,
  false,
  true,
] as const;
const requests = [
  "Заявка на предоставление лицензии",
  "Заявка на выезд к клиенту",
  "Заявка на вызов специалиста в пределах города",
  "Заявка на вызов специалиста за пределами города",
  "Заявка на вызов специалиста для настройки ПО",
  "Заявка на перевыпуск сертификата",
  "Заявка на восстановление доступа пользователя к личному кабинету удостоверяющего центра",
  "Заявка на восстановление пароля для входа в систему",
  "Заявка на внеплановую замену электронной подписи",
];

export const BooleanTable = {
  play: playBooleanTable,
  name: "Матрица прав",
  args: {
    label: "Матрица прав",
    columns: [
      "Наименование",
      "Просмотр",
      "Изменение",
      "Подготовить",
      "Выполнить",
      "Закрыть",
      "Отказать",
      "Подписать",
      "Удалить",
      "Экспортировать",
    ],
    variant: "boolean",
    stickyFirstColumn: true,
    firstColumnWidth: 380,
    minColumnWidth: 144,
    children: (
      <>
        <Table.Group title="Договоры" values={permissions} defaultExpanded>
          <Table.Group title="Заявки" values={permissions} defaultExpanded>
            {requests.map((label) => (
              <Table.Row key={label} label={label} values={permissions} />
            ))}
          </Table.Group>
          <Table.Group
            title="Схемы обслуживания"
            values={[
              true,
              false,
              false,
              true,
              false,
              false,
              false,
              false,
              true,
            ]}
          >
            <Table.Row
              label="Изменение схемы обслуживания"
              values={[
                true,
                true,
                false,
                true,
                false,
                false,
                false,
                false,
                true,
              ]}
            />
            <Table.Row
              label="Подключение дополнительной услуги"
              values={[
                true,
                false,
                true,
                true,
                false,
                false,
                true,
                false,
                true,
              ]}
            />
          </Table.Group>
        </Table.Group>
        <Table.Group
          title="Выписки"
          values={[true, false, false, false, false, false, false, false, true]}
          defaultExpanded
        >
          <Table.Row
            label="Просмотр раздела «Выписки»"
            values={[
              true,
              false,
              false,
              false,
              false,
              false,
              false,
              false,
              true,
            ]}
          />
          <Table.Row
            label="Формирование выписки за период"
            values={[true, false, true, true, false, false, false, false, true]}
          />
        </Table.Group>
        <Table.Group
          title="Уведомления"
          values={[true, false, false, true, false, false, false, false, false]}
        >
          <Table.Row
            label="Доступ к уведомлениям"
            values={[
              true,
              false,
              false,
              true,
              false,
              false,
              false,
              false,
              false,
            ]}
          />
        </Table.Group>
      </>
    ),
  },
} satisfies Story;

export const BooleanSummary: Story = {
  name: "Матрица прав со счётчиком",
  play: playBooleanSummary,
  args: {
    label: "Права на документы",
    columns: ["Раздел", "Просмотр", "Подпись", "Отправка"],
    variant: "boolean",
    stickyFirstColumn: true,
    children: (
      <Table.Group
        title="Заявки"
        values={[true, false, true]}
        extra="2 из 3"
        defaultExpanded
      >
        <Table.Row label="Платежи" values={[true, false, true]} />
      </Table.Group>
    ),
  },
  decorators: [
    (Story) => (
      <div style={{ maxWidth: "20rem" }}>
        <Story />
      </div>
    ),
  ],
};

export const Notifications: Story = {
  name: "Настройка уведомлений",
  play: playNotifications,
  argTypes: { firstColumnWidth: { control: false } },
  args: {
    label: "Категории уведомлений",
    columns: ["Наименование", "Пуш"],
    firstColumnWidth: "77%",
    minColumnWidth: 136,
    children: <NotificationGroups />,
  },
  decorators: [
    (Story) => (
      <div className={styles.example}>
        <Story />
      </div>
    ),
  ],
};

export const Centered: Story = {
  play: playCentered,
  name: "Матрица прав в узком flex-контейнере",
  parameters: { layout: "centered" },
  args: BooleanTable.args,
  decorators: [
    (Story) => (
      <div style={{ maxWidth: "min(45rem, 85vw)" }}>
        <Story />
      </div>
    ),
  ],
};

export const Dark: Story = {
  ...Centered,
  name: "Матрица прав в тёмной теме",
  decorators: [
    (Story) => (
      <div style={{ colorScheme: "dark", maxWidth: "min(45rem, 85vw)" }}>
        <Story />
      </div>
    ),
  ],
};

export const Unpinned: Story = {
  ...Centered,
  name: "Прокрутка без закрепления первой колонки",
  args: { ...BooleanTable.args, stickyFirstColumn: false },
};

export const Flat: Story = {
  play: playFlat,
  name: "Без групп",
  args: {
    label: "Документы",
    variant: "normal",
    columns: ["Код", "Название", "Статус"],
    stickyFirstColumn: false,
    children: (
      <>
        <Table.Row label="001" values={["Договор", "Подписан"]} />
        <Table.Row label="002" values={["Заявка", "В работе"]} />
        <Table.Row label="003" values={["Выписка", "Готова"]} />
      </>
    ),
  },
};
