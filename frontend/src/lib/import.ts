import Papa from "papaparse";
import type { ProductInput } from "./types";

export function validateRows(rows: unknown[][]): ProductInput[] {
  const headers = (rows[0] || []).map((x) =>
    String(x ?? "")
      .trim()
      .toLowerCase(),
  );
  while (headers.at(-1) === "") headers.pop();
  const required = ["sku", "name", "price", "daily_limit"];
  const allowed = [...required, "description", "category", "people_count"];
  if (
    required.some((h) => !headers.includes(h)) ||
    new Set(headers).size !== headers.length ||
    headers.some((h) => !allowed.includes(h))
  )
    throw new Error(
      "Нужны колонки sku, name, price, daily_limit. Допустимы description, category, people_count.",
    );
  const data = rows
    .slice(1)
    .filter((row) =>
      row.some((c) => c !== null && c !== "" && c !== undefined),
    );
  if (!data.length || data.length > 1000)
    throw new Error("Файл должен содержать от 1 до 1000 товаров.");
  const seen = new Set<string>();
  return data.map((row, i) => {
    if (
      row
        .slice(headers.length)
        .some((c) => c !== null && c !== "" && c !== undefined)
    )
      throw new Error(`Строка ${i + 2}: лишние колонки.`);
    const r = Object.fromEntries(headers.map((h, j) => [h, row[j] ?? ""]));
    const sku = String(r.sku).trim(),
      name = String(r.name).trim();
    const price = Number(r.price),
      limit = Number(r.daily_limit);
    const people =
      r.people_count === "" || r.people_count === undefined
        ? null
        : Number(r.people_count);
    if (
      !sku ||
      sku.length > 255 ||
      !name ||
      name.length > 200 ||
      !Number.isFinite(price) ||
      price <= 0 ||
      price >= 1e10 ||
      Math.abs(price * 100 - Math.round(price * 100)) > 1e-6 ||
      r.daily_limit === "" ||
      !Number.isInteger(limit) ||
      limit < 0 ||
      limit > 2147483647 ||
      String(r.description || "").length > 10000 ||
      String(r.category || "").length > 200 ||
      (people !== null &&
        (!Number.isInteger(people) || people < 1 || people > 2147483647))
    )
      throw new Error(
        `Строка ${i + 2}: проверьте артикул, название, цену и целый неотрицательный лимит.`,
      );
    if (seen.has(sku))
      throw new Error(`Строка ${i + 2}: повторяется артикул ${sku}.`);
    seen.add(sku);
    return {
      sku,
      name,
      price: price.toFixed(2),
      default_daily_limit: limit,
      category: r.category ? String(r.category) : null,
      description: String(r.description || ""),
      people_count: people,
      currency: "RUB",
      image_url: null,
      is_active: true,
    };
  });
}
export async function parseImport(file: File) {
  if (file.size > 5 * 1024 * 1024)
    throw new Error("Размер файла не должен превышать 5 МБ.");
  if (/\.csv$/i.test(file.name)) {
    const result = Papa.parse<string[]>(await file.text(), {
      skipEmptyLines: true,
    });
    if (result.errors.length)
      throw new Error(
        "Не удалось прочитать CSV. Проверьте разделители и кодировку UTF-8.",
      );
    return validateRows(result.data);
  }
  if (/\.xlsx$/i.test(file.name)) {
    const { default: readXlsxFile } = await import("read-excel-file");
    return validateRows(await readXlsxFile(file));
  }
  throw new Error("Выберите файл .csv или .xlsx.");
}
