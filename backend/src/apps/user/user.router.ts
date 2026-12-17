import express from 'express';
import controller from './user.controller';
import { requireAuthentication, requireAdmin } from '../../middleware/Authentication';

const router = express.Router();

router.get('/me', requireAuthentication, controller.me);
router.get('/', requireAuthentication, controller.list);
router.post('/', requireAuthentication, requireAdmin, controller.create);
router.get('/admin', requireAuthentication, requireAdmin, controller.listWithPermissions);
router.put('/:id/permissions', requireAuthentication, requireAdmin, controller.updatePermissions);

export = router;
