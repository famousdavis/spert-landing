// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

'use client';

import { Analytics, type BeforeSendEvent } from '@vercel/analytics/next';

/**
 * The Privacy Policy says page addresses are sent without their query string.
 * Vercel sends the query string by default (its own redaction example deletes a
 * parameter from `event.url`), so it is removed here, with any fragment.
 */
export function stripQuery(event: BeforeSendEvent): BeforeSendEvent {
  const url = new URL(event.url);
  url.search = '';
  url.hash = '';
  return { ...event, url: url.toString() };
}

export default function SiteAnalytics() {
  return <Analytics beforeSend={stripQuery} />;
}
