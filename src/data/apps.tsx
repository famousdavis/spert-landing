// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

import type { ReactNode } from 'react';

export interface AppInfo {
  name: string;
  description: string;
  url: string;
  icon: string;
  iconNode?: ReactNode;
  color: string;
  labelColor?: string; // light-theme link label; defaults to color. Set only when color is under 4.5:1 on white
  labelColorDark?: string; // dark-theme link label; defaults to color. Set only when color is under 4.5:1 on zinc-900
  external?: boolean; // defaults to true; set false for internal pages
  linkLabel?: string; // defaults to "Open App"
  category?: 'app' | 'support'; // defaults to 'app'
}

function GanttIcon() {
  return (
    <svg
      width="36"
      height="36"
      viewBox="0 0 24 24"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      role="img"
    >
      <rect x="2" y="5" width="14" height="4" rx="1" fill="#0891b2" />
      <rect x="6" y="11" width="12" height="4" rx="1" fill="#0891b2" />
      <rect x="10" y="17" width="10" height="4" rx="1" fill="#0891b2" />
    </svg>
  );
}

// A miniature cumulative flow diagram, in the colours of SPERT® CFD's sample
// project (Backlog, Analysis, In Dev, Review, Done): each band is drawn from its
// top edge down to the baseline, back to front, so the bands stack. The group
// carries the chart's 0.8 opacity, so overlapping bands do not blend.
function CfdIcon() {
  return (
    <svg
      width="36"
      height="36"
      viewBox="0 0 24 24"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      role="img"
    >
      <g opacity="0.8">
        {/* Backlog */}
        <path d="M2 11 C2.83 10.75 5.33 10.08 7 9.5 C8.67 8.92 10.33 8.17 12 7.5 C13.67 6.83 15.33 6.17 17 5.5 C18.67 4.83 21.17 3.83 22 3.5 L22 21 L2 21 Z" fill="#64748b" />
        {/* Analysis */}
        <path d="M2 15.5 C2.83 15.17 5.33 14.08 7 13.5 C8.67 12.92 10.33 12.58 12 12 C13.67 11.42 15.33 10.75 17 10 C18.67 9.25 21.17 7.92 22 7.5 L22 21 L2 21 Z" fill="#f59e0b" />
        {/* In Dev */}
        <path d="M2 17 C2.83 16.83 5.33 16.58 7 16 C8.67 15.42 10.33 14.25 12 13.5 C13.67 12.75 15.33 12.25 17 11.5 C18.67 10.75 21.17 9.42 22 9 L22 21 L2 21 Z" fill="#3b82f6" />
        {/* Review */}
        <path d="M2 19 C2.83 18.75 5.33 18.08 7 17.5 C8.67 16.92 10.33 16.25 12 15.5 C13.67 14.75 15.33 13.75 17 13 C18.67 12.25 21.17 11.33 22 11 L22 21 L2 21 Z" fill="#8b5cf6" />
        {/* Done */}
        <path d="M2 21 C2.83 20.75 5.33 20.17 7 19.5 C8.67 18.83 10.33 17.75 12 17 C13.67 16.25 15.33 15.75 17 15 C18.67 14.25 21.17 12.92 22 12.5 L22 21 L2 21 Z" fill="#22c55e" />
      </g>
      <path d="M1.5 2.5 V21.5 H22.5" fill="none" stroke="currentColor" strokeOpacity="0.45" strokeWidth="0.75" />
    </svg>
  );
}

export const apps: AppInfo[] = [
  {
    name: 'SPERT® Story Map',
    description: 'Map and size your release scope before the first sprint begins.',
    url: 'https://storymap.spertsuite.com/',
    icon: '\uD83D\uDDFA\uFE0F',
    color: '#4f46e5',
    labelColorDark: '#7771eb',
    linkLabel: 'Map Your Releases',
  },
  {
    name: 'SPERT® Forecaster',
    description: 'Forecast your release dates and how confident you should be in them.',
    url: 'https://forecaster.spertsuite.com/',
    icon: '\uD83C\uDFAF',
    color: '#0070f3',
    labelColorDark: '#1a7ef4',
    linkLabel: 'Forecast Your Releases',
  },
  {
    name: 'GanttApp™',
    description: 'Build and share a clear project timeline with uncertainty included.',
    url: 'https://ganttapp.spertsuite.com/',
    icon: '\uD83D\uDCCA',
    iconNode: <GanttIcon />,
    color: '#0891b2',
    labelColor: '#07819e',
    linkLabel: 'Build Your Timeline',
  },
  {
    name: 'SPERT® Scheduler',
    description: 'Build and maintain a project schedule that accounts for uncertainty.',
    url: 'https://scheduler.spertsuite.com/',
    icon: '\uD83D\uDCC5',
    color: '#f75b2b',
    labelColor: '#cd4c24',
    linkLabel: 'Schedule Your Project',
  },
  {
    name: 'SPERT® CFD',
    description: 'See where work is piling up before it becomes a missed deadline.',
    url: 'https://cfd.spertsuite.com/',
    icon: '\uD83D\uDCC8',
    iconNode: <CfdIcon />,
    color: '#7c3aed',
    labelColorDark: '#9863f1',
    linkLabel: 'Analyze Your Flow',
  },
  {
    name: 'MyScrumBudget™',
    description: 'Plan and reforecast your budget for any project, any team.',
    url: 'https://myscrumbudget.spertsuite.com/',
    icon: '\uD83D\uDCB0',
    color: '#16a34a',
    labelColor: '#12873d',
    linkLabel: 'Plan Your Budget',
  },
  {
    name: 'Help Center',
    description: 'Find the guide for the app you’re using.',
    url: '/help',
    icon: '📚',
    color: '#0d9488',
    labelColor: '#0c857a',
    external: false,
    linkLabel: 'Find a Guide',
    category: 'support',
  },
  {
    name: 'Approval Kit',
    description: 'Secure approval to use SPERT® Suite with these PDF and Word documents.',
    url: '/approval-kit',
    icon: '\uD83D\uDCCB',
    color: '#ea580c',
    labelColor: '#cc4d0a',
    external: false,
    linkLabel: 'Get Approval Materials',
    category: 'support',
  },
  {
    name: 'Want Training?',
    description: 'Hands-on training for you or your team. Let\u2019s talk.',
    url: '/training',
    icon: '\uD83C\uDF93',
    color: '#db2777',
    labelColorDark: '#e0458a',
    external: false,
    linkLabel: 'Request Training',
    category: 'support',
  },
  {
    name: 'Contact Me',
    description: 'Have a question, suggestion, or feedback? Send me a message',
    url: '/contact',
    icon: '\u2709\uFE0F',
    color: '#8b5cf6',
    labelColor: '#8558ec',
    labelColorDark: '#9164f6',
    external: false,
    linkLabel: 'Send Message',
    category: 'support',
  },
];

export const externalAppNames = apps
  .filter((a) => a.external !== false)
  .map((a) => a.name);
