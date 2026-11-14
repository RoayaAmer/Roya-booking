// controllers/admin.controller.js
// التحكم في لوحة إدارة النظام العام والمؤشرات وتذاكر المسافرين وشركات الطيران

const BookingModel = require('../models/booking.model');
const ProviderModel = require('../models/provider.model');

const AdminController = {
  // لوحة القيادة والمؤشرات العامة
  async showDashboard(req, res) {
    try {
      const [stats, bookings] = await Promise.all([
        BookingModel.getAdminStats(),
        BookingModel.getRecentBookings(15)
      ]);

      res.render('admin/dashboard', {
        stats,
        bookings,
        title: 'لوحة الملاحة والإدارة'
      });
    } catch (err) {
      console.error('Admin dashboard error:', err);
      res.status(500).render('error', {
        message: 'خطأ في استخراج تقارير الملاحة الجوية.'
      });
    }
  },

  // سجل تذاكر الطيران والنزاعات الشامل
  async showBookings(req, res) {
    try {
      const { status } = req.query;

      const [bookings, allCount] = await Promise.all([
        BookingModel.getAllBookings(status),
        BookingModel.getTotalCount()
      ]);

      res.render('admin/bookings', {
        bookings,
        allCount,
        selectedStatus: status || '',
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

  // إدارة واعتماد شركات الطيران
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
