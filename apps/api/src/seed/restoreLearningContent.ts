import { env } from '../config/env.js';
import { connectMongo, disconnectMongo } from '../config/db.js';
import { restoreLearningContent } from './learningContent.js';
import { ensureGrammarCurriculum } from '../modules/grammar/services/grammarCurriculum.service.js';

try {
  await connectMongo(env.MONGODB_URI);
  console.log('Learning library restored:', await restoreLearningContent({ refresh: true }));
  console.log('Grammar curriculum restored:', await ensureGrammarCurriculum({ refresh: true }));
} finally {
  await disconnectMongo();
}
