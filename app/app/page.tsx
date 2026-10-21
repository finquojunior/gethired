import Link from 'next/link';
import { q } from '@/lib/db';
import { currentUser, openingScope, scopeSql } from '@/lib/auth';
import Toaster from '@/components/Toaster';
import { fmtDay, fmtSlot } from '@/lib/tz';
import ContinueChip from '@/components/ContinueChip';
import { ArrowRight, Award, CalendarClock, Handshake, MailWarning, Users } from 'lucide-react';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { Alert, AlertAction, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import StatCard from '@/components/StatCard';
import InitialsAvatar from '@/components/InitialsAvatar';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Dashboard' };

export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ e?: string }> }) {
  const { e } = await searchParams;
  const user = await currentUser();
  const scope = await openingScope(user);
  const [
    { rows: interviews },
    { rows: newApps },
    { rows: pendingFeedback },
    { rows: funnel },
    { rows: [outbox] },
    { rows: [stats] },
    { rows: taskRound },
    { rows: stale },
    { rows: [{ n: toCloseCount }] },
  ] = await Promise.all([
      q<{ id: number; name: string; title: string; starts_at: Date; interviewer: string }>(
        `select a.id, a.name, o.title, sl.starts_at, p.full_name as interviewer
         from public.slots sl
         join public.applications a on a.id = sl.application_id
         join public.openings o on o.id = a.opening_id
         join public.profiles p on p.id = sl.interviewer_id
         where sl.starts_at between now() and now() + interval '24 hours' and a.status = 'active'
           and ${scopeSql('o.id', 1)}
         order by sl.starts_at limit 10`,
        [scope]
      ),
      q<{ opening_id: number; title: string; count: number }>(
        `select o.id as opening_id, o.title, count(*)::int as count
         from public.applications a join public.openings o on o.id = a.opening_id
         where a.created_at > now() - interval '7 days' and ${scopeSql('o.id', 1)}
         group by o.id order by count desc`,
        [scope]
      ),
      q<{ id: number; name: string; title: string; interviewer: string; starts_at: Date }>(
        `select distinct a.id, a.name, o.title, p.full_name as interviewer, sl.starts_at
         from public.slots sl
         join public.applications a on a.id = sl.application_id
         join public.openings o on o.id = a.opening_id
         join public.profiles p on p.id = sl.interviewer_id
         where sl.starts_at + make_interval(mins => sl.duration_mins) < now()
           and sl.starts_at > now() - interval '7 days'
           and a.status = 'active'
           and not exists (select 1 from public.feedback f
             where f.application_id = a.id and f.author_id = sl.interviewer_id)
           and ${scopeSql('o.id', 1)}
         order by sl.starts_at desc limit 10`,
        [scope]
      ),
      q<{ opening_id: number; title: string; stage: string; position: number; count: number }>(
        `select o.id as opening_id, o.title, s.name as stage, s.position, count(a.id)::int as count
         from public.openings o
         join public.stages s on s.opening_id = o.id
         left join public.applications a on a.current_stage_id = s.id and a.status = 'active'
         where o.status = 'open' and ${scopeSql('o.id', 1)}
         group by o.id, s.id order by o.created_at desc, s.position`,
        [scope]
      ),
      q<{ pending: number }>(
        `select count(*)::int as pending from public.email_log e join public.applications a on a.id = e.application_id
         where e.status in ('pending', 'failed') and ${scopeSql('a.opening_id', 1)}`,
        [scope]
      ),
      q<{ active: number; interviews7: number; offers: number; hired30: number }>(
        `select
           (select count(*)::int from public.applications where status = 'active' and ${scopeSql('opening_id', 1)}) as active,
           (select count(distinct sl.application_id)::int from public.slots sl
             join public.applications a on a.id = sl.application_id
             where sl.starts_at between now() and now() + interval '7 days' and a.status = 'active' and ${scopeSql('a.opening_id', 1)}) as interviews7,
           (select count(*)::int from public.applications a
             join public.stages s on s.id = a.current_stage_id
             where a.status = 'active' and s.kind = 'offer' and ${scopeSql('a.opening_id', 1)}) as offers,
           (select count(*)::int from public.applications
             where status = 'hired' and updated_at > now() - interval '30 days' and ${scopeSql('opening_id', 1)}) as hired30`,
        [scope]
      ),
      // task round: per opening, candidates in a task stage and how many have submitted
      q<{ opening_id: number; title: string; in_stage: number; submitted: number }>(
        `select o.id as opening_id, o.title,
                count(a.id)::int as in_stage,
                count(a.id) filter (where exists (
                  select 1 from public.submissions su
                  where su.application_id = a.id and su.stage_id = s.id))::int as submitted
         from public.stages s
         join public.openings o on o.id = s.opening_id
         join public.applications a on a.current_stage_id = s.id and a.status = 'active'
         where s.kind = 'task' and ${scopeSql('o.id', 1)}
         group by o.id order by in_stage desc`,
        [scope]
      ),
      // stale: active candidates with no stage movement for 14+ days
      q<{ id: number; name: string; title: string; stage: string; last_move: Date }>(
        `select a.id, a.name, o.title, s.name as stage,
                greatest(a.created_at, coalesce(
                  (select max(h.created_at) from public.stage_history h where h.application_id = a.id),
                  a.created_at)) as last_move
         from public.applications a
         join public.openings o on o.id = a.opening_id
         left join public.stages s on s.id = a.current_stage_id
         where a.status = 'active'
           and greatest(a.created_at, coalesce(
                 (select max(h.created_at) from public.stage_history h where h.application_id = a.id),
                 a.created_at)) < now() - interval '14 days'
           and ${scopeSql('o.id', 1)}
         order by last_move limit 10`,
        [scope]
      ),
      q<{ n: number }>(
        `select count(*)::int as n from public.slots sl
         join public.applications a on a.id = sl.application_id and a.status = 'active' and a.current_stage_id = sl.stage_id
         join public.openings o on o.id = a.opening_id
         where sl.completed_at is null and sl.no_show_at is null and sl.starts_at <= now() and sl.starts_at > now() - interval '30 days'
           and not exists (select 1 from public.reschedule_requests r where r.slot_id = sl.id and r.status = 'pending')
           and ${scopeSql('o.id', 1)}`,
        [scope]
      ),
    ]);

  const funnelByOpening = new Map<number, { title: string; stages: { stage: string; count: number }[] }>();
  for (const f of funnel) {
    if (!funnelByOpening.has(f.opening_id)) funnelByOpening.set(f.opening_id, { title: f.title, stages: [] });
    funnelByOpening.get(f.opening_id)!.stages.push({ stage: f.stage, count: f.count });
  }

  const maxNew = Math.max(1, ...newApps.map((n) => n.count));
  const totalNew = newApps.reduce((a, n) => a + n.count, 0);
  const title = 'font-display text-base font-semibold';
  const empty = 'py-6 text-center text-sm text-muted-foreground';

  // avatar + name + one muted line + right-aligned meta — the shadcn "recent sales" row
  const Person = ({ id, name, sub, meta }: { id: number; name: string; sub: string; meta?: React.ReactNode }) => (
    <li className="flex items-center gap-3">
      <InitialsAvatar name={name} />
      <div className="min-w-0 flex-1">
        <Link prefetch={false} href={`/app/candidates/${id}`} className="block truncate text-sm font-medium hover:underline">{name}</Link>
        <p className="truncate text-xs text-muted-foreground">{sub}</p>
      </div>
      {meta && <span className="shrink-0 text-xs whitespace-nowrap text-muted-foreground tabular-nums">{meta}</span>}
    </li>
  );

  return (
    <div>
      <Toaster
        initial={e === 'forbidden' ? { kind: 'error', message: "You don't have access to that. Ask an admin to add you to the opening." } : null}
        cleanParams={['e']}
      />
      <h1 className="track font-display text-3xl font-bold">Dashboard</h1>
      <p className="mt-1 text-sm text-muted-foreground">{fmtDay(new Date())} · what needs you today.</p>
      <ContinueChip />

      {outbox.pending > 0 && (
        <Alert className="mt-6 border-amber/40">
          <MailWarning className="text-amber" />
          <AlertTitle>{outbox.pending} email{outbox.pending === 1 ? '' : 's'} waiting or failed</AlertTitle>
          <AlertDescription>Candidates haven&apos;t received these yet.</AlertDescription>
          <AlertAction>
            <Button size="sm" variant="outline" nativeButton={false} render={<Link href="/app/emails" />}>View outbox</Button>
          </AlertAction>
        </Alert>
      )}

      <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Active candidates" value={stats.active} icon={Users} note={`${totalNew} new in the last 7 days`} />
        <StatCard label="Interviews, next 7 days" value={stats.interviews7} icon={CalendarClock} note={`${interviews.length} in the next 24h`} />
        <StatCard label="At offer stage" value={stats.offers} icon={Handshake} note="Active, in an offer stage" />
        <StatCard label="Hired, 30 days" value={stats.hired30} icon={Award} note="Marked hired this month" />
      </div>

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className={title}>Interviews in the next 24h</CardTitle>
            <CardDescription>Active candidates only.</CardDescription>
            <CardAction>
              <Button size="sm" variant="ghost" nativeButton={false} render={<Link href="/app/interviews" />}>All interviews <ArrowRight data-icon="inline-end" /></Button>
            </CardAction>
          </CardHeader>
          <CardContent>
            {interviews.length === 0 ? (
              <p className={empty}>No interviews scheduled.</p>
            ) : (
              <ul className="divide-y">
                {interviews.map((i) => (
                  <li key={`${i.id}-${i.starts_at.getTime()}`} className="flex items-center gap-4 py-2.5 first:pt-0 last:pb-0">
                    <span className="w-28 shrink-0 rounded-md bg-secondary px-2 py-1 text-center text-xs font-medium text-secondary-foreground tabular-nums">
                      {fmtSlot(i.starts_at)}
                    </span>
                    <div className="min-w-0">
                      <Link prefetch={false} href={`/app/candidates/${i.id}`} className="block truncate text-sm font-medium hover:underline">{i.name}</Link>
                      <p className="truncate text-xs text-muted-foreground">{i.title} · with {i.interviewer}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {toCloseCount > 0 && (
              <p className="mt-4 border-t pt-3 text-xs text-muted-foreground">
                <Link href="/app/interviews" className="font-medium text-primary hover:underline">
                  {toCloseCount} held interview{toCloseCount === 1 ? '' : 's'} to close out →
                </Link>
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className={title}>New applications</CardTitle>
            <CardDescription>Last 7 days, by opening.</CardDescription>
            <CardAction><Badge variant="secondary" className="tabular-nums">{totalNew}</Badge></CardAction>
          </CardHeader>
          <CardContent>
            {newApps.length === 0 ? (
              <p className={empty}>No new applications this week.</p>
            ) : (
              <ul className="space-y-3">
                {newApps.map((n) => (
                  <li key={n.opening_id} className="text-sm">
                    <div className="flex justify-between gap-4">
                      <Link href={`/app/openings/${n.opening_id}/applications`} className="min-w-0 truncate hover:underline">{n.title}</Link>
                      <span className="shrink-0 font-medium tabular-nums">{n.count}</span>
                    </div>
                    <div className="mt-1 h-1.5 rounded-full bg-secondary">
                      <div className="h-full rounded-full bg-primary" style={{ width: `${(n.count / maxNew) * 100}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className={title}>Waiting on feedback</CardTitle>
            <CardDescription>Interviewed, no scorecard yet.</CardDescription>
            {pendingFeedback.length > 0 && <CardAction><Badge variant="secondary" className="tabular-nums">{pendingFeedback.length}</Badge></CardAction>}
          </CardHeader>
          <CardContent>
            {pendingFeedback.length === 0 ? (
              <p className={empty}>All caught up.</p>
            ) : (
              <ul className="space-y-3">
                {pendingFeedback.map((f) => (
                  <Person key={f.id} id={f.id} name={f.name} sub={`${f.title} · ${f.interviewer}`} meta={fmtDay(f.starts_at)} />
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className={title}>Stuck for 14+ days</CardTitle>
            <CardDescription>No stage movement.</CardDescription>
            {stale.length > 0 && <CardAction><Badge variant="secondary" className="tabular-nums">{stale.length}</Badge></CardAction>}
          </CardHeader>
          <CardContent>
            {stale.length === 0 ? (
              <p className={empty}>Nobody stuck — pipeline is moving.</p>
            ) : (
              <ul className="space-y-3">
                {stale.map((s) => (
                  <Person key={s.id} id={s.id} name={s.name} sub={`${s.title} · ${s.stage ?? '—'}`} meta={`since ${fmtDay(s.last_move)}`} />
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className={title}>Task stage</CardTitle>
            <CardDescription>Submitted vs. still awaiting.</CardDescription>
          </CardHeader>
          <CardContent>
            {taskRound.length === 0 ? (
              <p className={empty}>Nobody in a task stage.</p>
            ) : (
              <ul className="space-y-3">
                {taskRound.map((t) => (
                  <li key={t.opening_id} className="text-sm">
                    <div className="flex justify-between gap-4">
                      <Link href={`/app/openings/${t.opening_id}/task`} className="min-w-0 truncate hover:underline">{t.title}</Link>
                      <span className="shrink-0 text-xs whitespace-nowrap tabular-nums">
                        <span className="font-medium text-primary">{t.submitted}</span>
                        <span className="text-muted-foreground"> / {t.in_stage} submitted</span>
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 rounded-full bg-secondary">
                      <div className="h-full rounded-full bg-primary" style={{ width: `${(t.submitted / Math.max(1, t.in_stage)) * 100}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <section className="mt-10">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="font-display text-lg font-semibold">Open pipelines</h2>
          <Link href="/app/openings" className="text-sm text-muted-foreground hover:text-foreground">All openings →</Link>
        </div>
        <div className="mt-3 grid gap-4 lg:grid-cols-2">
          {[...funnelByOpening.entries()].map(([id, f]) => {
            const total = f.stages.reduce((a, s) => a + s.count, 0);
            return (
              <Link key={id} href={`/app/openings/${id}/applications`} className="rounded-xl">
                <Card className="h-full transition-shadow hover:ring-primary/50">
                  <CardHeader>
                    <CardTitle className="truncate text-sm font-medium">{f.title}</CardTitle>
                    <CardAction><Badge variant="secondary" className="tabular-nums">{total} active</Badge></CardAction>
                  </CardHeader>
                  <CardContent>
                    <div className="flex gap-1">
                      {f.stages.map((s) => (
                        <div key={s.stage} className="min-w-0 flex-1 text-center" title={s.stage}>
                          <div className={`rounded-md py-1.5 text-sm font-semibold tabular-nums ${s.count ? 'bg-secondary text-secondary-foreground' : 'bg-muted/60 text-muted-foreground'}`}>
                            {s.count}
                          </div>
                          <div className="mt-1 text-[11px] leading-tight text-balance break-words text-muted-foreground">{s.stage}</div>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              </Link>
            );
          })}
          {funnelByOpening.size === 0 && (
            <Empty className="lg:col-span-2">
              <EmptyHeader>
                <EmptyTitle>No open roles yet.</EmptyTitle>
                <EmptyDescription>
                  <Link href="/app/openings">Create an opening</Link>, publish its form, then set its status to open.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </div>
      </section>
    </div>
  );
}
