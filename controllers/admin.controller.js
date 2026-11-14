// controllers/admin.controller.js
// التحكم في لوحة إدارة النظام العام والمؤشرات وتذاكر المسافرين وشركات الطيران

const BookingModel = require('../models/booking.model');
const ProviderModel = require('../models/provider.model');
const FlightModel = require('../models/flight.model');

const AdminController = {
  // 1. لوحة القيادة المركزية والمؤشرات السريعة
  async showDashboard(req, res) {
    try {
      const [stats, latestBookings, latestFlights, providers] = await Promise.all([
        BookingModel.getAdminStats(),
        BookingModel.getRecentBookings(5), // أحدث 5 تذاكر فقط
        FlightModel.getAllForAdmin({}, 5),  // أحدث 5 رحلات فقط
        ProviderModel.getAllWithStats()
      ]);

      res.render('admin/dashboard', {
        stats,
        latestBookings,
        latestFlights,
        providersCount: providers.length,
        providers: providers.slice(0, 4), // عينة سريعة من الشركات
        title: 'لوحة القيادة والملاحة'
      });
    } catch (err) {
      console.error('Admin dashboard error:', err);
      res.status(500).render('error', {
        message: 'خطأ في استخراج تقارير الملاحة الجوية.'
      });
    }
  },

  // 2. الصفحة المستقلة لسجل كافة الرحلات الجوية مع الفلترة الشاملة
  async showFlights(req, res) {
    try {
      const { provider_id, flight_number, airport, status } = req.query;

      const filters = {
        provider_id: provider_id || 'all',
        flight_number: flight_number || '',
        airport: airport || '',
        status: status || 'all'
      };

      const [flights, providers] = await Promise.all([
        FlightModel.getAllForAdmin(filters),
        ProviderModel.getActiveProviders()
      ]);

      res.render('admin/flights', {
        flights,
        providers,
        filters,
        title: 'سجل الرحلات الجوية والملاحة'
      });
    } catch (err) {
      console.error('Admin flights fetch error:', err);
      res.status(500).render('error', {
        message: 'تعذر جلب سجل الرحلات الجوية.'
      });
    }
  },

  // تعليق أو تفعيل رحلة جوية من قبل مدير النظام
  async toggleFlightStatus(req, res) {
    try {
      await FlightModel.toggleStatusByAdmin(req.params.id);
      req.session.successMsg = 'تم تحديث حالة الرحلة الجوية بنجاح.';
      const redirectUrl = req.headers.referer || '/admin/flights';
      res.redirect(redirectUrl);
    } catch (err) {
      console.error('Admin toggle flight error:', err);
      req.session.errorMsg = 'تعذر تحديث حالة الرحلة.';
      res.redirect('/admin/flights');
    }
  },

  // 3. سجل تذاكر الطيران والنزاعات الشامل مع الفلترة والبحث المتقدم
  async showBookings(req, res) {
    try {
      const { status, search, provider_id } = req.query;

      const filters = {
        status: status || '',
        search: search || '',
        provider_id: provider_id || 'all'
      };

      const [bookings, allCount, providers] = await Promise.all([
        BookingModel.getAllBookings(filters),
        BookingModel.getTotalCount(),
        ProviderModel.getActiveProviders()
      ]);

      res.render('admin/bookings', {
        bookings,
        allCount,
        selectedStatus: status || '',
        search: search || '',
        selectedProviderId: provider_id || '',
        providers,
        title: 'سجل تذاكر الطيران وإدارة النزاعات'
      });
    } catch (err) {
      console.error('Admin bookings fetch error:', err);
      res.status(500).render('error', {
        message: 'خطأ في جلب سجل تذاكر الطيران.'
      });
    }
  },

  // تعديل حالة التذكرة أو تسوية النزاع
  async updateBookingStatus(req, res) {
    const { status } = req.body;
    if (!['confirmed', 'cancelled', 'disputed', 'resolved'].includes(status)) {
      req.session.errorMsg = 'الحالة المحددة غير صالحة.';
      return res.redirect('back');
    }

    try {
      await BookingModel.updateStatus(req.params.id, status);
      req.session.successMsg = `تم تحديث حالة التذكرة إلى (${status}) بنجاح.`;
      res.redirect('/admin/bookings');
    } catch (err) {
      console.error('Update status error:', err);
      req.session.errorMsg = 'تعذر تحديث حالة التذكرة.';
      res.redirect('/admin/bookings');
    }
  },

  // 4. إدارة واعتماد شركات الطيران
  async showProviders(req, res) {
    try {
      const providers = await ProviderModel.getAllWithStats();
      res.render('admin/providers', {
        providers,
        title: 'إدارة شركات الطيران'
      });
    } catch (err) {
      console.error('Admin providers fetch error:', err);
      res.status(500).render('error', {
        message: 'تعذر جلب بيانات شركات الطيران المسجلة.'
      });
    }
  },

  // تغيير حالة اعتماد وترخيص شركة الطيران (تفعيل / تعليق)
  async toggleProviderStatus(req, res) {
    try {
      await ProviderModel.toggleStatus(req.params.id);
      req.session.successMsg = 'تم تحديث حالة اعتماد وترخيص شركة الطيران بنجاح.';
      res.redirect('/admin/providers');
    } catch (err) {
      console.error('Toggle provider status error:', err);
      req.session.errorMsg = 'تعذر تعديل حالة شركة الطيران.';
      res.redirect('/admin/providers');
    }
  }
};

module.exports = AdminController;
