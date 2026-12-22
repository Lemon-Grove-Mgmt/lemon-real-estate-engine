// Finds files inside the installed @sveltia/cms package (its exports map only
// exposes the JS entry, so resolve that and walk up).
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(createRequire(import.meta.url).resolve('@sveltia/cms')), '..');
export const sveltiaFile = (rel) => resolve(root, rel);
export const sveltiaVersion = JSON.parse(readFileSync(sveltiaFile('package.json'), 'utf8')).version;
/**
 * The hash of the installed editor script, which the lockfile pins. The
 * browser refuses the CDN's copy (admin/index.html.ts) if it isn't the same.
 */
export const sveltiaIntegrity = `sha384-${createHash('sha384').update(readFileSync(sveltiaFile('dist/sveltia-cms.js'))).digest('base64')}`;
