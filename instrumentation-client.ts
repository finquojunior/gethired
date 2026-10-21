import * as Sentry from '@sentry/nextjs';

Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN ?? 'https://e8faa375019eb10992a7f8a05055c6b6@o4512102772506624.ingest.de.sentry.io/4512102775586896',
  enabled: process.env.NODE_ENV === 'production',
  // candidate PII (name/email/phone) travels through forms — keep bodies out
  dataCollection: { userInfo: false, httpBodies: [] },
  // in-app browsers (Instagram/Facebook/WebView bridges) and extensions inject
  // their own scripts into our pages; their crashes are not ours
  ignoreErrors: [/window\.webkit\.messageHandlers/, /sendDataToNative/, /ResizeObserver loop/],
  denyUrls: [/extensions\//i, /^chrome:\/\//i, /^safari-extension:\/\//i],
  tracesSampleRate: 0.1, // 1.0 cost real CPU on every request (Vercel Hobby CPU cap); errors are still captured at 100%
  replaysSessionSampleRate: 0,
  replaysOnErrorSampleRate: 1.0,
  integrations: [Sentry.replayIntegration({ maskAllText: true, blockAllMedia: true })],
});

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
