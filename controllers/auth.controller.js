// controllers/auth.controller.js
// التحكم في عمليات تسجيل الدخول والتسجيل وتأكيد الهوية

const bcrypt = require('bcryptjs');
const UserModel = require('../models/user.model');
const ProviderModel = require('../models/provider.model');
const AircraftModel = require('../models/aircraft.model');

const AuthController = {
  // عرض صفحة تسجيل الدخول
  showLoginPage(req, res) {
    if (req.session.user) {
      if (req.session.user.role === 'provider') return res.redirect('/provider');
      if (req.session.user.role === 'admin') return res.redirect('/admin');
      return res.redirect('/');
    }
    res.render('auth/login', { title: 'تسجيل الدخول' });
  },

  // معالجة تسجيل الدخول
  async login(req, res) {
    const { email, password } = req.body;

    if (!email || !password) {
      req.session.errorMsg = 'يرجى ملء جميع الحقول المطلوبة.';
      return res.redirect('/login');
    }

    try {
      const user = await UserModel.findByEmail(email);

      if (!user) {
        req.session.errorMsg = 'البريد الإلكتروني أو كلمة المرور غير صحيحة.';
        return res.redirect('/login');
      }

      const isMatch = await bcrypt.compare(password, user.password);
      if (!isMatch) {
        req.session.errorMsg = 'البريد الإلكتروني أو كلمة المرور غير صحيحة.';
        return res.redirect('/login');
      }

      req.session.user = {
        id: user.id,
        provider_id: user.provider_id,
        name: user.name,
        company_name: user.company_name || null,
        iata_code: user.iata_code || null,
        email: user.email,
        phone: user.phone,
        passport_number: user.passport_number,
        role: user.role
      };

      req.session.successMsg = `أهلاً بك مجدداً، ${user.name}!`;

      if (user.role === 'provider') {
        return res.redirect('/provider');
      } else if (user.role === 'admin') {
        return res.redirect('/admin');
      } else {
        return res.redirect('/');
      }
    } catch (err) {
      console.error('Login error:', err);
      req.session.errorMsg = 'حدث خطأ أثناء معالجة تسجيل الدخول.';
      res.redirect('/login');
    }
  },

  // عرض صفحة إنشاء الحساب
  showRegisterPage(req, res) {
    if (req.session.user) return res.redirect('/');
    res.render('auth/register', { title: 'إنشاء حساب جديد' });
  },

  // معالجة إنشاء الحساب الجديد (مسافر أو شركة طيران)
  async register(req, res) {
    const {
      name,
      email,
      phone,
      role,
      password,
      confirm_password,
      passport_number,
      company_name,
      iata_code,
      license_number,
      city,
      address,
      company_phone
    } = req.body;

    if (!name || !email || !role || !password || !confirm_password) {
      req.session.errorMsg = 'يرجى ملء كافة الحقول الأساسية المطلوبة.';
      return res.redirect('/register');
    }

    if (password !== confirm_password) {
      req.session.errorMsg = 'كلمة المرور وتأكيدها غير متطابقين.';
      return res.redirect('/register');
    }

    if (!['client', 'provider'].includes(role)) {
      req.session.errorMsg = 'نوع الحساب المحدد غير صالح.';
      return res.redirect('/register');
    }

    try {
      const emailExists = await UserModel.existsByEmail(email);
      if (emailExists) {
        req.session.errorMsg = 'البريد الإلكتروني مسجل مسبقاً، يرجى تسجيل الدخول.';
        return res.redirect('/register');
      }

      const hashedPassword = await bcrypt.hash(password, 10);
      let assignedProviderId = null;

      // تسجيل شركة طيران
      if (role === 'provider') {
        if (!company_name || !license_number || !city) {
          req.session.errorMsg = 'يرجى استكمال بيانات شركة الطيران (الاسم، رخصة AOC، المطار الرئيسي).';
          return res.redirect('/register');
        }

        const newProv = await ProviderModel.create({
          company_name,
          iata_code,
          license_number,
          city,
          address,
          phone: company_phone || phone,
          email
        });

        assignedProviderId = newProv.id;

        // إضافة طائرة أولية لأسطول الشركة الجديدة
        await AircraftModel.create({
          provider_id: assignedProviderId,
          registration_code: '5A-AIR',
          model_name: 'Airbus A320-200',
          economy_seats: 120,
          business_seats: 16
        });
      }

      const newUser = await UserModel.create({
        provider_id: assignedProviderId,
        name,
        email,
        phone,
        passport_number,
        role,
        password: hashedPassword
      });

      newUser.company_name = role === 'provider' ? company_name.trim() : null;

      req.session.user = newUser;
      req.session.successMsg = 'تم إنشاء الحساب بنجاح! مرحباً بك في منصة رؤيا للطيران.';

      if (newUser.role === 'provider') {
        res.redirect('/provider');
      } else {
        res.redirect('/');
      }
    } catch (err) {
      console.error('Registration error:', err);
      req.session.errorMsg = 'فشل في إتمام عملية التسجيل. قد تكون رخصة المشغل أو البريد مسجلاً مسبقاً.';
      res.redirect('/register');
    }
  },

  // تسجيل الخروج
  logout(req, res) {
    req.session.destroy((err) => {
      if (err) console.error('Logout error:', err);
      res.redirect('/');
    });
  }
};

module.exports = AuthController;
