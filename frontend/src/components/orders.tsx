"use client";
import { useMemo, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import {
  CalendarDays,
  Check,
  ChevronRight,
  Clock3,
  Download,
  Info,
  MapPin,
  PackageCheck,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";
import { useApi, useOrders, useSession, useShop } from "@/lib/hooks";
import type { Order } from "@/lib/types";
import {
  csvCell,
  dateInZone,
  download,
  formatDate,
  initials,
  money,
  statuses,
  time,
  today,
} from "@/lib/utils";
import {
  Badge,
  Button,
  DataTable,
  Empty,
  ErrorState,
  Loading,
  Modal,
  PageHeading,
  SearchInput,
  StatusBadge,
} from "./ui";

function OrderDetail({
  order,
  onClose,
}: {
  order: Order;
  onClose: () => void;
}) {
  const api = useApi(),
    shop = useShop(),
    { mode } = useSession(),
    cache = useQueryClient();
  const [code, setCode] = useState(""),
    [error, setError] = useState("");
  const mutation = useMutation({
    mutationFn: (target: "accepted" | "ready" | "completed") =>
      api.updateOrder(shop!.id, order.id, target, code.trim()),
    onSuccess: (_, target) => {
      cache.invalidateQueries();
      setError("");
      setCode("");
      toast.success(
        target === "accepted"
          ? "Заказ принят. Можно начинать готовить!"
          : target === "ready"
            ? "Заказ готов к выдаче"
            : "Заказ выдан. Спасибо за вашу работу!",
      );
      if (target === "completed") onClose();
    },
    onError: (err) => setError(err.message),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const target = (
      { paid: "accepted", accepted: "ready", ready: "completed" } as const
    )[order.status as "paid" | "accepted" | "ready"];
    if (target) mutation.mutate(target);
  };
  return (
    <Modal
      title={`Заказ #${order.order_number}`}
      description={`Создан ${formatDate(dateInZone(order.created_at, shop?.timezone))} в ${time(order.created_at, shop?.timezone)}`}
      onClose={onClose}
      wide
    >
      <form onSubmit={submit}>
        <div className="modal-body">
          <div className="order-detail-status">
            <StatusBadge status={order.status} />
            <Badge tone={order.paid_at ? "green" : "gray"}>
              {order.paid_at ? "Оплачен" : "Не оплачен"}
            </Badge>
          </div>
          <div className="order-customer-block">
            <span className="avatar">
              {initials(order.customer_name || "Покупатель")}
            </span>
            <div>
              <strong>{order.customer_name || "Покупатель"}</strong>
              <p>
                {order.source === "max"
                  ? "Заказ из MAX"
                  : "Заказ через ИИ-агента · MCP"}
              </p>
            </div>
          </div>
          <div className="order-pickup">
            <div>
              <CalendarDays size={17} />
              <span>
                Самовывоз <strong>{formatDate(order.pickup_date)}</strong>
              </span>
            </div>
            <div>
              <MapPin size={17} />
              <span>{shop?.pickup_address}</span>
            </div>
          </div>
          <h3 className="order-items-heading">
            Состав заказа
            <span>{order.items.reduce((s, i) => s + i.quantity, 0)} шт.</span>
          </h3>
          <div className="order-items">
            {order.items.map((item, i) => (
              <div key={`${item.product_id}-${i}`}>
                <span className="item-quantity">{item.quantity}×</span>
                <div>
                  <strong>{item.product_name}</strong>
                  <span>{money(item.unit_price)} за шт.</span>
                </div>
                <b>{money(item.subtotal)}</b>
              </div>
            ))}
          </div>
          <div className="order-total">
            <span>Итого</span>
            <strong>{money(order.total_amount)}</strong>
          </div>
          {order.paid_at && (
            <div className="payment-note">
              <Check size={15} />
              Оплата подтверждена{" "}
              {formatDate(dateInZone(order.paid_at, shop?.timezone))} в{" "}
              {time(order.paid_at, shop?.timezone)}
            </div>
          )}
          {order.status === "ready" && (
            <div className="pickup-code">
              <label>
                Код выдачи покупателя
                <input
                  autoComplete="off"
                  required
                  name="code"
                  maxLength={128}
                  placeholder="Введите код из бота"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              </label>
              <p>
                {mode === "demo"
                  ? "Демонстрационный код: 123456"
                  : "Попросите покупателя показать код из сообщения после оплаты."}
              </p>
            </div>
          )}
          {order.status === "awaiting_payment" && (
            <div className="info-box">
              <Clock3 size={18} />
              <p>
                Ждём подтверждения оплаты. Принять и выдать заказ можно после
                успешного платежа.
              </p>
            </div>
          )}
          {error && (
            <div className="form-error" role="alert">
              {error}
            </div>
          )}
        </div>
        <div className="modal-footer">
          <Button variant="secondary" type="button" onClick={onClose}>
            Закрыть
          </Button>
          {["paid", "accepted", "ready"].includes(order.status) && (
            <Button type="submit" busy={mutation.isPending}>
              <PackageCheck size={17} />
              {order.status === "paid"
                ? "Принять заказ"
                : order.status === "accepted"
                  ? "Заказ готов"
                  : "Выдать заказ"}
            </Button>
          )}
        </div>
      </form>
    </Modal>
  );
}
const tabs = [
  { id: "all", label: "Все заказы" },
  { id: "paid", label: "Новые" },
  { id: "accepted", label: "Готовятся" },
  { id: "ready", label: "К выдаче" },
  { id: "completed", label: "Выданные" },
  { id: "awaiting_payment", label: "Ждут оплаты" },
];
export default function Orders() {
  const query = useOrders(),
    shop = useShop(),
    params = useSearchParams(),
    router = useRouter();
  const [tab, setTab] = useState("all"),
    [search, setSearch] = useState(""),
    [date, setDate] = useState(""),
    [source, setSource] = useState("all");
  const base = useMemo(
    () =>
      (query.data || []).filter(
        (o) =>
          (!date || o.pickup_date === date) &&
          (source === "all" || o.source === source) &&
          `${o.order_number} ${o.customer_name || ""}`
            .toLowerCase()
            .includes(search.toLowerCase()),
      ),
    [query.data, date, source, search],
  );
  const filtered = base.filter((o) => tab === "all" || o.status === tab);
  const selected = query.data?.find((o) => o.id === params.get("order"));
  const open = (order: Order) =>
    router.replace(`/orders?order=${order.id}`, { scroll: false });
  const columns: ColumnDef<Order, unknown>[] = [
    {
      accessorKey: "order_number",
      header: "Заказ",
      cell: ({ row: { original: o } }) => (
        <button className="order-cell" onClick={() => open(o)}>
          <strong>#{o.order_number}</strong>
          <span>
            {formatDate(dateInZone(o.created_at, shop?.timezone), {
              day: "numeric",
              month: "short",
            })}
            , {time(o.created_at, shop?.timezone)}
          </span>
        </button>
      ),
    },
    {
      accessorKey: "customer_name",
      header: "Покупатель",
      cell: ({ row: { original: o } }) => (
        <div className="customer-cell">
          <span className="avatar small">
            {initials(o.customer_name || "Покупатель")}
          </span>
          <span>{o.customer_name || "Покупатель"}</span>
        </div>
      ),
    },
    {
      id: "items",
      header: "Состав",
      cell: ({ row: { original: o } }) => (
        <button className="order-composition" onClick={() => open(o)}>
          <span>
            {o.items[0]?.product_name}
            {o.items[0] && o.items[0].quantity > 1
              ? ` × ${o.items[0].quantity}`
              : ""}
          </span>
          {o.items.length > 1 && <small>Ещё {o.items.length - 1} поз.</small>}
        </button>
      ),
    },
    {
      accessorKey: "total_amount",
      header: "Сумма",
      sortingFn: (a, b) =>
        Number(a.original.total_amount) - Number(b.original.total_amount),
      cell: ({ row }) => (
        <div className="amount-cell">
          <strong>{money(row.original.total_amount)}</strong>
          <small className={row.original.paid_at ? "green-text" : "muted"}>
            {row.original.paid_at ? "Оплачен" : "Не оплачен"}
          </small>
        </div>
      ),
    },
    {
      accessorKey: "pickup_date",
      header: "Самовывоз",
      cell: ({ row }) => (
        <span className="muted">
          {row.original.pickup_date === today(shop?.timezone)
            ? "Сегодня"
            : formatDate(row.original.pickup_date, {
                day: "numeric",
                month: "short",
              })}
        </span>
      ),
    },
    {
      accessorKey: "status",
      header: "Статус",
      cell: ({ row }) => <StatusBadge status={row.original.status} />,
    },
    {
      id: "actions",
      header: "",
      cell: ({ row }) => (
        <button
          className="icon-btn"
          aria-label={`Открыть заказ ${row.original.order_number}`}
          onClick={() => open(row.original)}
        >
          <ChevronRight size={17} />
        </button>
      ),
    },
  ];
  const exportOrders = () => {
    const header = [
      "Заказ",
      "Покупатель",
      "Дата самовывоза",
      "Состав",
      "Сумма, RUB",
      "Статус",
      "Оплачен",
      "Канал",
    ];
    download(
      `prilavok-orders-${today()}.csv`,
      [
        header.map(csvCell).join(","),
        ...filtered.map((o) =>
          [
            o.order_number,
            o.customer_name,
            o.pickup_date,
            o.items.map((i) => `${i.product_name} × ${i.quantity}`).join("; "),
            o.total_amount,
            statuses[o.status].label,
            o.paid_at ? "Да" : "Нет",
            o.source.toUpperCase(),
          ]
            .map(csvCell)
            .join(","),
        ),
      ].join("\n"),
    );
    toast.success("Заказы выгружены");
  };
  if (query.isError)
    return <ErrorState error={query.error} retry={() => query.refetch()} />;
  return (
    <>
      <PageHeading
        eyebrow="СЕРДЦЕ ВАШЕЙ ПЕКАРНИ"
        title="Заказы"
        description="От первого круассана до довольного покупателя."
        actions={
          <>
            <Button
              variant="secondary"
              onClick={() => query.refetch()}
              busy={query.isFetching && !query.isPending}
              aria-label="Обновить заказы"
            >
              <RefreshCw size={17} />
              <span className="desktop-label">Обновить</span>
            </Button>
            <Button
              variant="secondary"
              onClick={exportOrders}
              disabled={!filtered.length}
            >
              <Download size={17} />
              Экспорт
            </Button>
          </>
        }
      />
      <div className="order-flow">
        <div>
          <span className="flow-number orange">
            {query.data?.filter((o) => o.status === "paid").length || 0}
          </span>
          <span>Новые заказы</span>
        </div>
        <ChevronRight size={17} />
        <div>
          <span className="flow-number blue">
            {query.data?.filter((o) => o.status === "accepted").length || 0}
          </span>
          <span>Готовятся</span>
        </div>
        <ChevronRight size={17} />
        <div>
          <span className="flow-number green">
            {query.data?.filter((o) => o.status === "ready").length || 0}
          </span>
          <span>Готовы к выдаче</span>
        </div>
        <div className="flow-caption">
          <Check size={15} />
          Всё под контролем
        </div>
      </div>
      <section className="panel orders-panel">
        <div className="category-tabs order-tabs">
          {tabs.map((t) => (
            <button
              key={t.id}
              className={tab === t.id ? "active" : ""}
              onClick={() => setTab(t.id)}
            >
              {t.label}
              <span>
                {t.id === "all"
                  ? base.length
                  : base.filter((o) => o.status === t.id).length}
              </span>
            </button>
          ))}
        </div>
        <div className="table-toolbar">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Номер заказа или имя покупателя"
          />
          <div className="toolbar-right">
            <label className="date-filter">
              <CalendarDays size={16} />
              <input
                type="date"
                aria-label="Дата самовывоза"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
              {date && (
                <button aria-label="Сбросить дату" onClick={() => setDate("")}>
                  ×
                </button>
              )}
            </label>
            <select
              aria-label="Канал заказа"
              value={source}
              onChange={(e) => setSource(e.target.value)}
            >
              <option value="all">Все каналы</option>
              <option value="max">MAX</option>
              <option value="mcp">MCP</option>
            </select>
          </div>
        </div>
        {query.isPending ? (
          <Loading />
        ) : (
          <>
            <div className="orders-desktop">
              <DataTable
                data={filtered}
                columns={columns}
                pageSize={10}
                emptyTitle="Заказов пока нет"
                emptyText="Новые заказы появятся здесь. Попробуйте изменить фильтры."
              />
            </div>
            <div className="orders-mobile">
              {filtered.length ? (
                filtered.map((o) => (
                  <button
                    className="mobile-order-card"
                    key={o.id}
                    onClick={() => open(o)}
                  >
                    <div>
                      <strong>#{o.order_number}</strong>
                      <StatusBadge status={o.status} />
                    </div>
                    <span className="mobile-order-name">
                      {o.customer_name || "Покупатель"}
                    </span>
                    <p>
                      {o.items
                        .map((i) => `${i.product_name} × ${i.quantity}`)
                        .join(", ")}
                    </p>
                    <div>
                      <strong>{money(o.total_amount)}</strong>
                      <span className="muted">
                        Самовывоз{" "}
                        {formatDate(o.pickup_date, {
                          day: "numeric",
                          month: "short",
                        })}
                      </span>
                      <ChevronRight size={16} />
                    </div>
                  </button>
                ))
              ) : (
                <Empty
                  title="Заказов пока нет"
                  text="Попробуйте изменить фильтры."
                />
              )}
            </div>
          </>
        )}
      </section>
      <p className="page-hint">
        <Info size={15} />
        Принять можно только оплаченный заказ. Для выдачи понадобится код
        покупателя.
      </p>
      {selected && (
        <OrderDetail
          key={selected.id}
          order={selected}
          onClose={() => router.replace("/orders", { scroll: false })}
        />
      )}
    </>
  );
}
