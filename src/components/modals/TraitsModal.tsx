"use client";

import { TraitModalForm } from "@/components/token/TraitModal";
import type { Trait } from "@/lib/token";

export interface TraitsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialTraits?: Trait[];
  onSubmit: (traits: Trait[]) => void;
}

export function TraitsModal({
  open,
  onOpenChange,
  initialTraits,
  onSubmit,
}: TraitsModalProps) {
  return (
    <TraitModalForm
      open={open}
      onOpenChange={onOpenChange}
      initialTraits={initialTraits}
      onSubmit={onSubmit}
      title="Traits"
      buttonText="Save traits"
    />
  );
}
