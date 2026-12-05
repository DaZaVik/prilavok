"use client";
import Link from "next/link";
import {
  Copy,
  CreditCard,
  ExternalLink,
  Info,
  Link2,
  MessageCircle,
  Settings2,
  ShieldCheck,
  Store,
} from "lucide-react";
import { toast } from "sonner";
import { useSession, useShop } from "@/lib/hooks";
import { Badge, Loading, PageHeading } from "./ui";

export function PaymentConnection() {
  return (
    <div className="payment-connection">
      <span className="yookassa-large">
        Ю<span>касса</span>
      </span>
      <Badge>Скоро</Badge>
      <h3>Оплата — прямо в диалоге</h3>
      <p>
        Покупатель оплачивает заказ через ЮKassa, а вы видите подтверждение в
        кабинете.
      </p>
      <div className="integration-note">
        <Info size={18} />
        <div>
          <strong>Подключение скоро появится</strong>
          <p>
            Сейчас можно настроить магазин и каталог. Реквизиты ЮKassa можно
            будет добавить здесь после запуска приёма платежей.
          </p>
        </div>
      </div>
      <a
        className="btn btn-secondary"
        href="https://yookassa.ru"
        target="_blank"
        rel="noreferrer"
      >
        Личный кабинет ЮKassa
        <ExternalLink size={15} />
      </a>
      <p className="secure-note">
        <ShieldCheck size={15} />
        Реквизиты пока не запрашиваются
      </p>
    </div>
  );
}
export default function Integrations() {
  const shop = useShop(),
    { mode } = useSession();
  if (!shop) return <Loading />;
  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success("Ссылка скопирована");
    } catch {
      toast.error("Не удалось скопировать. Выделите ссылку вручную.");
    }
  };
  return (
    <>
      <PageHeading
        eyebrow="ПУСТЬ ПОКУПАТЕЛИ ВАС НАЙДУТ"
        title="Интеграции"
        description="Подключайте каналы. Прилавок позаботится об остальном."
        actions={
          <Link className="btn btn-secondary" href="/onboarding">
            <Settings2 size={17} />
            Настройки магазина
          </Link>
        }
      />
      <div className="integration-intro">
        <span className="integration-intro-icon">
          <Link2 size={25} />
        </span>
        <div>
          <strong>Один каталог. Все ваши каналы.</strong>
          <p>
            Товары, цены и остатки синхронизированы. Заказ из любого канала
            появляется в общем списке.
          </p>
        </div>
      </div>
      <div className="integration-grid">
        {[
          {
            title: "Бот в MAX",
            label: "МЕССЕНДЖЕР",
            icon: MessageCircle,
            color: "max-icon",
            url: shop.bot_url,
            description:
              "Ваш ИИ-продавец в мессенджере. Помогает выбрать выпечку, оформить заказ и получить код самовывоза.",
            placeholder: "Ссылка на бота пока не настроена",
            note: "Ссылка появится, когда команда подключит MAX-бота к платформе. Параметр магазина добавляется автоматически.",
          },
          {
            title: "Внешние ИИ-агенты",
            label: "MCP-СЕРВЕР",
            icon: Link2,
            color: "mcp-icon",
            url: shop.mcp_url,
            description:
              "Откройте пекарню для ИИ-ассистентов. Агенты смогут предложить ваш ассортимент и оформить заказ по общим правилам.",
            placeholder: "Адрес MCP пока не настроен",
            note: "Адрес появится после настройки MCP-сервера на платформе. У каждого магазина будет своя ссылка.",
          },
        ].map(
          ({
            title,
            label,
            icon: Icon,
            color,
            url,
            description,
            placeholder,
            note,
          }) => (
            <section className="panel integration-card" key={title}>
              <div className="integration-card-top">
                <span className={`channel-icon ${color}`}>
                  <Icon size={28} />
                </span>
                <Badge tone={url ? "green" : "gray"}>
                  {url ? "Настроен" : "Не настроен"}
                </Badge>
              </div>
              <span className="eyebrow">{label}</span>
              <h2>{title}</h2>
              <p>{description}</p>
              <label className="connection-link-label">
                {label === "МЕССЕНДЖЕР"
                  ? "Ссылка для покупателей"
                  : "Адрес MCP"}
                <div className="connection-link">
                  <input
                    readOnly
                    aria-label={
                      label === "МЕССЕНДЖЕР" ? "Ссылка MAX" : "Адрес MCP"
                    }
                    value={url || ""}
                    placeholder={placeholder}
                  />
                  <button
                    className="icon-btn"
                    aria-label={`Скопировать ${title}`}
                    onClick={() => url && copy(url)}
                    disabled={!url}
                  >
                    <Copy size={17} />
                  </button>
                </div>
              </label>
              {url ? (
                <a
                  href={url}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-secondary"
                >
                  {label === "МЕССЕНДЖЕР"
                    ? "Открыть бота"
                    : "Открыть адрес MCP"}
                  <ExternalLink size={15} />
                </a>
              ) : (
                <div className="integration-setup-note">
                  <Info size={16} />
                  <p>{note}</p>
                </div>
              )}
            </section>
          ),
        )}
      </div>
      <section className="panel payment-panel">
        <div>
          <span className="eyebrow">ПРИЁМ ОПЛАТЫ</span>
          <h2>
            Покупателю — удобно.
            <br />
            Вам — спокойно.
          </h2>
          <p>
            Подтверждённая оплата, точная сумма заказа
            <br />и один платёж при повторном нажатии.
          </p>
          <div className="payment-features">
            <span>
              <ShieldCheck size={18} />
              Безопасный платёж
            </span>
            <span>
              <CreditCard size={18} />
              Прямо на счёт магазина
            </span>
            <span>
              <Store size={18} />
              Отдельное подключение для каждой точки
            </span>
          </div>
        </div>
        <PaymentConnection />
      </section>
      {mode === "demo" && (
        <p className="page-hint">
          <Info size={15} />
          Это демонстрационный магазин. Состояние реальных интеграций доступно
          после входа в аккаунт.
        </p>
      )}
    </>
  );
}
