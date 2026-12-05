import { Suspense } from "react";
import Orders from "@/components/orders";
import { Loading } from "@/components/ui";
export default function OrdersPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Orders />
    </Suspense>
  );
}
