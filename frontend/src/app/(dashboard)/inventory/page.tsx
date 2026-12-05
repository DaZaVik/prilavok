"use client";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  CirclePause,
  Package,
  Save,
  ShoppingBag,
  UnlockKeyhole,
} from "lucide-react";
import { toast } from "sonner";
import {
  useApi,
  useInventory,
  useProducts,
  useSession,
  useShop,
} from "@/lib/hooks";
import type { Product, Stock } from "@/lib/types";
import { formatDate, shiftDate, today } from "@/lib/utils";
import {
  Badge,
  Button,
  DataTable,
  ErrorState,
  Loading,
  Modal,
  PageHeading,
  ProductImage,
  SearchInput,
} from "@/components/ui";

type Row = Stock & { product: Product };
const DraftContext = createContext<{
  drafts: Record<string, number>;
  setDrafts: Dispatch<SetStateAction<Record<string, number>>>;
  disabled: boolean;
} | null>(null);
function StockLimit({ row }: { row: Row }) {
  const { drafts, setDrafts, disabled } = useContext(DraftContext)!;
  const draft = drafts[row.product_id] ?? row.daily_limit;
  const value = Number.isNaN(draft) ? "" : String(draft);
  const minimum = row.sold_quantity + row.reserved_quantity;
  return (
    <input
      className={`stock-input ${value === "" || Number(value) < minimum ? "invalid" : ""}`}
      type="number"
      aria-label={`Лимит ${row.product.name}`}
      min={minimum}
      max="2147483647"
      step="1"
      value={value}
      disabled={disabled}
      onChange={(e) => {
        const val = e.target.valueAsNumber;
        setDrafts((prev) => {
          const next = { ...prev };
          if (val === row.daily_limit) delete next[row.product_id];
          else next[row.product_id] = val;
          return next;
        });
      }}
    />
  );
}
export default function InventoryPage() {
  const shop = useShop(),
    api = useApi(),
    { mode } = useSession(),
    cache = useQueryClient();
  const [day, setDay] = useState(() => today()),
    [search, setSearch] = useState(""),
    [drafts, setDrafts] = useState<Record<string, number>>({}),
    [confirmClose, setConfirmClose] = useState(false);
  const inventory = useInventory(day),
    products = useProducts();
  useEffect(() => {
    if (shop) setDay(today(shop.timezone));
  }, [shop?.id, shop?.timezone]);
  useEffect(() => {
    setDrafts({});
  }, [day, shop?.id]);
  const rows = useMemo(
    () =>
      (inventory.data || [])
        .map((stock) => ({
          ...stock,
          product: products.data?.find((p) => p.id === stock.product_id)!,
        }))
        .filter((r) => r.product),
    [inventory.data, products.data],
  );
  const visible = rows.filter((r) =>
    `${r.product.name} ${r.product.sku}`
      .toLowerCase()
      .includes(search.toLowerCase()),
  );
  const readOnly = day < today(shop?.timezone),
    allClosed =
      rows.length > 0 && rows.every((r) => r.is_closed || !r.product.is_active);
  const invalidate = () =>
    cache.invalidateQueries({ queryKey: [mode, shop?.id, "inventory"] });
  const save = useMutation({
    mutationFn: async () => {
      let count = 0;
      try {
        for (const [id, limit] of Object.entries(drafts)) {
          await api.saveStock(shop!.id, id, day, { daily_limit: limit });
          count++;
        }
      } catch (err) {
        throw new Error(
          `Сохранено ${count} из ${Object.keys(drafts).length} изменений. ${(err as Error).message}`,
        );
      }
    },
    onSuccess: () => {
      setDrafts({});
      invalidate();
      toast.success("Лимиты сохранены");
    },
    onError: (err) => {
      invalidate();
      toast.error(err.message);
    },
  });
  const toggle = useMutation({
    mutationFn: (row: Row) =>
      api.saveStock(shop!.id, row.product_id, day, {
        is_closed: !row.is_closed,
      }),
    onSuccess: () => invalidate(),
    onError: (err) => toast.error(err.message),
  });
  const bulk = useMutation({
    mutationFn: async (close: boolean) => {
      let done = 0;
      try {
        for (const row of rows.filter((r) => r.product.is_active)) {
          await api.saveStock(shop!.id, row.product_id, day, {
            is_closed: close,
          });
          done++;
        }
      } catch (err) {
        throw new Error(`Обновлено ${done} товаров. ${(err as Error).message}`);
      }
    },
    onSuccess: (_, close) => {
      invalidate();
      setConfirmClose(false);
      toast.success(
        close ? "Продажи на выбранную дату закрыты" : "Продажи снова открыты",
      );
    },
    onError: (err) => {
      invalidate();
      setConfirmClose(false);
      toast.error(err.message);
    },
  });
  const pending = save.isPending || toggle.isPending || bulk.isPending;
  const dirty = Object.entries(drafts).length,
    invalid = Object.entries(drafts).some(
      ([id, limit]) =>
        !Number.isInteger(limit) ||
        limit > 2147483647 ||
        limit <
          (rows.find((r) => r.product_id === id)?.sold_quantity || 0) +
            (rows.find((r) => r.product_id === id)?.reserved_quantity || 0),
    );
  const columns = useMemo<ColumnDef<Row, unknown>[]>(
    () => [
      {
        id: "name",
        accessorFn: (r) => r.product.name,
        header: "Товар",
        cell: ({ row: { original: r } }) => (
          <div className="product-cell">
            <ProductImage product={r.product} />
            <span>
              <strong>{r.product.name}</strong>
              <small>
                {r.product.is_active
                  ? r.product.category || r.product.sku
                  : "Скрыт в каталоге"}
              </small>
            </span>
          </div>
        ),
      },
      {
        accessorKey: "daily_limit",
        header: "Лимит, шт.",
        cell: ({ row: { original: r } }) => <StockLimit row={r} />,
      },
      {
        accessorKey: "reserved_quantity",
        header: "В резерве",
        cell: ({ row }) => (
          <span className="muted">{row.original.reserved_quantity}</span>
        ),
      },
      {
        accessorKey: "sold_quantity",
        header: "Продано",
        cell: ({ row }) => row.original.sold_quantity,
      },
      {
        accessorKey: "available_quantity",
        header: "Доступно",
        cell: ({ row: { original: r } }) => (
          <span
            className={`stock-available ${r.available_quantity <= 5 ? "low" : ""}`}
          >
            {r.product.is_active && !r.is_closed ? r.available_quantity : 0}{" "}
            <small>шт.</small>
          </span>
        ),
      },
      {
        accessorKey: "is_closed",
        header: "Продажи",
        cell: ({ row: { original: r } }) => (
          <button
            className="status-toggle"
            aria-label={`${r.is_closed ? "Открыть" : "Закрыть"} продажи ${r.product.name}`}
            disabled={readOnly || pending || !r.product.is_active}
            onClick={() => toggle.mutate(r)}
          >
            <span
              className={`switch ${!r.is_closed && r.product.is_active ? "on" : ""}`}
            />
            <span>
              {r.is_closed || !r.product.is_active ? "Закрыты" : "Открыты"}
            </span>
          </button>
        ),
      },
    ],
    [readOnly, pending, toggle.mutate],
  );
  if (inventory.isError || products.isError)
    return (
      <ErrorState
        error={inventory.error || products.error}
        retry={() => {
          inventory.refetch();
          products.refetch();
        }}
      />
    );
  return (
    <>
      <PageHeading
        eyebrow="КАЖДЫЙ ДЕНЬ — СВЕЖЕЕ"
        title="Остатки"
        description="Планируйте выпечку. Покупатели увидят только доступное."
        actions={
          <Button
            variant={allClosed ? "secondary" : "danger"}
            disabled={!rows.length || readOnly || pending}
            busy={bulk.isPending}
            onClick={() =>
              allClosed ? bulk.mutate(false) : setConfirmClose(true)
            }
          >
            {allClosed ? (
              <UnlockKeyhole size={17} />
            ) : (
              <CirclePause size={17} />
            )}
            {allClosed ? "Открыть продажи" : "Закрыть продажи на дату"}
          </Button>
        }
      />
      <div className="inventory-date-bar">
        <div className="date-navigation">
          <button
            className="icon-btn"
            aria-label="Предыдущий день"
            onClick={() => setDay(shiftDate(day, -1))}
          >
            <ChevronLeft size={19} />
          </button>
          <label className="date-picker">
            <CalendarDays size={18} />
            <input
              type="date"
              aria-label="Дата остатков"
              value={day}
              onChange={(e) => e.target.value && setDay(e.target.value)}
            />
          </label>
          <button
            className="icon-btn"
            aria-label="Следующий день"
            onClick={() => setDay(shiftDate(day, 1))}
          >
            <ChevronRight size={19} />
          </button>
          <button
            className={`today-button ${day === today(shop?.timezone) ? "selected" : ""}`}
            onClick={() => setDay(today(shop?.timezone))}
          >
            Сегодня
          </button>
        </div>
        <span className="date-bar-label">
          {formatDate(day, { weekday: "long", day: "numeric", month: "long" })}
          {allClosed && <Badge tone="red">Продажи закрыты</Badge>}
          {readOnly && <Badge>Только просмотр</Badge>}
        </span>
      </div>
      <div className="inventory-stats">
        {[
          {
            label: "Общий лимит",
            value: rows
              .filter((r) => r.product.is_active)
              .reduce((s, r) => s + r.daily_limit, 0),
            icon: Package,
            color: "orange",
          },
          {
            label: "Продано",
            value: rows.reduce((s, r) => s + r.sold_quantity, 0),
            icon: ShoppingBag,
            color: "blue",
          },
          {
            label: "Доступно к заказу",
            value: rows
              .filter((r) => r.product.is_active)
              .reduce((s, r) => s + r.available_quantity, 0),
            icon: Check,
            color: "green",
          },
        ].map(({ label, value, icon: Icon, color }) => (
          <div className="inventory-stat" key={label}>
            <span className={`stat-icon ${color}`}>
              <Icon size={20} />
            </span>
            <div>
              <span>{label}</span>
              <strong>
                {value}
                <small>шт.</small>
              </strong>
            </div>
          </div>
        ))}
      </div>
      <section className="panel">
        <div className="table-toolbar">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Найти товар"
          />
          <span className="muted toolbar-caption">
            Резерв удерживается до подтверждения оплаты
          </span>
        </div>
        {inventory.isPending || products.isPending ? (
          <Loading />
        ) : (
          <DraftContext.Provider
            value={{ drafts, setDrafts, disabled: readOnly || pending }}
          >
            <DataTable
              data={visible}
              columns={columns}
              emptyTitle={
                search ? "Ничего не найдено" : "Добавьте товары в каталог"
              }
              emptyText={
                search
                  ? "Попробуйте другой запрос."
                  : "Здесь появятся их лимиты и остатки на выбранную дату."
              }
            />
          </DraftContext.Provider>
        )}
      </section>
      <div className="stock-save-bar">
        <p>
          {dirty ? (
            <>
              <span className="unsaved-dot" />
              Несохранённых изменений: {dirty}
            </>
          ) : (
            "Лимиты по умолчанию берутся из каталога. Изменения действуют только на выбранную дату."
          )}
        </p>
        <Button
          disabled={!dirty || invalid || pending || readOnly}
          busy={save.isPending}
          onClick={() => save.mutate()}
        >
          <Save size={16} />
          Сохранить лимиты
        </Button>
      </div>
      {invalid && (
        <div className="form-error">
          Лимит должен быть целым числом и не меньше суммы проданных и
          зарезервированных товаров.
        </div>
      )}
      {confirmClose && (
        <Modal
          title="Закрыть продажи на дату?"
          description={formatDate(day)}
          onClose={() => setConfirmClose(false)}
        >
          <div className="modal-body">
            <p>
              Все активные товары станут недоступны для новых заказов на эту
              дату. Уже оплаченные заказы сохранятся.
            </p>
            <p className="muted mt-3">
              Продажи можно открыть снова в любой момент.
            </p>
          </div>
          <div className="modal-footer">
            <Button
              variant="secondary"
              onClick={() => setConfirmClose(false)}
              disabled={bulk.isPending}
            >
              Отмена
            </Button>
            <Button
              variant="danger"
              busy={bulk.isPending}
              onClick={() => bulk.mutate(true)}
            >
              Закрыть продажи
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}
