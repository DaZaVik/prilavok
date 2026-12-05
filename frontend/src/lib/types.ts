export interface Profile {
  id: string;
  email: string;
  full_name: string;
  is_active: boolean;
}
export interface Shop {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  pickup_address: string;
  timezone: string;
  is_active: boolean;
  bot_url: string | null;
  mcp_url: string | null;
}
export interface Product {
  id: string;
  shop_id: string;
  sku: string;
  name: string;
  description: string;
  category: string | null;
  price: string;
  currency: string;
  people_count: number | null;
  default_daily_limit: number;
  image_url: string | null;
  is_active: boolean;
}
export type ProductInput = Omit<Product, "id" | "shop_id">;
export interface Stock {
  product_id: string;
  date: string;
  daily_limit: number;
  reserved_quantity: number;
  sold_quantity: number;
  is_closed: boolean;
  available_quantity: number;
}
export type OrderStatus =
  | "awaiting_payment"
  | "paid"
  | "accepted"
  | "ready"
  | "completed"
  | "cancelled"
  | "expired";
export interface OrderItem {
  product_id: string;
  product_name: string;
  quantity: number;
  unit_price: string;
  subtotal: string;
}
export interface Order {
  id: string;
  shop_id: string;
  order_number: string;
  customer_external_id: string;
  customer_name: string | null;
  source: "max" | "mcp";
  status: OrderStatus;
  pickup_date: string;
  total_amount: string;
  currency: string;
  reservation_expires_at: string | null;
  created_at: string;
  paid_at: string | null;
  completed_at: string | null;
  items: OrderItem[];
}
export interface Stats {
  revenue: string;
  paid_orders_count: number;
  average_order_amount: string;
  ready_orders_count: number;
  completed_orders_count: number;
}
export interface Page<T> {
  items: T[];
  total: number;
}
export interface ImportResult {
  created: number;
  updated: number;
  errors: { row?: number; field?: string; message: string }[];
}
export type Mode = "loading" | "guest" | "demo" | "live";
