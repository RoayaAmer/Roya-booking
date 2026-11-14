// app.js
// نقطة الانطلاق الرئيسية لتطبيق رؤيا لحجوزات الطيران (Roya Flights)

const express = require('express');
const path = require('path');
const session = require('express-session');
const db = require('./db');
require('dotenv').config();

// استيراد المسارات المنفصلة
const authRoutes = require('./routes/auth.routes');
const clientRoutes = require('./routes/client.routes');
const providerRoutes = require('./routes/provider.routes');
const adminRoutes = require('./routes/admin.routes');

const app = express();

// إعداد محرك القوالب EJS
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// الملفات الثابتة ومعالجة بيانات النماذج
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// إعداد الجلسات المشفرة
app.use(session({
  secret: process.env.SESSION_SECRET || 'roya_booking_secret_session_2026',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 1000 * 60 * 60 * 24 } // 24 ساعة
}));

// الوسيط العام لنقل بيانات المستخدم والرسائل التنبيهية للقوالب
app.use((req, res, next) => {
  res.locals.currentUser = req.session.user || null;
  res.locals.errorMsg = req.session.errorMsg || null;
  res.locals.successMsg = req.session.successMsg || null;
  delete req.session.errorMsg;
  delete req.session.successMsg;
  next();
});

// ==========================================
// ربط المسارات المنظمة بحسب الصلاحيات والمهام
// ==========================================
app.use('/', authRoutes);
app.use('/', clientRoutes);
app.use('/provider', providerRoutes);
app.use('/admin', adminRoutes);

// معالجة الروابط غير الموجودة (404 Not Found)
app.use((req, res) => {
  res.status(404).render('error', {
    message: 'عذراً، الصفحة التي تحاول الوصول إليها غير موجودة في منصة الطيران.'
  });
});

// بدء تشغيل الخادم والاتصال بقاعدة البيانات
const PORT = process.env.PORT || 3000;
app.listen(PORT, async () => {
  console.log('====================================================');
  console.log('Roya Flights Server running smoothly');
  console.log(`Server URL: http://localhost:${PORT}`);
  console.log('====================================================');
  await db.initDb();
});
