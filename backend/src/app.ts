import express from 'express';
import cors from 'cors';
import { addUserToRequest } from './middleware/Authentication';
import { uploadDir } from './apps/recipe/own.controller';
import { AuthenticationRoutes, UserRoutes, NoteRoutes, RecipeRoutes } from './routes';

// The Express app without listen() or background jobs, so the test suite
// can drive it in-process with supertest. server.ts starts it for real.
export function createApp() {
  const app = express();

  app.use(cors());
  app.use(express.json());
  app.use(addUserToRequest);

  app.get('/ping', (_req, res) => {
    res.status(200).send('ok');
  });

  app.use('/auth', AuthenticationRoutes);
  app.use('/user', UserRoutes);
  app.use('/note', NoteRoutes);
  app.use('/recipe', RecipeRoutes);

  // Photos of our own recipes. Public by unguessable UUID file name (an
  // <img> can't send the auth header); immutable, files never change.
  app.use(
    '/uploads',
    express.static(uploadDir(), { index: false, dotfiles: 'deny', immutable: true, maxAge: '365d', fallthrough: false }),
  );

  return app;
}
