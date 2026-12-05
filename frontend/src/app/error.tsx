"use client";
import { ErrorState } from "@/components/ui";
export default function ErrorPage({
  reset,
}: {
  error: Error;
  reset: () => void;
}) {
  return (
    <div className="page-content">
      <ErrorState
        error={
          new Error(
            "Страница временно недоступна. Попробуйте загрузить её ещё раз.",
          )
        }
        retry={reset}
      />
    </div>
  );
}
