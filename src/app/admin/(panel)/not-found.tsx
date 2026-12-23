import { ArrowRight } from "@phosphor-icons/react/dist/ssr";
import { ButtonLink } from "@/components/Button";
import EmptyState from "@/components/admin/EmptyState";

export default function AdminNotFound() {
  return (
    <EmptyState
      heading
      title="This isn't here any more"
      action={
        <ButtonLink href="/admin" variant="soft" icon={<ArrowRight size={18} aria-hidden="true" />}>
          Go to Today
        </ButtonLink>
      }
    />
  );
}
