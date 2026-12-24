// routes/client.routes.js
// مسارات تصفح رحلات الطيران والبحث والحجز وعرض التذاكر للمسافر

const express = require('express');
const router = express.Router();
const ClientController = require('../controllers/client.controller');
const { requireRole } = require('../middlewares/auth.middleware');

// الصفحة الرئيسية: تصفح وبحث الرحلات (متاحة للضيوف والمسافرين)
router.get('/', ClientController.showHomePage);

// واجهة برمجية لاستكشاف رحلات ومسارات خريطة العالم التفاعلية (Honest Budget Discovery API)
router.get('/api/map/explore', ClientController.getExploreMapApi);

// حجز تذكرة طيران (ذهاب فقط أو ذهاب وعودة) - يتطلب تسجيل الدخول كمسافر
router.get('/book/:id', requireRole('client'), ClientController.showBookingPage);
router.post('/book/:id', requireRole('client'), ClientController.processBooking);

// تذاكر وحجوزات المسافر
router.get('/my-bookings', requireRole('client'), ClientController.showMyBookings);

// إلغاء تذكرة الطيران
router.post('/bookings/cancel/:id', requireRole('client'), ClientController.cancelBooking);

module.exports = router;
