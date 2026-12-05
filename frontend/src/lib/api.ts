import { demo } from "./demo";
import type {
  ImportResult,
  Order,
  Page,
  Product,
  ProductInput,
  Profile,
  Shop,
  Stats,
  Stock,
} from "./types";

const messages: Record<string, string> = {
  INVALID_CREDENTIALS: "Неверный email или пароль.",
  EMAIL_ALREADY_EXISTS: "Аккаунт с таким email уже существует.",
  INVALID_AUTHORIZATION: "Сессия истекла. Войдите в аккаунт ещё раз.",
  LIMIT_BELOW_COMMITMENTS:
    "Лимит не может быть меньше проданного и зарезервированного количества.",
  INVALID_PICKUP_DATE: "Нельзя изменить остатки за прошедшую дату.",
  INVALID_ORDER_STATUS: "Статус заказа уже изменился. Обновите список.",
  INVALID_PICKUP_CODE: "Неверный код выдачи.",
  PICKUP_CODE_INVALID: "Неверный код выдачи.",
  PRODUCT_SKU_EXISTS: "Товар с таким артикулом уже существует.",
  DUPLICATE_SKU: "Товар с таким артикулом уже существует.",
  SKU_ALREADY_EXISTS: "Товар с таким артикулом уже существует.",
  PICKUP_CODE_ALREADY_USED:
    "Этот заказ уже выдан. Код нельзя использовать повторно.",
};
export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public details?: unknown,
  ) {
    super(message);
  }
}
export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      ...init,
      headers: {
        ...(init?.body && !(init.body instanceof FormData)
          ? { "Content-Type": "application/json" }
          : {}),
        ...init?.headers,
      },
    });
  } catch {
    throw new ApiError("Нет соединения с сервером. Попробуйте ещё раз.", 0);
  }
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    const detail = data.detail;
    if (response.status === 401 && !path.includes("/login"))
      window.dispatchEvent(new Event("session-expired"));
    const errors = Array.isArray(detail?.errors)
      ? detail.errors
          .map(
            (e: { row?: number; message: string }) =>
              `${e.row ? `Строка ${e.row}: ` : ""}${e.message}`,
          )
          .join("; ")
      : "";
    throw new ApiError(
      messages[detail?.code] ||
        errors ||
        (Array.isArray(detail)
          ? "Проверьте заполненные поля: " +
            detail
              .map((e: { loc: string[] }) => e.loc.slice(1).join("."))
              .join(", ")
          : detail?.message) ||
        "Не удалось выполнить действие.",
      response.status,
      detail,
    );
  }
  return response.status === 204 ? (undefined as T) : response.json();
}
export const authApi = {
  me: () => request<Profile>("/auth/me"),
  login: (email: string, password: string) =>
    request("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  register: (full_name: string, email: string, password: string) =>
    request("/auth/register", {
      method: "POST",
      body: JSON.stringify({ full_name, email, password }),
    }),
  logout: () => request("/auth/logout", { method: "POST" }),
};
// Every paginated endpoint is read completely; counts and date filters must cover all records.
async function all<T>(path: string): Promise<T[]> {
  const result: T[] = [];
  let offset = 0;
  while (true) {
    const page = await request<Page<T>>(
      `${path}${path.includes("?") ? "&" : "?"}limit=100&offset=${offset}`,
    );
    result.push(...page.items);
    offset += page.items.length;
    if (offset >= page.total || !page.items.length) return result;
  }
}
export function client(isDemo: boolean) {
  return {
    shops: async () => (isDemo ? demo.shops() : request<Shop[]>("/shops")),
    createShop: async (input: Partial<Shop>) =>
      isDemo
        ? demo.createShop(input)
        : request<Shop>("/shops", {
            method: "POST",
            body: JSON.stringify(input),
          }),
    updateShop: async (id: string, input: Partial<Shop>) =>
      isDemo
        ? demo.updateShop(id, input)
        : request<Shop>(`/shops/${id}`, {
            method: "PATCH",
            body: JSON.stringify(input),
          }),
    products: async (id: string) =>
      isDemo ? demo.products(id) : all<Product>(`/shops/${id}/products`),
    saveProduct: async (
      shopId: string,
      input: Partial<ProductInput>,
      id?: string,
    ) =>
      isDemo
        ? demo.saveProduct(shopId, input, id)
        : request<Product>(`/shops/${shopId}/products${id ? `/${id}` : ""}`, {
            method: id ? "PATCH" : "POST",
            body: JSON.stringify(input),
          }),
    importProducts: async (shopId: string, file: File) => {
      if (isDemo) {
        const { parseImport } = await import("./import");
        return demo.importProducts(shopId, await parseImport(file));
      }
      const body = new FormData();
      body.set("file", file);
      return request<ImportResult>(`/shops/${shopId}/products/import`, {
        method: "POST",
        body,
      });
    },
    inventory: async (shopId: string, date: string) =>
      isDemo
        ? demo.inventory(shopId, date)
        : all<Stock>(`/shops/${shopId}/inventory?date=${date}`),
    saveStock: async (
      shopId: string,
      productId: string,
      date: string,
      input: { daily_limit?: number; is_closed?: boolean },
    ) =>
      isDemo
        ? demo.saveStock(shopId, productId, date, input)
        : request<Stock>(`/shops/${shopId}/inventory/${productId}`, {
            method: "PATCH",
            body: JSON.stringify({ date, ...input }),
          }),
    orders: async (id: string, date_from?: string, date_to?: string) => {
      const query = new URLSearchParams();
      if (date_from) query.set("date_from", date_from);
      if (date_to) query.set("date_to", date_to);
      return isDemo
        ? demo.orders(id)
        : all<Order>(`/shops/${id}/orders?${query}`);
    },
    stats: async (id: string, date_from: string, date_to: string) =>
      request<Stats>(
        `/shops/${id}/stats?date_from=${date_from}&date_to=${date_to}`,
      ),
    updateOrder: async (
      shopId: string,
      id: string,
      status: "accepted" | "ready" | "completed",
      code?: string,
    ) =>
      isDemo
        ? demo.updateOrder(shopId, id, status, code)
        : request<Order>(
            `/shops/${shopId}/orders/${id}/${status === "completed" ? "pickup" : "status"}`,
            {
              method: status === "completed" ? "POST" : "PATCH",
              body: JSON.stringify(
                status === "completed" ? { code } : { status },
              ),
            },
          ),
  };
}
