import { listProducts } from "@/lib/server/controllers/products.controller";
import { metaCatalogXml } from "@/lib/meta-catalog";
import { SITE_URL } from "@/lib/canonical";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    // Uses the same effective deal prices and images as the storefront.
    const products = await listProducts();
    if (!products.length) throw new Error("Catalog is empty");
    return new Response(metaCatalogXml(products, SITE_URL), {
      headers: {
        "Content-Type": "application/xml; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    // Never give Meta a successful empty/partial replacement feed on failure.
    console.error("[Meta catalog] Feed generation failed", error instanceof Error ? error.message : "Unknown error");
    return new Response("Catalog temporarily unavailable", {
      status: 503,
      headers: { "Cache-Control": "no-store", "Retry-After": "300" },
    });
  }
}
