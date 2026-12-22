// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import type { Metadata } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import SiteAnalytics from '@/components/SiteAnalytics';
import './globals.css';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

export const metadata: Metadata = {
  // Resolves the help pages' relative canonical URLs. Measured (2.13.0): it changes no
  // other page's emitted HTML. Never put a canonical here: it would spread to every page.
  metadataBase: new URL('https://spertsuite.com'),
  title: 'SPERT® Suite',
  description: 'Estimation Made Easy® — Free browser-based tools for project managers',
  icons: {
    icon: '/spert-favicon-landing.png',
    apple: '/spert-favicon-landing.png',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // The font variables belong on <html>, not <body>. Tailwind declares --font-sans on :root as
    // var(--font-geist-sans), and that resolves on <html> itself, so a variable set lower down
    // leaves it empty and the whole page falls back to the system font.
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('spert-hub:theme');var d=t==='dark'||(t!=='light'&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',d)}catch(e){}})()`,
          }}
        />
      </head>
      <body className="antialiased">
        <a
          href="#main-content"
          className="fixed left-2 top-2 z-[100] -translate-y-[calc(100%_+_0.5rem)] rounded bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-transform focus:translate-y-0"
        >
          Skip to main content
        </a>
        {children}
        <SiteAnalytics />
      </body>
    </html>
  );
}
