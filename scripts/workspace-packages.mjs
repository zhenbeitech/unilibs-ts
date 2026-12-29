// Local archives and Git distribution must cover the same public workspace packages.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..', 'packages');
export const packages = readdirSync(root).flatMap((short) => {
  const path = join(root, short, 'package.json');
  if (!existsSync(path)) return [];
  const { name, version, private: internal } = JSON.parse(readFileSync(path, 'utf8'));
  if (internal) return [];
  if (name !== `@zhenbei/unilibs-${short}`) throw new Error(`Unexpected package name in ${short}: ${name}`);
  return [{ short, name, version }];
});
