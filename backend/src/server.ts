import 'dotenv/config';
import { createApp } from './app';
import { startRecipeJobs } from './apps/recipe/scheduler';
import { failInterruptedTurns } from './apps/recipe/chat/engine';

const port = process.env.PORT ? Number(process.env.PORT) : 6101;

createApp().listen(port, () => {
  console.log(`homehold-backend listening on port ${port}`);
  startRecipeJobs();
  failInterruptedTurns().then((n) => n && console.log(`[chat] marked ${n} interrupted turn(s) failed`)).catch(() => undefined);
});
