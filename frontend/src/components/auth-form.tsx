"use client";
import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import {
  Check,
  CheckCheck,
  Eye,
  EyeOff,
  FlaskConical,
  LockKeyhole,
  ShoppingBag,
  Sparkles,
} from "lucide-react";
import { authApi } from "@/lib/api";
import { demoProfile } from "@/lib/demo";
import { useSession } from "@/lib/hooks";
import { selectShop, setSession, useAppDispatch } from "@/lib/store";
import { Brand } from "./brand";
import { Button } from "./ui";

export function AuthForm({ register = false }: { register?: boolean }) {
  const [visible, setVisible] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const { mode } = useSession();
  const dispatch = useAppDispatch(),
    router = useRouter(),
    cache = useQueryClient();
  useEffect(() => {
    if (mode === "live" || mode === "demo") router.replace("/");
  }, [mode, router]);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(e.currentTarget);
    try {
      if (register)
        await authApi.register(
          String(form.get("name")).trim(),
          String(form.get("email")).trim(),
          String(form.get("password")),
        );
      else
        await authApi.login(
          String(form.get("email")).trim(),
          String(form.get("password")),
        );
      const profile = await authApi.me();
      localStorage.removeItem("prilavok.mode");
      localStorage.removeItem("prilavok.shop");
      cache.clear();
      dispatch(selectShop(""));
      dispatch(setSession({ mode: "live", profile }));
      router.replace(register ? "/onboarding" : "/");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const enterDemo = async () => {
    setBusy(true);
    await authApi.logout().catch(() => {});
    cache.clear();
    localStorage.setItem("prilavok.mode", "demo");
    localStorage.removeItem("prilavok.shop");
    dispatch(selectShop(""));
    dispatch(setSession({ mode: "demo", profile: demoProfile }));
    router.replace("/");
  };
  return (
    <div className="auth-page">
      <section className="auth-main">
        <Brand />
        <div className="auth-form-wrap">
          <span className="eyebrow">КАБИНЕТ ВЛАДЕЛЬЦА</span>
          <h1>
            {register ? "Начнём с знакомства" : "С возвращением"}
            <span className="orange">.</span>
          </h1>
          <p className="auth-description">
            {register
              ? "Создайте аккаунт и откройте своей пекарне новые возможности."
              : "Ваша пекарня и всё, что нужно для её роста, — здесь."}
          </p>
          <form onSubmit={submit} className="auth-form">
            {register && (
              <label>
                Как вас зовут
                <input
                  name="name"
                  placeholder="Анна Смирнова"
                  required
                  maxLength={200}
                  autoComplete="name"
                />
              </label>
            )}
            <label>
              Электронная почта
              <input
                type="email"
                name="email"
                placeholder="anna@bakery.ru"
                required
                autoComplete="email"
              />
            </label>
            <label>
              Пароль
              <div className="password-field">
                <input
                  name="password"
                  type={visible ? "text" : "password"}
                  placeholder={
                    register ? "Не менее 8 символов" : "Введите пароль"
                  }
                  required
                  minLength={8}
                  maxLength={128}
                  autoComplete={register ? "new-password" : "current-password"}
                />
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={visible ? "Скрыть пароль" : "Показать пароль"}
                  onClick={() => setVisible(!visible)}
                >
                  {visible ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </label>
            {error && (
              <div className="form-error" role="alert">
                {error}
              </div>
            )}
            <Button type="submit" busy={busy}>
              {register ? "Создать аккаунт" : "Войти в кабинет"}
            </Button>
          </form>
          <p className="auth-switch">
            {register ? "Уже есть аккаунт?" : "Ещё нет аккаунта?"}{" "}
            <Link href={register ? "/login" : "/register"}>
              {register ? "Войти" : "Зарегистрироваться"}
            </Link>
          </p>
          <div className="auth-divider">
            <span>или познакомьтесь с Прилавком</span>
          </div>
          <Button variant="secondary" onClick={enterDemo} disabled={busy}>
            <FlaskConical size={17} />
            Открыть демо без регистрации
          </Button>
          <p className="auth-demo-note">
            Тестовая пекарня с каталогом и заказами.
            <br />
            Можно нажимать, менять и пробовать.
          </p>
        </div>
        <div className="auth-bottom">
          <LockKeyhole size={14} />
          Ваше дело в надёжных руках
        </div>
      </section>
      <aside className="auth-story">
        <div className="auth-story-top">
          <span className="story-tag">
            <Sparkles size={14} />
            СВОЁ ДЕЛО. НОВЫЕ ВОЗМОЖНОСТИ.
          </span>
          <h2>
            Вы печёте.
            <br />
            Прилавок
            <br />
            <span>продаёт.</span>
          </h2>
          <p>
            Больше времени для любимого дела.
            <br />
            Меньше забот о заказах.
          </p>
        </div>
        <div className="auth-photo">
          <img src="/images/croissant.jpg" alt="Свежие золотистые круассаны" />
          <div className="photo-shade" />
          <div className="floating-order">
            <span className="floating-icon">
              <ShoppingBag size={21} />
            </span>
            <div>
              <strong>Ещё один хороший день</strong>
              <span>Новый заказ уже оплачен</span>
            </div>
            <span className="order-check">
              <Check size={17} />
            </span>
          </div>
          <div className="floating-sold">
            <CheckCheck size={17} />
            <span>От первого сообщения до самовывоза</span>
          </div>
        </div>
        <div className="story-footer">
          <span>
            Сделано для небольших пекарен
            <br />и больших планов.
          </span>
          <span className="story-seal">
            С теплом,
            <br />
            <strong>прилавок.</strong>
          </span>
        </div>
      </aside>
    </div>
  );
}
