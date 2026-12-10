import { Router } from 'express';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import {
  autoScheduleEnrollmentController,
  bankWebhookController,
  cancelPendingEnrollmentController,
  confirmPaymentController,
  createEnrollmentController,
  freezeEnrollmentController,
  listEnrollmentsController,
  listInvoicesController,
  matchTeachersController,
  reassignEnrollmentTeacherController,
  refundInvoiceController,
  previewRefundController,
  submitPaymentProofController,
  unfreezeEnrollmentController,
  vnpayIpnController,
} from './controllers/enrollment.controller.js';

export const enrollmentRoutes = Router();
enrollmentRoutes.get('/', requireAuth, listEnrollmentsController);
enrollmentRoutes.post(
  '/',
  requireAuth,
  requireRole('student', 'admin'),
  createEnrollmentController,
);
enrollmentRoutes.get(
  '/match-teachers',
  requireAuth,
  requireRole('student', 'admin'),
  matchTeachersController,
);
enrollmentRoutes.post(
  '/:id/cancel',
  requireAuth,
  requireRole('student', 'admin'),
  cancelPendingEnrollmentController,
);
enrollmentRoutes.post(
  '/:id/freeze',
  requireAuth,
  requireRole('student', 'admin'),
  freezeEnrollmentController,
);
enrollmentRoutes.post(
  '/:id/unfreeze',
  requireAuth,
  requireRole('student', 'admin'),
  unfreezeEnrollmentController,
);
enrollmentRoutes.post(
  '/:id/auto-schedule',
  requireAuth,
  requireRole('student', 'admin'),
  autoScheduleEnrollmentController,
);
enrollmentRoutes.post(
  '/:id/reassign-teacher',
  requireAuth,
  requireRole('admin'),
  reassignEnrollmentTeacherController,
);

export const invoiceRoutes = Router();
invoiceRoutes.get('/', requireAuth, requireRole('student', 'admin'), listInvoicesController);
invoiceRoutes.post(
  '/:id/proof',
  requireAuth,
  requireRole('student', 'admin'),
  submitPaymentProofController,
);
invoiceRoutes.post('/:id/refund', requireAuth, requireRole('admin'), refundInvoiceController);
invoiceRoutes.get(
  '/:id/refund-preview',
  requireAuth,
  requireRole('admin'),
  previewRefundController,
);

export const paymentRoutes = Router();
paymentRoutes.get('/vnpay/ipn', vnpayIpnController);
paymentRoutes.post('/vnpay/ipn', vnpayIpnController);
paymentRoutes.post('/bank-webhook', bankWebhookController);
paymentRoutes.post('/:id/confirm', requireAuth, requireRole('admin'), confirmPaymentController);
