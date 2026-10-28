import express from 'express';
import {
  adminGrantMembership,
  createMembershipOrder,
  getMembershipStatus,
  listMemberships,
  migrateExistingUsersTrial,
  razorpayWebhook,
  verifyMembershipPayment,
} from '../../controllers/membership.controller.js';

const router = express.Router();

router.get('/status/:userId', getMembershipStatus);
router.get('/list', listMemberships);
router.post('/create-order', createMembershipOrder);
router.post('/verify', verifyMembershipPayment);
router.post('/webhook', razorpayWebhook);
router.post('/admin/grant', adminGrantMembership);
router.post('/admin/migrate-trials', migrateExistingUsersTrial);

export default router;
