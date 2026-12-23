import { describe, expect, test } from "vitest";
import { CATEGORIES, FEATURED, PRODUCTS, SEED_PRODUCTS, featuredProduct, filterProducts, productById, productForOrder } from "./catalog";
import { CATEGORY_NAMES_RU, FEATURED_PITCH, PRODUCT_TEXT_RU, categoryName, productName, productSpec } from "./catalog";

describe("002 AC-4 | orders map to catalog products deterministically", () => {
  test("002 AC-4 | seed orders map to their fixed products, all priced $80.00", () => {
    expect(productForOrder("00000000-0000-4000-8000-000000000001").id).toBe("arc-studio");
    expect(productForOrder("00000000-0000-4000-8000-000000000002").id).toBe("keyline-75");
    expect(productForOrder("00000000-0000-4000-8000-000000000003").id).toBe("halo-mini");
    for (const orderId of Object.keys(SEED_PRODUCTS)) {
      expect(productForOrder(orderId).priceCents).toBe(8000);
    }
  });

  test("002 AC-4 | random order IDs map to the same catalog product every time", () => {
    for (let i = 0; i < 200; i++) {
      const orderId = crypto.randomUUID();
      const first = productForOrder(orderId);
      expect(productForOrder(orderId)).toBe(first);
      expect(PRODUCTS).toContain(first);
    }
  });

  test("002 AC-4 | prototype keys map to a catalog product", () => {
    for (const orderId of ["constructor", "__proto__", "toString", "hasOwnProperty", "valueOf"]) {
      const product = productForOrder(orderId);
      expect(PRODUCTS).toContain(product);
      expect(productForOrder(orderId)).toBe(product);
    }
  });

  test("002 AC-4 | mapping spreads over more than one product", () => {
    const ids = new Set(Array.from({ length: 200 }, () => productForOrder(crypto.randomUUID()).id));
    expect(ids.size).toBeGreaterThan(1);
  });
});

describe("002 FR-2 | catalog", () => {
  test("002 FR-2 | has at least 8 products in at least 4 categories", () => {
    expect(PRODUCTS.length).toBeGreaterThanOrEqual(8);
    expect(CATEGORIES.length).toBeGreaterThanOrEqual(4);
    expect(new Set(CATEGORIES).size).toBe(CATEGORIES.length);
  });

  test("002 FR-2 | every product has a unique id", () => {
    const ids = PRODUCTS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(productById(id)?.id).toBe(id);
    expect(productById("missing")).toBeUndefined();
  });

  test("002 FR-2 | the featured product exists", () => {
    expect(featuredProduct()).toBe(productById(FEATURED.id));
    expect(featuredProduct().id).toBe(FEATURED.id);
    expect(FEATURED.pitch.trim()).not.toBe("");
  });
});

describe("002 AC-2 | search and category filter", () => {
  test("002 AC-2 | empty query and null category match everything", () => {
    expect(filterProducts(PRODUCTS, "   ", null)).toEqual([...PRODUCTS]);
  });

  test("002 AC-2 | name fragment is case-insensitive and trimmed", () => {
    expect(filterProducts(PRODUCTS, "  KEYLINE ", null).map((p) => p.id)).toEqual(["keyline-75"]);
    expect(filterProducts(PRODUCTS, "wireless", null).map((p) => p.id)).toEqual(["drift-buds", "nova-pad"]);
  });

  test("002 AC-2 | category filter is exact", () => {
    const audio = filterProducts(PRODUCTS, "", "Audio");
    expect(audio.map((p) => p.id)).toEqual(["arc-studio", "drift-buds"]);
    expect(filterProducts(PRODUCTS, "", "audio")).toEqual([]);
  });

  test("002 AC-2 | query and category combine", () => {
    expect(filterProducts(PRODUCTS, "wireless", "Accessories").map((p) => p.id)).toEqual(["nova-pad"]);
  });

  test("002 AC-2 | no match returns an empty list", () => {
    expect(filterProducts(PRODUCTS, "toaster", null)).toEqual([]);
    expect(filterProducts(PRODUCTS, "arc", "Wearables")).toEqual([]);
  });
});

describe("003 AC-7 | catalog text in Russian", () => {
  test("003 AC-7 | a Russian product type matches in Russian only", () => {
    expect(filterProducts(PRODUCTS, "  НАУШНИКИ ", null, "ru").map((p) => p.id)).toEqual(["arc-studio", "drift-buds"]);
    expect(filterProducts(PRODUCTS, "наушники", null, "en")).toEqual([]);
    expect(filterProducts(PRODUCTS, "headphones", null, "ru")).toEqual([]);
  });

  test("003 AC-7 | a brand part matches in both languages", () => {
    expect(filterProducts(PRODUCTS, "arc", null, "ru").map((p) => p.id)).toEqual(["arc-studio"]);
    expect(filterProducts(PRODUCTS, "arc", null, "en").map((p) => p.id)).toEqual(["arc-studio"]);
    expect(filterProducts(PRODUCTS, "Keyline", null, "ru").map((p) => p.id)).toEqual(["keyline-75"]);
  });

  test("003 AC-7 | every product and category has Russian text", () => {
    for (const product of PRODUCTS) {
      expect(productName(product, "ru").trim(), product.id).not.toBe("");
      expect(productSpec(product, "ru").trim(), product.id).not.toBe("");
      expect(productName(product, "ru")).not.toBe(product.name);
      expect(productName(product, "en")).toBe(product.name);
      expect(productSpec(product, "en")).toBe(product.spec);
      expect(PRODUCT_TEXT_RU[product.id]).toBeDefined();
    }
    for (const category of CATEGORIES) {
      expect(categoryName(category, "ru").trim(), category).not.toBe("");
      expect(categoryName(category, "en")).toBe(category);
      expect(CATEGORY_NAMES_RU[category]).toBeDefined();
    }
    expect(Object.keys(PRODUCT_TEXT_RU).sort()).toEqual(PRODUCTS.map((p) => p.id).sort());
    expect(Object.keys(CATEGORY_NAMES_RU).sort()).toEqual([...CATEGORIES].sort());
    expect(FEATURED_PITCH.en).toBe(FEATURED.pitch);
    expect(FEATURED_PITCH.ru.trim()).not.toBe("");
  });

  test("003 AC-7 | the category key is the English name in either language", () => {
    expect(filterProducts(PRODUCTS, "", "Audio", "ru").map((p) => p.id)).toEqual(["arc-studio", "drift-buds"]);
    expect(filterProducts(PRODUCTS, "", "Аудио", "ru")).toEqual([]);
    expect(filterProducts(PRODUCTS, "беспроводной", "Accessories", "ru").map((p) => p.id)).toEqual(["nova-pad"]);
    expect(filterProducts(PRODUCTS, "", "Audio", "ru")).toEqual(filterProducts(PRODUCTS, "", "Audio", "en"));
  });
});
