'use client';

import { useRef, useState } from 'react';
import { uploadErrorText } from '@/lib/uploads';
import { toast } from '@/components/Toaster';
import { Alert, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { submitForm } from '@/lib/utils';

type Requirement = {
  id: string;
  title: string;
  kind: 'file' | 'link' | 'either';
  required: boolean;
  /** formatted date of the latest submission for this item, null if none */
  done: string | null;
};

// The candidate's whole task submission as ONE form: every requirement gets
// its inputs, a single submit sends all of them. With direct uploads enabled,
// each chosen file is uploaded straight to storage first (signed URLs), then
// the form posts only paths + links.
export default function TaskSubmitForm({
  action,
  signUrl,
  direct,
  maxBytes,
  accept,
  requirements,
}: {
  action: string;
  signUrl: string;
  direct: boolean;
  maxBytes: number;
  accept?: string;
  requirements: Requirement[];
}) {
  const ref = useRef<HTMLFormElement>(null);
  const passthrough = useRef(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    if (passthrough.current) {
      passthrough.current = false;
      return;
    }
    const el = ref.current!;
    const items = requirements.map((r) => {
      const fileEl = el.elements.namedItem(`file_${r.id}`) as HTMLInputElement | null;
      const linkEl = el.elements.namedItem(`link_${r.id}`) as HTMLInputElement | null;
      return { r, fileEl, file: fileEl?.files?.[0], link: (linkEl?.value ?? '').trim() };
    });

    for (const it of items) {
      if (it.r.required && !it.r.done && !it.file && !it.link) {
        e.preventDefault();
        setError(`"${it.r.title}" is required — attach it before submitting.`);
        return;
      }
      if (it.file && it.file.size > maxBytes) {
        e.preventDefault();
        setError(`"${it.r.title}": file is too large — maximum ${Math.round(maxBytes / 1048576)} MB.`);
        return;
      }
    }
    if (!items.some((it) => it.file || it.link)) {
      e.preventDefault();
      setError('Nothing new to submit — attach at least one file or link.');
      return;
    }

    toast('success', 'Submitting your work…');
    const withFiles = items.filter((it) => it.file);
    if (!direct || withFiles.length === 0) {
      // plain submit carries the files — but repaint the busy state first
      e.preventDefault();
      setBusy(true);
      setTimeout(() => {
        passthrough.current = true;
        submitForm(el);
      }, 0);
      return;
    }
    e.preventDefault();
    setBusy(true);
    setError('');
    let current = '';
    try {
      for (const it of withFiles) {
        current = it.r.title;
        const res = await fetch(signUrl, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name: it.file!.name }),
        });
        if (!res.ok) throw new Error(String(res.status));
        const { url, path, sig } = (await res.json()) as { url: string; path: string; sig?: string };
        const up = await fetch(url, {
          method: 'PUT',
          headers: { 'content-type': it.file!.type || 'application/octet-stream' },
          body: it.file!,
        });
        if (!up.ok) throw new Error(String(up.status));
        (el.elements.namedItem(`filePath_${it.r.id}`) as HTMLInputElement).value = path;
        (el.elements.namedItem(`fileSig_${it.r.id}`) as HTMLInputElement).value = sig ?? '';
        (el.elements.namedItem(`fileName_${it.r.id}`) as HTMLInputElement).value = it.file!.name;
        it.fileEl!.value = '';
      }
      passthrough.current = true;
      submitForm(el);
    } catch (err) {
      setError(`"${current}": ${uploadErrorText(err)}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      ref={ref}
      onSubmit={onSubmit}
      method="post"
      action={action}
      encType="multipart/form-data"
      className="mt-4 space-y-3"
    >
      {requirements.map((r) => (
        <Card key={r.id} size="sm">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              {r.title}
              <Badge variant={r.required ? 'destructive' : 'secondary'}>{r.required ? 'required' : 'optional'}</Badge>
            </CardTitle>
            {r.done && (
              <CardDescription className="text-primary">
                Submitted {r.done} — attach again to add a new version.
              </CardDescription>
            )}
          </CardHeader>
          <CardContent className="space-y-3">
            <input type="hidden" name={`filePath_${r.id}`} defaultValue="" />
            <input type="hidden" name={`fileSig_${r.id}`} defaultValue="" />
            <input type="hidden" name={`fileName_${r.id}`} defaultValue="" />
            {r.kind !== 'link' && (
              <Field>
                <FieldLabel htmlFor={`file_${r.id}`} className="text-xs font-normal text-muted-foreground">
                  {r.kind === 'either' ? 'Upload a file' : 'File'}
                </FieldLabel>
                <Input id={`file_${r.id}`} type="file" name={`file_${r.id}`} accept={accept} />
              </Field>
            )}
            {r.kind !== 'file' && (
              <Field>
                <FieldLabel htmlFor={`link_${r.id}`} className="text-xs font-normal text-muted-foreground">
                  {r.kind === 'either' ? 'or paste a link' : 'Link'}
                </FieldLabel>
                <Input id={`link_${r.id}`} type="url" name={`link_${r.id}`} placeholder="https://…" />
              </Field>
            )}
          </CardContent>
        </Card>
      ))}
      <label htmlFor="task-note" className="sr-only">Note for the team</label>
      <Textarea id="task-note" name="note" rows={2} placeholder="Anything we should know? (context)" />
      <Button type="submit" size="lg" disabled={busy}>
        {busy ? 'Sending…' : 'Submit task'}
      </Button>
      {error && (
        <Alert variant="destructive">
          <AlertTitle>{error}</AlertTitle>
        </Alert>
      )}
    </form>
  );
}
