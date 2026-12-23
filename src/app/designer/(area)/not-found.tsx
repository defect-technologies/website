import { ArrowRight } from "@phosphor-icons/react/dist/ssr";
import { ButtonLink } from "@/components/Button";
import EmptyState from "@/components/admin/EmptyState";

export default function DesignerNotFound() {
  return (
    <EmptyState
      heading
      title="This isn't here any more"
      action={
        <ButtonLink href="/designer" variant="soft" icon={<ArrowRight size={18} aria-hidden="true" />}>
          Go to the designs
        </ButtonLink>
      }
    />
  );
}
