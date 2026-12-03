import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { CefrEnum } from '@webenglish/shared';
import { DiagnosticQuestion } from '../models/diagnosticQuestion.model.js';
import { LEVEL_QUESTION_BANK } from '../data/levelQuestionBank.js';
export const DiagnosticQuestionSchema = z.object({
  target: z.enum(['A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'IELTS 5.5', 'IELTS 6.5', 'IELTS 7.5']),
  level: CefrEnum, skill: z.enum(['grammar', 'vocabulary', 'reading', 'writing']), prompt: z.string().trim().min(5).max(1500),
  options: z.array(z.string().trim().min(1).max(300)).min(2).max(6),
  correct: z.number().int().min(0).max(5), active: z.boolean().default(true),
}).refine((q) => q.correct < q.options.length && new Set(q.options.map((s) => s.toLowerCase())).size === q.options.length,
  'Đáp án phải hợp lệ và các phương án không trùng nhau').refine((q) =>
  q.level === (q.target === 'IELTS 5.5' ? 'B1' : q.target === 'IELTS 6.5' ? 'B2' : q.target === 'IELTS 7.5' ? 'C1' : q.target),
  'Trình độ câu hỏi phải khớp mức đề');
export async function ensureDiagnosticBank() {
  await DiagnosticQuestion.bulkWrite(LEVEL_QUESTION_BANK.map((q) => ({ updateOne: {
    filter: { id: q.id }, update: { $setOnInsert: { ...q, active: true } }, upsert: true,
  } })), { ordered: false });
}
export async function saveDiagnosticQuestion(id: string | undefined, input: z.infer<typeof DiagnosticQuestionSchema>) {
  await ensureDiagnosticBank();
  return DiagnosticQuestion.findOneAndUpdate({ id: id ?? `custom-${randomUUID()}` }, { $set: input }, { upsert: true, new: true });
}
