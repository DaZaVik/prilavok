"use client";
import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowDownRight,
  ArrowUpRight,
  CalendarDays,
  Check,
  ChevronRight,
  CircleCheck,
  Link2,
  MessageCircle,
  ShoppingBag,
  TrendingUp,
  Wallet,
  Wheat,
} from "lucide-react";
import {
  useApi,
  useOrders,
  useProducts,
  useSession,
  useShop,
} from "@/lib/hooks";
import { chartData, growth, summarize } from "@/lib/analytics";
import { formatDate, money, shiftDate, today } from "@/lib/utils";
import {
  Badge,
  Empty,
  ErrorState,
  Loading,
  PageHeading,
  ProductImage,
  StatusBadge,
} from "@/components/ui";
const RevenueChart = dynamic(() => import("@/components/revenue-chart"), {
  ssr: false,
  loading: () => <div className="revenue-chart chart-placeholder" />,
});

export default function OverviewPage() {
  const shop = useShop(),
    { mode, profile } = useSession(),
    api = useApi();
  const products = useProducts(),
    orders = useOrders();
  const [period, setPeriod] = useState("7"),
    [metric, setMetric] = useState<"revenue" | "count">("revenue");
  const day = today(shop?.timezone),
    days = Number(period),
    from = shiftDate(day, 1 - days),
    previousFrom = shiftDate(from, -days),
    previousTo = shiftDate(from, -1);
  const summary = useMemo(
    () => summarize(orders.data || [], from, day, shop?.timezone),
    [orders.data, from, day, shop?.timezone],
  );
  const previous = useMemo(
    () =>
      summarize(orders.data || [], previousFrom, previousTo, shop?.timezone),
    [orders.data, previousFrom, previousTo, shop?.timezone],
  );
  const stats = useQuery({
    queryKey: [mode, shop?.id, "stats", from, day],
    queryFn: () => api.stats(shop!.id, from, day),
    enabled: !!shop && mode === "live",
  });
  const previousStats = useQuery({
    queryKey: [mode, shop?.id, "stats", previousFrom, previousTo],
    queryFn: () => api.stats(shop!.id, previousFrom, previousTo),
    enabled: !!shop && mode === "live",
  });
  const revenue = stats.data ? Number(stats.data.revenue) : summary.revenue,
    count = stats.data?.paid_orders_count ?? summary.count,
    average = stats.data
      ? Number(stats.data.average_order_amount)
      : summary.average;
  const prevRevenue = previousStats.data
    ? Number(previousStats.data.revenue)
    : previous.revenue;
  const prevCount = previousStats.data?.paid_orders_count ?? previous.count;
  const prevAverage = previousStats.data
    ? Number(previousStats.data.average_order_amount)
    : previous.average;
  if (!shop) return <Loading />;
  if (orders.isError || products.isError || stats.isError)
    return (
      <ErrorState
        error={orders.error || products.error || stats.error}
        retry={() => {
          orders.refetch();
          products.refetch();
          stats.refetch();
        }}
      />
    );
  if (
    orders.isPending ||
    products.isPending ||
    (mode === "live" && stats.isPending)
  )
    return <Loading />;
  const fresh = orders.data.filter((o) => o.status === "paid"),
    ready = orders.data.filter((o) => o.status === "ready");
  const recent = [...orders.data]
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, 5);
  const top = products.data
    .map((product) => ({
      product,
      quantity: summary.paid
        .flatMap((o) => o.items)
        .filter((i) => i.product_id === product.id)
        .reduce((s, i) => s + i.quantity, 0),
      revenue: summary.paid
        .flatMap((o) => o.items)
        .filter((i) => i.product_id === product.id)
        .reduce((s, i) => s + Number(i.subtotal), 0),
    }))
    .filter((p) => p.quantity > 0)
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 4);
  const maxOrders = summary.paid.filter((o) => o.source === "max").length,
    maxShare = count ? Math.round((maxOrders / count) * 100) : 0;
  return (
    <>
      <PageHeading
        eyebrow={formatDate(day, {
          weekday: "long",
          day: "numeric",
          month: "long",
        })}
        title={`Хорошего дня, ${profile?.full_name.split(" ")[0] || "владелец"}`}
        description="Всё о вашей пекарне — как на ладони."
        actions={
          <div className="date-select">
            <CalendarDays size={17} />
            <select
              aria-label="Период статистики"
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
            >
              <option value="1">Сегодня</option>
              <option value="7">Последние 7 дней</option>
              <option value="30">Последние 30 дней</option>
            </select>
          </div>
        }
      />
      <div className="welcome-banner">
        <div className="welcome-symbol">
          <Wheat size={30} strokeWidth={1.5} />
        </div>
        <div>
          <h2>
            {fresh.length
              ? "Свежая выпечка. Новые заказы."
              : "Пусть сегодня будет больше хорошего."}
          </h2>
          <p>
            {fresh.length
              ? `${fresh.length} новых заказа ждут вас. Самое время заглянуть на кухню.`
              : "Ваш ИИ-продавец поможет покупателям выбрать что-нибудь вкусное."}
          </p>
        </div>
        <Link
          href={fresh.length ? "/orders" : "/catalog"}
          className="banner-link"
        >
          {fresh.length ? "Перейти к заказам" : "Открыть каталог"}
          <ChevronRight size={17} />
        </Link>
        <div className="banner-decoration">
          <Wheat size={100} strokeWidth={0.7} />
        </div>
      </div>
      <div className="stats-grid">
        {[
          {
            title: "Выручка",
            value: money(revenue),
            icon: Wallet,
            delta: growth(revenue, prevRevenue),
            sub: "к предыдущему периоду",
            color: "orange",
          },
          {
            title: "Оплаченные заказы",
            value: String(count),
            icon: ShoppingBag,
            delta: growth(count, prevCount),
            sub: "к предыдущему периоду",
            color: "blue",
          },
          {
            title: "Средний чек",
            value: money(average),
            icon: TrendingUp,
            delta: growth(average, prevAverage),
            sub: "к предыдущему периоду",
            color: "purple",
          },
          {
            title: "Готовы к выдаче",
            value: String(ready.length).padStart(2, "0"),
            icon: CircleCheck,
            delta: undefined,
            sub: "ждут своих покупателей",
            color: "green",
          },
        ].map(({ title, value, icon: Icon, delta, sub, color }) => (
          <div className="stat-card" key={title}>
            <div className="stat-top">
              <span>{title}</span>
              <span className={`stat-icon ${color}`}>
                <Icon size={18} strokeWidth={1.7} />
              </span>
            </div>
            <div className="stat-value">{value}</div>
            <div className="stat-bottom">
              {delta !== undefined && delta !== null ? (
                <span
                  className={`delta ${delta >= 0 ? "positive" : "negative"}`}
                >
                  {delta >= 0 ? (
                    <ArrowUpRight size={13} />
                  ) : (
                    <ArrowDownRight size={13} />
                  )}
                  {Math.abs(delta)}%
                </span>
              ) : delta === null ? (
                <span className="no-comparison">—</span>
              ) : (
                <span className="green-text">
                  <Check size={14} />
                </span>
              )}
              <span>{delta === null ? "нет данных для сравнения" : sub}</span>
            </div>
          </div>
        ))}
      </div>
      <div className="overview-middle">
        <section className="panel revenue-panel">
          <div className="panel-heading">
            <div>
              <h2>Как идут продажи</h2>
              <p>
                {formatDate(from)} — {formatDate(day)}
              </p>
            </div>
            <div className="segmented">
              <button
                className={metric === "revenue" ? "selected" : ""}
                onClick={() => setMetric("revenue")}
              >
                Выручка
              </button>
              <button
                className={metric === "count" ? "selected" : ""}
                onClick={() => setMetric("count")}
              >
                Заказы
              </button>
            </div>
          </div>
          <div className="chart-total">
            {metric === "revenue" ? money(revenue) : `${count} заказов`}
            <span>за выбранный период</span>
          </div>
          <RevenueChart
            data={chartData(orders.data, from, day, shop.timezone)}
            metric={metric}
          />
          <div className="chart-legend">
            <span>
              <i className="legend-orange" />
              Текущий период
            </span>
            <span>
              <i className="legend-gray" />
              Предыдущий период
            </span>
          </div>
        </section>
        <section className="panel channels-panel">
          <div className="panel-heading">
            <div>
              <h2>Каналы продаж</h2>
              <p>Ваши точки встречи с покупателями</p>
            </div>
          </div>
          <div className="channel-row">
            <span className="channel-icon max-icon">
              <MessageCircle size={23} />
            </span>
            <div>
              <strong>Бот в MAX</strong>
              <span>{maxOrders} оплаченных заказов</span>
            </div>
            <Badge
              tone={
                mode === "demo" ? "orange" : shop.bot_url ? "green" : "gray"
              }
            >
              {mode === "demo"
                ? "Демо"
                : shop.bot_url
                  ? "Настроен"
                  : "Не настроен"}
            </Badge>
          </div>
          <div className="channel-row">
            <span className="channel-icon mcp-icon">
              <Link2 size={22} />
            </span>
            <div>
              <strong>ИИ-агенты · MCP</strong>
              <span>{count - maxOrders} оплаченных заказов</span>
            </div>
            <Badge
              tone={
                mode === "demo" ? "orange" : shop.mcp_url ? "green" : "gray"
              }
            >
              {mode === "demo"
                ? "Демо"
                : shop.mcp_url
                  ? "Настроен"
                  : "Не настроен"}
            </Badge>
          </div>
          <div className="channel-distribution">
            <div className="distribution-head">
              <span>Откуда приходят заказы</span>
              <strong>
                {count ? `${maxShare}% из MAX` : "Пока нет заказов"}
              </strong>
            </div>
            <div className="distribution-bar">
              <span style={{ width: `${maxShare}%` }} />
            </div>
            <div className="distribution-legend">
              <span>
                <i />
                MAX
              </span>
              <span>
                <i />
                MCP
              </span>
            </div>
          </div>
          <div className="payment-mini">
            <span className="yookassa-mark">Ю</span>
            <div>
              <strong>ЮKassa</strong>
              <span>Подключение платежей</span>
            </div>
            <Badge>Скоро</Badge>
          </div>
          <Link href="/integrations" className="panel-footer-link">
            Управление интеграциями
            <ChevronRight size={16} />
          </Link>
        </section>
      </div>
      <div className="overview-bottom">
        <section className="panel recent-panel">
          <div className="panel-heading">
            <div className="heading-with-count">
              <h2>Последние заказы</h2>
              <span className="number-chip">{orders.data.length}</span>
            </div>
            <Link href="/orders" className="text-link">
              Все заказы
              <ChevronRight size={15} />
            </Link>
          </div>
          {recent.length ? (
            <div className="table-scroll">
              <table className="data-table recent-table">
                <thead>
                  <tr>
                    <th>Заказ / покупатель</th>
                    <th>Сумма</th>
                    <th>Статус</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {recent.map((order) => (
                    <tr key={order.id}>
                      <td>
                        <Link
                          href={`/orders?order=${order.id}`}
                          className="order-cell"
                        >
                          <strong>#{order.order_number}</strong>
                          <span>{order.customer_name || "Покупатель"}</span>
                        </Link>
                      </td>
                      <td className="font-medium">
                        {money(order.total_amount)}
                      </td>
                      <td>
                        <StatusBadge status={order.status} />
                      </td>
                      <td>
                        <Link
                          href={`/orders?order=${order.id}`}
                          aria-label={`Открыть заказ ${order.order_number}`}
                          className="icon-btn"
                        >
                          <ChevronRight size={17} />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty
              title="Первые заказы ещё впереди"
              text="Поделитесь ссылкой на бота со своими покупателями."
            />
          )}
        </section>
        <section className="panel top-products">
          <div className="panel-heading">
            <div>
              <h2>Любимое у покупателей</h2>
              <p>Самые популярные товары</p>
            </div>
            <span className="tiny-orange-icon">
              <Wheat size={18} />
            </span>
          </div>
          {top.length ? (
            top.map(({ product, quantity, revenue }, i) => (
              <div className="top-product" key={product.id}>
                <span className="product-rank">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <ProductImage product={product} />
                <div>
                  <strong>{product.name}</strong>
                  <span>{quantity} шт. продано</span>
                </div>
                <b>{money(revenue)}</b>
              </div>
            ))
          ) : (
            <Empty
              title="Здесь будут ваши хиты"
              text="Статистика появится после первых оплат."
            />
          )}
          <Link href="/catalog" className="panel-footer-link">
            Весь ассортимент
            <ChevronRight size={16} />
          </Link>
        </section>
      </div>
    </>
  );
}
