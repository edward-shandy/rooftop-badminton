// `wrangler dev` will not start while the static assets folder is missing (before the first build).
import { mkdirSync } from 'node:fs';

mkdirSync('dist', { recursive: true });
