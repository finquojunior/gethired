import Link from 'next/link';
import { CalendarRange, FileDown, Inbox, MessagesSquare, Trophy } from 'lucide-react';
import { q } from '@/lib/db';
import { requireStaff } from '@/lib/auth';
import { ORG_TZ, fmtDate, fmtDateTime, fmtDay } from '@/lib/tz';
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Label } from '@/components/ui/label';
import { Input } from '@/components/ui/input';
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import StatCard from '@/components/StatCard';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Reports' };

// utm_source wins; else the referring site; else direct
const SOURCE = `coalesce(nullif(a.utm->>'utm_source', ''), nullif(a.utm->>'referrer', ''), 'direct')`;
const DAYS = 14;

export default async function ReportsPage() {
  await requireStaff();
  const [
    { rows: funnel },
    { rows: sources },
    { rows: tth },
    { rows: weekly },
    { rows: reach },
    { rows: ratings },
    { rows: moves },
    { rows: outcomes },
    { rows: openings },
    { rows: daily },
    { rows: openingSources },
  ] = await Promise.all([
    q<{
      opening_id: number;
      title: string;
      total: number;
      active: number;
      hired: number;
      rejected: number;
      withdrawn: number;
    }>(
      `select o.id as opening_id, o.title,
              count(a.id)::int as total,
              count(a.id) filter (where a.status = 'active')::int as active,
              count(a.id) filter (where a.status = 'hired')::int as hired,
              count(a.id) filter (where a.status = 'rejected')::int as rejected,
              count(a.id) filter (where a.status in ('withdrawn', 'pooled'))::int as withdrawn
       from public.openings o
       left join public.applications a on a.opening_id = o.id
       group by o.id having count(a.id) > 0
       order by total desc`
    ),
    q<{ source: string; total: number; hired: number; interviews: number }>(
      `select ${SOURCE} as source,
              count(*)::int as total,
              count(*) filter (where a.status = 'hired')::int as hired,
              count(distinct sl.application_id)::int as interviews
       from public.applications a
       left join public.slots sl on sl.application_id = a.id
       group by 1 order by total desc`
    ),
    q<{ title: string; avg_days: string }>(
      `select o.title, round(avg(extract(epoch from (a.updated_at - a.created_at)) / 86400), 1)::text as avg_days
       from public.applications a join public.openings o on o.id = a.opening_id
       where a.status = 'hired'
       group by o.id`
    ),
    q<{ week: Date; count: number }>(
      `select date_trunc('week', created_at) as week, count(*)::int as count
       from public.applications
       where created_at > now() - interval '8 weeks'
       group by 1 order by 1`
    ),
    // how far candidates get: ever entered a stage of each kind (history or current)
    q<{ opening_id: number; title: string; applied: number; task: number; interview: number; offer: number; hired: number }>(
      `select o.id as opening_id, o.title,
              count(a.id)::int as applied,
              count(a.id) filter (where exists (
                select 1 from public.stages s
                where s.kind = 'task' and (s.id = a.current_stage_id or exists (
                  select 1 from public.stage_history h
                  where h.application_id = a.id and h.to_stage_id = s.id))))::int as task,
              count(a.id) filter (where exists (
                select 1 from public.stages s
                where s.kind = 'interview' and (s.id = a.current_stage_id or exists (
                  select 1 from public.stage_history h
                  where h.application_id = a.id and h.to_stage_id = s.id))))::int as interview,
              count(a.id) filter (where exists (
                select 1 from public.stages s
                where s.kind = 'offer' and (s.id = a.current_stage_id or exists (
                  select 1 from public.stage_history h
                  where h.application_id = a.id and h.to_stage_id = s.id))))::int as offer,
              count(a.id) filter (where a.status = 'hired')::int as hired
       from public.openings o
       join public.applications a on a.opening_id = o.id
       group by o.id order by applied desc`
    ),
    q<{ title: string; avg_rating: string; n: number }>(
      `select o.title, round(avg(f.rating), 1)::text as avg_rating, count(f.id)::int as n
       from public.feedback f
       join public.applications a on a.id = f.application_id
       join public.openings o on o.id = a.opening_id
       where f.rating is not null
       group by o.id order by avg(f.rating) desc`
    ),
    q<{ when: Date; name: string; app_id: number; stage: string; title: string }>(
      `select h.created_at as when, a.name, a.id as app_id, s.name as stage, o.title
       from public.stage_history h
       join public.applications a on a.id = h.application_id
       join public.openings o on o.id = a.opening_id
       left join public.stages s on s.id = h.to_stage_id
       order by h.created_at desc limit 12`
    ),
    q<{ when: Date; name: string; app_id: number; status: string; title: string }>(
      `select a.updated_at as when, a.name, a.id as app_id, a.status, o.title
       from public.applications a
       join public.openings o on o.id = a.opening_id
       where a.status in ('hired', 'rejected', 'pooled')
       order by a.updated_at desc limit 8`
    ),
    q<{ id: number; title: string }>(
      `select id, title from public.openings order by created_at desc`
    ),
    // org-local calendar days, last DAYS days including today
    q<{ opening_id: number; title: string; day: string; n: number }>(
      `select o.id as opening_id, o.title,
              to_char(a.created_at at time zone $1, 'YYYY-MM-DD') as day, count(*)::int as n
       from public.applications a join public.openings o on o.id = a.opening_id
       where a.created_at >= (date_trunc('day', now() at time zone $1) - make_interval(days => $2 - 1)) at time zone $1
       group by 1, 2, 3`,
      [ORG_TZ, DAYS]
    ),
    q<{ opening_id: number; title: string; source: string; n: number }>(
      `select o.id as opening_id, o.title, ${SOURCE} as source, count(*)::int as n
       from public.applications a join public.openings o on o.id = a.opening_id
       group by 1, 2, 3 order by count(*) desc`
    ),
  ]);

  // opening × day grid, busiest openings first
  const days = Array.from({ length: DAYS }, (_, i) => fmtDate(new Date(Date.now() - (DAYS - 1 - i) * 86_400_000)));
  const dailyRows = [...Map.groupBy(daily, (d) => d.opening_id).values()]
    .map((ds) => {
      const by = new Map(ds.map((d) => [d.day, d.n]));
      return { opening_id: ds[0].opening_id, title: ds[0].title, counts: days.map((d) => by.get(d) ?? 0) };
    })
    .map((r) => ({ ...r, total: r.counts.reduce((a, b) => a + b, 0) }))
    .sort((a, b) => b.total - a.total);
  const dayTotals = days.map((_, i) => dailyRows.reduce((sum, r) => sum + r.counts[i], 0));
  const maxDaily = Math.max(1, ...dailyRows.flatMap((r) => r.counts));

  // per-opening source mix; rows already sorted by count desc
  const sourceRows = [...Map.groupBy(openingSources, (s) => s.opening_id).values()]
    .map((ss) => ({ opening_id: ss[0].opening_id, title: ss[0].title, total: ss.reduce((a, s) => a + s.n, 0), sources: ss }))
    .sort((a, b) => b.total - a.total);

  // one merged, newest-first activity feed from stage moves + final outcomes
  const activity = [
    ...moves.map((m) => ({
      when: m.when,
      app_id: m.app_id,
      name: m.name,
      text: `moved to ${m.stage ?? 'a removed stage'} · ${m.title}`,
    })),
    ...outcomes.map((o) => ({
      when: o.when,
      app_id: o.app_id,
      name: o.name,
      text: `${o.status} · ${o.title}`,
    })),
  ]
    .sort((a, b) => b.when.getTime() - a.when.getTime())
    .slice(0, 15);

  const sum = (ns: number[]) => ns.reduce((a, b) => a + b, 0);
  const pct = (n: number, of: number) => (of > 0 ? `${Math.round((n / of) * 100)}%` : '—');

  // one table per opening: how far candidates got + where they stand now
  const statusBy = new Map(funnel.map((f) => [f.opening_id, f]));
  const pipeline = reach.map((r) => ({ ...r, active: statusBy.get(r.opening_id)?.active ?? 0, closed: (statusBy.get(r.opening_id)?.rejected ?? 0) + (statusBy.get(r.opening_id)?.withdrawn ?? 0) }));
  const applied = sum(reach.map((r) => r.applied));
  const interviewed = sum(reach.map((r) => r.interview));
  const hired = sum(reach.map((r) => r.hired));
  const last14 = sum(dayTotals);

  // the four biggest sources get chart colours, everything else shares the muted one
  const SOURCE_COLORS = ['var(--chart-1)', 'var(--chart-2)', 'var(--chart-3)', 'var(--chart-4)'];
  const colorOf = (src: string) => SOURCE_COLORS[sources.findIndex((s) => s.source === src)] ?? 'var(--chart-5)';
  const maxSource = Math.max(1, ...sources.map((s) => s.total));
  const maxWeekly = Math.max(1, ...weekly.map((w) => w.count));
  const title = 'font-display text-base font-semibold';
  const head = 'text-xs uppercase tracking-wide text-muted-foreground hover:bg-transparent';

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="track font-display text-3xl font-bold">Reports</h1>
          <p className="mt-1 text-sm text-muted-foreground">Applications, sources and conversion across every opening.</p>
        </div>
        <Dialog>
          <DialogTrigger render={<Button />}>
            <FileDown data-icon="inline-start" /> Hiring report
          </DialogTrigger>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Generate a hiring report</DialogTitle>
              <DialogDescription>
                Opens a print-ready report — use Download PDF there to save it. Pick a month or a custom range;
                leave both empty for the last 30 days. A month wins over From/To.
              </DialogDescription>
            </DialogHeader>
            <form action="/app/reports/print" className="grid grid-cols-2 gap-3">
              <Field className="col-span-2">
                <Label htmlFor="rep-opening">Role</Label>
                <NativeSelect id="rep-opening" name="opening" className="w-full">
                  <NativeSelectOption value="all">All roles</NativeSelectOption>
                  {openings.map((o) => (
                    <NativeSelectOption key={o.id} value={o.id}>{o.title}</NativeSelectOption>
                  ))}
                </NativeSelect>
              </Field>
              <Field className="col-span-2">
                <Label htmlFor="rep-month">Month</Label>
                <Input id="rep-month" type="month" name="month" />
              </Field>
              <Field>
                <Label htmlFor="rep-from">From</Label>
                <Input id="rep-from" type="date" name="from" />
              </Field>
              <Field>
                <Label htmlFor="rep-to">To</Label>
                <Input id="rep-to" type="date" name="to" />
              </Field>
              <Button type="submit" className="col-span-2 mt-2">Open report</Button>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      <div className="mt-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Applications" value={applied} icon={Inbox} note="All time, every opening" />
        <StatCard label={`Last ${DAYS} days`} value={last14} icon={CalendarRange} note={`${(last14 / DAYS).toFixed(1)} a day on average`} />
        <StatCard label="Reached interview" value={pct(interviewed, applied)} icon={MessagesSquare} note={`${interviewed} of ${applied} candidates`} />
        <StatCard label="Hired" value={pct(hired, applied)} icon={Trophy} note={`${hired} of ${applied} candidates`} />
      </div>

      <Tabs defaultValue="overview" className="mt-8">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="openings">Openings</TabsTrigger>
          <TabsTrigger value="activity">Activity</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="mt-4 grid gap-6 lg:grid-cols-5">
          <Card className="lg:col-span-3">
            <CardHeader>
              <CardTitle className={title}>Applications per week</CardTitle>
              <CardDescription>Last 8 weeks, all openings.</CardDescription>
            </CardHeader>
            <CardContent>
            {weekly.length === 0 ? (
              <p className="py-10 text-center text-sm text-muted-foreground">No applications yet.</p>
            ) : (
              (() => {
                // shadcn chart-bar look: dashed gridlines, rounded bars, value on top
                const W = 520, H = 200, padX = 8, padTop = 20, padBottom = 24;
                const slot = (W - 2 * padX) / weekly.length;
                const bw = Math.min(40, slot * 0.6);
                const y = (n: number) => H - padBottom - (n / maxWeekly) * (H - padTop - padBottom);
                return (
                  <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Applications received per week">
                    {[0.5, 1].map((t) => (
                      <line key={t} x1={padX} x2={W - padX} y1={y(maxWeekly * t)} y2={y(maxWeekly * t)}
                        stroke="var(--border)" strokeDasharray="3 3" />
                    ))}
                    <line x1={padX} x2={W - padX} y1={H - padBottom} y2={H - padBottom} stroke="var(--border)" />
                    {weekly.map((w, i) => {
                      const cx = padX + slot * (i + 0.5);
                      return (
                        <g key={w.week.toISOString()}>
                          <rect x={cx - bw / 2} y={y(w.count)} width={bw} height={Math.max(0, H - padBottom - y(w.count))}
                            rx="4" fill="var(--chart-1)">
                            <title>{`Week of ${fmtDate(w.week)}: ${w.count} application(s)`}</title>
                          </rect>
                          <text x={cx} y={y(w.count) - 6} textAnchor="middle" fontSize="11" fontWeight="600"
                            fill="var(--foreground)">{w.count}</text>
                          <text x={cx} y={H - padBottom + 15} textAnchor="middle" fontSize="10"
                            fill="var(--muted-foreground)">{fmtDay(w.week).replace(/ \d{4}$/, '')}</text>
                        </g>
                      );
                    })}
                  </svg>
                );
              })()
            )}
            </CardContent>
          </Card>

          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle className={title}>Where candidates come from</CardTitle>
              <CardDescription>
                utm_source, else the referring site — tag ads with <code className="whitespace-nowrap">?utm_source=…</code>
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="space-y-3 text-sm">
                {sources.map((s) => (
                  <li key={s.source}>
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="flex min-w-0 items-center gap-2 font-medium">
                        <span className="size-2.5 shrink-0 rounded-sm" style={{ background: colorOf(s.source) }} />
                        <span className="truncate">{s.source}</span>
                      </span>
                      <span className="shrink-0 tabular-nums">
                        <span className="font-medium">{s.total}</span>
                        <span className="text-xs text-muted-foreground"> · {s.interviews} interviewed · {s.hired} hired</span>
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 rounded-full bg-secondary">
                      <div className="h-full rounded-full" style={{ width: `${(s.total / maxSource) * 100}%`, background: colorOf(s.source) }} />
                    </div>
                  </li>
                ))}
                {sources.length === 0 && <li className="py-6 text-center text-muted-foreground">No applications yet.</li>}
              </ul>
            </CardContent>
          </Card>

          <Card className="lg:col-span-5">
            <CardHeader>
              <CardTitle className={title}>Daily applications by opening</CardTitle>
              <CardDescription>Last {DAYS} days, by the day the application arrived.</CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto">
            {dailyRows.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">No applications in the last {DAYS} days.</p>
            ) : (
            <Table className="tabular-nums">
              <TableHeader>
                <TableRow className="text-xs text-muted-foreground hover:bg-transparent">
                  <TableHead className="px-0 uppercase tracking-wide">Opening</TableHead>
                  {days.map((d) => {
                    const dt = new Date(`${d}T12:00:00Z`);
                    return (
                      <TableHead key={d} className="px-1 text-center" title={fmtDay(dt)}>
                        <span className="block text-[10px] font-normal">
                          {dt.toLocaleDateString('en-IN', { weekday: 'narrow', timeZone: 'UTC' })}
                        </span>
                        {Number(d.slice(8))}
                      </TableHead>
                    );
                  })}
                  <TableHead className="text-right uppercase tracking-wide">Total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {dailyRows.map((r) => (
                  <TableRow key={r.opening_id}>
                    <TableCell className="max-w-56 truncate px-0">
                      <Link href={`/app/openings/${r.opening_id}/applications`} className="hover:underline">{r.title}</Link>
                    </TableCell>
                    {r.counts.map((n, i) => (
                      <TableCell key={days[i]} className="p-0.5 text-center">
                        <span className="flex h-7 min-w-7 items-center justify-center rounded-md"
                          style={n ? { background: `color-mix(in oklab, var(--primary) ${Math.round(12 + (n / maxDaily) * 50)}%, transparent)`, color: n / maxDaily > 0.6 ? 'var(--primary-foreground)' : undefined } : undefined}>
                          {n || <span className="text-muted-foreground/40">·</span>}
                        </span>
                      </TableCell>
                    ))}
                    <TableCell className="text-right font-medium">{r.total}</TableCell>
                  </TableRow>
                ))}
                <TableRow className="text-muted-foreground hover:bg-transparent">
                  <TableCell className="px-0 text-xs uppercase tracking-wide">All openings</TableCell>
                  {dayTotals.map((n, i) => (
                    <TableCell key={days[i]} className="px-1 text-center font-medium">{n}</TableCell>
                  ))}
                  <TableCell className="text-right font-medium text-foreground">{last14}</TableCell>
                </TableRow>
              </TableBody>
            </Table>
            )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="openings" className="mt-4 grid gap-6 lg:grid-cols-2">
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle className={title}>Pipeline by opening</CardTitle>
              <CardDescription>Candidates who ever reached each kind of stage, with conversion from applied.</CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto">
            <Table className="tabular-nums">
              <TableHeader>
                <TableRow className={head}>
                  <TableHead className="px-0">Opening</TableHead>
                  <TableHead className="text-right">Applied</TableHead>
                  <TableHead className="text-right">Active</TableHead>
                  <TableHead className="text-right">Task</TableHead>
                  <TableHead className="text-right">Interview</TableHead>
                  <TableHead className="text-right">Offer</TableHead>
                  <TableHead className="text-right">Hired</TableHead>
                  <TableHead className="text-right">Rejected</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pipeline.map((r) => (
                  <TableRow key={r.opening_id}>
                    <TableCell className="max-w-64 px-0 align-top whitespace-normal">
                      <Link href={`/app/openings/${r.opening_id}/applications`} className="hover:underline">{r.title}</Link>
                    </TableCell>
                    <TableCell className="text-right align-top font-medium">{r.applied}</TableCell>
                    <TableCell className="text-right align-top">{r.active}</TableCell>
                    {[r.task, r.interview, r.offer].map((n, i) => (
                      <TableCell key={i} className="text-right align-top">{n}<span className="block text-xs text-muted-foreground">{pct(n, r.applied)}</span></TableCell>
                    ))}
                    <TableCell className="text-right align-top font-medium text-primary">{r.hired}<span className="block text-xs font-normal text-muted-foreground">{pct(r.hired, r.applied)}</span></TableCell>
                    <TableCell className="text-right align-top text-muted-foreground">{r.closed}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {pipeline.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">No applications yet.</p>}
            </CardContent>
          </Card>

          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle className={title}>Sources by opening</CardTitle>
              <CardDescription>All-time mix per opening. Manual adds show as “manual”, CSV imports as “import”.</CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="space-y-4 text-sm">
                {sourceRows.map((r) => (
                  <li key={r.opening_id}>
                    <div className="flex items-baseline justify-between gap-4">
                      <Link href={`/app/openings/${r.opening_id}/applications`} className="min-w-0 truncate font-medium hover:underline">{r.title}</Link>
                      <span className="shrink-0 text-muted-foreground tabular-nums">{r.total}</span>
                    </div>
                    <div className="mt-1.5 flex h-2.5 gap-px overflow-hidden rounded-full bg-secondary">
                      {r.sources.map((s) => (
                        <div key={s.source} style={{ width: `${(s.n / r.total) * 100}%`, background: colorOf(s.source) }}
                          title={`${s.source}: ${s.n} (${pct(s.n, r.total)})`} />
                      ))}
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums">
                      {r.sources.map((s) => (
                        <span key={s.source} className="flex items-center gap-1.5">
                          <span className="size-2 rounded-sm" style={{ background: colorOf(s.source) }} />
                          {s.source} <span className="font-medium text-foreground">{s.n}</span> {pct(s.n, r.total)}
                        </span>
                      ))}
                    </div>
                  </li>
                ))}
                {sourceRows.length === 0 && <li className="py-6 text-center text-muted-foreground">No applications yet.</li>}
              </ul>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className={title}>Time to hire</CardTitle>
              <CardDescription>Average days from application to hired.</CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="divide-y text-sm">
                {tth.map((t) => (
                  <li key={t.title} className="flex justify-between gap-4 py-2 first:pt-0 last:pb-0">
                    <span className="min-w-0 truncate">{t.title}</span>
                    <span className="shrink-0 font-medium whitespace-nowrap tabular-nums">{t.avg_days} days</span>
                  </li>
                ))}
                {tth.length === 0 && <li className="py-6 text-center text-muted-foreground">No hires yet.</li>}
              </ul>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className={title}>Interview feedback</CardTitle>
              <CardDescription>Average rating by role.</CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="divide-y text-sm">
                {ratings.map((r) => (
                  <li key={r.title} className="flex justify-between gap-4 py-2 first:pt-0 last:pb-0">
                    <span className="min-w-0 truncate">{r.title}</span>
                    <span className="shrink-0 whitespace-nowrap tabular-nums">
                      <span className="font-medium">★ {r.avg_rating}</span>
                      <span className="text-muted-foreground"> · {r.n}</span>
                    </span>
                  </li>
                ))}
                {ratings.length === 0 && <li className="py-6 text-center text-muted-foreground">No feedback recorded yet.</li>}
              </ul>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="activity" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle className={title}>Recent hiring activity</CardTitle>
              <CardDescription>Latest stage moves and outcomes.</CardDescription>
              <CardAction><span className="text-xs text-muted-foreground">{activity.length} events</span></CardAction>
            </CardHeader>
            <CardContent>
              {/* vertical timeline: dot + rule on the left, time on the right */}
              <ol className="relative ml-1.5 border-l">
                {activity.map((ev, i) => (
                  <li key={i} className="relative flex items-baseline justify-between gap-3 py-2 pl-5 text-sm">
                    <span className="absolute top-3.5 -left-[5px] size-2.5 rounded-full border-2 border-card bg-primary" />
                    <span className="min-w-0">
                      <Link prefetch={false} href={`/app/candidates/${ev.app_id}`} className="font-medium hover:underline">{ev.name}</Link>{' '}
                      <span className="text-muted-foreground">{ev.text}</span>
                    </span>
                    <span className="shrink-0 text-xs whitespace-nowrap text-muted-foreground tabular-nums">{fmtDateTime(ev.when)}</span>
                  </li>
                ))}
              </ol>
              {activity.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">No activity yet.</p>}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
