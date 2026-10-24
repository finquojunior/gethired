import { test } from 'node:test';
import assert from 'node:assert/strict';
import { submitForm } from '../lib/utils.ts';

test('submitForm: uses requestSubmit when the browser has it', () => {
  const calls: unknown[] = [];
  const btn = { click: () => calls.push('click') };
  const form = { requestSubmit: (s?: unknown) => calls.push(['requestSubmit', s]) };
  submitForm(form as never, btn as never);
  submitForm(form as never);
  assert.deepEqual(calls, [['requestSubmit', btn], ['requestSubmit', undefined]]);
});

test('submitForm: Safari < 16 clicks the submitter, or a temporary submit button', () => {
  const calls: string[] = [];
  submitForm({} as never, { click: () => calls.push('submitter') } as never);

  const temp = { type: '', hidden: false, click: () => calls.push(`temp ${temp.type}`), remove: () => calls.push('removed') };
  (globalThis as { document?: unknown }).document = { createElement: () => temp };
  const form = { appendChild: () => calls.push('appended') };
  submitForm(form as never);
  assert.deepEqual(calls, ['submitter', 'appended', 'temp submit', 'removed']);
});
