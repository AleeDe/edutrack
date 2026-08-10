"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import type { SiblingGroup } from "@/lib/types";

import { deleteSiblingGroup } from "./actions";
import {
  SiblingGroupDialog,
  type SelectableStudent,
} from "./sibling-group-dialog";

export function SiblingGroupActions({
  group,
  students,
  memberIds,
}: {
  group: SiblingGroup;
  students: SelectableStudent[];
  memberIds: string[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function handleDelete() {
    if (
      !confirm(
        `Delete "${group.family_name}"? Its students keep their manual discounts but lose the sibling discount.`
      )
    ) {
      return;
    }

    startTransition(async () => {
      const result = await deleteSiblingGroup(group.id);
      if (result.ok) {
        toast.success("Group deleted.");
        router.refresh();
      } else {
        toast.error(result.error);
      }
    });
  }

  return (
    <div className="flex shrink-0 gap-1">
      <SiblingGroupDialog
        group={group}
        students={students}
        memberIds={memberIds}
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
        disabled={pending}
        className="text-red-600 hover:bg-red-50 hover:text-red-700"
      >
        <Trash2 className="h-4 w-4" />
      </Button>
    </div>
  );
}
