"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Provider } from "react-redux";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import { makeStore, selectShop, setSession, type AppStore } from "@/lib/store";
import { authApi } from "@/lib/api";
import { demoProfile } from "@/lib/demo";

export function Providers({ children }: { children: ReactNode }) {
  const storeRef = useRef<AppStore | null>(null);
  if (!storeRef.current) storeRef.current = makeStore();
  const store = storeRef.current;
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 30000, retry: 1, refetchOnWindowFocus: true },
        },
      }),
  );
  useEffect(() => {
    let active = true;
    store.dispatch(selectShop(localStorage.getItem("prilavok.shop") || ""));
    if (localStorage.getItem("prilavok.mode") === "demo")
      store.dispatch(setSession({ mode: "demo", profile: demoProfile }));
    else
      authApi
        .me()
        .then((profile) => {
          if (active) store.dispatch(setSession({ mode: "live", profile }));
        })
        .catch(() => {
          if (active)
            store.dispatch(setSession({ mode: "guest", profile: null }));
        });
    const expire = () => {
      queryClient.clear();
      store.dispatch(setSession({ mode: "guest", profile: null }));
    };
    window.addEventListener("session-expired", expire);
    return () => {
      active = false;
      window.removeEventListener("session-expired", expire);
    };
  }, [store, queryClient]);
  return (
    <Provider store={store}>
      <QueryClientProvider client={queryClient}>
        {children}
        <Toaster position="bottom-right" richColors closeButton />
      </QueryClientProvider>
    </Provider>
  );
}
