// routes/provider.routes.js
// مسارات لوحة تحكم شركات الطيران وإدارة الرحلات والأسطول والركاب

const express = require('express');
const router = express.Router();
const ProviderController = require('../controllers/provider.controller');
const { requireRole } = require('../middlewares/auth.middleware');

// حماية كافة مسارات المزود للشركات فقط
router.use(requireRole('provider'));

// لوحة تحكم شركة الطيران
router.get('/', ProviderController.showDashboard);

// إدارة أسطول الطائرات
router.post('/aircraft/add', ProviderController.addAircraft);
router.post('/aircraft/delete/:id', ProviderController.deleteAircraft);

// كشف ركاب الرحلة الجوية
router.get('/flights/:id/passengers', ProviderController.showFlightPassengers);

// جدولة رحلة جوية جديدة
router.get('/add-trip', ProviderController.showAddFlightPage);
router.post('/add-trip', ProviderController.addFlight);

// تعليق / تفعيل حجز الرحلة
router.post('/toggle-flight/:id', ProviderController.toggleFlightStatus);

module.exports = router;
