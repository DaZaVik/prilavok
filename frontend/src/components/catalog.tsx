"use client";
import { useMemo, useRef, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import {
  Download,
  FileSpreadsheet,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  Upload,
  Wheat,
} from "lucide-react";
import { toast } from "sonner";
import { useApi, useProducts, useSession, useShop } from "@/lib/hooks";
import type { Product, ProductInput } from "@/lib/types";
import { download, money } from "@/lib/utils";
import {
  Badge,
  Button,
  DataTable,
  Empty,
  ErrorState,
  Loading,
  Modal,
  PageHeading,
  ProductImage,
  SearchInput,
} from "./ui";

export function ImportCatalog({
  onClose,
  onDone,
}: {
  onClose: () => void;
  onDone?: () => void;
}) {
  const [file, setFile] = useState<File | null>(null),
    [error, setError] = useState("");
  const ref = useRef<HTMLInputElement>(null),
    api = useApi(),
    shop = useShop(),
    cache = useQueryClient();
  const mutation = useMutation({
    mutationFn: () => api.importProducts(shop!.id, file!),
    onSuccess: (result) => {
      cache.invalidateQueries();
      toast.success(
        `Каталог обновлён: добавлено ${result.created}, обновлено ${result.updated}`,
      );
      onDone?.();
      onClose();
    },
    onError: (err) => setError(err.message),
  });
  const select = (f?: File) => {
    if (!f) return;
    setError("");
    if (!/\.(csv|xlsx)$/i.test(f.name) || f.size > 5 * 1024 * 1024) {
      setError("Выберите CSV или XLSX размером до 5 МБ.");
      return;
    }
    setFile(f);
  };
  return (
    <Modal
      title="Импорт каталога"
      description="Загрузите ассортимент из таблицы — без ручного ввода."
      onClose={onClose}
    >
      <div className="modal-body">
        <input
          ref={ref}
          type="file"
          className="sr-only"
          accept=".csv,.xlsx"
          onChange={(e) => select(e.target.files?.[0])}
        />
        <button
          className={`upload-zone ${file ? "has-file" : ""}`}
          onClick={() => ref.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            select(e.dataTransfer.files[0]);
          }}
        >
          <span>
            <FileSpreadsheet size={28} strokeWidth={1.5} />
          </span>
          <strong>{file ? file.name : "Перетащите файл сюда"}</strong>
          <p>
            {file
              ? `${(file.size / 1024).toFixed(1)} КБ · Нажмите, чтобы заменить`
              : "или нажмите, чтобы выбрать на устройстве"}
          </p>
          <small>Excel (.xlsx) или CSV · до 5 МБ · до 1 000 товаров</small>
        </button>
        <div className="info-box">
          <strong>Что должно быть в таблице</strong>
          <p>
            <code>sku</code> — артикул, <code>name</code> — название,
            <br />
            <code>price</code> — цена, <code>daily_limit</code> — дневной лимит.
          </p>
          <p>
            Товары с существующими артикулами обновятся. Остальные добавятся в
            каталог.
          </p>
        </div>
        <button
          className="text-link"
          onClick={() =>
            download(
              "prilavok-catalog-template.csv",
              "sku,name,price,daily_limit,description,category,people_count\nCR-001,Круассан классический,190.00,40,Круассан на сливочном масле,Выпечка,1\nBR-001,Хлеб на закваске,320.00,25,Пшеничный хлеб 500 г,Хлеб,\n",
            )
          }
        >
          <Download size={16} />
          Скачать шаблон CSV
        </button>
        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}
      </div>
      <div className="modal-footer">
        <Button
          variant="secondary"
          onClick={onClose}
          disabled={mutation.isPending}
        >
          Отмена
        </Button>
        <Button
          disabled={!file}
          busy={mutation.isPending}
          onClick={() => mutation.mutate()}
        >
          <Upload size={16} />
          Импортировать
        </Button>
      </div>
    </Modal>
  );
}
function ProductEditor({
  product,
  onClose,
}: {
  product?: Product;
  onClose: () => void;
}) {
  const api = useApi(),
    shop = useShop(),
    cache = useQueryClient();
  const [error, setError] = useState("");
  const mutation = useMutation({
    mutationFn: (input: ProductInput) =>
      api.saveProduct(shop!.id, input, product?.id),
    onSuccess: () => {
      cache.invalidateQueries();
      toast.success(
        product ? "Изменения сохранены" : "Товар добавлен в каталог",
      );
      onClose();
    },
    onError: (err) => setError(err.message),
  });
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const image = String(f.get("image_url") || "").trim();
    if (
      image &&
      !/^https?:\/\//i.test(image) &&
      !image.startsWith("/images/")
    ) {
      setError("Для изображения укажите ссылку https://.");
      return;
    }
    mutation.mutate({
      name: String(f.get("name")).trim(),
      sku: String(f.get("sku")).trim(),
      description: String(f.get("description")),
      category: String(f.get("category")).trim() || null,
      price: Number(f.get("price")).toFixed(2),
      default_daily_limit: Number(f.get("limit")),
      people_count: f.get("people") ? Number(f.get("people")) : null,
      image_url: image || null,
      currency: "RUB",
      is_active: f.get("active") === "on",
    });
  };
  return (
    <Modal
      title={product ? "Редактировать товар" : "Новый товар"}
      description="Расскажите о нём покупателям и вашему ИИ-продавцу."
      onClose={onClose}
    >
      <form onSubmit={submit}>
        <div className="modal-body form-grid">
          <label className="full">
            Название
            <input
              name="name"
              required
              maxLength={200}
              placeholder="Круассан классический"
              defaultValue={product?.name}
              autoFocus
            />
          </label>
          <label>
            Артикул
            <input
              name="sku"
              required
              maxLength={255}
              placeholder="CR-001"
              defaultValue={product?.sku}
            />
          </label>
          <label>
            Категория
            <input
              name="category"
              maxLength={200}
              list="categories"
              placeholder="Выпечка"
              defaultValue={product?.category || ""}
            />
            <datalist id="categories">
              <option>Выпечка</option>
              <option>Хлеб</option>
              <option>Десерты</option>
              <option>Наборы</option>
            </datalist>
          </label>
          <label>
            Цена, ₽
            <input
              name="price"
              type="number"
              min="0.01"
              max="9999999999.99"
              step="0.01"
              required
              placeholder="190"
              defaultValue={product?.price}
            />
          </label>
          <label>
            Дневной лимит, шт.
            <input
              name="limit"
              type="number"
              min="0"
              max="2147483647"
              step="1"
              required
              defaultValue={product?.default_daily_limit ?? 20}
            />
          </label>
          <label className="full">
            Описание
            <textarea
              name="description"
              rows={3}
              maxLength={10000}
              placeholder="Состав, вес и всё, что поможет выбрать"
              defaultValue={product?.description}
            />
          </label>
          <label className="full">
            Ссылка на фотографию <span className="optional">необязательно</span>
            <input
              name="image_url"
              placeholder="https://…"
              maxLength={2048}
              defaultValue={product?.image_url || ""}
            />
          </label>
          <label>
            Количество персон
            <input
              name="people"
              type="number"
              min="1"
              max="2147483647"
              step="1"
              placeholder="Для наборов"
              defaultValue={product?.people_count || ""}
            />
          </label>
          <label className="checkbox-field">
            <input
              name="active"
              type="checkbox"
              defaultChecked={product?.is_active ?? true}
            />
            <span>Доступен в каталоге</span>
          </label>
          {error && (
            <div className="form-error full" role="alert">
              {error}
            </div>
          )}
        </div>
        <div className="modal-footer">
          <Button
            variant="secondary"
            onClick={onClose}
            type="button"
            disabled={mutation.isPending}
          >
            Отмена
          </Button>
          <Button type="submit" busy={mutation.isPending}>
            {product ? "Сохранить" : "Добавить товар"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
export default function Catalog() {
  const query = useProducts(),
    shop = useShop(),
    { mode } = useSession(),
    api = useApi(),
    cache = useQueryClient();
  const [search, setSearch] = useState(""),
    [category, setCategory] = useState("Все товары"),
    [visibility, setVisibility] = useState("all"),
    [view, setView] = useState("list");
  const [editing, setEditing] = useState<Product | "new" | null>(null),
    [importOpen, setImportOpen] = useState(false);
  const toggle = useMutation({
    mutationFn: (p: Product) =>
      api.saveProduct(shop!.id, { is_active: !p.is_active }, p.id),
    onSuccess: (p) => {
      cache.invalidateQueries({ queryKey: [mode, shop?.id, "products"] });
      toast.success(
        p.is_active ? "Товар снова доступен" : "Товар скрыт из каталога",
      );
    },
    onError: (err) => toast.error(err.message),
  });
  const categories = [
    "Все товары",
    ...new Set(
      (query.data || []).map((p) => p.category).filter((c): c is string => !!c),
    ),
  ];
  const filtered = useMemo(
    () =>
      (query.data || []).filter(
        (p) =>
          (category === "Все товары" || p.category === category) &&
          (visibility === "all" ||
            (visibility === "active" ? p.is_active : !p.is_active)) &&
          `${p.name} ${p.sku}`.toLowerCase().includes(search.toLowerCase()),
      ),
    [query.data, category, visibility, search],
  );
  const columns: ColumnDef<Product, unknown>[] = [
    {
      accessorKey: "name",
      header: "Товар",
      cell: ({ row: { original: p } }) => (
        <button className="product-cell" onClick={() => setEditing(p)}>
          <ProductImage product={p} />
          <span>
            <strong>{p.name}</strong>
            <small>Арт. {p.sku}</small>
          </span>
        </button>
      ),
    },
    {
      accessorKey: "category",
      header: "Категория",
      cell: ({ row }) => (
        <span className="muted">
          {row.original.category || "Без категории"}
        </span>
      ),
    },
    {
      accessorKey: "price",
      header: "Цена",
      sortingFn: (a, b) => Number(a.original.price) - Number(b.original.price),
      cell: ({ row }) => (
        <strong className="font-medium">{money(row.original.price)}</strong>
      ),
    },
    {
      accessorKey: "default_daily_limit",
      header: "Лимит в день",
      cell: ({ row }) => (
        <span>
          {row.original.default_daily_limit} <span className="muted">шт.</span>
        </span>
      ),
    },
    {
      accessorKey: "is_active",
      header: "Статус",
      cell: ({ row: { original: p } }) => (
        <button
          className="status-toggle"
          aria-label={`${p.is_active ? "Скрыть" : "Активировать"} ${p.name}`}
          disabled={toggle.isPending}
          onClick={() => toggle.mutate(p)}
        >
          <span className={`switch ${p.is_active ? "on" : ""}`} />
          <span>{p.is_active ? "В продаже" : "Скрыт"}</span>
        </button>
      ),
    },
    {
      id: "actions",
      header: "",
      cell: ({ row }) => (
        <button
          className="icon-btn"
          aria-label={`Редактировать ${row.original.name}`}
          onClick={() => setEditing(row.original)}
        >
          <Pencil size={16} />
        </button>
      ),
    },
  ];
  if (query.isError)
    return <ErrorState error={query.error} retry={() => query.refetch()} />;
  return (
    <>
      <PageHeading
        eyebrow="ВАША ВИТРИНА"
        title="Каталог"
        description="Всё, ради чего покупатели возвращаются."
        actions={
          <>
            <Button
              variant="secondary"
              onClick={() => setImportOpen(true)}
              disabled={!shop}
            >
              <Upload size={17} />
              Импорт каталога
            </Button>
            <Button onClick={() => setEditing("new")} disabled={!shop}>
              <Plus size={18} />
              Добавить товар
            </Button>
          </>
        }
      />
      <div className="catalog-summary">
        <span className="summary-icon">
          <Wheat size={23} />
        </span>
        <div>
          <strong>{query.data?.length || 0} товаров в вашей пекарне</strong>
          <p>
            {query.data?.filter((p) => p.is_active).length || 0} в продаже ·{" "}
            {query.data?.filter((p) => !p.is_active).length || 0} скрыто
          </p>
        </div>
        <span className="catalog-summary-note">
          Хороший ассортимент начинается с любимых рецептов
        </span>
      </div>
      <section className="panel catalog-panel">
        <div className="category-tabs">
          {categories.map((c) => (
            <button
              className={category === c ? "active" : ""}
              key={c}
              onClick={() => setCategory(c)}
            >
              {c}
              {c === "Все товары" && <span>{query.data?.length || 0}</span>}
            </button>
          ))}
        </div>
        <div className="table-toolbar">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Найти товар или артикул"
          />
          <div className="toolbar-right">
            <select
              aria-label="Статус товара"
              value={visibility}
              onChange={(e) => setVisibility(e.target.value)}
            >
              <option value="all">Все статусы</option>
              <option value="active">В продаже</option>
              <option value="hidden">Скрытые</option>
            </select>
            <div className="view-toggle">
              <button
                className={view === "list" ? "active" : ""}
                aria-label="Список"
                onClick={() => setView("list")}
              >
                <List size={18} />
              </button>
              <button
                className={view === "grid" ? "active" : ""}
                aria-label="Карточки"
                onClick={() => setView("grid")}
              >
                <LayoutGrid size={17} />
              </button>
            </div>
          </div>
        </div>
        {query.isPending ? (
          <Loading />
        ) : !query.data.length ? (
          <Empty
            title="Наполним вашу витрину?"
            text="Добавьте первый товар или загрузите готовую таблицу."
            action={
              <Button onClick={() => setEditing("new")}>
                <Plus size={16} />
                Добавить товар
              </Button>
            }
          />
        ) : view === "list" ? (
          <DataTable data={filtered} columns={columns} />
        ) : filtered.length ? (
          <div className="product-grid">
            {filtered.map((p) => (
              <div
                className={`product-card ${!p.is_active ? "inactive" : ""}`}
                key={p.id}
              >
                <button
                  className="product-card-photo"
                  onClick={() => setEditing(p)}
                >
                  <ProductImage product={p} large />
                </button>
                <div className="product-card-content">
                  <span className="tiny-label">
                    {p.category || "Без категории"}
                  </span>
                  <button
                    className="product-card-name"
                    onClick={() => setEditing(p)}
                  >
                    {p.name}
                  </button>
                  <p>{p.description}</p>
                  <div>
                    <strong>{money(p.price)}</strong>
                    <Badge tone={p.is_active ? "green" : "gray"}>
                      {p.is_active ? "В продаже" : "Скрыт"}
                    </Badge>
                  </div>
                  <div className="product-card-footer">
                    <span>Лимит: {p.default_daily_limit} шт./день</span>
                    <button
                      className="icon-btn"
                      aria-label={`Редактировать ${p.name}`}
                      onClick={() => setEditing(p)}
                    >
                      <Pencil size={16} />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <Empty
            title="Ничего не найдено"
            text="Попробуйте изменить поиск или фильтры."
          />
        )}
      </section>
      <p className="page-hint">
        Скрытые товары сохраняются в каталоге, но не предлагаются покупателям.
      </p>
      {editing && (
        <ProductEditor
          product={editing === "new" ? undefined : editing}
          onClose={() => setEditing(null)}
        />
      )}
      {importOpen && <ImportCatalog onClose={() => setImportOpen(false)} />}
    </>
  );
}
