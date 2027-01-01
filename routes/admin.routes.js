// routes/admin.routes.js
// مسارات لوحة قيادة مدير النظام والرقابة على شركات الطيران وتذاكر المسافرين

const express = require('express');
const router = express.Router();
const AdminController = require('../controllers/admin.controller');
const { requireRole } = require('../middlewares/auth.middleware');

// حماية كافة مسارات الإدارة لمدير النظام فقط
router.use(requireRole('admin'));

// لوحة القيادة والمؤشرات العامة
router.get('/', AdminController.showDashboard);

// سجل ومراقبة كافة الرحلات الجوية
router.get('/flights', AdminController.showFlights);
router.post('/flights/toggle-status/:id', AdminController.toggleFlightStatus);

// سجل تذاكر الطيران وإدارة النزاعات وتصدير التقارير (US-06)
router.get('/bookings/export-csv', AdminController.exportBookingsCsv);
router.get('/bookings', AdminController.showBookings);
router.post('/bookings/update-status/:id', AdminController.updateBookingStatus);

// إدارة واعتماد شركات الطيران
router.get('/providers', AdminController.showProviders);
router.post('/providers/toggle-status/:id', AdminController.toggleProviderStatus);

// إدارة قواعد تأشيرات العبور والترانزيت (Visa Rules)
router.get('/visa-rules', AdminController.showVisaRules);
router.post('/visa-rules/save', AdminController.saveVisaRule);
router.post('/visa-rules/delete/:id', AdminController.deleteVisaRule);

module.exports = router;
