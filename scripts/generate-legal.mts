import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { legalConfig } from '../legal.config.mts';
import { projectPublicLegalConfig } from './legal-publication.mts';

const directory = new URL('../.local-artifacts/', import.meta.url);
const target = new URL('legal-public.mts', directory);
const projection = projectPublicLegalConfig(legalConfig);
const content = [
  "import type { PublicLegalConfig } from '../scripts/legal-publication.mts';",
  `export const publicLegalConfig: PublicLegalConfig = ${JSON.stringify(projection, null, 2)};`,
  '',
].join('\n');

const previous = await readFile(target, 'utf8').catch(error => {
  if (error.code !== 'ENOENT') throw error;
});
if (previous !== content) {
  await mkdir(directory, { recursive: true });
  const temporary = new URL(`legal-public-${randomUUID()}.tmp`, directory);
  try {
    await writeFile(temporary, content, 'utf8');
    await rename(temporary, target);
  } finally {
    await rm(temporary, { force: true });
  }
}
