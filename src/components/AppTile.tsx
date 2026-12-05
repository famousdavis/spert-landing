// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import Link from 'next/link';
import type { AppInfo } from '@/data/apps';
import { formatName } from '@/components/formatName';

const TILE_CLASS = "group block rounded-xl border border-zinc-200 bg-white shadow-sm transition-all duration-200 hover:-translate-y-1 hover:shadow-lg dark:border-zinc-700 dark:bg-zinc-900";

function TileContent({ app }: { app: AppInfo }) {
  const label = app.linkLabel ?? 'Open App';
  return (
    <>
      <div
        className="h-2 rounded-t-xl"
        style={{ backgroundColor: app.color }}
      />
      <div className="p-6">
        <div className="mb-3 flex h-10 items-center text-4xl">{app.iconNode ?? app.icon}</div>
        <h2 className="mb-1 text-lg font-bold text-zinc-900 dark:text-zinc-100">
          {formatName(app.name)}
        </h2>
        <p className="mb-4 text-sm text-zinc-500 dark:text-zinc-400">
          {app.description}
        </p>
        <span
          className="inline-flex items-center gap-1 text-sm font-medium transition-colors text-(--tile-label) dark:text-(--tile-label-dark)"
          style={{
            '--tile-label': app.labelColor ?? app.color,
            '--tile-label-dark': app.labelColorDark ?? app.color,
          } as React.CSSProperties}
        >
          {label}
          <span className="transition-transform duration-200 group-hover:translate-x-1">
            &rarr;
          </span>
        </span>
      </div>
    </>
  );
}

export function AppTile({ app }: { app: AppInfo }) {
  const isExternal = app.external !== false;

  if (isExternal) {
    return (
      <a
        href={app.url}
        target="_blank"
        rel="noopener noreferrer"
        className={TILE_CLASS}
      >
        <TileContent app={app} />
      </a>
    );
  }

  return (
    <Link href={app.url} className={TILE_CLASS}>
      <TileContent app={app} />
    </Link>
  );
}
