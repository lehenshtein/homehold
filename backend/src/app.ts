import express from 'express';
import cors from 'cors';
import { addUserToRequest } from './middleware/Authentication';
import { uploadDir } from './apps/recipe/own.controller';
import { recipesPreview } from './apps/recipe/og';
import { AuthenticationRoutes, UserRoutes, NoteRoutes, RecipeRoutes, ChatRoutes, SiteRoutes, ShoppingRoutes, IsoMapRoutes } from './routes';

// The Express app without listen() or background jobs, so the test suite
// can drive it in-process with supertest. server.ts starts it for real.
export function createApp() {
  const app = express();

  app.use(cors());
  // Maps carry the whole map as JSON: a bigger body limit, parsed before
  // the global 100kb parser (which then skips the already-parsed body).
  app.use('/isomap', express.json({ limit: '4mb' }));
  app.use(express.json());
  app.use(addUserToRequest);

  app.get('/ping', (_req, res) => {
    res.status(200).send('ok');
  });

  app.use('/auth', AuthenticationRoutes);
  app.use('/user', UserRoutes);
  app.use('/note', NoteRoutes);
  app.use('/recipe', RecipeRoutes);
  // Kitchen AI chat: 'recipes' + 'kitchen-ai' permissions (apps/recipe/chat/)
  app.use('/chat', ChatRoutes);
  app.use('/recipe-sites', SiteRoutes);
  app.use('/shopping', ShoppingRoutes);
  app.use('/isomap', IsoMapRoutes);

  // Link-preview page for /recipes, public; only preview bots are routed
  // here by frontend/nginx.conf. See apps/recipe/og.ts.
  app.get('/og/recipes', recipesPreview);

  // Photos of our own recipes. Public by unguessable UUID file name (an
  // <img> can't send the auth header); immutable, files never change.
  app.use(
    '/uploads',
    express.static(uploadDir(), { index: false, dotfiles: 'deny', immutable: true, maxAge: '365d', fallthrough: false }),
  );

  return app;
}
