import { isRecord } from '../src/objectPatch.mts';
import type { LicenseDocument, ModLicense } from '../src/about/modLicenses.mts';

// Use explicit identifiers and recognizable document headings as evidence. Custom
// terms and composite expressions still require a human comparison.
function licenseIdentifier(label: string) {
  const labelKey = label.trim().toLowerCase();
  const aliases = new Map([
    ['mit', 'MIT'], ['mit license', 'MIT'], ['apache-2.0', 'Apache-2.0'], ['apache 2.0', 'Apache-2.0'],
    ['apache license 2.0', 'Apache-2.0'], ['apache license, version 2.0', 'Apache-2.0'],
    ['mpl-2.0', 'MPL-2.0'], ['mozilla public license 2.0', 'MPL-2.0'],
    ['bsd-2-clause', 'BSD-2-Clause'], ['bsd-3-clause', 'BSD-3-Clause'],
    ['all rights reserved', 'All Rights Reserved'], ['unlicense', 'Unlicense'],
    ['cc0-1.0', 'CC0-1.0'], ['cc-by-4.0', 'CC-BY-4.0'], ['cc-by-sa-4.0', 'CC-BY-SA-4.0'],
  ]);
  if (aliases.has(labelKey)) return aliases.get(labelKey);
  const gnu = labelKey.match(/^((?:a|l)?gpl)-(\d\.0)(-only|-or-later)?$/);
  return gnu && (gnu[1].toUpperCase() + '-' + gnu[2] + (gnu[3] ?? '')) || undefined;
}

function documentIdentifier(text: string) {
  const header = text.trimStart().slice(0, 1000);
  const explicit = header.match(/^\s*SPDX-License-Identifier:\s*([^\r\n]+)$/im);
  if (explicit) return licenseIdentifier(explicit[1]);
  if (/^(?:the )?mit license\b/i.test(header) || /Permission is hereby granted, free of charge, to any person obtaining a copy/i.test(header)) return 'MIT';
  if (/^apache license\s+version 2\.0\b/i.test(header)) return 'Apache-2.0';
  if (/^mozilla public license\s+version 2\.0\b/i.test(header)) return 'MPL-2.0';
  const gnu = header.match(/^gnu (lesser |affero )?general public license\s+version (\d\.0)\b/i);
  if (gnu) return (gnu[1]?.toLowerCase() === 'lesser ' ? 'LGPL' : gnu[1] ? 'AGPL' : 'GPL') + '-' + gnu[2];
  if (/^This is free and unencumbered software released into the public domain\./i.test(header)) return 'Unlicense';
}

export function modDocuments(payload: Record<string, unknown>, artifactId: unknown, modId: string,
  licenses: string[]): Pick<ModLicense, 'documents' | 'documentsIncomplete'> {
  if (typeof artifactId !== 'string' || !Array.isArray(payload.artifacts)) return { documents: [] };
  const artifact = payload.artifacts.find(value => isRecord(value) && value.artifactId === artifactId
    && Array.isArray(value.modIds) && value.modIds.includes(modId));
  if (!isRecord(artifact) || !Array.isArray(artifact.documents) || !Array.isArray(artifact.modIds)) return { documents: [] };
  const multipleMods = artifact.modIds.length > 1;
  const expected = licenses.length === 1 ? licenseIdentifier(licenses[0]) : undefined;
  const documents: LicenseDocument[] = artifact.documents.flatMap(doc => {
    if (!isRecord(doc) || !isRecord(doc.source) || doc.source.kind !== 'jar_entry'
      || typeof doc.source.entry !== 'string' || !/^[\w. /+-]+$/.test(doc.source.entry)
      || doc.source.entry.startsWith('/') || doc.source.entry.split('/').includes('..')
      || typeof doc.text !== 'string' || !doc.text.trim() || typeof doc.kind !== 'string'
      || !['license', 'copying', 'notice', 'copyright', 'attribution', 'exception', 'exceptions',
        'terms', 'additional-terms', 'restriction', 'restrictions'].includes(doc.kind)) return [];
    const scope = doc.scope;
    if ((scope !== 'mod' && scope !== 'assets' && scope !== 'artifact')
      || (doc.modId == null ? scope === 'mod' : doc.modId !== modId)) return [];
    const shared = doc.modId == null && (scope === 'assets' || multipleMods);
    const identified = !shared && scope !== 'assets' && (doc.kind === 'license' || doc.kind === 'copying')
      ? documentIdentifier(doc.text) : undefined;
    const family = (id: string) => id.replace(/-only$|-or-later$/, '');
    const mismatch = identified && expected && (family(identified) !== family(expected) ||
      (identified !== expected && identified !== family(identified) && expected !== family(expected))) ? identified : undefined;
    return [{ entry: doc.source.entry, text: doc.text, kind: doc.kind, scope, shared, mismatch }];
  });
  const incomplete = Array.isArray(artifact.issues) && artifact.issues.some(issue => isRecord(issue) &&
    (issue.code === 'document_limit' || issue.code === 'unreadable_directory' ||
      typeof issue.entry === 'string' && !issue.entry.endsWith('.toml') &&
      ['oversized_entry', 'byte_limit', 'entry_size_mismatch', 'invalid_text', 'unreadable_document'].includes(String(issue.code))));
  return { documents, ...(incomplete && { documentsIncomplete: true }) };
}
