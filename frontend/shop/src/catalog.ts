/**
 * Mock storefront catalog. This data lives only in the browser: the backend
 * knows orders by ID and amount, never by product. Each order is shown as a
 * product through a deterministic mapping, so the same order always looks
 * the same.
 */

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
 * Products whose name contains the trimmed query (case-insensitive) and, when
 * a category is given, whose category matches it exactly.
 */
export function filterProducts(list: readonly Product[], query: string, category: string | null): Product[] {
  const needle = query.trim().toLowerCase();
  return list.filter(
    (p) => (needle === "" || p.name.toLowerCase().includes(needle)) && (category === null || p.category === category),
  );
}
