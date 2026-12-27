// Copyright (C) 2026 William W. Davis, MSPM, PMP. All rights reserved.
// Licensed under the GNU General Public License v3.0.
// See LICENSE file in the project root for full license text.

/**
 * The SPERT® Suite Approval Kit, as published at /approval-kit.
 *
 * The page renders from this module and src/guards/approval-kit.test.ts checks
 * it against the files in public/, so the two cannot drift apart. The files are
 * copied byte-for-byte from the release zip: never edit, re-export or rename
 * one. A new version gets its own folder and its own entry here; older folders
 * stay where they are, because the kit's PDFs link to their own version.
 */

export interface KitDocument {
  /** The file name without its extension; each document ships as .pdf and .docx. */
  file: string;
  name: string;
  /** Verbatim from the CONTENTS section of the kit's README.txt. */
  description: string;
  /** Who the document is for (the kit build's metadata). */
  audience: string;
  /** "template" when the file name contains "Template" (README.txt). */
  use: 'template' | 'forward' | 'read';
  pages: number;
}

export interface ApprovalKit {
  version: string;
  /** The date the kit's facts were checked, as printed under each document's title. */
  reviewed: string;
  /** Earlier versions, still served from their own folders; never removed. */
  earlier: readonly string[];
  zip: { file: string; bytes: number; sha256: string };
  documents: readonly KitDocument[];
}

export const APPROVAL_KIT: ApprovalKit = {
  version: '3.0.0',
  reviewed: 'December 26, 2026',
  earlier: ['1.0.0', '2.0.0', '2.0.1', '2.0.2', '2.1.0', '2.2.0', '2.3.0', '2.3.1'],
  zip: {
    file: 'SPERT-Suite-Approval-Kit-v3.0.0.zip',
    bytes: 10488671,
    sha256: '1ab4106b94aaa9763a75d7b87d9677f43e7b016303c974ad41fce906560f662b',
  },
  /** In the order of the README's CONTENTS. */
  documents: [
    {
      file: 'SPERT-Approval-Kit_Reviewer-Summary',
      name: 'Reviewer Summary',
      description:
        'A short overview for reviewers: what SPERT® Suite is, the three ways to use it, key facts and gaps, and where to read more',
      audience: 'Every reviewer, as the first thing you send',
      use: 'forward',
      pages: 3,
    },
    {
      file: 'SPERT-Approval-Kit_Guide',
      name: 'Approval Guide',
      description:
        'How a project manager runs an approval process: the smallest set of documents for each request, who to engage and in what order, and how to answer each reviewer',
      audience: 'You, the project manager',
      use: 'read',
      pages: 11,
    },
    {
      file: 'SPERT-Approval-Kit_Template-Approval-Pathway-Checklist',
      name: 'Approval Pathway Checklist',
      description:
        'Fill-in template: every approval step, the decision for each app and feature, its conditions, and the exit tasks',
      audience: 'You and your sponsor',
      use: 'template',
      pages: 9,
    },
    {
      file: 'SPERT-Approval-Kit_Template-Value-Brief',
      name: 'Value Brief',
      description:
        'Short fill-in template: the problem, the pilot, fit with existing tools, costs, measurable success criteria, risks and exit',
      audience: 'Your sponsor, manager, procurement',
      use: 'template',
      pages: 2,
    },
    {
      file: 'SPERT-Approval-Kit_Template-Information-Security-Profile',
      name: 'Information Security Profile',
      description:
        'Fill-in template: controls, gaps, risk decisions by owner and date, and attestation by app and feature, for information security and privacy reviewers',
      audience: 'Information security, privacy',
      use: 'template',
      pages: 19,
    },
    {
      file: 'SPERT-Approval-Kit_Template-Data-Flow-Diagram',
      name: 'Data Flow Diagram',
      description:
        "Fill-in template: data flows signed out, signed in and with Connect AI, the hosts used, and the organization's own controls",
      audience: 'Architecture, information security, AI governance',
      use: 'template',
      pages: 11,
    },
    {
      file: 'SPERT-Approval-Kit_Template-Reviewer-FAQ',
      name: 'Reviewer FAQ',
      description:
        'Fill-in template: short, sourced answers to the questions each reviewer asks',
      audience: 'All reviewers',
      use: 'template',
      pages: 5,
    },
    {
      file: 'SPERT-Approval-Kit_Architecture-Overview',
      name: 'Architecture Overview',
      description:
        'Components, data flows, trust boundaries and controls for architecture, security and privacy reviewers',
      audience: 'Architecture, information security, privacy',
      use: 'forward',
      pages: 11,
    },
    {
      file: 'SPERT-Approval-Kit_Connect-AI-Data-Explainer',
      name: 'Connect AI Data Explainer',
      description:
        'What Connect AI sends and to whom, what the AI can change, and how long data is kept, for the four apps that offer it',
      audience: 'Information security, privacy and AI governance',
      use: 'forward',
      pages: 8,
    },
    {
      file: 'SPERT-Approval-Kit_Security-Questionnaire-Answers',
      name: 'Security Questionnaire Answers',
      description:
        'Answers to common vendor security questionnaire topics for all six apps, with a table of differences by app, each answer with its control status and evidence',
      audience: 'Information security',
      use: 'forward',
      pages: 19,
    },
    {
      file: 'SPERT-Approval-Kit_App-and-Feature-Reference',
      name: 'App and Feature Reference',
      description:
        'The six apps, how work is stored, export formats and limits, and every Connect AI tool',
      audience: 'Enterprise architecture, information security, and the project manager',
      use: 'forward',
      pages: 6,
    },
    {
      file: 'SPERT-Approval-Kit_Evidence-Register',
      name: 'Evidence Register',
      description:
        'The facts behind the kit: each product fact with its scope, source, version, kind of evidence and date, and the exact version of each app',
      audience: 'Any reviewer who wants to check a claim',
      use: 'forward',
      pages: 34,
    },
    {
      file: 'SPERT-Approval-Kit_What-Changed',
      name: 'What Changed',
      description:
        'What is different from the earlier editions: new names, changes in the product and the legal documents, and what to look at again if you approved one',
      audience: 'Anyone who used or approved an earlier edition',
      use: 'forward',
      pages: 2,
    },
  ],
};

/** Where this version's files are served from (public/approval-kit/v<version>/). */
export const APPROVAL_KIT_BASE = `/approval-kit/v${APPROVAL_KIT.version}`;
