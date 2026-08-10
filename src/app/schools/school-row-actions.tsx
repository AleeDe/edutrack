"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import type { School } from "@/lib/types";

import { deleteSchool } from "./actions";
import { SchoolFormDialog } from "./school-form-dialog";

export function SchoolRowActions({
  school,
  studentCount,
}: {
  school: School;
  studentCount: number;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const blocked = studentCount > 0;

  function handleDelete() {
    if (!confirm(`Delete "${school.name}"? This cannot be undone.`)) return;

    startTransition(async () => {
      const result = await deleteSchool(school.id);
      if (result.ok) {
        toast.success("School deleted.");
        router.refresh();
      } else {
        toast.error(result.error);
      }
    });
  }

  return (
    <div className="flex justify-end gap-1">
      <SchoolFormDialog
        school={school}
        trigger={
          <Button variant="ghost" size="sm">
            Edit
          </Button>
        }
      />
      <Button
        variant="ghost"
        size="sm"
        onClick={handleDelete}
        disabled={pending || blocked}
        title={
          blocked
            ? "Reassign this school's students before deleting it."
            : "Delete school"
        }
        className="text-red-600 hover:bg-red-50 hover:text-red-700"
      >
        <Trash2 className="h-4 w-4" />
      </Button>
    </div>
  );
}
