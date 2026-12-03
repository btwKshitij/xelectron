import { db } from "@/lib/db";
import { isOrderPaidOrCod, paidOrCodOrderPrismaFilter } from "@/lib/server/orders-filter";

const orderInclude = {
  user: { select: { id: true, name: true, email: true } },
  items: {
    include: {
      product: { select: { id: true, name: true } },
    },
  },
} as const;

export async function getOrdersForDashboard() {
  const orders = await db.order.findMany({
    where: paidOrCodOrderPrismaFilter,
    include: orderInclude,
    orderBy: { createdAt: "desc" },
  });
  return orders.filter(isOrderPaidOrCod);
}

// All dashboard day boundaries are in India Standard Time (UTC+05:30, no DST),
// regardless of the server's own timezone (production runs in UTC).
const IST_OFFSET_MS = 330 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const STORE_TIME_ZONE = "Asia/Kolkata";

/** Midnight IST of the IST calendar day containing `date`. */
function startOfIstDay(date: Date): Date {
  const shifted = new Date(date.getTime() + IST_OFFSET_MS);
  return new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) - IST_OFFSET_MS);
}

/** Parses a YYYY-MM-DD string as midnight IST; null when invalid. */
function parseIstDate(value?: string | null): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || "");
  if (!match) return null;
  const [, y, m, d] = match.map(Number);
  const utc = Date.UTC(y, m - 1, d);
  const check = new Date(utc);
  if (check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return null;
  return new Date(utc - IST_OFFSET_MS);
}

function formatIstDate(date: Date, options: Intl.DateTimeFormatOptions) {
  return date.toLocaleDateString("en-IN", { ...options, timeZone: STORE_TIME_ZONE });
}

export type DateRange = {
  key: string;
  label: string;
  /** Inclusive start; null means "all time". */
  fromDate: Date | null;
  /** Exclusive end. */
  toDate: Date;
  previousFromDate: Date | null;
  isSingleDay: boolean;
};

/**
 * Supported keys: all, today, yesterday, last7, last30, quarter, days_N, custom (with from/to YYYY-MM-DD).
 * Unknown keys fall back to `fallback`.
 */
export function parseDateRange(
  rangeParam: string | null | undefined,
  options: { from?: string | null; to?: string | null; fallback?: string } = {},
): DateRange {
  const fallback = options.fallback ?? "last30";
  const key = (rangeParam || fallback).toLowerCase().trim();
  const startOfToday = startOfIstDay(new Date());
  const endOfToday = new Date(startOfToday.getTime() + DAY_MS);

  const lastDays = (count: number, label: string, rangeKey: string): DateRange => {
    const fromDate = new Date(endOfToday.getTime() - count * DAY_MS);
    return {
      key: rangeKey,
      label,
      fromDate,
      toDate: endOfToday,
      previousFromDate: new Date(fromDate.getTime() - count * DAY_MS),
      isSingleDay: count === 1,
    };
  };

  switch (key) {
    case "all":
      return { key, label: "All time", fromDate: null, toDate: endOfToday, previousFromDate: null, isSingleDay: false };
    case "today":
      return lastDays(1, "Today", key);
    case "yesterday": {
      const fromDate = new Date(startOfToday.getTime() - DAY_MS);
      return {
        key,
        label: "Yesterday",
        fromDate,
        toDate: startOfToday,
        previousFromDate: new Date(fromDate.getTime() - DAY_MS),
        isSingleDay: true,
      };
    }
    case "last7":
    case "7d":
      return lastDays(7, "Last 7 days", "last7");
    case "last30":
      return lastDays(30, "Last 30 days", "last30");
    case "quarter": {
      const shifted = new Date(startOfToday.getTime() + IST_OFFSET_MS);
      const quarterStartMonth = Math.floor(shifted.getUTCMonth() / 3) * 3;
      const fromDate = new Date(Date.UTC(shifted.getUTCFullYear(), quarterStartMonth, 1) - IST_OFFSET_MS);
      const duration = endOfToday.getTime() - fromDate.getTime();
      return {
        key,
        label: "Quarter to date",
        fromDate,
        toDate: endOfToday,
        previousFromDate: new Date(fromDate.getTime() - duration),
        isSingleDay: false,
      };
    }
    case "custom": {
      const from = parseIstDate(options.from);
      const to = parseIstDate(options.to);
      if (!from || !to) break;
      const [start, end] = from <= to ? [from, to] : [to, from];
      const toDate = new Date(end.getTime() + DAY_MS);
      const duration = toDate.getTime() - start.getTime();
      const sameDay = duration === DAY_MS;
      const fmt = (d: Date) => formatIstDate(d, { day: "numeric", month: "short", year: "numeric" });
      return {
        key,
        label: sameDay ? fmt(start) : `${fmt(start)} – ${fmt(end)}`,
        fromDate: start,
        toDate,
        previousFromDate: new Date(start.getTime() - duration),
        isSingleDay: sameDay,
      };
    }
    default: {
      const match = /^days_(\d{1,4})$/.exec(key);
      if (match) {
        const count = Math.min(Math.max(parseInt(match[1], 10), 1), 3650);
        if (count === 30) return lastDays(30, "Last 30 days", "last30");
        if (count === 7) return lastDays(7, "Last 7 days", "last7");
        return lastDays(count, count === 1 ? "Today" : `Last ${count} days`, `days_${count}`);
      }
    }
  }

  return key === fallback ? parseDateRange("last30") : parseDateRange(fallback, { fallback: "last30" });
}

export async function getDashboardOverview(
  rangeParam: string = "last30",
  custom: { from?: string | null; to?: string | null } = {},
) {
  const [orders, inventory, customerCount] = await Promise.all([
    getOrdersForDashboard(),
    db.product.findMany({ select: { quantity: true } }),
    db.user.count({ where: { role: "CUSTOMER" } }),
  ]);

  const activeOrders = orders.filter((order: any) => order.status !== "CANCELLED");
  // The overview always compares against a previous period, so "all" falls back to last 30 days.
  const parsed = parseDateRange(rangeParam, { ...custom, fallback: "last30" });
  const range = parsed.fromDate && parsed.previousFromDate ? parsed : parseDateRange("last30");
  const fromDate = range.fromDate as Date;
  const previousFromDate = range.previousFromDate as Date;
  const { toDate, isSingleDay } = range;
  const periodLength = toDate.getTime() - fromDate.getTime();

  const inRange = (date: Date, start: Date, end: Date) => date >= start && date < end;
  const salesBetween = (start: Date, end: Date) =>
    activeOrders
      .filter((o: any) => inRange(o.createdAt, start, end))
      .reduce((sum: number, o: any) => sum + o.total, 0);

  const periodOrders = activeOrders.filter((order: any) => inRange(order.createdAt, fromDate, toDate));
  const totalSales = activeOrders.reduce((sum: number, order: any) => sum + order.total, 0);
  const itemsOrdered = activeOrders.reduce(
    (sum: number, order: any) => sum + order.items.reduce((itemSum: number, item: any) => itemSum + item.quantity, 0),
    0
  );
  const fulfilledOrders = orders.filter((order: any) => order.status === "SHIPPED" || order.status === "DELIVERED").length;
  const deliveredOrders = orders.filter((order: any) => order.status === "DELIVERED").length;
  const pendingOrders = orders.filter(
    (order: any) => order.status === "PENDING" || order.status === "CONFIRMED" || order.status === "PROCESSING"
  ).length;

  const productSales = new Map<string, { name: string; quantity: number }>();
  for (const order of periodOrders) {
    for (const item of order.items) {
      const current = productSales.get(item.productId) ?? { name: item.product.name, quantity: 0 };
      current.quantity += item.quantity;
      productSales.set(item.productId, current);
    }
  }

  // Single day: 4-hour IST buckets. Otherwise one point per IST calendar day,
  // compared with the same offset into the previous period.
  const HOUR_MS = 60 * 60 * 1000;
  const bucketMs = isSingleDay ? 4 * HOUR_MS : 24 * HOUR_MS;
  const previousOffset = fromDate.getTime() - previousFromDate.getTime();
  const chartData: { date: string; current: number; previous: number }[] = [];
  for (let start = fromDate.getTime(); start < toDate.getTime(); start += bucketMs) {
    const end = Math.min(start + bucketMs, toDate.getTime());
    const bucketStart = new Date(start);
    chartData.push({
      date: isSingleDay
        ? bucketStart.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" })
        : bucketStart.toLocaleDateString("en-IN", { month: "short", day: "numeric", timeZone: "Asia/Kolkata" }),
      current: salesBetween(bucketStart, new Date(end)),
      previous: salesBetween(new Date(start - previousOffset), new Date(end - previousOffset)),
    });
  }

  const formatDateRange = (from: Date, exclusiveEnd: Date) => {
    const format = (date: Date) =>
      date.toLocaleDateString("en-IN", { month: "short", day: "numeric", year: "numeric", timeZone: "Asia/Kolkata" });
    const lastDay = new Date(exclusiveEnd.getTime() - 1);
    return format(from) === format(lastDay) ? format(from) : `${format(from)}–${format(lastDay)}`;
  };

  return {
    rangeLabel: range.label,
    rangeKey: range.key,
    totalSales,
    periodSales: periodOrders.reduce((sum: number, order: any) => sum + order.total, 0),
    orderCount: orders.length,
    periodOrderCount: periodOrders.length,
    productCount: inventory.length,
    customerCount,
    itemsOrdered,
    fulfilledOrders,
    deliveredOrders,
    pendingOrders,
    recentOrders: orders.slice(0, 5).map((order: any) => ({
      id: order.id,
      status: order.status,
      total: order.total,
      customerName: order.user?.name || order.customerName || "Customer",
      itemCount: order.items.reduce((sum: number, item: any) => sum + item.quantity, 0),
    })),
    topProducts: [...productSales.values()]
      .sort((first: any, second: any) => second.quantity - first.quantity)
      .slice(0, 5),
    chartData,
    currentPeriodLabel: formatDateRange(fromDate, toDate),
    previousPeriodLabel: formatDateRange(previousFromDate, new Date(previousFromDate.getTime() + periodLength)),
    lowStockCount: inventory.filter((product: any) => product.quantity > 0 && product.quantity <= 5).length,
    outOfStockCount: inventory.filter((product: any) => product.quantity === 0).length,
  };
}

export async function getCustomersForDashboard() {
  const customers = await db.user.findMany({
    where: { role: "CUSTOMER" },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      createdAt: true,
      orders: { select: { total: true, status: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  return customers.map((customer: any) => ({
    id: customer.id,
    name: customer.name,
    email: customer.email,
    phone: customer.phone,
    createdAt: customer.createdAt.toISOString(),
    orderCount: customer.orders.length,
    amountSpent: customer.orders
      .filter((order: any) => order.status !== "CANCELLED")
      .reduce((sum: number, order: any) => sum + order.total, 0),
  }));
}

export async function getCustomerForDashboard(id: string) {
  const customer = await db.user.findUnique({
    where: { id },
    include: {
      orders: {
        include: {
          items: {
            include: {
              product: {
                select: { id: true, name: true, mainImage: true, slug: true },
              },
            },
          },
        },
        orderBy: { createdAt: "desc" },
      },
    },
  });

  if (!customer) return null;

  const amountSpent = customer.orders
    .filter((order: any) => order.status !== "CANCELLED")
    .reduce((sum: number, order: any) => sum + order.total, 0);

  return {
    ...customer,
    amountSpent,
  };
}

export async function getAnalyticsData(
  rangeParam: string = "all",
  custom: { from?: string | null; to?: string | null } = {},
) {
  const range = parseDateRange(rangeParam, { ...custom, fallback: "all" });
  const createdAtFilter = range.fromDate ? { createdAt: { gte: range.fromDate, lt: range.toDate } } : null;
  const whereClause = createdAtFilter
    ? { AND: [paidOrCodOrderPrismaFilter, createdAtFilter] }
    : paidOrCodOrderPrismaFilter;

  const [orders, customers, orderItems] = await Promise.all([
    db.order.findMany({
      where: whereClause,
      include: {
        items: {
          include: {
            product: { select: { id: true, name: true, price: true, mainImage: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    }),
    db.user.findMany({
      where: { role: "CUSTOMER" },
      select: { id: true, _count: { select: { orders: true } } },
    }),
    db.orderItem.findMany({
      where: createdAtFilter
        ? { AND: [{ order: paidOrCodOrderPrismaFilter }, { order: createdAtFilter }] }
        : { order: paidOrCodOrderPrismaFilter },
      include: {
        product: { select: { id: true, name: true, price: true } },
        order: { select: { status: true } },
      },
    }),
  ]);

  const activeOrders = orders.filter((o: any) => o.status !== "CANCELLED" && isOrderPaidOrCod(o));
  const grossSales = activeOrders.reduce((sum: number, o: any) => sum + o.total, 0);
  const totalOrders = activeOrders.length;
  const ordersFulfilled = activeOrders.filter((o: any) => ["SHIPPED", "DELIVERED"].includes(o.status)).length;

  const totalCustomers = customers.length;
  const returningCustomers = customers.filter((c: any) => c._count.orders > 1).length;
  const returningCustomerRate = totalCustomers > 0 ? Math.round((returningCustomers / totalCustomers) * 100) : 0;

  const averageOrderValue = totalOrders > 0 ? Math.round(grossSales / totalOrders) : 0;

  // Aggregate sales by product
  const productSalesMap = new Map<string, { id: string; name: string; totalSales: number; quantity: number }>();

  orderItems.forEach((item: any) => {
    if (item.order.status === "CANCELLED" || !item.product) return;
    const existing = productSalesMap.get(item.productId) || {
      id: item.productId,
      name: item.product.name,
      totalSales: 0,
      quantity: 0,
    };
    existing.totalSales += item.unitPrice * item.quantity;
    existing.quantity += item.quantity;
    productSalesMap.set(item.productId, existing);
  });

  const salesByProduct = Array.from(productSalesMap.values()).sort((a: any, b: any) => b.totalSales - a.totalSales);

  return {
    range: range.key,
    rangeLabel: range.label,
    from: custom.from ?? null,
    to: custom.to ?? null,
    grossSales,
    totalOrders,
    ordersFulfilled,
    returningCustomerRate,
    averageOrderValue,
    salesByProduct,
    allOrdersCount: orders.length,
  };
}
