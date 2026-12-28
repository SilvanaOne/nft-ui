"use client";

import { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  CollectionPermissions,
  NftPermissions,
  type Permissions,
} from "@/lib/token";

export interface PermissionsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialPermissions?: Permissions;
  onSubmit: (permissions: Permissions) => void;
  title?: string;
  buttonText: string;
  mintType: "nft" | "collection";
}

type PermissionKey =
  | "canChangeOwnerByProof"
  | "canTransfer"
  | "canApprove"
  | "canChangeMetadata"
  | "canChangeStorage"
  | "canChangeName"
  | "canChangeMetadataVerificationKeyHash"
  | "canPause"
  | "isPaused"
  | "requireOwnerAuthorizationToUpgrade"
  | "requireTransferApproval";

interface PermissionDescriptor {
  label: string;
  key: PermissionKey;
  description: string;
  defaultValue: boolean;
}

const PERMISSION_ITEMS: PermissionDescriptor[] = [
  {
    label: "Can change owner by proof",
    key: "canChangeOwnerByProof",
    description:
      "Allow changing the NFT owner via a zero-knowledge proof.",
    defaultValue: false,
  },
  {
    label: "Can transfer",
    key: "canTransfer",
    description: "Allow the owner to transfer the NFT.",
    defaultValue: true,
  },
  {
    label: "Can approve",
    key: "canApprove",
    description:
      "Allow the owner to approve an address authorized to transfer the NFT.",
    defaultValue: true,
  },
  {
    label: "Can change metadata",
    key: "canChangeMetadata",
    description: "Allow the owner to change the NFT metadata.",
    defaultValue: false,
  },
  {
    label: "Can change storage",
    key: "canChangeStorage",
    description: "Allow the owner to change the NFT storage address.",
    defaultValue: false,
  },
  {
    label: "Can change name",
    key: "canChangeName",
    description: "Allow the owner to rename the NFT.",
    defaultValue: false,
  },
  {
    label: "Can change metadata verification key hash",
    key: "canChangeMetadataVerificationKeyHash",
    description:
      "Allow the owner to update the metadata verification key hash.",
    defaultValue: false,
  },
  {
    label: "Can pause",
    key: "canPause",
    description: "Allow pausing the NFT.",
    defaultValue: true,
  },
  {
    label: "Is paused",
    key: "isPaused",
    description: "Start the NFT in a paused state.",
    defaultValue: false,
  },
  {
    label: "Require owner authorization to upgrade",
    key: "requireOwnerAuthorizationToUpgrade",
    description: "Require the NFT owner to authorize contract upgrades.",
    defaultValue: false,
  },
  {
    label: "Require transfer approval",
    key: "requireTransferApproval",
    description:
      "Require the collection admin to approve transfers in this collection.",
    defaultValue: false,
  },
];

function buildValuesMap(initial?: Permissions): Record<PermissionKey, boolean> {
  return {
    canChangeOwnerByProof:
      initial?.nft.canChangeOwnerByProof ?? false,
    canTransfer: initial?.nft.canTransfer ?? true,
    canApprove: initial?.nft.canApprove ?? true,
    canChangeMetadata: initial?.nft.canChangeMetadata ?? false,
    canChangeStorage: initial?.nft.canChangeStorage ?? false,
    canChangeName: initial?.nft.canChangeName ?? false,
    canChangeMetadataVerificationKeyHash:
      initial?.nft.canChangeMetadataVerificationKeyHash ?? false,
    canPause: initial?.nft.canPause ?? true,
    isPaused: initial?.nft.isPaused ?? false,
    requireOwnerAuthorizationToUpgrade:
      initial?.nft.requireOwnerAuthorizationToUpgrade ?? false,
    requireTransferApproval:
      initial?.collection.requireTransferApproval ?? false,
  };
}

export function PermissionsModalForm({
  open,
  onOpenChange,
  initialPermissions,
  onSubmit,
  title = "Permissions",
  buttonText,
  mintType,
}: PermissionsModalProps) {
  const baseId = useId();
  const [values, setValues] = useState<Record<PermissionKey, boolean>>(() =>
    buildValuesMap(initialPermissions)
  );

  useEffect(() => {
    if (open) {
      setValues(buildValuesMap(initialPermissions));
    }
  }, [open, initialPermissions]);

  const handleSave = () => {
    const nft = new NftPermissions({
      canChangeOwnerByProof: values.canChangeOwnerByProof,
      canTransfer: values.canTransfer,
      canApprove: values.canApprove,
      canChangeMetadata: values.canChangeMetadata,
      canChangeStorage: values.canChangeStorage,
      canChangeName: values.canChangeName,
      canChangeMetadataVerificationKeyHash:
        values.canChangeMetadataVerificationKeyHash,
      canPause: values.canPause,
      isPaused: values.isPaused,
      requireOwnerAuthorizationToUpgrade:
        values.requireOwnerAuthorizationToUpgrade,
    });
    const collection = new CollectionPermissions({
      requireTransferApproval: values.requireTransferApproval,
    });
    onSubmit({ nft, collection });
    onOpenChange(false);
  };

  const visibleItems = PERMISSION_ITEMS.filter(
    (item) =>
      mintType === "collection" || item.key !== "requireTransferApproval"
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            Configure on-chain permissions for this{" "}
            {mintType === "collection" ? "collection and master NFT" : "NFT"}.
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[55vh] divide-y divide-jacarta-100 overflow-y-auto pr-1 dark:divide-jacarta-600">
          {visibleItems.map((item) => {
            const inputId = `${baseId}-${item.key}`;
            const descId = `${inputId}-desc`;
            return (
              <div
                key={item.key}
                className="flex items-center justify-between gap-4 py-3"
              >
                <div className="min-w-0">
                  <label
                    htmlFor={inputId}
                    className="block cursor-pointer font-display text-sm font-medium text-jacarta-700 dark:text-white"
                  >
                    {item.label}
                  </label>
                  <p
                    id={descId}
                    className="text-xs text-jacarta-500 dark:text-jacarta-300"
                  >
                    {item.description}
                  </p>
                </div>
                <input
                  id={inputId}
                  type="checkbox"
                  aria-describedby={descId}
                  checked={values[item.key]}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setValues((prev) => ({ ...prev, [item.key]: checked }));
                  }}
                  className="h-5 w-5 shrink-0 rounded border-jacarta-300 text-accent focus:ring-accent dark:border-jacarta-500 dark:bg-jacarta-700 dark:focus:ring-offset-jacarta-800"
                />
              </div>
            );
          })}
        </div>

        <DialogFooter className="gap-2">
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="primary" onClick={handleSave}>
            {buttonText}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
