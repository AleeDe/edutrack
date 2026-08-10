import { Users } from "lucide-react";
import Link from "next/link";

import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatCurrency } from "@/lib/format";
import {
  discountRuleOf,
  formatDiscountRule,
} from "@/lib/sibling-discount-shared";
import { createSupabaseAdminClient } from "@/lib/supabase/server";
import type { SiblingGroup, Student } from "@/lib/types";

import { SiblingGroupDialog } from "./sibling-group-dialog";
import { SiblingGroupActions } from "./sibling-group-actions";

export const dynamic = "force-dynamic";

export default async function SiblingsPage() {
  const supabase = createSupabaseAdminClient();

  const [groupsResult, studentsResult] = await Promise.all([
    supabase.from("siblings").select("*").order("family_name"),
    supabase
      .from("students")
      .select(
        "id, name, class_name, monthly_fee, discount, sibling_discount_amount, final_fee, sibling_group_id"
      )
      .eq("active", true)
      .order("name"),
  ]);

  if (groupsResult.error || studentsResult.error) {
    return (
      <>
        <PageHeader title="Sibling Groups" />
        <Card className="p-6 text-sm text-red-600">
          Could not load sibling groups:{" "}
          {groupsResult.error?.message ?? studentsResult.error?.message}
        </Card>
      </>
    );
  }

  const groups = (groupsResult.data ?? []) as SiblingGroup[];
  const students = (studentsResult.data ?? []) as Pick<
    Student,
    | "id"
    | "name"
    | "class_name"
    | "monthly_fee"
    | "discount"
    | "sibling_discount_amount"
    | "final_fee"
    | "sibling_group_id"
  >[];

  const membersByGroup = new Map<string, typeof students>();
  for (const student of students) {
    if (!student.sibling_group_id) continue;
    const list = membersByGroup.get(student.sibling_group_id) ?? [];
    list.push(student);
    membersByGroup.set(student.sibling_group_id, list);
  }

  return (
    <>
      <PageHeader
        title="Sibling Groups"
        description="The group discount comes off the family's combined fee, once per family."
      >
        <SiblingGroupDialog students={students} />
      </PageHeader>

      {groups.length === 0 ? (
        <Card className="p-10 text-center text-sm text-slate-500">
          No sibling groups yet. Create one to apply family discounts.
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {groups.map((group) => {
            // Sorted the same way the discount engine ranks them, so the
            // list order matches the allocation preview.
            const members = (membersByGroup.get(group.id) ?? [])
              .slice()
              .sort(
                (a, b) =>
                  Number(b.monthly_fee) - Number(a.monthly_fee) ||
                  a.id.localeCompare(b.id)
              );

            const totalDiscount = members.reduce(
              (sum, m) => sum + Number(m.sibling_discount_amount),
              0
            );
            const totalPayable = members.reduce(
              (sum, m) => sum + Number(m.final_fee),
              0
            );
            // final_fee is already net of the discount, so the pre-discount
            // figure is recovered by adding the sibling portion back.
            const totalBeforeDiscount = totalPayable + totalDiscount;

            return (
              <Card key={group.id}>
                <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
                  <div className="min-w-0">
                    <CardTitle className="text-base">
                      {group.family_name}
                    </CardTitle>
                    <p className="mt-1 flex items-center gap-2 text-sm text-slate-500">
                      <Users className="h-3.5 w-3.5" />
                      {members.length} student
                      {members.length === 1 ? "" : "s"}
                      <Badge
                        variant="secondary"
                        className="bg-blue-100 text-blue-700 hover:bg-blue-100"
                      >
                        {formatDiscountRule(discountRuleOf(group))} off
                      </Badge>
                    </p>
                  </div>
                  <SiblingGroupActions
                    group={group}
                    students={students}
                    memberIds={members.map((m) => m.id)}
                  />
                </CardHeader>

                <CardContent className="pt-0">
                  {members.length === 0 ? (
                    <p className="py-4 text-sm text-slate-500">
                      No students assigned yet.
                    </p>
                  ) : (
                    <ul className="divide-y divide-slate-100">
                      {members.map((member) => (
                        <li
                          key={member.id}
                          className="flex items-center justify-between gap-3 py-2.5"
                        >
                          <div className="min-w-0">
                            <Link
                              href={`/students/${member.id}`}
                              className="text-sm font-medium text-slate-900 hover:underline"
                            >
                              {member.name}
                            </Link>
                            <div className="text-xs text-slate-500">
                              {member.class_name}
                            </div>
                          </div>
                          <div className="shrink-0 text-right">
                            <div className="text-sm font-semibold text-slate-900">
                              {formatCurrency(member.final_fee)}
                            </div>
                            {Number(member.sibling_discount_amount) > 0 && (
                              <div className="text-xs text-slate-500">
                                <span className="line-through">
                                  {formatCurrency(
                                    Number(member.final_fee) +
                                      Number(member.sibling_discount_amount)
                                  )}
                                </span>{" "}
                                <span className="text-emerald-600">
                                  −
                                  {formatCurrency(
                                    member.sibling_discount_amount
                                  )}
                                </span>
                              </div>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}

                  {/* Spelled out as subtotal → discount → payable so the
                      family total is verifiable at a glance. */}
                  <dl className="mt-3 space-y-1 border-t border-slate-100 pt-3 text-sm">
                    <div className="flex items-center justify-between">
                      <dt className="text-slate-500">Total before discount</dt>
                      <dd className="tabular-nums text-slate-600">
                        {formatCurrency(totalBeforeDiscount)}
                      </dd>
                    </div>

                    {totalDiscount > 0 && (
                      <div className="flex items-center justify-between">
                        <dt className="text-slate-500">Sibling discount</dt>
                        <dd className="tabular-nums text-emerald-600">
                          −{formatCurrency(totalDiscount)}
                        </dd>
                      </div>
                    )}

                    <div className="flex items-center justify-between border-t border-slate-100 pt-1">
                      <dt className="font-medium text-slate-700">
                        Payable after discount
                      </dt>
                      <dd className="tabular-nums font-semibold text-slate-900">
                        {formatCurrency(totalPayable)}
                      </dd>
                    </div>
                  </dl>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
