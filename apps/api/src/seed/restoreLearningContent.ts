import { env } from '../config/env.js';
import { connectMongo, disconnectMongo } from '../config/db.js';
import { restoreLearningContent } from './learningContent.js';

try {
  await connectMongo(env.MONGODB_URI);
  console.log('Learning library restored:', await restoreLearningContent({ refresh: true }));
} finally {
  await disconnectMongo();
}
