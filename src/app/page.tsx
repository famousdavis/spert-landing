// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import { apps } from '@/data/apps';
import { AppTile } from '@/components/AppTile';
import { Header } from '@/components/Header';
import { HomeShowcase } from '@/components/HomeShowcase';
import { Footer } from '@/components/Footer';

export default function Home() {
  return (
    <div className="mx-auto max-w-5xl px-6 py-12 sm:px-8 md:py-16">
      <Header />

      <main id="main-content">
        <HomeShowcase />

        <section className="mt-12">
          <h2 className="mb-4 text-lg font-bold text-zinc-900 dark:text-zinc-100">
            Support
          </h2>
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {apps
              .filter((app) => app.category === 'support')
              .map((app) => (
                <AppTile key={app.url} app={app} />
              ))}
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
}
