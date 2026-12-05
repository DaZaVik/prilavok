"use client";
import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  Bell,
  BookOpen,
  ChartNoAxesCombined,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Croissant,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  PanelLeftClose,
  Settings2,
  ShoppingBag,
  Store,
  X,
} from "lucide-react";
import { authApi } from "@/lib/api";
import { useOrders, useSession, useShop, useShops } from "@/lib/hooks";
import {
  selectShop,
  setSession,
  toggleMenu,
  useAppDispatch,
} from "@/lib/store";
import { initials } from "@/lib/utils";
import { Brand } from "./brand";
import { Badge, Button, ErrorState, Loading, Modal } from "./ui";

const navigation = [
  { href: "/", label: "Обзор", icon: LayoutDashboard },
  { href: "/orders", label: "Заказы", icon: ShoppingBag },
  { href: "/catalog", label: "Каталог", icon: BookOpen },
  { href: "/inventory", label: "Остатки", icon: Package },
  { href: "/integrations", label: "Интеграции", icon: ChartNoAxesCombined },
];
export function Shell({ children }: { children: ReactNode }) {
  const pathname = usePathname(),
    router = useRouter(),
    dispatch = useAppDispatch(),
    queryClient = useQueryClient();
  const { mode, profile, mobileOpen } = useSession();
  const shops = useShops(),
    shop = useShop();
  const orders = useOrders();
  const [help, setHelp] = useState(false),
    [notifications, setNotifications] = useState(false),
    [profileOpen, setProfileOpen] = useState(false);
  const fresh = orders.data?.filter((o) => o.status === "paid").length || 0;
  const ready = orders.data?.filter((o) => o.status === "ready").length || 0;
  useEffect(() => {
    if (mode === "guest") router.replace("/login");
  }, [mode, router]);
  useEffect(() => {
    if (shops.data && !shops.data.length && pathname !== "/onboarding")
      router.replace("/onboarding");
  }, [shops.data, pathname, router]);
  useEffect(() => {
    dispatch(toggleMenu(false));
    setNotifications(false);
    setProfileOpen(false);
  }, [pathname, dispatch]);
  useEffect(() => {
    if (shop) {
      dispatch(selectShop(shop.id));
      localStorage.setItem("prilavok.shop", shop.id);
    }
  }, [shop, dispatch]);
  useEffect(() => {
    if (!mobileOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [mobileOpen]);
  const logout = async () => {
    try {
      await authApi.logout();
    } catch {
      if (mode === "live") {
        toast.error(
          "Не удалось выйти из аккаунта. Проверьте соединение и попробуйте ещё раз.",
        );
        return;
      }
    }
    localStorage.removeItem("prilavok.mode");
    localStorage.removeItem("prilavok.shop");
    queryClient.clear();
    dispatch(selectShop(""));
    dispatch(setSession({ mode: "guest", profile: null }));
    router.replace("/login");
  };
  if (mode === "loading" || mode === "guest")
    return (
      <div className="full-loading">
        <Brand />
        <Loading text="Открываем вашу пекарню…" />
      </div>
    );
  const label =
    navigation.find((n) => n.href === pathname)?.label || "Мой магазин";
  return (
    <div className="app-shell">
      {mobileOpen && (
        <button
          className="sidebar-scrim"
          aria-label="Закрыть меню"
          onClick={() => dispatch(toggleMenu(false))}
        />
      )}
      <aside className={`sidebar ${mobileOpen ? "is-open" : ""}`}>
        <div className="sidebar-brand">
          <Brand />
          <button
            className="icon-btn mobile-only"
            aria-label="Закрыть меню"
            onClick={() => dispatch(toggleMenu(false))}
          >
            <PanelLeftClose size={20} />
          </button>
        </div>
        <div className="shop-switch">
          <span className="shop-avatar">
            <Store size={20} />
          </span>
          <div>
            <span className="tiny-label">ВАША ПЕКАРНЯ</span>
            <select
              aria-label="Выбрать магазин"
              value={shop?.id || ""}
              onChange={(e) => {
                if (e.target.value === "new") router.push("/onboarding?new=1");
                else {
                  dispatch(selectShop(e.target.value));
                  localStorage.setItem("prilavok.shop", e.target.value);
                }
              }}
            >
              {!shops.data?.length && <option value="">Новый магазин</option>}
              {shops.data?.map((s) => (
                <option value={s.id} key={s.id}>
                  {s.name}
                </option>
              ))}
              <option value="new">+ Добавить магазин</option>
            </select>
          </div>
          <ChevronDown size={15} />
        </div>
        <span className="nav-caption">РАБОЧЕЕ ПРОСТРАНСТВО</span>
        <nav aria-label="Главная навигация">
          {navigation.map(({ href, label, icon: Icon }) => (
            <Link
              href={href}
              key={href}
              className={`nav-link ${pathname === href ? "active" : ""}`}
              aria-current={pathname === href ? "page" : undefined}
            >
              <Icon size={20} strokeWidth={1.7} />
              <span>{label}</span>
              {href === "/orders" && fresh > 0 && (
                <span className="nav-count">{fresh}</span>
              )}
            </Link>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-note">
            <span className="note-icon">
              <Croissant size={24} strokeWidth={1.5} />
            </span>
            <strong>Вы печёте. Мы продаём.</strong>
            <p>
              Ваш ИИ-продавец принимает заказы, пока вы заняты любимым делом.
            </p>
            <Link href="/integrations">
              Мои каналы продаж <ChevronRight size={15} />
            </Link>
          </div>
          <Link
            className={`nav-link ${pathname === "/onboarding" ? "active" : ""}`}
            href="/onboarding"
          >
            <Settings2 size={19} />
            <span>Мой магазин</span>
          </Link>
          <button className="nav-link" onClick={() => setHelp(true)}>
            <CircleHelp size={19} />
            <span>Как это работает</span>
          </button>
          <div className="sidebar-footer">
            <span className="connection-dot" />
            Прилавок для бизнеса<span>© 2026</span>
          </div>
        </div>
      </aside>
      <div className="app-main">
        <header className="topbar">
          <div className="breadcrumbs">
            <button
              className="icon-btn mobile-only"
              aria-label="Открыть меню"
              onClick={() => dispatch(toggleMenu(true))}
            >
              <Menu size={22} />
            </button>
            <span className="breadcrumb-store">Личный кабинет</span>
            <ChevronRight className="breadcrumb-store" size={14} />
            <span>{label}</span>
          </div>
          <div className="topbar-actions">
            {mode === "demo" && <Badge tone="orange">Деморежим</Badge>}
            <div className="popover-anchor">
              <button
                className="icon-btn notification-btn"
                aria-label="Уведомления"
                onClick={() => {
                  setNotifications(!notifications);
                  setProfileOpen(false);
                }}
              >
                <Bell size={20} />
                {fresh > 0 && <i />}
              </button>
              {notifications && (
                <div className="popover">
                  <div className="popover-heading">
                    <strong>Ваша пекарня</strong>
                    <button
                      className="icon-btn"
                      aria-label="Закрыть уведомления"
                      onClick={() => setNotifications(false)}
                    >
                      <X size={16} />
                    </button>
                  </div>
                  <Link href="/orders" onClick={() => setNotifications(false)}>
                    <span className="notification-icon">
                      <ShoppingBag size={18} />
                    </span>
                    <div>
                      <strong>
                        {fresh ? `${fresh} новых заказа` : "Новых заказов нет"}
                      </strong>
                      <p>
                        {fresh
                          ? "Оплачены и ждут принятия"
                          : "Новые заказы появятся здесь"}
                      </p>
                    </div>
                  </Link>
                  <Link href="/orders" onClick={() => setNotifications(false)}>
                    <span className="notification-icon green">
                      <Package size={18} />
                    </span>
                    <div>
                      <strong>Готовы к выдаче: {ready}</strong>
                      <p>Проверьте код при самовывозе</p>
                    </div>
                  </Link>
                </div>
              )}
            </div>
            <span className="topbar-divider" />
            <div className="popover-anchor">
              <button
                className="profile-button"
                onClick={() => {
                  setProfileOpen(!profileOpen);
                  setNotifications(false);
                }}
                aria-label="Меню аккаунта"
              >
                <span className="avatar">
                  {initials(profile?.full_name || "Владелец")}
                </span>
                <span className="profile-text">
                  <strong>{profile?.full_name.split(" ")[0]}</strong>
                  <span>Владелец</span>
                </span>
                <ChevronDown size={14} />
              </button>
              {profileOpen && (
                <div className="popover profile-popover">
                  <div className="profile-details">
                    <strong>{profile?.full_name}</strong>
                    <p>{profile?.email}</p>
                  </div>
                  <Link href="/onboarding">
                    <Store size={16} />
                    Настройки магазина
                  </Link>
                  <button onClick={logout}>
                    <LogOut size={16} />
                    Выйти из аккаунта
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>
        <main className="page-content">
          {shops.isError ? (
            <ErrorState error={shops.error} retry={() => shops.refetch()} />
          ) : shops.isPending ? (
            <Loading />
          ) : (
            children
          )}
        </main>
        <footer className="page-footer">
          <span>С заботой о вашем деле</span>
          <span className="footer-wordmark">прилавок.</span>
        </footer>
      </div>
      {help && (
        <Modal
          title="Продавать проще, чем кажется"
          description="Прилавок помогает принимать заказы из MAX и через ИИ-агентов."
          onClose={() => setHelp(false)}
        >
          <div className="help-steps">
            {[
              [
                Store,
                "Подключите пекарню",
                "Укажите адрес самовывоза и добавьте ассортимент.",
              ],
              [
                Package,
                "Установите дневные лимиты",
                "Бот предлагает только доступные товары на выбранную дату.",
              ],
              [
                ShoppingBag,
                "Принимайте заказы",
                "Новый → Готовится → Готов к выдаче. Для выдачи попросите код покупателя.",
              ],
            ].map(([Icon, title, text], i) => {
              const Component = Icon as typeof Store;
              return (
                <div key={i}>
                  <span>
                    <Component size={21} />
                  </span>
                  <div>
                    <strong>{title as string}</strong>
                    <p>{text as string}</p>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="modal-footer">
            <Button onClick={() => setHelp(false)}>Всё понятно</Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
