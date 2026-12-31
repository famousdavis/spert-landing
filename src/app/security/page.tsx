// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import type { Metadata } from 'next';
import Link from 'next/link';
import { Header } from '@/components/Header';
import { Footer } from '@/components/Footer';
import { LINK_CLASS, LIST_CLASS, SECTION_HEADING_CLASS, TEXT_CLASS } from '@/components/textStyles';

export const metadata: Metadata = {
  title: 'Security | SPERT® Suite',
};

/** The bold words that open a list item. */
const LEAD_CLASS = 'font-semibold text-zinc-800 dark:text-zinc-200';

const ADVISORY_HEADING_CLASS =
  'mb-1 scroll-mt-6 text-base font-semibold text-zinc-900 dark:text-zinc-100';

/** Each repository has GitHub's private vulnerability reporting enabled. */
const REPOSITORIES = [
  { app: 'spertsuite.com and the Connect AI server', repo: 'famousdavis/spert-landing' },
  { app: 'SPERT® Scheduler', repo: 'famousdavis/spert-scheduler' },
  { app: 'SPERT® Story Map', repo: 'famousdavis/spert-story-map' },
  { app: 'SPERT® Forecaster', repo: 'famousdavis/spert-forecaster' },
  { app: 'GanttApp™', repo: 'famousdavis/GanttApp' },
  { app: 'SPERT® CFD', repo: 'famousdavis/spert-cfd' },
  { app: 'MyScrumBudget™', repo: 'famousdavis/myscrumbudget-web' },
  { app: 'SPERT® AHP', repo: 'spert-suite/spert-ahp' },
];

export default function SecurityPage() {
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

        <h2 className="mb-2 text-xl font-bold text-zinc-900 dark:text-zinc-100">
          Security
        </h2>
        <p className={TEXT_CLASS}>
          If you believe you have found a security vulnerability in spertsuite.com or in any
          SPERT&reg; Suite app, please report it privately. Please don&rsquo;t report it in a
          public issue, discussion or post.
        </p>

        <h3 className={SECTION_HEADING_CLASS}>How to report</h3>
        <p className={TEXT_CLASS}>
          Email{' '}
          <a href="mailto:security@spertsuite.com" className={`${LINK_CLASS} font-semibold`}>
            security@spertsuite.com
          </a>
          .
        </p>
        <p className={`mt-3 ${TEXT_CLASS}`}>
          Or use GitHub&rsquo;s private vulnerability reporting on the repository for the app
          concerned:
        </p>
        <ul className={`mt-2 ${LIST_CLASS}`}>
          {REPOSITORIES.map(({ app, repo }) => (
            <li key={repo}>
              <a
                href={`https://github.com/${repo}/security/advisories/new`}
                target="_blank"
                rel="noopener noreferrer"
                className={LINK_CLASS}
              >
                {app}
              </a>
              {' — '}
              <code className="font-mono text-xs whitespace-nowrap">{repo}</code>
            </li>
          ))}
        </ul>

        <h3 className={SECTION_HEADING_CLASS}>What to include</h3>
        <ul className={LIST_CLASS}>
          <li>which site or app is affected, and the address of the page;</li>
          <li>what the problem is, and what someone could do with it;</li>
          <li>the steps to reproduce it, using your own account and your own data;</li>
          <li>how to reach you, and whether you would like to be credited.</li>
        </ul>
        <p className={`mt-3 ${TEXT_CLASS}`}>
          Please don&rsquo;t include anyone else&rsquo;s personal data in a report.
        </p>

        <h3 className={SECTION_HEADING_CLASS}>What happens next</h3>
        <ul className={LIST_CLASS}>
          <li>We aim to acknowledge your report within 3 business days.</li>
          <li>
            We will keep you informed while we investigate and fix it, and credit you if you wish.
          </li>
          <li>
            When a fixed security issue could have affected users&rsquo; data, we publish a short
            security advisory after the fix is deployed.
          </li>
        </ul>
        <p className={`mt-3 ${TEXT_CLASS}`}>
          The SPERT&reg; Suite does not run a paid bug bounty.
        </p>

        {/* The words of the next two sections are pinned in src/guards/legal-pages.test.ts. */}
        <h3 className={SECTION_HEADING_CLASS}>Security reviews</h3>
        <p className={TEXT_CLASS}>
          The operator reviews its own code for security, with the help of AI models, and plans a
          review at least once a quarter. This is an intention, not a commitment. These are
          self-reviews. No independent party has audited or penetration-tested SPERT&reg; Suite.
        </p>
        <ul className={`mt-2 ${LIST_CLASS}`}>
          <li>
            <strong className={LEAD_CLASS}>December 21 to 23, 2026:</strong>{' '}
            the Connect AI server, the relay&rsquo;s access rules, and the Connect AI code in
            SPERT&reg; Scheduler, SPERT&reg; Story Map, SPERT&reg; Forecaster and SPERT&reg; CFD.
          </li>
          <li>
            <strong className={LEAD_CLASS}>October 24 and 25, 2026:</strong>{' '}
            the shared database&rsquo;s access rules, the server functions, and the code of all
            seven apps.
          </li>
        </ul>

        {/* Newest first. An advisory's id is its public address: never change one. */}
        <h3 className={SECTION_HEADING_CLASS}>Security advisories</h3>

        <h4 id="advisory-ganttapp-deleted-projects" className={ADVISORY_HEADING_CLASS}>
          GanttApp™: deleted projects, fixed December 28, 2026
        </h4>
        <p className={TEXT_CLASS}>
          Before this fix, deleting a GanttApp™ project from an account, or replacing it with an
          imported file, could leave its releases and saved snapshots in the database. A signed-in
          person who still had the project&rsquo;s internal identifier could then read, change or
          delete them. Former members of the project, people invited to it and people who were given
          an exported file of it could have that identifier.
        </p>
        <p className={`mt-3 ${TEXT_CLASS}`}>
          Releases and snapshots are now deleted with the project. On December 27, we removed the
          ones that had been left behind, and a daily clean-up removes any left since then. We have
          had no report that anyone did this, but we can&rsquo;t rule it out. You don&rsquo;t need
          to do anything.
        </p>

        <h4 id="advisory-myscrumbudget-export" className={`mt-6 ${ADVISORY_HEADING_CLASS}`}>
          MyScrumBudget™: exporting one project, fixed December 26, 2026
        </h4>
        <p className={TEXT_CLASS}>
          Before version 0.50.3, a file exported for one project also held your whole team pool,
          with everyone&rsquo;s name and role, and all your labor rates. If someone you shared a
          project with exported it, the file held your labor rates too. Now the file holds only the
          people and rates used on that project. Export All still includes everything.
        </p>
        <p className={`mt-3 ${TEXT_CLASS}`}>
          If you gave someone a file exported for one project, it may hold names and rates you
          didn&rsquo;t mean to share.
        </p>

        <h4 id="advisory-connect-ai" className={`mt-6 ${ADVISORY_HEADING_CLASS}`}>
          Connect AI, fixed between October 24 and December 29, 2026
        </h4>
        <p className={TEXT_CLASS}>
          These problems concerned people who connected an AI assistant to SPERT&reg; Scheduler,
          SPERT&reg; Story Map or SPERT&reg; Forecaster. All of them are fixed.
        </p>
        <ul className={`mt-2 ${LIST_CLASS}`}>
          <li>
            <strong className={LEAD_CLASS}>Signing out.</strong>{' '}
            Until December 24, signing out did not always end the connection. The assistant could
            keep reading the connected project and, in SPERT&reg; Scheduler and SPERT&reg; Story
            Map, changing it, for up to seven days after its last use.
          </li>
          <li>
            <strong className={LEAD_CLASS}>Disconnecting.</strong>{' '}
            Until December 22, in a rare case, Disconnect in SPERT&reg; Story Map did not end the
            connection, although it looked as if it had. The assistant could keep its access until
            the connection expired.
          </li>
          <li>
            <strong className={LEAD_CLASS}>Changing projects.</strong>{' '}
            Until December 22, SPERT&reg; Scheduler could leave the connection to an earlier project
            running. Until December 29, if you used your browser&rsquo;s history to go straight
            from one SPERT&reg; Scheduler project to another, an assistant connected to the first
            could read the second when Read Mode was on, and could change it. Until November 13,
            SPERT&reg; Story Map could apply an assistant&rsquo;s change to a different product.
          </li>
          <li>
            <strong className={LEAD_CLASS}>Shared connections.</strong>{' '}
            Until December 22, someone who had a connection&rsquo;s identifier, or who saw a pairing
            code in time, could use that connection too.
          </li>
          <li>
            <strong className={LEAD_CLASS}>Read Mode in SPERT&reg; Forecaster.</strong>{' '}
            Until December 21, someone who had a connection&rsquo;s identifier could cause the open
            project to be uploaded although Read Mode was off.
          </li>
          <li>
            <strong className={LEAD_CLASS}>Pairing codes.</strong>{' '}
            Until October 24, the codes were short enough to guess with many attempts.
          </li>
        </ul>
        <p className={`mt-3 ${TEXT_CLASS}`}>
          We know of no one outside our own testing who used Connect AI during that time. If you
          did, disconnect your assistant and connect it again with a new code. You don&rsquo;t need
          to do anything else.
        </p>

        <h4 id="advisory-accounts-shared-projects" className={`mt-6 ${ADVISORY_HEADING_CLASS}`}>
          Accounts and shared projects, fixed between October 24 and December 30, 2026
        </h4>
        <p className={TEXT_CLASS}>
          These problems concerned people who sign in to a SPERT&reg; app. All of them are fixed.
        </p>
        <ul className={`mt-2 ${LIST_CLASS}`}>
          <li>
            <strong className={LEAD_CLASS}>Contact details.</strong>{' '}
            Until December 3, a person signed in to a SPERT&reg; app could look up other
            users&rsquo; names, email addresses and profile-photo links.
          </li>
          <li>
            <strong className={LEAD_CLASS}>Sharing with the wrong person.</strong>{' '}
            Until October 24, someone could claim another person&rsquo;s email address in their
            profile and receive a project meant for that person.
          </li>
          <li>
            <strong className={LEAD_CLASS}>Unwanted projects.</strong>{' '}
            Until December 5, a signed-in person could put a project on another user&rsquo;s project
            list without an invitation.
          </li>
          <li>
            <strong className={LEAD_CLASS}>Removed members.</strong>{' '}
            Until December 5, a person removed from a shared project could, in rare cases, be put
            back by a later save.
          </li>
          <li>
            <strong className={LEAD_CLASS}>Projects that stopped an app.</strong>{' '}
            Until October 29, a shared project could hold content that kept an app from opening for
            its other members. In SPERT&reg; Forecaster, it could also add sprints to another
            project.
          </li>
          <li>
            <strong className={LEAD_CLASS}>Invitations.</strong>{' '}
            Until December 29, in rare cases, someone invited to a project that was later deleted
            could be added to another person&rsquo;s copy of that project.
          </li>
          <li>
            <strong className={LEAD_CLASS}>Shared browsers.</strong>{' '}
            Until December 30, when two people used SPERT&reg; Story Map in the same browser, an
            import the first person left open stayed open for the next person, who could add its
            products to their own account. In rare cases, other products of the first person could
            also be copied into the next person&rsquo;s account.
          </li>
        </ul>
        <p className={`mt-3 ${TEXT_CLASS}`}>
          We have had no report that anyone did any of this, but we can&rsquo;t rule it out. If you
          own shared projects, check who is on each member list. If you share a browser with
          someone, look for products in SPERT&reg; Story Map that aren&rsquo;t yours. You don&rsquo;t
          need to do anything else.
        </p>

        {/* Terms of Service §4 bans security testing except as "the rules published at
            spertsuite.com/security" permit: this section is those rules. Its words are pinned in
            src/guards/legal-pages.test.ts. */}
        <h3 className={SECTION_HEADING_CLASS}>Scope and rules for testing</h3>
        <p className={TEXT_CLASS}>
          In scope: spertsuite.com, the SPERT&reg; Suite apps at spertsuite.com addresses, and the
          SPERT&reg; Suite&rsquo;s own server code, including the Connect AI server.
        </p>
        <p className={`mt-3 ${TEXT_CLASS}`}>Out of scope:</p>
        <ul className={`mt-1 ${LIST_CLASS}`}>
          <li>
            the platforms the suite runs on, such as Google Cloud and Firebase, Vercel, Microsoft,
            GitHub and Resend (please report those to the provider);
          </li>
          <li>testing against other people&rsquo;s accounts or data;</li>
          <li>denial-of-service, load or volume testing;</li>
          <li>social engineering and phishing.</li>
        </ul>
        <p className={`mt-3 ${TEXT_CLASS}`}>
          You may test in good faith within this scope, using only your own account and your own
          data. For anything else, ask us first at{' '}
          <a href="mailto:security@spertsuite.com" className={`${LINK_CLASS} font-semibold`}>
            security@spertsuite.com
          </a>
          .
        </p>

        <h3 className={SECTION_HEADING_CLASS}>Privacy</h3>
        <p className={TEXT_CLASS}>
          For privacy questions, or requests about your data, email{' '}
          <a href="mailto:privacy@spertsuite.com" className={`${LINK_CLASS} font-semibold`}>
            privacy@spertsuite.com
          </a>
          .
        </p>
        <p className={`mt-3 ${TEXT_CLASS}`}>
          This information is also published in machine-readable form at{' '}
          {/* A static file, not a route, so a plain link rather than next/link. */}
          <a href="/.well-known/security.txt" className={LINK_CLASS}>
            /.well-known/security.txt
          </a>{' '}
          (RFC 9116).
        </p>
        <p className={`mt-3 ${TEXT_CLASS}`}>
          See also:{' '}
          <Link href="/how-the-apps-are-tested" className={LINK_CLASS}>
            How the apps are tested
          </Link>
          .
        </p>
      </main>

      <Footer />
    </div>
  );
}
