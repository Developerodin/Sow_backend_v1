import express from 'express';
import {
  adminGrantMembership,
  createMembershipOrder,
  getMembershipStatus,
  listMemberships,
  listMembershipPaymentEvents,
  listMembershipPaymentOrders,
  migrateExistingUsersTrial,
  razorpayWebhook,
  verifyMembershipPayment,
} from '../../controllers/membership.controller.js';
import membershipAdminAuth from '../../middlewares/membershipAdminAuth.js';

const router = express.Router();

router.get('/status/:userId', getMembershipStatus);
router.post('/create-order', createMembershipOrder);
router.post('/verify', verifyMembershipPayment);
router.post('/webhook', razorpayWebhook);

router.get('/list', membershipAdminAuth, listMemberships);
router.get('/orders', membershipAdminAuth, listMembershipPaymentOrders);
router.get('/orders/events', membershipAdminAuth, listMembershipPaymentEvents);
router.post('/admin/grant', membershipAdminAuth, adminGrantMembership);
router.post('/admin/migrate-trials', membershipAdminAuth, migrateExistingUsersTrial);

export default router;
