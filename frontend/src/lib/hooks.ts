"use client";
import { useQuery } from "@tanstack/react-query";
import { client } from "./api";
import { useAppSelector } from "./store";

export function useSession() {
  return useAppSelector((s) => s.session);
}
export function useApi() {
  const { mode } = useSession();
  return client(mode === "demo");
}
export function useShops() {
  const { mode } = useSession();
  const api = useApi();
  return useQuery({
    queryKey: [mode, "shops"],
    queryFn: api.shops,
    enabled: mode === "demo" || mode === "live",
  });
}
export function useShop() {
  const { shopId } = useSession();
  const query = useShops();
  return query.data?.find((s) => s.id === shopId) || query.data?.[0];
}
export function useProducts() {
  const { mode } = useSession();
  const shop = useShop();
  const api = useApi();
  return useQuery({
    queryKey: [mode, shop?.id, "products"],
    queryFn: () => api.products(shop!.id),
    enabled: !!shop,
  });
}
export function useOrders(dateFrom?: string, dateTo?: string) {
  const { mode } = useSession();
  const shop = useShop();
  const api = useApi();
  return useQuery({
    queryKey: [mode, shop?.id, "orders", dateFrom, dateTo],
    queryFn: () => api.orders(shop!.id, dateFrom, dateTo),
    enabled: !!shop,
    refetchInterval: mode === "live" ? 30000 : false,
  });
}
export function useInventory(day: string) {
  const { mode } = useSession();
  const shop = useShop();
  const api = useApi();
  return useQuery({
    queryKey: [mode, shop?.id, "inventory", day],
    queryFn: () => api.inventory(shop!.id, day),
    enabled: !!shop,
  });
}
