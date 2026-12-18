import 'dotenv/config';
import { createApp } from './app';
import { startRecipeJobs } from './apps/recipe/scheduler';
import { failInterruptedTurns } from './apps/recipe/chat/engine';
import { failInterruptedRuns } from './apps/recipe/sites.runner';

const port = process.env.PORT ? Number(process.env.PORT) : 6101;

createApp().listen(port, () => {
  console.log(`homehold-backend listening on port ${port}`);
  startRecipeJobs();
  failInterruptedRuns().then((n) => n && console.log(`[sites] marked ${n} interrupted import(s) failed`)).catch(() => undefined);
  failInterruptedTurns().then((n) => n && console.log(`[chat] marked ${n} interrupted turn(s) failed`)).catch(() => undefined);
});
