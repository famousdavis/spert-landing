// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { stripQuery } from '../components/SiteAnalytics';

// Privacy Policy 1.5 §2.8 promises page addresses reach Vercel without a query string.
describe('analytics redaction', () => {
  it('drops the query string and fragment, keeps the path', () => {
    const out = stripQuery({ type: 'pageview', url: 'https://spertsuite.com/help/storymap?invite=abc123&ref=x#faq' });
    expect(out).toEqual({ type: 'pageview', url: 'https://spertsuite.com/help/storymap' });
  });

  it('leaves an address with no query string unchanged', () => {
    const out = stripQuery({ type: 'event', url: 'https://spertsuite.com/' });
    expect(out.url).toBe('https://spertsuite.com/');
  });

  it('the layout mounts the redacting wrapper, never a bare <Analytics />', () => {
    const layout = readFileSync('src/app/layout.tsx', 'utf8');
    expect(layout).toContain('<SiteAnalytics />');
    expect(layout).not.toMatch(/<Analytics\b/);
    expect(layout).not.toContain('@vercel/analytics');
  });
});
