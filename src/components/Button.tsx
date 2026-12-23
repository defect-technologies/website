import Link from "next/link";
import type { ButtonHTMLAttributes, ComponentProps, ReactNode } from "react";

type Variant = "solid" | "soft" | "ghost" | "plain" | "danger" | "toggle";
type Size = "md" | "sm" | "chip" | "icon" | "icon-lg";

const BASE =
  "inline-flex items-center justify-center gap-2 rounded-control font-medium whitespace-nowrap transition-[scale,background-color,opacity] duration-150 ease-knife active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink disabled:pointer-events-none disabled:opacity-45";

const SIZES: Record<Size, string> = {
  md: "min-h-11 px-5 text-base",
  sm: "min-h-9 px-3.5 text-sm",
  chip: "min-h-10 px-3.5 text-sm",
  icon: "size-10 shrink-0",
  "icon-lg": "size-11 shrink-0",
};

const VARIANTS: Record<Variant, string> = {
  solid: "bg-ink text-paper hover:bg-ink/85",
  soft: "bg-paper-shade text-ink hover:bg-paper-shade/70",
  ghost: "text-ink-soft hover:bg-paper-shade hover:text-ink",
  plain: "text-ink hover:bg-paper-shade",
  danger: "bg-bad text-paper hover:bg-bad/85",
  /* On while `aria-pressed` is true. */
  toggle: "bg-paper-shade text-ink hover:bg-paper-shade/70 aria-pressed:bg-ink aria-pressed:text-paper",
};

export function buttonClasses(variant: Variant, size: Size = "md", extra = "") {
  return `${BASE} ${SIZES[size]} ${VARIANTS[variant]} ${extra}`;
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size; icon?: ReactNode };

export function Button({ variant = "soft", size = "md", icon, className, children, ...rest }: ButtonProps) {
  return (
    <button type="button" className={buttonClasses(variant, size, className)} {...rest}>
      {icon}
      {children}
    </button>
  );
}

type ButtonLinkProps = ComponentProps<typeof Link> & { variant?: Variant; size?: Size; icon?: ReactNode };

export function ButtonLink({ variant = "solid", size = "md", icon, className, children, ...rest }: ButtonLinkProps) {
  return (
    <Link className={buttonClasses(variant, size, className)} {...rest}>
      {children}
      {icon}
    </Link>
  );
}
