import { useState } from "react";
import { ProductArt } from "./art";
import { CATEGORIES, filterProducts, PRODUCTS, productById, type Product } from "./catalog";
import { usd } from "./format";

const WISHLIST_KEY = "shop-wishlist";
const FEATURED = productById("arc-studio") ?? PRODUCTS[0]!;
const reviewCount = new Intl.NumberFormat("en-US");

/** The wishlist is a showcase feature: it stays in this tab and is never sent to the server. */
function readWishlist(): ReadonlySet<string> {
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(WISHLIST_KEY) ?? "[]");
    return new Set(Array.isArray(stored) ? stored.filter((id): id is string => typeof id === "string") : []);
  } catch {
    return new Set();
  }
}

function Rating({ product }: { product: Product }) {
  return (
    <p className="rating">
      <span aria-hidden="true">★ </span>
      <span className="sr-only">Rated </span>{product.rating.toFixed(1)}
      <span className="sr-only"> out of 5,</span>
      <span className="rating-count"> ({reviewCount.format(product.reviews)}<span className="sr-only"> reviews</span>)</span>
    </p>
  );
}

function Heart() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M12 20s-7.5-4.6-7.5-10A4.2 4.2 0 0 1 12 7.4 4.2 4.2 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z" />
    </svg>
  );
}

interface Props {
  query: string;
  category: string | null;
  onCategory: (category: string | null) => void;
  onClear: () => void;
}

export function Storefront({ query, category, onCategory, onClear }: Props) {
  const [wishlist, setWishlist] = useState(readWishlist);
  const products = filterProducts(PRODUCTS, query, category);

  function toggle(id: string) {
    const next = new Set(wishlist);
    if (!next.delete(id)) next.add(id);
    try {
      sessionStorage.setItem(WISHLIST_KEY, JSON.stringify([...next]));
    } catch {
      // Storage can be full or blocked; the toggle still works for this page view.
    }
    setWishlist(next);
  }

  return (
    <>
      <nav className="categories" aria-label="Categories">
        <ul>
          {[null, ...CATEGORIES].map((item) => (
            <li key={item ?? "all"}>
              <button type="button" className="pill" aria-pressed={category === item} onClick={() => onCategory(item)}>
                {item ?? "All"}
              </button>
            </li>
          ))}
        </ul>
      </nav>

      <section className="hero" aria-labelledby="hero-title">
        <ProductArt kind={FEATURED.art} tint={FEATURED.tint} className="hero-art" />
        <div className="hero-copy">
          <p className="kicker">Featured this week</p>
          <h1 id="hero-title">{FEATURED.name}</h1>
          <p className="hero-pitch">Studio-grade sound that disappears into your day. Fold them flat and go 38 hours between charges.</p>
          <p className="hero-spec">{FEATURED.spec}</p>
          <div className="hero-meta">
            <span className="price-tag price-tag-large">{usd(FEATURED.priceCents)}</span>
            <Rating product={FEATURED} />
          </div>
          <a className="text-link" href="#catalog">Browse the full range</a>
        </div>
      </section>

      <section id="catalog" className="catalog" aria-labelledby="catalog-title">
        <div className="catalog-head">
          <h2 id="catalog-title">Shop the range</h2>
          <p className="catalog-count" aria-live="polite">
            {products.length === 1 ? "1 product" : products.length + " products"}
            {category ? " in " + category : ""}
          </p>
        </div>
        {products.length ? (
          <ul className="grid">
            {products.map((product) => {
              const saved = wishlist.has(product.id);
              return (
                <li key={product.id} className="product">
                  <div className="product-media">
                    <ProductArt kind={product.art} tint={product.tint} />
                    <button type="button" className="wish" aria-pressed={saved} onClick={() => toggle(product.id)}>
                      <Heart />
                      <span className="sr-only">{"Save " + product.name + " to wishlist"}</span>
                    </button>
                  </div>
                  <p className="product-category">{product.category}</p>
                  <h3>{product.name}</h3>
                  <p className="product-spec">{product.spec}</p>
                  <Rating product={product} />
                  <div className="product-foot">
                    <span className="price-tag">{usd(product.priceCents)}</span>
                    <span className="showcase">Showcase item</span>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="empty-state">
            <p><strong>Nothing matches{query.trim() ? " “" + query.trim() + "”" : ""}{category ? " in " + category : ""}.</strong></p>
            <p>Try another name, or browse everything we stock.</p>
            <button type="button" className="button-secondary" onClick={onClear}>Clear filters</button>
          </div>
        )}
      </section>
    </>
  );
}
