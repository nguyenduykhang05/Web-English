import { createServer } from 'http';
import bcrypt from 'bcryptjs';
import { env, validateProductionConfig } from './config/env.js';
import { connectMongo, disconnectMongo } from './config/db.js';
import { createApp } from './app.js';
import {
  startBackgroundJobs,
  runEndedSessionsJob,
  runNoShowSweeperJob,
} from './jobs/sessionJobs.js';
import { attachSocketServer } from './realtime/socket.js';
import { restoreLearningContent } from './seed/learningContent.js';
import { ensureGrammarCurriculum } from './modules/grammar/services/grammarCurriculum.service.js';
import { User } from './modules/users/models/user.model.js';

async function ensureBootstrapAdmin() {
  const email = env.BOOTSTRAP_ADMIN_EMAIL.toLowerCase();
  const password = env.BOOTSTRAP_ADMIN_PASSWORD;
  if (!email || !password) return;

  const existing = await User.findOne({ email }).select('_id').lean();
  if (existing) return;

  const passwordHash = await bcrypt.hash(password, env.BCRYPT_ROUNDS);
  await User.create({
    email,
    passwordHash,
    fullName: env.BOOTSTRAP_ADMIN_NAME,
    role: 'admin',
    status: 'active',
    locale: 'vi',
    timezone: 'Asia/Ho_Chi_Minh',
    emailVerifiedAt: new Date(),
  });
  console.log(`Bootstrap admin created for ${email}`);
}

async function main() {
  validateProductionConfig();
  await connectMongo(env.MONGODB_URI);
  await restoreLearningContent();
  await ensureGrammarCurriculum();
  await ensureBootstrapAdmin();

  const app = createApp();
  const httpServer = createServer(app);
  attachSocketServer(httpServer);
  await runNoShowSweeperJob();
  await runEndedSessionsJob();
  const cronTask = startBackgroundJobs();

  httpServer.listen(env.PORT, '0.0.0.0', () => {
    console.log(`API listening on http://0.0.0.0:${env.PORT}`);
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
