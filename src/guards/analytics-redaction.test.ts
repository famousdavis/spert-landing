// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { NOT_FOUND, STATIC_PAGES, redactEvent, routeFor } from '../components/SiteAnalytics';
import { HELP_APPS } from '../data/help';

// Privacy Policy 1.5 §2.8 promises page addresses reach Vercel without a query string. The route (`dp`) is sent too,
// and on a 404 the SDK would send it as the raw path, so routeFor reports anything unknown as /404.
describe('analytics redaction', () => {
  it('drops the query string and fragment, keeps a known path', () => {
    const out = redactEvent({ type: 'pageview', url: 'https://spertsuite.com/help/storymap?invite=abc123&ref=x#faq' });
    expect(out).toEqual({ type: 'pageview', url: 'https://spertsuite.com/help/storymap' });
  });

  it('leaves a known address with no query string unchanged', () => {
    expect(redactEvent({ type: 'event', url: 'https://spertsuite.com/' }).url).toBe('https://spertsuite.com/');
  });

  it('reports a path no page matches as /404, in the address and the route', () => {
    expect(redactEvent({ type: 'pageview', url: 'https://spertsuite.com/projects/AbC123xyz?x=1' }).url)
      .toBe('https://spertsuite.com/404');
    expect(routeFor('/projects/AbC123xyz')).toEqual({ route: NOT_FOUND, path: NOT_FOUND });
    expect(routeFor('/help/not-an-app')).toEqual({ route: NOT_FOUND, path: NOT_FOUND });
    expect(routeFor('/help/storymap/extra')).toEqual({ route: NOT_FOUND, path: NOT_FOUND });
    expect(routeFor('/constructor')).toEqual({ route: NOT_FOUND, path: NOT_FOUND });
  });

  it('reports every help page under /help/[app] and keeps its public slug', () => {
    for (const app of HELP_APPS) {
      expect(routeFor(`/help/${app.slug}`)).toEqual({ route: '/help/[app]', path: `/help/${app.slug}` });
    }
  });

  it('knows every page under src/app (a new page must be added to STATIC_PAGES)', () => {
    const pages: string[] = [];
    const walk = (dir: string, route: string) => {
      for (const name of readdirSync(dir)) {
        const full = join(dir, name);
        if (statSync(full).isDirectory()) walk(full, `${route}/${name}`);
        else if (name === 'page.tsx') pages.push(route || '/');
      }
    };
    walk('src/app', '');
    expect(pages.length).toBeGreaterThan(5); // must-find: the walk really saw the app
    const dynamic = pages.filter((p) => p.includes('['));
    expect(dynamic).toEqual(['/help/[app]']); // a new dynamic route needs a rule in routeFor
    expect([...pages.filter((p) => !p.includes('['))].sort()).toEqual([...STATIC_PAGES].sort());
    for (const page of STATIC_PAGES) expect(routeFor(page)).toEqual({ route: page, path: page });
  });

  it('the layout mounts the redacting wrapper, never a bare <Analytics />', () => {
    const layout = readFileSync('src/app/layout.tsx', 'utf8');
    expect(layout).toContain('<SiteAnalytics />');
    expect(layout).not.toMatch(/<Analytics\b/);
    expect(layout).not.toContain('@vercel/analytics');
  });

  it('the pinned SDK still applies our route and path after the ones it computes', () => {
    // SiteAnalytics relies on this order to replace the raw 404 route. An upgrade that changes it must fail here.
    const pkg = JSON.parse(readFileSync('node_modules/@vercel/analytics/package.json', 'utf8'));
    expect(pkg.version).toBe('2.0.1');
    const dist = readFileSync('node_modules/@vercel/analytics/dist/next/index.mjs', 'utf8');
    expect(dist).toMatch(/const \{ route, path \} = useRoute\(\);[\s\S]{0,200}path,\s*route,\s*\.\.\.props,/);
  });
});
