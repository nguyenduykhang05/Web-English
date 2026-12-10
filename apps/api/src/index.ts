import { createServer } from 'http';
import { env, validateProductionConfig } from './config/env.js';
import { connectMongo, disconnectMongo } from './config/db.js';
import { createApp } from './app.js';
import { startBackgroundJobs, runEndedSessionsJob, runNoShowSweeperJob } from './jobs/sessionJobs.js';
import { attachSocketServer } from './realtime/socket.js';
import { restoreLearningContent } from './seed/learningContent.js';
import { ensureGrammarCurriculum } from './modules/grammar/services/grammarCurriculum.service.js';

async function main() {
  validateProductionConfig();
  await connectMongo(env.MONGODB_URI);
  await restoreLearningContent();
  await ensureGrammarCurriculum();

  const app = createApp();
  const httpServer = createServer(app);
  attachSocketServer(httpServer);
  await runNoShowSweeperJob();
  await runEndedSessionsJob();
  const cronTask = startBackgroundJobs();

  httpServer.listen(env.PORT, () => {
    console.log(`API listening on http://localhost:${env.PORT}`);
  });

  const shutdown = async () => {
    cronTask.stop();
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    await disconnectMongo();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
