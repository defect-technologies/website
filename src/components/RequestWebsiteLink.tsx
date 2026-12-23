import { ArrowRight } from "@phosphor-icons/react/dist/ssr";
import { ButtonLink } from "./Button";

export default function RequestWebsiteLink() {
  return (
    <ButtonLink href="/start" icon={<ArrowRight size={20} weight="bold" aria-hidden="true" />}>
      Request a website
    </ButtonLink>
  );
}
