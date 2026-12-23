import { parsePriceNumber } from "./format-price";

export type MetaCatalogProduct = {
  id: string;
  slug: string;
  name: string;
  description: string;
  mainImage: string;
  price: string;
  quantity: number;
};

function xml(value: string) {
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

/** Feed IDs must equal Pixel/CAPI content_ids: Product.id, never SKU or slug. */
export function metaCatalogXml(products: MetaCatalogProduct[], origin: string) {
  const items = products.map(product => {
    const price = parsePriceNumber(product.price);
    if (!product.id || !product.slug || !product.name || price <= 0 || !product.mainImage) {
      throw new Error(`Incomplete Meta catalog product: ${product.id}`);
    }
    const image = new URL(product.mainImage, origin);
    if (!['https:', 'http:'].includes(image.protocol)) throw new Error(`Invalid catalog image: ${product.id}`);
    const fields: Record<string, string> = {
      id: product.id,
      title: product.name,
      description: product.description.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim() || product.name,
      link: new URL(`/product/${encodeURIComponent(product.slug)}`, origin).href,
      image_link: image.href,
      availability: product.quantity > 0 ? "in stock" : "out of stock",
      condition: "new",
      price: `${price.toFixed(2)} INR`,
      brand: "XElectron",
    };
    return `<item>${Object.entries(fields).map(([key, value]) => `<g:${key}>${xml(value)}</g:${key}>`).join("")}</item>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0"><channel><title>XElectron products</title><link>${xml(origin)}</link><description>XElectron product catalog</description>${items.join("\n")}</channel></rss>`;
}
