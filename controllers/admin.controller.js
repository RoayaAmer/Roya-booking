// controllers/admin.controller.js
// التحكم في لوحة إدارة النظام العام والمؤشرات وتذاكر المسافرين وشركات الطيران

const BookingModel = require('../models/booking.model');
const ProviderModel = require('../models/provider.model');
const FlightModel = require('../models/flight.model');
const VisaRuleModel = require('../models/visaRule.model');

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
      const { status, search, provider_id, start_date, end_date } = req.query;

      const filters = {
        status: status || '',
        search: search || '',
        provider_id: provider_id || 'all',
        start_date: start_date || '',
        end_date: end_date || ''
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
        startDate: start_date || '',
        endDate: end_date || '',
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

  // تصدير كشف الحجوزات كتقرير بصيغة CSV لمدير النظام (US-06)
  async exportBookingsCsv(req, res) {
    try {
      const { status, search, provider_id, start_date, end_date } = req.query;

      const filters = {
        status: status || '',
        search: search || '',
        provider_id: provider_id || 'all',
        start_date: start_date || '',
        end_date: end_date || ''
      };

      const bookings = await BookingModel.getAllBookings(filters);

      // أعمدة التقرير باللغة العربية
      const headers = [
        'رقم الحجز (PNR)',
        'اسم المسافر',
        'البريد الإلكتروني',
        'الهاتف',
        'شركة الطيران',
        'رقم الرحلة',
        'مطار الإقلاع',
        'مطار الوصول',
        'نوع الرحلة',
        'الدرجة',
        'عدد المقاعد',
        'السعر الإجمالي (د.ل)',
        'حالة الحجز',
        'تاريخ وتوقيت الحجز'
      ];

      const escapeCsv = (str) => {
        if (str === null || str === undefined) return '""';
        const stringified = String(str).replace(/"/g, '""');
        return `"${stringified}"`;
      };

      const rows = bookings.map(b => [
        escapeCsv(b.booking_reference),
        escapeCsv(b.client_name),
        escapeCsv(b.client_email),
        escapeCsv(b.client_phone || '-'),
        escapeCsv(b.company_name),
        escapeCsv(b.flight_number),
        escapeCsv(b.origin_airport),
        escapeCsv(b.destination_airport),
        escapeCsv(b.trip_type === 'round_trip' ? 'ذهاب وعودة' : 'ذهاب فقط'),
        escapeCsv(b.ticket_class === 'business' ? 'رجال أعمال' : 'سياحية'),
        escapeCsv(b.seats_count),
        escapeCsv(b.total_price),
        escapeCsv(
          b.status === 'confirmed' ? 'مؤكد' :
          b.status === 'cancelled' ? 'ملغي' :
          b.status === 'disputed' ? 'قيد النزاع' :
          b.status === 'resolved' ? 'تم الحل' : b.status
        ),
        escapeCsv(new Date(b.booking_date).toISOString().replace('T', ' ').slice(0, 19))
      ].join(','));

      // إضافة علامة \uFEFF (UTF-8 BOM) لضمان قراءة اللغة العربية بشكل سليم في Microsoft Excel
      const csvContent = '\uFEFF' + [headers.map(h => `"${h}"`).join(','), ...rows].join('\r\n');
      const filename = `roya_bookings_report_${new Date().toISOString().slice(0, 10)}.csv`;

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      return res.status(200).send(csvContent);
    } catch (err) {
      console.error('Export CSV error:', err);
      req.session.errorMsg = 'تعذر تصدير تقرير الحجوزات كملف CSV.';
      res.redirect('/admin/bookings');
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
  },

  // 5. إدارة قواعد تأشيرات العبور وجوازات السفر (Visa Rules)
  async showVisaRules(req, res) {
    try {
      const rules = await VisaRuleModel.getAll();
      res.render('admin/visa-rules', {
        rules,
        title: 'إدارة قواعد تأشيرات العبور'
      });
    } catch (err) {
      console.error('Admin visa rules error:', err);
      res.status(500).render('error', {
        message: 'تعذر جلب قواعد التأشيرات حالياً.'
      });
    }
  },

  // إضافة أو تحديث قاعدة تأشيرة
  async saveVisaRule(req, res) {
    const {
      passport_country,
      transit_country,
      requires_airside_visa,
      requires_landside_visa,
      max_visa_free_hours,
      exemption_visas,
      min_passport_validity_months,
      advisory_note
    } = req.body;

    if (!passport_country || !transit_country || !advisory_note) {
      req.session.errorMsg = 'يرجى إدخال دولة الجواز، دولة العبور/الوجهة، والملاحظة الإرشادية.';
      return res.redirect('/admin/visa-rules');
    }

    try {
      const exemptionsList = exemption_visas
        ? (Array.isArray(exemption_visas) ? exemption_visas : [exemption_visas])
        : [];

      await VisaRuleModel.upsert({
        passport_country,
        transit_country,
        requires_airside_visa: requires_airside_visa === 'on' || requires_airside_visa === 'true',
        requires_landside_visa: requires_landside_visa === 'on' || requires_landside_visa === 'true',
        max_visa_free_hours,
        exemption_visas: exemptionsList,
        min_passport_validity_months,
        advisory_note
      });

      req.session.successMsg = `تم حفظ قاعدة التأشيرة (${passport_country.toUpperCase()} -> ${transit_country.toUpperCase()}) بنجاح.`;
      res.redirect('/admin/visa-rules');
    } catch (err) {
      console.error('Save visa rule error:', err);
      req.session.errorMsg = 'تعذر حفظ قاعدة التأشيرة.';
      res.redirect('/admin/visa-rules');
    }
  },

  // حذف قاعدة تأشيرة
  async deleteVisaRule(req, res) {
    try {
      await VisaRuleModel.delete(req.params.id);
      req.session.successMsg = 'تم حذف قاعدة التأشيرة بنجاح.';
      res.redirect('/admin/visa-rules');
    } catch (err) {
      console.error('Delete visa rule error:', err);
      req.session.errorMsg = 'تعذر حذف قاعدة التأشيرة.';
      res.redirect('/admin/visa-rules');
    }
  }
};

module.exports = AdminController;
