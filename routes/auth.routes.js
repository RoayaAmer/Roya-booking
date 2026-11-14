// routes/auth.routes.js
// مسارات المصادقة وتسجيل الدخول والخروج وإنشاء الحسابات

const express = require('express');
const router = express.Router();
const AuthController = require('../controllers/auth.controller');

// صفحة وعملية تسجيل الدخول
router.get('/login', AuthController.showLoginPage);
router.post('/login', AuthController.login);

// صفحة وعملية إنشاء الحساب
router.get('/register', AuthController.showRegisterPage);
router.post('/register', AuthController.register);

// تسجيل الخروج
router.post('/logout', AuthController.logout);

module.exports = router;
