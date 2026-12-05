"use client";
import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  BookOpen,
  Check,
  CheckCircle2,
  CreditCard,
  MapPin,
  Plus,
  Store,
  Upload,
  Wheat,
} from "lucide-react";
import { toast } from "sonner";
import { useApi, useProducts, useSession, useShop } from "@/lib/hooks";
import { selectShop, useAppDispatch } from "@/lib/store";
import type { Shop } from "@/lib/types";
import { Button, PageHeading } from "./ui";
import { ImportCatalog } from "./catalog";
import { PaymentConnection } from "./integrations";

export default function Onboarding() {
  const shop = useShop(),
    api = useApi(),
    { mode } = useSession(),
    cache = useQueryClient(),
    dispatch = useAppDispatch(),
    router = useRouter(),
    params = useSearchParams();
  const [step, setStep] = useState(0),
    [createdId, setCreatedId] = useState(""),
    [error, setError] = useState(""),
    [importOpen, setImportOpen] = useState(false);
  const creating = !shop || (params.get("new") === "1" && !createdId);
  const current = creating ? undefined : shop;
  const products = useProducts();
  const mutation = useMutation({
    mutationFn: (input: Partial<Shop>) =>
      creating ? api.createShop(input) : api.updateShop(current!.id, input),
    onSuccess: (saved) => {
      cache.setQueryData<Shop[]>([mode, "shops"], (previous) =>
        previous?.some((s) => s.id === saved.id)
          ? previous.map((s) => (s.id === saved.id ? saved : s))
          : [...(previous || []), saved],
      );
      cache.invalidateQueries({ queryKey: [mode, "shops"] });
      dispatch(selectShop(saved.id));
      localStorage.setItem("prilavok.shop", saved.id);
      if (creating) setCreatedId(saved.id);
      setStep(1);
      setError("");
      toast.success(creating ? "Пекарня добавлена" : "Настройки сохранены");
    },
    onError: (err) => setError(err.message),
  });
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    mutation.mutate({
      name: String(f.get("name")).trim(),
      description: String(f.get("description")),
      pickup_address: String(f.get("address")).trim(),
      timezone: String(f.get("timezone")),
      is_active: f.get("active") === "on",
    });
  };
  const steps = [
    { label: "О пекарне", text: "Название и самовывоз", icon: Store },
    { label: "Приём оплаты", text: "Подключение ЮKassa", icon: CreditCard },
    { label: "Ассортимент", text: "Первый каталог", icon: BookOpen },
  ];
  return (
    <>
      <PageHeading
        eyebrow="МЕСТО, ГДЕ НАЧИНАЕТСЯ ВКУСНОЕ"
        title={creating ? "Подключим вашу пекарню" : "Мой магазин"}
        description={
          creating
            ? "Несколько простых шагов — и вы ближе к первым заказам."
            : "Ваша пекарня, её история и всё для удобных продаж."
        }
        actions={
          !creating ? (
            <Link
              className="btn btn-secondary"
              href="/onboarding?new=1"
              onClick={() => {
                setStep(0);
                setCreatedId("");
              }}
            >
              <Plus size={17} />
              Добавить магазин
            </Link>
          ) : undefined
        }
      />
      <div className="onboarding-layout">
        <aside className="onboarding-sidebar">
          {steps.map(({ label, text, icon: Icon }, i) => (
            <button
              key={label}
              className={`onboarding-step ${step === i ? "active" : ""} ${step > i ? "done" : ""}`}
              disabled={creating && i > 0}
              onClick={() => setStep(i)}
            >
              <span className="step-icon">
                {step > i ? <Check size={20} /> : <Icon size={20} />}
              </span>
              <div>
                <strong>{label}</strong>
                <p>{text}</p>
              </div>
            </button>
          ))}
          <div className="onboarding-aside-note">
            <Wheat size={36} strokeWidth={1.3} />
            <h3>
              Большое начинается
              <br />с малого.
            </h3>
            <p>
              Добавьте пекарню, расскажите о своём хлебе — и дайте покупателям
              вас найти.
            </p>
          </div>
        </aside>
        <section className="panel onboarding-panel">
          {step === 0 && (
            <form onSubmit={submit} key={creating ? "new" : current?.id}>
              <div className="onboarding-panel-heading">
                <span className="section-icon">
                  <Store size={23} />
                </span>
                <div>
                  <h2>Расскажите о пекарне</h2>
                  <p>Так покупатели узнают, у кого заказывают.</p>
                </div>
              </div>
              <div className="onboarding-fields">
                <label>
                  Название пекарни
                  <input
                    name="name"
                    placeholder="Например, Тёплый хлеб"
                    required
                    maxLength={200}
                    defaultValue={current?.name}
                  />
                </label>
                <label>
                  Описание
                  <textarea
                    name="description"
                    placeholder="Что вы печёте и почему это стоит попробовать?"
                    rows={4}
                    maxLength={10000}
                    defaultValue={current?.description || ""}
                  />
                  <span className="field-hint">
                    Это описание поможет ИИ-продавцу рассказать о вас.
                  </span>
                </label>
                <label>
                  Адрес самовывоза
                  <div className="input-with-icon">
                    <MapPin size={18} />
                    <input
                      name="address"
                      placeholder="Город, улица, дом"
                      required
                      maxLength={500}
                      defaultValue={current?.pickup_address}
                    />
                  </div>
                  <span className="field-hint">
                    Укажите полный адрес, по которому можно забрать заказ.
                  </span>
                </label>
                <label>
                  Часовой пояс
                  <select
                    name="timezone"
                    defaultValue={current?.timezone || "Europe/Moscow"}
                  >
                    {[
                      ...new Set([
                        "Europe/Moscow",
                        "Europe/Kaliningrad",
                        "Europe/Samara",
                        "Asia/Yekaterinburg",
                        "Asia/Novosibirsk",
                        "Asia/Krasnoyarsk",
                        "Asia/Irkutsk",
                        "Asia/Vladivostok",
                        ...(current?.timezone ? [current.timezone] : []),
                      ]),
                    ].map((zone) => (
                      <option value={zone} key={zone}>
                        {zone === "Europe/Moscow"
                          ? "Москва · UTC+3"
                          : zone === "Asia/Yekaterinburg"
                            ? "Екатеринбург · UTC+5"
                            : zone === "Asia/Novosibirsk"
                              ? "Новосибирск · UTC+7"
                              : zone}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="checkbox-field">
                  <input
                    name="active"
                    type="checkbox"
                    defaultChecked={current?.is_active ?? true}
                  />
                  <span>Магазин открыт для покупателей</span>
                </label>
                {error && (
                  <div className="form-error" role="alert">
                    {error}
                  </div>
                )}
              </div>
              <div className="onboarding-panel-footer">
                <span>Изменить данные можно в любой момент</span>
                <Button type="submit" busy={mutation.isPending}>
                  {creating ? "Создать магазин" : "Сохранить и продолжить"}
                </Button>
              </div>
            </form>
          )}
          {step === 1 && (
            <>
              <div className="onboarding-panel-heading">
                <span className="section-icon">
                  <CreditCard size={23} />
                </span>
                <div>
                  <h2>Подключение платежей</h2>
                  <p>Чтобы каждый заказ был оплачен заранее.</p>
                </div>
              </div>
              <div className="onboarding-payment">
                <PaymentConnection />
              </div>
              <div className="onboarding-panel-footer">
                <Button variant="ghost" onClick={() => setStep(0)}>
                  Назад
                </Button>
                <Button onClick={() => setStep(2)}>
                  Продолжить без подключения
                </Button>
              </div>
            </>
          )}
          {step === 2 && (
            <>
              <div className="onboarding-panel-heading">
                <span className="section-icon">
                  <BookOpen size={23} />
                </span>
                <div>
                  <h2>Добавьте что-нибудь вкусное</h2>
                  <p>Ваш каталог — начало каждого хорошего заказа.</p>
                </div>
              </div>
              <div className="onboarding-catalog">
                <span className="onboarding-catalog-icon">
                  <Wheat size={42} strokeWidth={1.3} />
                </span>
                {products.data?.length ? (
                  <>
                    <h3>В каталоге {products.data.length} товаров</h3>
                    <p>
                      Можете дополнить ассортимент сейчас
                      <br />
                      или вернуться к этому позже.
                    </p>
                  </>
                ) : (
                  <>
                    <h3>Ваша витрина ждёт первых товаров</h3>
                    <p>
                      Загрузите Excel или CSV с ассортиментом.
                      <br />
                      Или добавьте каждый товар вручную в каталоге.
                    </p>
                  </>
                )}
                <Button onClick={() => setImportOpen(true)} disabled={!shop}>
                  <Upload size={17} />
                  Загрузить каталог
                </Button>
                <Link className="text-link" href="/catalog">
                  Добавить товары вручную
                </Link>
                <p className="field-hint">
                  CSV или XLSX · до 5 МБ · до 1 000 товаров
                </p>
              </div>
              <div className="onboarding-panel-footer">
                <Button variant="ghost" onClick={() => setStep(1)}>
                  Назад
                </Button>
                <Button onClick={() => router.push("/")}>
                  <CheckCircle2 size={17} />
                  Перейти в кабинет
                </Button>
              </div>
            </>
          )}
        </section>
      </div>
      {importOpen && <ImportCatalog onClose={() => setImportOpen(false)} />}
    </>
  );
}
