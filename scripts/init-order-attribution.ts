import "dotenv/config";
import { createPrismaClient } from "../lib/db";
const prisma = createPrismaClient();
prisma.$executeRawUnsafe(`ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "attribution" JSONB`)
  .then(() => console.log("orders.attribution column ready."))
  .catch(error => { console.error(error); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
