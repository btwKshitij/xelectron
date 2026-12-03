export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  try {
    const { db } = await import("@/lib/db");
    // Additive, idempotent and instant on Postgres. Keeps a fresh deploy working
    // even if the order attribution column has not been created by hand yet.
    await db.$executeRawUnsafe(`ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "attribution" JSONB`);
  } catch (error) {
    console.error("[startup] Could not ensure orders.attribution column:", error);
  }
}
