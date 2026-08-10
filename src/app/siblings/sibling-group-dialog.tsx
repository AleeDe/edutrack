"use client";

import { Loader2, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatCurrency } from "@/lib/format";
import { allocateSiblingDiscounts } from "@/lib/sibling-discount-shared";
import type { SiblingGroup, Student } from "@/lib/types";

import { createSiblingGroup, updateSiblingGroup } from "./actions";

export type SelectableStudent = Pick<
  Student,
  | "id"
  | "name"
  | "class_name"
  | "monthly_fee"
  | "discount"
  | "sibling_discount_amount"
  | "final_fee"
  | "sibling_group_id"
>;

export function SiblingGroupDialog({
  group,
  students,
  memberIds = [],
  trigger,
}: {
  group?: SiblingGroup;
  students: SelectableStudent[];
  memberIds?: string[];
  trigger?: React.ReactNode;
}) {
  const isEdit = Boolean(group);
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  const [familyName, setFamilyName] = useState(group?.family_name ?? "");
  const [discountType, setDiscountType] = useState<"percentage" | "fixed">(
    group?.discount_type === "fixed" ? "fixed" : "percentage"
  );
  const [percentage, setPercentage] = useState(
    Number(group?.discount_percentage ?? 10)
  );
  const [amount, setAmount] = useState(Number(group?.discount_amount ?? 0));
  const [selected, setSelected] = useState<string[]>(memberIds);

  function reset() {
    setFamilyName(group?.family_name ?? "");
    setDiscountType(group?.discount_type === "fixed" ? "fixed" : "percentage");
    setPercentage(Number(group?.discount_percentage ?? 10));
    setAmount(Number(group?.discount_amount ?? 0));
    setSelected(memberIds);
  }

  function handleOpenChange(next: boolean) {
    if (next) reset();
    setOpen(next);
  }

  function toggle(id: string) {
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id]
    );
  }

  // Students already in *another* group can't be picked without first being
  // removed there — showing them would let two groups claim the same student.
  const available = useMemo(
    () =>
      students.filter(
        (s) => !s.sibling_group_id || s.sibling_group_id === group?.id
      ),
    [students, group?.id]
  );

  const byId = useMemo(
    () => new Map(students.map((s) => [s.id, s])),
    [students]
  );

  // Live preview of what saving would do, using the same allocator the
  // server uses.
  const preview = useMemo(() => {
    const chosen = selected
      .map((id) => byId.get(id))
      .filter((s): s is SelectableStudent => Boolean(s));
    return allocateSiblingDiscounts(chosen, {
      type: discountType,
      percentage,
      amount,
    });
  }, [selected, discountType, percentage, amount, byId]);

  const previewTotals = useMemo(
    () =>
      preview.reduce(
        (totals, row) => ({
          beforeDiscount: totals.beforeDiscount + row.base_fee,
          discount: totals.discount + row.sibling_discount_amount,
          payable: totals.payable + row.final_fee,
        }),
        { beforeDiscount: 0, discount: 0, payable: 0 }
      ),
    [preview]
  );

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();

    startTransition(async () => {
      const input = {
        family_name: familyName,
        discount_type: discountType,
        discount_percentage: Number(percentage),
        discount_amount: Number(amount),
        student_ids: selected,
      };

      const result = isEdit
        ? await updateSiblingGroup(group!.id, input)
        : await createSiblingGroup(input);

      if (result.ok) {
        toast.success(isEdit ? "Group updated." : "Sibling group created.");
        setOpen(false);
        router.refresh();
      } else {
        toast.error(result.error);
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button>
            <Plus className="mr-2 h-4 w-4" />
            New Group
          </Button>
        )}
      </DialogTrigger>

      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>
            {isEdit ? "Edit Sibling Group" : "New Sibling Group"}
          </DialogTitle>
          <DialogDescription>
            Select at least 2 students. The discount is taken off the combined
            family fee, once — not per student.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="grid gap-2 sm:col-span-3">
              <Label htmlFor="family_name">Family Name *</Label>
              <Input
                id="family_name"
                value={familyName}
                onChange={(e) => setFamilyName(e.target.value)}
                placeholder="e.g. Khan Family"
                required
              />
            </div>

            <div className="grid gap-2">
              <Label htmlFor="discount_type">Discount Type *</Label>
              <Select
                value={discountType}
                onValueChange={(v) =>
                  setDiscountType(v as "percentage" | "fixed")
                }
              >
                <SelectTrigger id="discount_type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="percentage">Percentage (%)</SelectItem>
                  <SelectItem value="fixed">Fixed Amount (Rs.)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Only the field matching the chosen type is shown, so there's
                never an ambiguous second value on screen. */}
            {discountType === "percentage" ? (
              <div className="grid gap-2 sm:col-span-2">
                <Label htmlFor="discount_percentage">Discount (%) *</Label>
                <Input
                  id="discount_percentage"
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  value={percentage}
                  onChange={(e) => setPercentage(Number(e.target.value))}
                  required
                />
                <p className="text-xs text-slate-500">
                  Each sibling after the first gets this percentage off their
                  fee.
                </p>
              </div>
            ) : (
              <div className="grid gap-2 sm:col-span-2">
                <Label htmlFor="discount_amount">Discount (Rs.) *</Label>
                <Input
                  id="discount_amount"
                  type="number"
                  min={0}
                  step="50"
                  value={amount}
                  onChange={(e) => setAmount(Number(e.target.value))}
                  required
                />
                <p className="text-xs text-slate-500">
                  Each sibling after the first gets this many rupees off. Capped
                  at their fee, so it never goes below zero.
                </p>
              </div>
            )}
          </div>

          <div className="grid gap-2">
            <Label>Students ({selected.length} selected)</Label>
            <div className="max-h-64 overflow-y-auto rounded-md border border-slate-200">
              {available.length === 0 ? (
                <p className="p-4 text-sm text-slate-500">
                  No students available. Students already in another group must
                  be removed from it first.
                </p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {available.map((student) => (
                    <li key={student.id}>
                      <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-slate-50">
                        <Checkbox
                          checked={selected.includes(student.id)}
                          onCheckedChange={() => toggle(student.id)}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-medium text-slate-900">
                            {student.name}
                          </span>
                          <span className="block text-xs text-slate-500">
                            {student.class_name}
                          </span>
                        </span>
                        <span className="shrink-0 text-sm text-slate-600">
                          {formatCurrency(student.monthly_fee)}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {preview.length >= 2 && (
            <div className="rounded-md bg-slate-50 p-4">
              <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">
                Preview
              </p>
              <ul className="grid gap-1.5">
                {preview.map((row) => {
                  const student = byId.get(row.student_id)!;
                  return (
                    <li
                      key={row.student_id}
                      className="flex items-center justify-between gap-3 text-sm"
                    >
                      <span className="min-w-0 truncate text-slate-700">
                        {student.name}
                      </span>
                      <span className="shrink-0">
                        {row.sibling_discount_amount > 0 && (
                          <span className="mr-2 text-xs text-emerald-600">
                            −{formatCurrency(row.sibling_discount_amount)}
                          </span>
                        )}
                        <span className="font-semibold text-slate-900">
                          {formatCurrency(row.final_fee)}
                        </span>
                      </span>
                    </li>
                  );
                })}
              </ul>

              {/* Same subtotal → discount → payable breakdown as the group
                  card, so the preview and the saved result read alike. */}
              <dl className="mt-3 space-y-1 border-t border-slate-200 pt-3 text-sm">
                <div className="flex items-center justify-between">
                  <dt className="text-slate-500">Total before discount</dt>
                  <dd className="tabular-nums text-slate-600">
                    {formatCurrency(previewTotals.beforeDiscount)}
                  </dd>
                </div>

                {previewTotals.discount > 0 && (
                  <div className="flex items-center justify-between">
                    <dt className="text-slate-500">Sibling discount</dt>
                    <dd className="tabular-nums text-emerald-600">
                      −{formatCurrency(previewTotals.discount)}
                    </dd>
                  </div>
                )}

                <div className="flex items-center justify-between border-t border-slate-200 pt-1">
                  <dt className="font-medium text-slate-700">
                    Payable after discount
                  </dt>
                  <dd className="tabular-nums font-semibold text-slate-900">
                    {formatCurrency(previewTotals.payable)}
                  </dd>
                </div>
              </dl>
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
              disabled={pending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={pending || selected.length < 2}>
              {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {isEdit ? "Save Changes" : "Create Group"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
