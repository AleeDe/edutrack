import { PageHeader } from "@/components/page-header";
import { PeriodSelector } from "@/components/period-selector";
import { Card } from "@/components/ui/card";
import { isWhatsAppConfigured } from "@/lib/env";
import { formatCurrency } from "@/lib/format";
import { getFeeRowsForPeriod, resolvePeriod } from "@/lib/queries";
import {
  discountRuleOf,
  formatDiscountRule,
} from "@/lib/sibling-discount-shared";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import type { SiblingGroup } from "@/lib/types";

import { getDeliveryMap } from "./actions";
import { type FamilyInvoiceCard } from "./invoice-document";
import { InvoicesClient } from "./invoices-client";

export const dynamic = "force-dynamic";

export default async function InvoicesPage({
  searchParams,
}: {
  searchParams: { month?: string; year?: string };
}) {
  const { month, year } = resolvePeriod(searchParams);
  const { rows, error } = await getFeeRowsForPeriod(month, year);

  if (error) {
    return (
      <>
        <PageHeader title="Invoices" />
        <Card className="p-6 text-sm text-red-600">
          Could not load invoices: {error}
        </Card>
      </>
    );
  }

  const supabase = createSupabaseAdminClient();
  const { data: groupRows } = await supabase.from("siblings").select("*");
  const groups = new Map(
    ((groupRows ?? []) as SiblingGroup[]).map((g) => [g.id, g])
  );

  // Group students into families. A student with no sibling_group_id is their
  // own family, keyed by student id — mirroring the family_invoices view.
  const families = new Map<string, FamilyInvoiceCard>();

  for (const row of rows) {
    const key = row.sibling_group_id ?? row.id;
    const group = row.sibling_group_id
      ? groups.get(row.sibling_group_id)
      : undefined;

    const family =
      families.get(key) ??
      ({
        key,
        familyName: group?.family_name ?? row.name,
        isFamily: Boolean(group),
        // Pre-formatted here so the invoice renders "10%" or "Rs. 300"
        // without needing to know the rule's shape.
        discountLabel: group ? formatDiscountRule(discountRuleOf(group)) : "",
        // Siblings share a guardian, so the first student's contact details
        // stand for the whole family on the invoice.
        fatherName: row.father_name,
        whatsappNumber: row.whatsapp_number,
        students: [],
        subtotal: 0,
        discount: 0,
        netPayable: 0,
        paid: 0,
        generatedAt: null,
        lastPaymentAt: null,
      } satisfies FamilyInvoiceCard);

    // Fee records are the source of truth once generated; before that the
    // student's final_fee stands in, matching /fees and the dashboard.
    const due = Number(row.fee?.amount_due ?? row.final_fee);
    const paid = Number(row.fee?.amount_paid ?? 0);
    // Both discounts show on the invoice: the recurring sibling one and any
    // one-off applied to this month.
    const siblingDiscount =
      Number(row.sibling_discount_amount) +
      Number(row.fee?.monthly_discount ?? 0);

    family.students.push({
      id: row.id,
      name: row.name,
      code: row.unique_code,
      className: row.class_name,
      status: row.fee?.status ?? (due <= 0 ? "paid" : "pending"),
      paidAmount: paid,
      // The pre-discount figure, so the card's arithmetic reads correctly.
      grossFee: due + siblingDiscount,
      siblingDiscount,
      fee: due,
    });

    family.subtotal += due + siblingDiscount;
    family.discount += siblingDiscount;
    family.netPayable += due;
    family.paid += paid;

    // Siblings are generated in one batch, so the earliest record stands for
    // when the family's invoice was raised.
    if (
      row.fee?.created_at &&
      (family.generatedAt === null || row.fee.created_at < family.generatedAt)
    ) {
      family.generatedAt = row.fee.created_at;
    }

    // The latest payment across the family — what "settled on" should show.
    if (
      row.fee?.paid_date &&
      (family.lastPaymentAt === null || row.fee.paid_date > family.lastPaymentAt)
    ) {
      family.lastPaymentAt = row.fee.paid_date;
    }

    families.set(key, family);
  }

  const invoices = Array.from(families.values()).sort((a, b) =>
    a.familyName.localeCompare(b.familyName)
  );

  const grandTotal = invoices.reduce((sum, f) => sum + f.netPayable, 0);
  const totalDiscount = invoices.reduce((sum, f) => sum + f.discount, 0);

  return (
    <>
      <PageHeader
        title="Invoices"
        description={`${invoices.length} famil${
          invoices.length === 1 ? "y" : "ies"
        } · ${formatCurrency(grandTotal)} payable${
          totalDiscount > 0
            ? ` · ${formatCurrency(totalDiscount)} sibling discount`
            : ""
        }`}
      >
        <div className="no-print flex flex-wrap gap-2">
          <PeriodSelector month={month} year={year} />
        </div>
      </PageHeader>

      <InvoicesClient
        invoices={invoices}
        month={month}
        year={year}
        whatsappConfigured={isWhatsAppConfigured()}
        delivery={Object.fromEntries(await getDeliveryMap(month, year))}
      />
    </>
  );
}
