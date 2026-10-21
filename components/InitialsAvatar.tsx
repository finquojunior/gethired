import { cn } from 'cn';

export const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';

/** Square initials badge — stands in for a profile photo (we don't store any). */
export default function InitialsAvatar({ name, className }: { name: string; className?: string }) {
  return (
    <span aria-hidden className={cn('flex size-8 shrink-0 items-center justify-center rounded-md bg-secondary text-xs font-semibold text-secondary-foreground', className)}>
      {initials(name)}
    </span>
  );
}
