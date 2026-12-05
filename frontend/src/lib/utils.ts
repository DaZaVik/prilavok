import type { OrderStatus } from "./types";

export const money = (value: string | number) =>
  new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency: "RUB",
    minimumFractionDigits: Number.isInteger(Number(value)) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(Number(value));
export const today = (timezone = "Europe/Moscow") =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
export function shiftDate(day: string, count: number) {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}
export const formatDate = (
  day: string,
  options: Intl.DateTimeFormatOptions = { day: "numeric", month: "long" },
) =>
  new Intl.DateTimeFormat("ru-RU", { timeZone: "UTC", ...options }).format(
    new Date(`${day.slice(0, 10)}T12:00:00Z`),
  );
export const time = (stamp: string, timezone = "Europe/Moscow") =>
  new Intl.DateTimeFormat("ru-RU", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: timezone,
  }).format(new Date(stamp));
export const dateInZone = (stamp: string, timezone = "Europe/Moscow") =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(stamp));
export const initials = (name: string) =>
  name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase();
export const statuses: Record<OrderStatus, { label: string; tone: string }> = {
  awaiting_payment: { label: "Ожидает оплаты", tone: "gray" },
  paid: { label: "Новый", tone: "orange" },
  accepted: { label: "Готовится", tone: "blue" },
  ready: { label: "Готов к выдаче", tone: "green" },
  completed: { label: "Выдан", tone: "gray" },
  cancelled: { label: "Отменён", tone: "red" },
  expired: { label: "Истёк резерв", tone: "gray" },
};
export function download(
  name: string,
  content: string,
  type = "text/csv;charset=utf-8",
) {
  const url = URL.createObjectURL(new Blob(["\ufeff", content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export const csvCell = (value: unknown) => {
  const raw = String(value ?? "");
  const safe = /^[=+\-@\t\r\n]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replaceAll('"', '""')}"`;
};
