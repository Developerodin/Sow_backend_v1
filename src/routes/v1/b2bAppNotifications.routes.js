import express from 'express';
import {
  createAppNotification,
  deleteAppNotification,
  getAppNotificationsForUser,
  getUnreadAppNotificationsCount,
  markAllAppNotificationsAsRead,
  markAppNotificationAsRead,
} from '../../controllers/b2bAppNotification.controller.js';

const router = express.Router();

router.post('/', createAppNotification);
router.get('/count/:userId', getUnreadAppNotificationsCount);
router.patch('/read', markAppNotificationAsRead);
router.patch('/mark-all-read/:userId', markAllAppNotificationsAsRead);
router.get('/:userId', getAppNotificationsForUser);
router.delete('/:notificationId', deleteAppNotification);

export default router;
