import type { Order } from "./types";
import { dateInZone, formatDate, shiftDate } from "./utils";

export function summarize(
  orders: Order[],
  from: string,
  to: string,
  timezone = "Europe/Moscow",
) {
  const paid = orders.filter(
    (o) =>
      o.paid_at &&
      dateInZone(o.paid_at, timezone) >= from &&
      dateInZone(o.paid_at, timezone) <= to,
  );
  const revenue = paid.reduce((s, o) => s + Number(o.total_amount), 0);
  return {
    paid,
    revenue,
    count: paid.length,
    average: paid.length ? revenue / paid.length : 0,
    ready: paid.filter((o) => o.status === "ready").length,
    completed: paid.filter((o) => o.status === "completed").length,
  };
}
export function chartData(
  orders: Order[],
  from: string,
  to: string,
  timezone: string,
) {
  const paid = orders.filter((o) => o.paid_at);
  const days: string[] = [];
  for (let day = from; day <= to; day = shiftDate(day, 1)) days.push(day);
  return days.map((day) => {
    const previous = shiftDate(day, -days.length);
    const currentOrders = paid.filter(
      (o) => dateInZone(o.paid_at!, timezone) === day,
    );
    const previousOrders = paid.filter(
      (o) => dateInZone(o.paid_at!, timezone) === previous,
    );
    return {
      date: day,
      label: formatDate(day, { day: "numeric", month: "short" }),
      revenue: currentOrders.reduce((s, o) => s + Number(o.total_amount), 0),
      count: currentOrders.length,
      previous: previousOrders.reduce((s, o) => s + Number(o.total_amount), 0),
      previousCount: previousOrders.length,
    };
  });
}
export function growth(current: number, previous: number) {
  return previous ? Math.round(((current - previous) / previous) * 100) : null;
}
