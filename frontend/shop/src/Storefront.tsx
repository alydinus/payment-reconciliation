import { useState } from "react";
import { ProductArt } from "./art";
import { locale, number, type Lang } from "../../shared/src/i18n";
import {
  categoryName, CATEGORIES, FEATURED_PITCH, featuredProduct, filterProducts, productName, productSpec, PRODUCTS,
  type Product,
} from "./catalog";
import { usd } from "./format";
import { useLang } from "./lang";

const WISHLIST_KEY = "shop-wishlist";
const featured = featuredProduct();
// One fraction digit, as toFixed(1) showed it: "4.7" or "4,7".
const ratingFormat: Readonly<Record<Lang, Intl.NumberFormat>> = {
  ru: new Intl.NumberFormat(locale("ru"), { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
  en: new Intl.NumberFormat(locale("en"), { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
};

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
  const { lang, t } = useLang();
  return (
    <p className="rating">
      <span aria-hidden="true">★ </span>
      <span className="sr-only">{t.store.rated}</span>{ratingFormat[lang].format(product.rating)}
      <span className="sr-only">{t.store.outOf5}</span>
      <span className="rating-count"> ({number(lang).format(product.reviews)}<span className="sr-only">{t.store.reviews(product.reviews)}</span>)</span>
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
  const { lang, t } = useLang();
  const [wishlist, setWishlist] = useState(readWishlist);
  const products = filterProducts(PRODUCTS, query, category, lang);
  const shownCategory = category ? categoryName(category, lang) : null;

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
      <nav className="categories" aria-label={t.store.categories}>
        <ul>
          {[null, ...CATEGORIES].map((item) => (
            <li key={item ?? "all"}>
              <button type="button" className="pill" aria-pressed={category === item} onClick={() => onCategory(item)}>
                {item ? categoryName(item, lang) : t.store.all}
              </button>
            </li>
          ))}
        </ul>
      </nav>

      <section className="hero" aria-labelledby="hero-title">
        <ProductArt kind={featured.art} tint={featured.tint} className="hero-art" />
        <div className="hero-copy">
          <p className="kicker">{t.store.kicker}</p>
          <h1 id="hero-title">{productName(featured, lang)}</h1>
          <p className="hero-pitch">{FEATURED_PITCH[lang]}</p>
          <p className="hero-spec">{productSpec(featured, lang)}</p>
          <div className="hero-meta">
            <span className="price-tag price-tag-large">{usd(featured.priceCents, lang)}</span>
            <Rating product={featured} />
          </div>
          <a className="text-link" href="#catalog">{t.store.browseAll}</a>
        </div>
      </section>

      <section id="catalog" className="catalog" aria-labelledby="catalog-title">
        <div className="catalog-head">
          <h2 id="catalog-title" className="section-title">{t.store.catalogTitle}</h2>
          <p className="catalog-count" aria-live="polite">
            {t.store.count(products.length, shownCategory)}
          </p>
        </div>
        {products.length ? (
          <ul className="grid">
            {products.map((product) => {
              const saved = wishlist.has(product.id);
              const name = productName(product, lang);
              return (
                <li key={product.id} className="product">
                  <div className="product-media">
                    <ProductArt kind={product.art} tint={product.tint} />
                    <button type="button" className="wish" aria-pressed={saved} onClick={() => toggle(product.id)}>
                      <Heart />
                      <span className="sr-only">{t.store.saveToWishlist(name)}</span>
                    </button>
                  </div>
                  <p className="product-category">{categoryName(product.category, lang)}</p>
                  <h3>{name}</h3>
                  <p className="product-spec">{productSpec(product, lang)}</p>
                  <Rating product={product} />
                  <div className="product-foot">
                    <span className="price-tag">{usd(product.priceCents, lang)}</span>
                    <span className="showcase">{t.store.showcase}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="empty-state">
            <p><strong>{t.store.nothingMatches(query.trim(), shownCategory)}</strong></p>
            <p>{t.store.emptyHint}</p>
            <button type="button" className="button-secondary" onClick={onClear}>{t.store.clearFilters}</button>
          </div>
        )}
      </section>
    </>
  );
}
