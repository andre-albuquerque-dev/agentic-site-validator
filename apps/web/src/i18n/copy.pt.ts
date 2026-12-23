import { CHECKS_PT } from './checks.pt.ts';
import { pt } from './pt.ts';
import { SOURCES_PT } from './sources.pt.ts';
import type { Copy } from './types.ts';

export const copy: Copy = { language: 'pt', ui: pt, checks: CHECKS_PT, sources: SOURCES_PT };
