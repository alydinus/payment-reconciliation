/**
 * Mock storefront catalog. This data lives only in the browser: the backend
 * knows orders by ID and amount, never by product. Each order is shown as a
 * product through a deterministic mapping, so the same order always looks
 * the same.
 *
 * The English name, spec and category are the stable API: the English
 * category name is the category's key in both languages. Russian text lives
 * in separate maps and is read through productName, productSpec and
 * categoryName.
 */

import type { Lang } from "../../shared/src/i18n";

export type ArtKind =
  | "headphones"
  | "keyboard"
  | "speaker"
  | "watch"
  | "earbuds"
  | "mouse"
  | "webcam"
  | "charger"
  | "lamp"
  | "controller";

export interface Product {
  readonly id: string;
  readonly name: string;
  readonly category: string;
  readonly priceCents: number;
  readonly rating: number;
  readonly reviews: number;
  readonly spec: string;
  readonly art: ArtKind;
  readonly tint: string;
}

export const PRODUCTS: readonly Product[] = [
  { id: "arc-studio", name: "Arc Studio headphones", category: "Audio", priceCents: 8000, rating: 4.7, reviews: 1284, spec: "Closed-back · 40 mm drivers · 38 h battery", art: "headphones", tint: "#DCEBEA" },
  { id: "keyline-75", name: "Keyline 75 keyboard", category: "Keyboards", priceCents: 8000, rating: 4.8, reviews: 932, spec: "75% layout · hot-swap · aluminium case", art: "keyboard", tint: "#E6E2F3" },
  { id: "halo-mini", name: "Halo Mini smart speaker", category: "Smart home", priceCents: 8000, rating: 4.5, reviews: 2107, spec: "360° sound · voice control · Wi-Fi 6", art: "speaker", tint: "#F6E7D6" },
  { id: "pulse-s2", name: "Pulse S2 watch", category: "Wearables", priceCents: 14900, rating: 4.4, reviews: 611, spec: "AMOLED · GPS · 7-day battery", art: "watch", tint: "#DDE7F5" },
  { id: "drift-buds", name: "Drift wireless earbuds", category: "Audio", priceCents: 5900, rating: 4.3, reviews: 1876, spec: "ANC · IPX4 · wireless charging case", art: "earbuds", tint: "#EEDFE4" },
  { id: "glide-pro", name: "Glide Pro mouse", category: "Accessories", priceCents: 4900, rating: 4.6, reviews: 743, spec: "26K DPI sensor · 58 g · USB-C", art: "mouse", tint: "#DCEBEA" },
  { id: "frame-4k", name: "Frame 4K webcam", category: "Accessories", priceCents: 9900, rating: 4.2, reviews: 388, spec: "4K30 · dual mics · privacy shutter", art: "webcam", tint: "#E6E2F3" },
  { id: "volt-65", name: "Volt 65 W charger", category: "Accessories", priceCents: 3900, rating: 4.7, reviews: 2954, spec: "GaN · three ports · foldable plug", art: "charger", tint: "#F6E7D6" },
  { id: "lumen-desk", name: "Lumen desk lamp", category: "Smart home", priceCents: 6900, rating: 4.5, reviews: 512, spec: "Adjustable white · app and voice", art: "lamp", tint: "#DDE7F5" },
  { id: "nova-pad", name: "Nova wireless controller", category: "Accessories", priceCents: 5400, rating: 4.4, reviews: 1033, spec: "Hall-effect sticks · 30 h battery", art: "controller", tint: "#EEDFE4" },
];

/** Unique categories in order of first appearance in PRODUCTS. */
export const CATEGORIES: readonly string[] = [...new Set(PRODUCTS.map((p) => p.category))];

/** Seeded order IDs (shop/src/main/resources/schema.sql) shown as fixed products. */
export const SEED_PRODUCTS: Readonly<Record<string, string>> = {
  "00000000-0000-4000-8000-000000000001": "arc-studio",
  "00000000-0000-4000-8000-000000000002": "keyline-75",
  "00000000-0000-4000-8000-000000000003": "halo-mini",
};

export function productById(id: string): Product | undefined {
  return PRODUCTS.find((p) => p.id === id);
}

// Fail fast at module load if a seed mapping points at a missing product.
for (const [orderId, productId] of Object.entries(SEED_PRODUCTS)) {
  if (!productById(productId)) {
    throw new Error(`Seed order ${orderId} maps to unknown product ${productId}`);
  }
}

/** Russian names keep the fictional brand part; only the product type is translated. */
export const PRODUCT_TEXT_RU: Readonly<Record<string, { readonly name: string; readonly spec: string }>> = {
  "arc-studio": { name: "Наушники Arc Studio", spec: "Закрытые · драйверы 40 мм · 38 ч работы" },
  "keyline-75": { name: "Клавиатура Keyline 75", spec: "Раскладка 75% · горячая замена · алюминиевый корпус" },
  "halo-mini": { name: "Умная колонка Halo Mini", spec: "Звук 360° · голосовое управление · Wi-Fi 6" },
  "pulse-s2": { name: "Часы Pulse S2", spec: "AMOLED · GPS · 7 дней работы" },
  "drift-buds": { name: "Беспроводные наушники Drift", spec: "ANC · IPX4 · кейс с беспроводной зарядкой" },
  "glide-pro": { name: "Мышь Glide Pro", spec: "Сенсор 26K DPI · 58 г · USB-C" },
  "frame-4k": { name: "Веб-камера Frame 4K", spec: "4K30 · два микрофона · шторка приватности" },
  "volt-65": { name: "Зарядное устройство Volt 65 Вт", spec: "GaN · три порта · складная вилка" },
  "lumen-desk": { name: "Настольная лампа Lumen", spec: "Регулируемый белый свет · приложение и голос" },
  "nova-pad": { name: "Беспроводной контроллер Nova", spec: "Стики на эффекте Холла · 30 ч работы" },
};

/** Russian category names, keyed by the English category name. */
export const CATEGORY_NAMES_RU: Readonly<Record<string, string>> = {
  Audio: "Аудио",
  Keyboards: "Клавиатуры",
  "Smart home": "Умный дом",
  Wearables: "Носимые",
  Accessories: "Аксессуары",
};

// Fail fast at module load, like the seed check, if a product or category has no Russian text.
for (const product of PRODUCTS) {
  if (!Object.hasOwn(PRODUCT_TEXT_RU, product.id)) {
    throw new Error(`Product ${product.id} has no Russian text`);
  }
}
for (const category of CATEGORIES) {
  if (!Object.hasOwn(CATEGORY_NAMES_RU, category)) {
    throw new Error(`Category ${category} has no Russian name`);
  }
}

export const productName = (p: Product, lang: Lang): string => (lang === "ru" ? PRODUCT_TEXT_RU[p.id]!.name : p.name);
export const productSpec = (p: Product, lang: Lang): string => (lang === "ru" ? PRODUCT_TEXT_RU[p.id]!.spec : p.spec);
export const categoryName = (category: string, lang: Lang): string =>
  lang === "ru" ? CATEGORY_NAMES_RU[category]! : category;

/** The product the storefront hero shows, with its marketing line. */
export const FEATURED = {
  id: "arc-studio",
  pitch: "Studio-grade sound that disappears into your day. Fold them flat and go 38 hours between charges.",
} as const;

export function featuredProduct(): Product {
  const product = productById(FEATURED.id);
  if (!product) {
    throw new Error(`Featured product ${FEATURED.id} is not in the catalog`);
  }
  return product;
}

// Fail fast at module load, like the seed check, if the featured product is missing.
featuredProduct();

/** The featured pitch in each language. The English one is FEATURED.pitch. */
export const FEATURED_PITCH: Readonly<Record<Lang, string>> = {
  en: FEATURED.pitch,
  ru: "Студийный звук, который не отвлекает от дел. Сложите их и забудьте о зарядке на 38 часов.",
};

/** 32-bit FNV-1a over UTF-16 code units. */
function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * The product an order is displayed as: the fixed product for a seeded order,
 * otherwise a product picked by hashing the order ID. Deterministic.
 */
export function productForOrder(orderId: string): Product {
  // Own keys only, so IDs such as "constructor" are hashed like any other.
  const product = Object.hasOwn(SEED_PRODUCTS, orderId)
    ? productById(SEED_PRODUCTS[orderId]!)
    : PRODUCTS[fnv1a(orderId) % PRODUCTS.length];
  if (!product) {
    throw new Error(`No product for order ${orderId}`);
  }
  return product;
}

/**
 * Products whose name as displayed in `lang` contains the trimmed query
 * (case-insensitive) and, when a category is given, whose category matches
 * it exactly. The category is the English key in every language.
 */
export function filterProducts(
  list: readonly Product[], query: string, category: string | null, lang: Lang = "en",
): Product[] {
  const needle = query.trim().toLowerCase();
  return list.filter(
    (p) => (needle === "" || productName(p, lang).toLowerCase().includes(needle)) &&
      (category === null || p.category === category),
  );
}
