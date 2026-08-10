"use client";

import { Loader2, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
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
import {
  discountRuleOf,
  formatDiscountRule,
  manualDiscount,
} from "@/lib/sibling-discount-shared";
import type { School, SiblingGroup, Student } from "@/lib/types";

import { createStudent, updateStudent, type StudentInput } from "./actions";

const NO_SIBLING = "__none__";

function emptyForm(): StudentInput {
  return {
    name: "",
    father_name: "",
    school_name: "",
    date_of_birth: "",
    class_name: "",
    whatsapp_number: "",
    monthly_fee: 0,
    discount: 0,
    discount_reason: "",
    sibling_id: null,
    school_id: null,
    sibling_group_id: null,
    active: true,
  };
}

function fromStudent(student: Student): StudentInput {
  return {
    name: student.name,
    father_name: student.father_name,
    // No longer editable — the School dropdown (school_id) replaced it. Carried
    // through unchanged so saving a legacy student doesn't erase their record.
    school_name: student.school_name ?? "",
    date_of_birth: student.date_of_birth ?? "",
    class_name: student.class_name,
    whatsapp_number: student.whatsapp_number ?? "",
    monthly_fee: Number(student.monthly_fee),
    // The field edits the manual discount only — the sibling portion is
    // managed on /siblings and re-derived on save.
    discount: manualDiscount(student),
    discount_reason: student.discount_reason ?? "",
    sibling_id: student.sibling_id,
    school_id: student.school_id,
    sibling_group_id: student.sibling_group_id,
    active: student.active,
  };
}

export function StudentFormDialog({
  student,
  siblings,
  schools,
  siblingGroups,
  trigger,
}: {
  student?: Student;
  /** Candidate siblings — the caller excludes the student being edited. */
  siblings: Pick<Student, "id" | "name" | "class_name">[];
  schools: School[];
  siblingGroups: SiblingGroup[];
  trigger?: React.ReactNode;
}) {
  const isEdit = Boolean(student);
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<StudentInput>(() =>
    student ? fromStudent(student) : emptyForm()
  );
  const [pending, startTransition] = useTransition();

  function set<K extends keyof StudentInput>(key: K, value: StudentInput[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  // Reset to a clean slate whenever the dialog reopens, so a cancelled edit
  // doesn't leak into the next one.
  function handleOpenChange(next: boolean) {
    if (next) setForm(student ? fromStudent(student) : emptyForm());
    setOpen(next);
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();

    startTransition(async () => {
      const result = isEdit
        ? await updateStudent(student!.id, form)
        : await createStudent(form);

      if (result.ok) {
        toast.success(isEdit ? "Student updated." : "Student added.");
        setOpen(false);
        router.refresh();
      } else {
        toast.error(result.error);
      }
    });
  }

  const finalFee = Math.max(
    (Number(form.monthly_fee) || 0) - (Number(form.discount) || 0),
    0
  );

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button>
            <Plus className="mr-2 h-4 w-4" />
            Add Student
          </Button>
        )}
      </DialogTrigger>

      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Edit Student" : "Add Student"}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? `Updating ${student!.unique_code}.`
              : "A unique code (STU-001, STU-002…) is assigned automatically."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-2">
            <Label htmlFor="name">Student Name *</Label>
            <Input
              id="name"
              value={form.name}
              onChange={(e) => set("name", e.target.value)}
              required
            />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="father_name">Father Name *</Label>
            <Input
              id="father_name"
              value={form.father_name}
              onChange={(e) => set("father_name", e.target.value)}
              required
            />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="class_name">Class *</Label>
            <Input
              id="class_name"
              placeholder="e.g. 9th, Computer"
              value={form.class_name}
              onChange={(e) => set("class_name", e.target.value)}
              required
            />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="school_id">School</Label>
            <Select
              value={form.school_id ?? NO_SIBLING}
              onValueChange={(value) =>
                set("school_id", value === NO_SIBLING ? null : value)
              }
            >
              <SelectTrigger id="school_id">
                <SelectValue placeholder="None" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_SIBLING}>None</SelectItem>
                {schools.map((school) => (
                  <SelectItem key={school.id} value={school.id}>
                    {school.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="sibling_group_id">Sibling Group</Label>
            <Select
              value={form.sibling_group_id ?? NO_SIBLING}
              onValueChange={(value) =>
                set("sibling_group_id", value === NO_SIBLING ? null : value)
              }
            >
              <SelectTrigger id="sibling_group_id">
                <SelectValue placeholder="None" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_SIBLING}>None</SelectItem>
                {siblingGroups.map((group) => (
                  <SelectItem key={group.id} value={group.id}>
                    {group.family_name} (
                    {formatDiscountRule(discountRuleOf(group))})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="date_of_birth">Date of Birth</Label>
            <Input
              id="date_of_birth"
              type="date"
              value={form.date_of_birth}
              onChange={(e) => set("date_of_birth", e.target.value)}
            />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="whatsapp_number">Parent WhatsApp</Label>
            <Input
              id="whatsapp_number"
              placeholder="923001234567"
              value={form.whatsapp_number}
              onChange={(e) => set("whatsapp_number", e.target.value)}
            />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="monthly_fee">Monthly Fee (Rs.) *</Label>
            <Input
              id="monthly_fee"
              type="number"
              min={0}
              step="1"
              value={form.monthly_fee}
              onChange={(e) => set("monthly_fee", Number(e.target.value))}
              required
            />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="discount">Manual Discount (Rs.)</Label>
            <Input
              id="discount"
              type="number"
              min={0}
              step="1"
              value={form.discount}
              onChange={(e) => set("discount", Number(e.target.value))}
            />
          </div>

          <div className="grid gap-2 sm:col-span-2">
            <Label htmlFor="discount_reason">Discount Reason</Label>
            <Input
              id="discount_reason"
              placeholder="e.g. Sibling discount"
              value={form.discount_reason}
              onChange={(e) => set("discount_reason", e.target.value)}
            />
          </div>

          <div className="grid gap-2">
            <Label htmlFor="sibling">Sibling</Label>
            <Select
              value={form.sibling_id ?? NO_SIBLING}
              onValueChange={(value) =>
                set("sibling_id", value === NO_SIBLING ? null : value)
              }
            >
              <SelectTrigger id="sibling">
                <SelectValue placeholder="None" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_SIBLING}>None</SelectItem>
                {siblings.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name} ({s.class_name})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid gap-2">
            <Label htmlFor="active">Status</Label>
            <Select
              value={form.active ? "active" : "inactive"}
              onValueChange={(value) => set("active", value === "active")}
            >
              <SelectTrigger id="active">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="active">Active</SelectItem>
                <SelectItem value="inactive">Inactive</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="rounded-md bg-slate-50 px-4 py-3 text-sm sm:col-span-2">
            <span className="text-slate-500">Final fee: </span>
            <span className="font-semibold text-slate-900">
              {formatCurrency(finalFee)}
            </span>
            <span className="text-slate-500"> / month</span>
            {form.sibling_group_id && (
              <p className="mt-1 text-xs text-slate-500">
                Before the sibling discount — that is applied automatically once
                saved, based on this student&apos;s rank in the group.
              </p>
            )}
          </div>

          <DialogFooter className="sm:col-span-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
              disabled={pending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {isEdit ? "Save Changes" : "Add Student"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
