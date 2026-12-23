import { describe, expect, test } from "vitest";
import { CATEGORIES, FEATURED, PRODUCTS, SEED_PRODUCTS, featuredProduct, filterProducts, productById, productForOrder } from "./catalog";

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
