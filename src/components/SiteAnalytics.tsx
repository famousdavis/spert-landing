// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

'use client';

import { usePathname } from 'next/navigation';
import { Analytics, type BeforeSendEvent } from '@vercel/analytics/next';
import { HELP_APPS } from '../data/help';

/**
 * Vercel Web Analytics, with what it sends cleaned first. Privacy Policy §2.8 says page addresses reach Vercel
 * without their query string. Vercel sends the full address by default (its own redaction example deletes a
 * parameter from `event.url`), so every event passes through `redactEvent`.
 *
 * The address is not the only place a path goes. The Next wrapper also sends the route (`dp`), computed from
 * `usePathname()` and `useParams()`, and `beforeSend` never sees it. On a path no page matches (a 404) there are no
 * params, so the route would go out as the raw path. So `SiteAnalytics` passes its own `route` and `path`; the
 * wrapper spreads our props after the ones it computes (dist/next/index.mjs, 2.0.1), so ours win.
 *
 * `routeFor` is an ALLOWLIST: a path that is not one of this site's pages is reported as `/404`, whatever it was.
 * The guard walks `src/app` and fails when a page is missing from it.
 */

/** What any path that is not one of this site's pages is reported as. */
export const NOT_FOUND = '/404';

/** Every page with no dynamic segment (each `page.tsx` under `src/app` except `/help/[app]`). */
export const STATIC_PAGES: readonly string[] = [
  '/',
  '/approval-kit',
  '/changelog',
  '/contact',
  '/help',
  '/help/connect-ai',
  '/how-the-apps-are-tested',
  '/security',
  '/training',
];

const HELP_SLUGS = new Set(HELP_APPS.map((a) => a.slug));

/** The route and path to report for a pathname: itself for a known page, `/help/[app]` as the route of a help page,
 *  and `/404` for both when no page matches. */
export function routeFor(pathname: string): { route: string; path: string } {
  if (STATIC_PAGES.includes(pathname)) return { route: pathname, path: pathname };
  const help = /^\/help\/([^/]+)$/.exec(pathname);
  if (help && HELP_SLUGS.has(help[1])) return { route: '/help/[app]', path: pathname };
  return { route: NOT_FOUND, path: NOT_FOUND };
}

/** `beforeSend` for every event type: origin plus the reported path, no query string, no fragment, no credentials.
 *  Never returns null, so the visit is still counted. */
export function redactEvent(event: BeforeSendEvent): BeforeSendEvent {
  let url: URL;
  try {
    url = new URL(event.url);
  } catch {
    return { ...event, url: NOT_FOUND };
  }
  url.search = '';
  url.hash = '';
  url.username = '';
  url.password = '';
  url.pathname = routeFor(url.pathname).path;
  return { ...event, url: url.toString() };
}

export default function SiteAnalytics() {
  const { route, path } = routeFor(usePathname() ?? '/');
  // The wrapper's TYPES leave out `route` and `path`, but at runtime it spreads every prop after the ones it
  // computes, so these win. Passed by spread because the JSX attribute form does not type-check.
  const props = { beforeSend: redactEvent, route, path };
  return <Analytics {...props} />;
}
