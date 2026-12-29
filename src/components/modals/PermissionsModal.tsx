"use client";

import { PermissionsModalForm } from "@/components/token/PermissionsModal";
import type { Permissions } from "@/lib/token";

export interface PermissionsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialPermissions?: Permissions;
  onSubmit: (permissions: Permissions) => void;
  mintType: "nft" | "collection";
}

export function PermissionsModal({
  open,
  onOpenChange,
  initialPermissions,
  onSubmit,
  mintType,
}: PermissionsModalProps) {
  return (
    <PermissionsModalForm
      open={open}
      onOpenChange={onOpenChange}
      initialPermissions={initialPermissions}
      onSubmit={onSubmit}
      title="Permissions"
      buttonText="Save permissions"
      mintType={mintType}
    />
  );
}
