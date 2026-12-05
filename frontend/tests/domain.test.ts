import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DOMParser } from "@xmldom/xmldom";
import { beforeEach, test } from "node:test";
import { summarize, chartData } from "../src/lib/analytics";
import { validateRows, parseImport } from "../src/lib/import";
import { demo } from "../src/lib/demo";
import { csvCell, money, shiftDate, today } from "../src/lib/utils";
import type { Order } from "../src/lib/types";

const memory = new Map<string, string>();
Object.defineProperty(globalThis, "DOMParser", {
  value: DOMParser,
  configurable: true,
});
Object.defineProperty(globalThis, "localStorage", {
  value: {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => memory.set(key, value),
    removeItem: (key: string) => memory.delete(key),
  },
  configurable: true,
});
beforeEach(() => memory.clear());

test("выручка учитывает только оплату и день магазина, включая оплату старого заказа", () => {
  const orders = [
    {
      total_amount: "120.50",
      paid_at: "2026-12-04T22:30:00Z",
      created_at: "2026-12-01T10:00:00Z",
      status: "ready",
    },
    {
      total_amount: "99.50",
      paid_at: "2026-12-05T20:59:00Z",
      status: "completed",
    },
    {
      total_amount: "900.00",
      paid_at: "2026-12-05T21:00:00Z",
      status: "completed",
    },
    { total_amount: "500.00", paid_at: null, status: "awaiting_payment" },
  ] as Order[];
  const result = summarize(orders, "2026-12-05", "2026-12-05", "Europe/Moscow");
  assert.equal(result.revenue, 220);
  assert.equal(result.average, 110);
  assert.equal(result.count, 2);
  assert.equal(result.ready, 1);
});

test("график включает нулевые дни и сравнивает равные периоды", () => {
  const orders = [
    { paid_at: "2026-12-05T10:00:00Z", total_amount: "100.00" },
    { paid_at: "2026-12-03T10:00:00Z", total_amount: "50.00" },
  ] as Order[];
  const chart = chartData(orders, "2026-12-04", "2026-12-05", "Europe/Moscow");
  assert.equal(chart.length, 2);
  assert.equal(chart[0].revenue, 0);
  assert.equal(chart[1].revenue, 100);
  assert.equal(chart[1].previous, 50);
});

test("импорт допускает нулевой лимит, но отклоняет дубли и некорректные деньги", () => {
  const headers = ["sku", "name", "price", "daily_limit"];
  assert.equal(
    validateRows([headers, ["CR", "Круассан", "190.50", 0]])[0].price,
    "190.50",
  );
  assert.throws(
    () =>
      validateRows([
        headers,
        ["CR", "Круассан", 190, 1],
        ["CR", "Другой", 200, 1],
      ]),
    /повторяется/,
  );
  for (const price of [0, -1, "abc", 1.001, Infinity])
    assert.throws(() => validateRows([headers, ["A", "Товар", price, 1]]));
  assert.throws(() => validateRows([headers, ["A", "Товар", 100, ""]]));
  assert.throws(() => validateRows([headers, ["A", "Товар", 100, -1]]));
  assert.throws(() =>
    validateRows([headers, ["A", "Товар", 100, 1, "Лишняя колонка"]]),
  );
});

test("CSV читает кавычки, запятые в названии, BOM и UTF-8", async () => {
  const file = new File(
    ['\ufeffsku,name,price,daily_limit\nCR,"Круассан, миндальный",260.50,20\n'],
    "catalog.csv",
  );
  const rows = await parseImport(file);
  assert.equal(rows[0].name, "Круассан, миндальный");
  assert.equal(rows[0].default_daily_limit, 20);
});

test("XLSX читает русские названия, числовые цены и лимиты", async () => {
  const contents = await readFile(
    new URL("./fixtures/catalog.xlsx", import.meta.url),
  );
  const rows = await parseImport(new File([contents], "catalog.xlsx"));
  assert.equal(rows[0].name, "Булочка с корицей");
  assert.equal(rows[0].price, "220.50");
  assert.equal(rows[0].default_daily_limit, 12);
});

test("остатки изолированы по дате и магазину, лимит защищает оплаченные обязательства", () => {
  const shop = demo.shops()[0],
    product = demo.products(shop.id)[0],
    day = today();
  const stock = demo
    .inventory(shop.id, day)
    .find((s) => s.product_id === product.id)!;
  assert.ok(stock.sold_quantity > 0);
  assert.throws(
    () =>
      demo.saveStock(shop.id, product.id, day, {
        daily_limit: stock.sold_quantity + stock.reserved_quantity - 1,
      }),
    /Лимит/,
  );
  demo.saveStock(shop.id, product.id, day, { is_closed: true });
  assert.equal(
    demo.inventory(shop.id, day).find((s) => s.product_id === product.id)!
      .available_quantity,
    0,
  );
  assert.equal(
    demo
      .inventory(shop.id, shiftDate(day, 1))
      .find((s) => s.product_id === product.id)!.is_closed,
    false,
  );
  const anotherShop = demo.createShop({ name: "Другая пекарня" });
  assert.equal(demo.inventory(anotherShop.id, day).length, 0);
  assert.throws(
    () =>
      demo.saveStock(shop.id, product.id, shiftDate(day, -1), {
        daily_limit: 99,
      }),
    /прошедшую/,
  );
});

test("заказ проходит весь цикл, неверный и повторный код не выдают заказ", () => {
  const shop = demo.shops()[0];
  const order = demo.orders(shop.id).find((o) => o.status === "paid")!;
  assert.throws(() => demo.updateOrder(shop.id, order.id, "ready"), /переход/);
  demo.updateOrder(shop.id, order.id, "accepted");
  demo.updateOrder(shop.id, order.id, "ready");
  assert.throws(
    () => demo.updateOrder(shop.id, order.id, "completed", "wrong"),
    /Неверный код/,
  );
  assert.equal(
    demo.orders(shop.id).find((o) => o.id === order.id)!.status,
    "ready",
  );
  demo.updateOrder(shop.id, order.id, "completed", "123456");
  assert.equal(
    demo.orders(shop.id).find((o) => o.id === order.id)!.status,
    "completed",
  );
  assert.throws(
    () => demo.updateOrder(shop.id, order.id, "completed", "123456"),
    /переход/,
  );
  const unpaid = demo
    .orders(shop.id)
    .find((o) => o.status === "awaiting_payment")!;
  assert.throws(
    () => demo.updateOrder(shop.id, unpaid.id, "accepted"),
    /переход/,
  );
});

test("повторный импорт обновляет SKU, сохраняет деактивацию и изображение", () => {
  const shop = demo.shops()[0],
    product = demo.products(shop.id)[0];
  demo.saveProduct(shop.id, { is_active: false }, product.id);
  const input = validateRows([
    ["sku", "name", "price", "daily_limit"],
    [product.sku, "Новое имя", 210, 0],
  ]);
  const result = demo.importProducts(shop.id, input);
  assert.equal(result.updated, 1);
  assert.equal(result.created, 0);
  const saved = demo.products(shop.id).find((p) => p.id === product.id)!;
  assert.equal(saved.name, "Новое имя");
  assert.equal(saved.is_active, false);
  assert.equal(saved.image_url, product.image_url);
});

test("деньги сохраняют копейки, экспорт экранирует формулы и кавычки", () => {
  assert.match(money("190.50"), /190,50/);
  assert.match(money("190.00"), /190/);
  assert.equal(csvCell('Хлеб "домашний"'), '"Хлеб ""домашний"""');
  assert.equal(csvCell("=1+1"), '"\'=1+1"');
});
