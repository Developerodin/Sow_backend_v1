import express from 'express';
import { getAppConfig, patchAppConfig } from '../../controllers/appConfig.controller.js';

const router = express.Router();

router.get('/', getAppConfig);
router.patch('/', patchAppConfig);

export default router;
