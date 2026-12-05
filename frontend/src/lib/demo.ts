import type {
  ImportResult,
  Order,
  OrderStatus,
  Product,
  ProductInput,
  Shop,
  Stock,
} from "./types";
import { shiftDate, today } from "./utils";

export const demoProfile = {
  id: "demo-owner",
  email: "anna@pekarniya.ru",
  full_name: "Анна Смирнова",
  is_active: true,
};
const KEY = "prilavok.demo.v1";
interface DemoDB {
  shops: Shop[];
  products: Product[];
  orders: Order[];
  stock: Record<string, Stock>;
}
function seed(): DemoDB {
  const shop: Shop = {
    id: "demo-shop",
    name: "Тёплый хлеб",
    slug: "teply-hleb",
    description:
      "Ремесленная пекарня у дома. Хлеб на закваске, хрустящая выпечка и маленькие радости каждый день.",
    pickup_address: "Москва, ул. Покровка, 19",
    timezone: "Europe/Moscow",
    is_active: true,
    bot_url: null,
    mcp_url: null,
  };
  const rows = [
    [
      "CR-001",
      "Круассан классический",
      "Выпечка",
      190,
      40,
      "croissant",
      "Воздушное слоёное тесто и сливочное масло. 80 г.",
    ],
    [
      "BR-001",
      "Хлеб на закваске",
      "Хлеб",
      320,
      25,
      "bread",
      "Пшеничный хлеб с хрустящей корочкой. 500 г.",
    ],
    [
      "CR-002",
      "Круассан с миндалём",
      "Выпечка",
      260,
      24,
      "croissant",
      "Миндальный крем, лепестки и сахарная пудра. 110 г.",
    ],
    [
      "DS-001",
      "Булочка с корицей",
      "Десерты",
      220,
      30,
      "cinnamon",
      "Мягкое тесто, корица и нежная сливочная глазурь. 120 г.",
    ],
    [
      "ST-001",
      "Завтрак на двоих",
      "Наборы",
      890,
      15,
      "croissant",
      "Два круассана, две булочки и хорошее начало дня.",
    ],
    [
      "BR-002",
      "Багет французский",
      "Хлеб",
      180,
      30,
      "bread",
      "Тонкая хрустящая корочка и воздушный мякиш. 250 г.",
    ],
    [
      "DS-002",
      "Шоколадный маффин",
      "Десерты",
      210,
      24,
      "muffin",
      "Насыщенный шоколад и мягкая серединка. 100 г.",
    ],
    [
      "ST-002",
      "Семейный набор",
      "Наборы",
      1490,
      10,
      "bread",
      "Хлеб, четыре круассана и четыре булочки для всей семьи.",
    ],
  ];
  const products: Product[] = rows.map((r, i) => ({
    id: `demo-product-${i}`,
    shop_id: shop.id,
    sku: String(r[0]),
    name: String(r[1]),
    category: String(r[2]),
    price: Number(r[3]).toFixed(2),
    default_daily_limit: Number(r[4]),
    image_url: `/images/${r[5]}.jpg`,
    description: String(r[6]),
    currency: "RUB",
    people_count: i === 4 ? 2 : i === 7 ? 4 : null,
    is_active: i !== 6,
  }));
  const names = [
    "Александра К.",
    "Михаил П.",
    "Екатерина С.",
    "Дмитрий В.",
    "Мария Л.",
    "Андрей Н.",
    "Ольга Р.",
    "Иван М.",
  ];
  const states: OrderStatus[] = [
    "paid",
    "paid",
    "accepted",
    "ready",
    "ready",
    "completed",
    "completed",
    "awaiting_payment",
  ];
  const orders: Order[] = [];
  for (let d = 0; d < 14; d++) {
    for (let j = 0; j < (d === 0 ? 8 : 5 + (d % 5)); j++) {
      const p = products[(j + d) % products.length];
      const second = products[(j + d + 2) % products.length];
      const quantity = 1 + (j % 3);
      const items = [
        {
          product_id: p.id,
          product_name: p.name,
          quantity,
          unit_price: p.price,
          subtotal: (Number(p.price) * quantity).toFixed(2),
        },
        ...(j % 2 === 0
          ? [
              {
                product_id: second.id,
                product_name: second.name,
                quantity: 1,
                unit_price: second.price,
                subtotal: second.price,
              },
            ]
          : []),
      ];
      const status = d === 0 ? states[j] : "completed";
      const stamp = `${shiftDate(today(), -d)}T${String(d === 0 ? 11 - Math.floor(j / 2) : 8 + j).padStart(2, "0")}:${j % 2 ? "15" : "40"}:00+03:00`;
      orders.push({
        id: `demo-order-${d}-${j}`,
        shop_id: shop.id,
        order_number: String(1048 - d * 10 - j),
        customer_external_id: `demo-${j}`,
        customer_name: names[j % names.length],
        source: j % 4 === 3 ? "mcp" : "max",
        status,
        pickup_date: shiftDate(today(), -d),
        total_amount: items
          .reduce((s, item) => s + Number(item.subtotal), 0)
          .toFixed(2),
        currency: "RUB",
        created_at: stamp,
        paid_at: status === "awaiting_payment" ? null : stamp,
        completed_at: status === "completed" ? stamp : null,
        reservation_expires_at: null,
        items,
      });
    }
  }
  return { shops: [shop], products, orders, stock: {} };
}
function read(): DemoDB {
  const raw = localStorage.getItem(KEY);
  if (raw) {
    try {
      return JSON.parse(raw);
    } catch {
      /* Recreate damaged demo data. */
    }
  }
  const db = seed();
  write(db);
  return db;
}
function write(db: DemoDB) {
  localStorage.setItem(KEY, JSON.stringify(db));
}
function change<T>(fn: (db: DemoDB) => T): T {
  const db = read();
  const result = fn(db);
  write(db);
  return result;
}
export const demo = {
  shops: () => read().shops,
  createShop: (input: Partial<Shop>) =>
    change((db) => {
      const shop = {
        id: crypto.randomUUID(),
        name: "Новая пекарня",
        slug: `bakery-${Date.now()}`,
        description: "",
        pickup_address: "",
        timezone: "Europe/Moscow",
        is_active: true,
        bot_url: null,
        mcp_url: null,
        ...input,
      } as Shop;
      db.shops.push(shop);
      return shop;
    }),
  updateShop: (id: string, input: Partial<Shop>) =>
    change((db) => {
      const shop = db.shops.find((s) => s.id === id)!;
      Object.assign(shop, input);
      return shop;
    }),
  products: (shopId: string) =>
    read().products.filter((p) => p.shop_id === shopId),
  saveProduct: (shopId: string, input: Partial<ProductInput>, id?: string) =>
    change((db) => {
      if (
        input.sku &&
        db.products.some(
          (p) => p.shop_id === shopId && p.sku === input.sku && p.id !== id,
        )
      )
        throw new Error("Товар с таким артикулом уже существует.");
      if (id) {
        const product = db.products.find(
          (p) => p.id === id && p.shop_id === shopId,
        );
        if (!product) throw new Error("Товар не найден.");
        Object.assign(product, input);
        return product;
      }
      const product = {
        ...input,
        id: crypto.randomUUID(),
        shop_id: shopId,
      } as Product;
      db.products.push(product);
      return product;
    }),
  inventory: (shopId: string, day: string) => {
    const db = read();
    return db.products
      .filter((p) => p.shop_id === shopId)
      .map((p) => {
        const paid = db.orders.filter(
          (o) =>
            o.shop_id === shopId &&
            o.pickup_date === day &&
            o.paid_at &&
            o.status !== "cancelled",
        );
        const sold = paid
          .flatMap((o) => o.items)
          .filter((i) => i.product_id === p.id)
          .reduce((s, i) => s + i.quantity, 0);
        const reserved = db.orders
          .filter(
            (o) =>
              o.shop_id === shopId &&
              o.pickup_date === day &&
              o.status === "awaiting_payment",
          )
          .flatMap((o) => o.items)
          .filter((i) => i.product_id === p.id)
          .reduce((s, i) => s + i.quantity, 0);
        const stored = db.stock[`${shopId}:${p.id}:${day}`];
        const limit =
          stored?.daily_limit ??
          Math.max(p.default_daily_limit, sold + reserved);
        return {
          product_id: p.id,
          date: day,
          daily_limit: limit,
          reserved_quantity: reserved,
          sold_quantity: sold,
          is_closed: stored?.is_closed ?? false,
          available_quantity: stored?.is_closed ? 0 : limit - sold - reserved,
        };
      });
  },
  saveStock: (
    shopId: string,
    productId: string,
    day: string,
    input: { daily_limit?: number; is_closed?: boolean },
  ) =>
    change((db) => {
      const current = demo
        .inventory(shopId, day)
        .find((s) => s.product_id === productId)!;
      if (day < today(db.shops.find((s) => s.id === shopId)?.timezone))
        throw new Error("Остатки за прошедшую дату нельзя изменить.");
      const stock = { ...current, ...input };
      if (stock.daily_limit < stock.sold_quantity + stock.reserved_quantity)
        throw new Error(
          "Лимит не может быть меньше проданного и зарезервированного количества.",
        );
      stock.available_quantity = stock.is_closed
        ? 0
        : stock.daily_limit - stock.sold_quantity - stock.reserved_quantity;
      db.stock[`${shopId}:${productId}:${day}`] = stock;
      return stock;
    }),
  orders: (shopId: string) => read().orders.filter((o) => o.shop_id === shopId),
  updateOrder: (
    shopId: string,
    id: string,
    target: "accepted" | "ready" | "completed",
    code?: string,
  ) =>
    change((db) => {
      const order = db.orders.find((o) => o.id === id && o.shop_id === shopId)!;
      if (target === "completed" && code !== "123456")
        throw new Error(
          "Неверный код выдачи. В деморежиме используйте 123456.",
        );
      if (
        !order.paid_at ||
        !(
          { paid: "accepted", accepted: "ready", ready: "completed" } as Record<
            string,
            string
          >
        )[order.status] ||
        (
          { paid: "accepted", accepted: "ready", ready: "completed" } as Record<
            string,
            string
          >
        )[order.status] !== target
      )
        throw new Error("Недопустимый переход статуса заказа.");
      order.status = target;
      if (target === "completed") order.completed_at = new Date().toISOString();
      return order;
    }),
  importProducts: (shopId: string, rows: ProductInput[]): ImportResult =>
    change((db) => {
      let created = 0,
        updated = 0;
      for (const row of rows) {
        const existing = db.products.find(
          (p) => p.shop_id === shopId && p.sku === row.sku,
        );
        if (existing) {
          const { is_active: _active, image_url: _image, ...values } = row;
          Object.assign(existing, values);
          updated++;
        } else {
          db.products.push({
            ...row,
            id: crypto.randomUUID(),
            shop_id: shopId,
          });
          created++;
        }
      }
      return { created, updated, errors: [] };
    }),
};
