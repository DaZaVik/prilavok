import Link from "next/link";
import { Brand } from "@/components/brand";
export default function NotFound() {
  return (
    <div className="not-found">
      <Brand />
      <span>404</span>
      <h1>Кажется, здесь ещё не пекли</h1>
      <p>Эта страница не найдена. Вернёмся в вашу пекарню?</p>
      <Link className="btn btn-primary" href="/">
        Открыть кабинет
      </Link>
    </div>
  );
}
