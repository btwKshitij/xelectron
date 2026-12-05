"use client";

import { Download } from "lucide-react";

interface Customer {
  id: string;
  name: string;
  email: string;
  phone: string;
  createdAt: string;
  orderCount: number;
  amountSpent: number;
}

export function DownloadCustomersButton({ customers }: { customers: Customer[] }) {
  function handleDownload() {
    const headers = ["Name", "Email", "Phone", "Orders", "Amount Spent", "Joined"];
    const rows = customers.map((c) => [
      c.name,
      c.email,
      c.phone,
      c.orderCount,
      c.amountSpent,
      new Date(c.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }),
    ]);

    const csvContent = [
      headers.join(","),
      ...rows.map((row) =>
        row.map((val) => {
          const str = String(val);
          return str.includes(",") || str.includes('"') ? `"${str.replace(/"/g, '""')}"` : str;
        }).join(",")
      ),
    ].join("\n");

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `customers-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <button
      type="button"
      onClick={handleDownload}
      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-black/10 bg-white px-3 text-xs font-medium text-black hover:bg-black/5"
    >
      <Download className="size-3.5" />
      Download
    </button>
  );
}
