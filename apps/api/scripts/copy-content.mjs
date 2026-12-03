import { cp } from 'node:fs/promises';

await cp(
  new URL('../src/seed/data/', import.meta.url),
  new URL('../dist/seed/data/', import.meta.url),
  { recursive: true },
);
