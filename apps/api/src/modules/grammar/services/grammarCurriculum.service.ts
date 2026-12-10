import { ALL_GRAMMAR_NODES } from '../data/index.js';
import { GrammarNode } from '../models/grammarNode.model.js';

export async function ensureGrammarCurriculum({ refresh = false }: { refresh?: boolean } = {}) {
  if (!refresh) {
    const count = await GrammarNode.countDocuments({ isActive: true });
    if (count >= ALL_GRAMMAR_NODES.length) {
      return { nodes: count, seeded: false };
    }
  }

  await GrammarNode.bulkWrite(
    ALL_GRAMMAR_NODES.map((node) => ({
      updateOne: {
        filter: { slug: node.slug },
        update: refresh
          ? { $set: { ...node, isActive: true } }
          : { $setOnInsert: { ...node, isActive: true } },
        upsert: true,
      },
    })),
    { ordered: false },
  );

  const count = await GrammarNode.countDocuments({ isActive: true });
  return { nodes: count, seeded: true };
}
