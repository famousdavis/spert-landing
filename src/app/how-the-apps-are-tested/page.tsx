// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import type { Metadata } from 'next';
import Link from 'next/link';
import { Header } from '@/components/Header';
import { Footer } from '@/components/Footer';
import { formatName } from '@/components/formatName';
import { LINK_CLASS, TEXT_CLASS } from '@/components/textStyles';

/**
 * /how-the-apps-are-tested (2.20.0). Every sentence is a statement of fact about
 * the six apps, checked against their code and GitHub settings on the date shown.
 * Pinned in src/guards/legal-pages.test.ts: change the words and the date together,
 * after checking them again. How each was checked is in the pull request that added it.
 */

export const metadata: Metadata = {
  title: 'How the Apps Are Tested | SPERT® Suite',
  description: 'Every change to a SPERT® Suite app has to pass that app’s automated tests before it is released.',
  // Per page, never in layout.tsx, where it would spread to every page.
  alternates: { canonical: '/how-the-apps-are-tested' },
};

/** The day the statements below were last checked: the day of the release that publishes them. */
const AS_OF = 'December 25, 2026';

/** The profile page pins exactly the six apps' repositories. */
const GITHUB_URL = 'https://github.com/famousdavis';

export default function HowTheAppsAreTestedPage() {
  return (
    <div className="mx-auto max-w-5xl px-6 py-12 sm:px-8 md:py-16">
      <Header linkHome />

      <main id="main-content" className="max-w-2xl">
        <Link
          href="/"
          className="mb-6 inline-flex items-center gap-1 text-sm text-zinc-500 hover:text-zinc-700 dark:text-zinc-400 dark:hover:text-zinc-200 transition-colors"
        >
          &larr; Back to apps
        </Link>

        <h2 className="mb-2 text-xl font-bold text-zinc-900 dark:text-zinc-100">How the apps are tested</h2>
        <p className={TEXT_CLASS}>
          {/* The {' '} is needed: the compiler drops the space after an expression when the text that
              follows runs over a line and holds an entity. Seen in the built page (2.20.0). */}
          Every change to a {formatName('SPERT® Suite')}{' '}
          app has to pass that app&rsquo;s automated tests before it is released, and GitHub blocks any change that fails. Together, the apps have more than 15,000 of these tests.
          Some check the math: {formatName('SPERT® Scheduler')}, for example, must reproduce a stored set of
          simulation results, and {formatName('MyScrumBudget™')} must produce the expected costs for a worked
          example. The rules that control who can open a cloud project are tested too.
        </p>
        <p className={`mt-3 ${TEXT_CLASS}`}>
          You don&rsquo;t have to take our word for it. The{' '}
          <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer" className={LINK_CLASS}>
            source code, test results and changelogs
          </a>{' '}
          are public, and IT reviewers can read the{' '}
          <Link href="/approval-kit" className={LINK_CLASS}>
            Approval Kit
          </Link>
          . Tests can&rsquo;t catch everything, so if a number looks wrong, check it and{' '}
          <Link href="/contact" className={LINK_CLASS}>
            tell us
          </Link>
          .
        </p>
        <p className={`mt-3 italic ${TEXT_CLASS}`}>Current practice as of {AS_OF}. Not a warranty.</p>
      </main>

      <Footer />
    </div>
  );
}
