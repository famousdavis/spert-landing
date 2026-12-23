// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import Link from 'next/link';
import type { CSSProperties, FocusEventHandler, PointerEventHandler } from 'react';
import type { AppInfo } from '@/data/apps';
import { formatName } from '@/components/formatName';

const TILE_CLASS = "group block rounded-xl border border-zinc-200 bg-white shadow-sm transition-all duration-200 hover:-translate-y-1 hover:shadow-lg dark:border-zinc-700 dark:bg-zinc-900 motion-reduce:transition-none";

// One class, defined in globals.css outside any layer. Written as utilities beside TILE_CLASS, its border
// and glow would lose to TILE_CLASS's own. Guarded by src/guards/home-hero.test.ts.
const LIT_CLASS = "hero-lit";

interface AppTileProps {
  app: AppInfo;
  /** Lights the tile up. The home page's headline uses it for the app whose word is showing. */
  active?: boolean;
  onPointerEnter?: PointerEventHandler<HTMLAnchorElement>;
  onPointerLeave?: PointerEventHandler<HTMLAnchorElement>;
  onFocus?: FocusEventHandler<HTMLAnchorElement>;
  onBlur?: FocusEventHandler<HTMLAnchorElement>;
}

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
          className="inline-flex items-center gap-1 text-sm font-medium transition-colors motion-reduce:transition-none text-(--tile-label) dark:text-(--tile-label-dark)"
          style={{
            '--tile-label': app.labelColor ?? app.color,
            '--tile-label-dark': app.labelColorDark ?? app.color,
          } as CSSProperties}
        >
          {label}
          <span className="transition-transform duration-200 motion-reduce:transition-none group-hover:translate-x-1">
            &rarr;
          </span>
        </span>
      </div>
    </>
  );
}

export function AppTile({ app, active = false, ...holdHandlers }: AppTileProps) {
  const shared = {
    className: active ? `${TILE_CLASS} ${LIT_CLASS}` : TILE_CLASS,
    style: { '--tile-color': app.color } as CSSProperties,
    ...holdHandlers,
  };

  if (app.external !== false) {
    return (
      <a href={app.url} target="_blank" rel="noopener noreferrer" {...shared}>
        <TileContent app={app} />
      </a>
    );
  }

  return (
    <Link href={app.url} {...shared}>
      <TileContent app={app} />
    </Link>
  );
}
