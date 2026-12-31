"use client";

import { CloudSlash, Trash, UserMinus } from "@phosphor-icons/react";
import { deletePreviewAction, eraseBusinessAction, takeDownTestAction } from "@/app/admin/(panel)/pipeline/actions";
import ConfirmButton from "../ConfirmButton";

export function DeletePreviewButton({ businessId }: { businessId: string }) {
  return (
    <ConfirmButton
      label="Delete preview"
      icon={<Trash size={16} aria-hidden="true" />}
      warning="Their preview link will stop opening the website."
      confirmLabel="Delete preview"
      onConfirm={() => deletePreviewAction(businessId)}
    />
  );
}

export function TakeDownTestButton({ businessId }: { businessId: string }) {
  return (
    <ConfirmButton
      label="Take down test site"
      variant="soft"
      icon={<CloudSlash size={16} aria-hidden="true" />}
      warning="The live site stops opening and its project in Vercel is deleted."
      confirmLabel="Take it down"
      onConfirm={() => takeDownTestAction(businessId)}
    />
  );
}

export function EraseBusinessButton({ businessId }: { businessId: string }) {
  return (
    <ConfirmButton
      label="Delete this business"
      icon={<UserMinus size={16} aria-hidden="true" />}
      warning="Everything we hold about them is deleted. This can't be undone."
      confirmLabel="Delete for good"
      onConfirm={() => eraseBusinessAction(businessId)}
    />
  );
}
