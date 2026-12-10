import type { CefrLevel } from '@webenglish/shared';
import { A1_GRAMMAR_NODES } from './a1.js';
import { A2_GRAMMAR_NODES } from './a2.js';
import { B1_GRAMMAR_NODES } from './b1.js';
import { B2_GRAMMAR_NODES } from './b2.js';
import { C1_GRAMMAR_NODES } from './c1.js';
import { C2_GRAMMAR_NODES } from './c2.js';
import { CEFR_LEVELS, CEFR_META, type GrammarNodeSeed } from './types.js';

export { CEFR_LEVELS, CEFR_META };
export type {
  CefrBandMeta,
  GrammarExerciseSeed,
  GrammarNodeSeed,
  GrammarTheorySeed,
} from './types.js';

export const ALL_GRAMMAR_NODES: GrammarNodeSeed[] = [
  ...A1_GRAMMAR_NODES,
  ...A2_GRAMMAR_NODES,
  ...B1_GRAMMAR_NODES,
  ...B2_GRAMMAR_NODES,
  ...C1_GRAMMAR_NODES,
  ...C2_GRAMMAR_NODES,
];

export const GRAMMAR_NODES_BY_LEVEL: Record<CefrLevel, GrammarNodeSeed[]> = {
  A1: A1_GRAMMAR_NODES,
  A2: A2_GRAMMAR_NODES,
  B1: B1_GRAMMAR_NODES,
  B2: B2_GRAMMAR_NODES,
  C1: C1_GRAMMAR_NODES,
  C2: C2_GRAMMAR_NODES,
};

export const GRAMMAR_NODE_BY_SLUG = new Map<string, GrammarNodeSeed>(
  ALL_GRAMMAR_NODES.map((node) => [node.slug, node]),
);
