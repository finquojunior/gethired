import type { LucideIcon } from 'lucide-react';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

/** KPI tile in the shadcn dashboard-01 "section cards" shape: label, big number, icon, one-line footnote. */
export default function StatCard({ label, value, icon: Icon, note }: {
  label: string;
  value: React.ReactNode;
  icon: LucideIcon;
  note?: React.ReactNode;
}) {
  return (
    <Card className="bg-linear-to-t from-primary/5 to-card">
      <CardHeader>
        <CardDescription>{label}</CardDescription>
        <CardTitle className="font-display text-3xl font-semibold tabular-nums">{value}</CardTitle>
        <CardAction>
          <span className="flex size-8 items-center justify-center rounded-md bg-secondary text-secondary-foreground">
            <Icon className="size-4" />
          </span>
        </CardAction>
      </CardHeader>
      {note && <CardContent className="-mt-2 text-xs text-muted-foreground">{note}</CardContent>}
    </Card>
  );
}
