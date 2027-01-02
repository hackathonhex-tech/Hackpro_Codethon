import { Router } from 'express';
import { companiesController } from './companies.controller.js';
import { authMiddleware } from '../../middleware/auth.middleware.js';
import { asyncHandler } from '../../utils/asyncHandler.js';

const router = Router();

router.use(authMiddleware);

router.get('/', asyncHandler((req, res) => companiesController.getAll(req, res)));
router.get('/:id', asyncHandler((req, res) => companiesController.getById(req, res)));
router.post('/', asyncHandler((req, res) => companiesController.create(req, res)));
router.patch('/:id', asyncHandler((req, res) => companiesController.update(req, res)));
router.delete('/:id', asyncHandler((req, res) => companiesController.delete(req, res)));

export default router;
