import express from 'express';
import controller from './recipe.controller';
import own from './own.controller';
import { requireAdmin, requirePermission } from '../../middleware/Authentication';

const router = express.Router();

// Registered account + the 'recipes' permission (admins always have it,
// guest never does). See middleware/Authentication.ts.
router.use(requirePermission('recipes'));

// Literal paths MUST stay above '/:id' (same trap as note.router.ts).
router.get('/', controller.list);
router.get('/facets', controller.facets);
router.get('/random', controller.random);
router.get('/prefs', controller.prefs);
router.put('/prefs/pins', controller.putPins);
router.post('/saved-filters', controller.saveFilter);
router.delete('/saved-filters/:id', controller.deleteFilter);
router.get('/daily', controller.daily);
router.get('/taste', controller.getTaste);
router.get('/dislikes', controller.dislikes);
router.put('/taste', controller.putTaste);
router.get('/ai/quota', controller.aiQuota);
router.get('/ai/history', controller.aiHistory);
router.get('/ai/:id', controller.aiHistory);
router.post('/ai', controller.aiSuggest);
router.post('/import', requireAdmin, controller.importUrl);
// Our own recipes + photo upload (raw image body, browser-resized).
router.post('/upload', express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '8mb' }), own.upload);
router.post('/own', own.create);
router.put('/own/:id', own.update);
router.delete('/own/:id', own.remove);
router.get('/:id', controller.read);
router.get('/:id/similar', own.similar);
router.post('/:id/favorite', controller.addFavorite);
router.delete('/:id/favorite', controller.removeFavorite);
router.post('/:id/dislike', controller.addDislike);
router.delete('/:id/dislike', controller.removeDislike);

export = router;
