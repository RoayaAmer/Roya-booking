// models/booking.model.js
// استعلامات وعمليات جدول الحجوزات والتذاكر (bookings)

const db = require('../db');

const BookingModel = {
  // إنشاء حجز تذكرة جديد (ذهاب فقط أو ذهاب وعودة)
  async create({
    booking_reference,
    flight_id,
    return_flight_id,
    client_id,
    trip_type,
    ticket_class,
    seats_count,
    unit_price,
    total_price
  }) {
    const result = await db.query(
      `
      INSERT INTO bookings (
        booking_reference, flight_id, return_flight_id, client_id, trip_type,
        ticket_class, seats_count, unit_price, total_price, status
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'confirmed')
      RETURNING id
      `,
      [
        booking_reference,
        flight_id,
        return_flight_id || null,
        client_id,
        trip_type,
        ticket_class,
        seats_count,
        unit_price,
        total_price
      ]
    );
    return result.rows[0];
  },

  // جلب كافة حجوزات المسافر مع بيانات الرحلتين (الذهاب والعودة)
  async findByClient(clientId) {
    const result = await db.query(
      `
      SELECT b.*, 
             f.flight_number, f.origin_airport, f.destination_airport, f.departure_time, f.arrival_time, p.company_name,
             rf.flight_number AS return_flight_number, rf.origin_airport AS return_origin_airport, 
             rf.destination_airport AS return_destination_airport, rf.departure_time AS return_departure_time,
             rp.company_name AS return_company_name
      FROM bookings b
      JOIN flights f ON b.flight_id = f.id
      JOIN providers p ON f.provider_id = p.id
      LEFT JOIN flights rf ON b.return_flight_id = rf.id
      LEFT JOIN providers rp ON rf.provider_id = rp.id
      WHERE b.client_id = $1
      ORDER BY b.booking_date DESC
      `,
      [clientId]
    );
    return result.rows;
  },

  // جلب حجز معين لمسافر للتحقق قبل الإلغاء مع موعد إقلاع الرحلة (لفحص شرط الـ 24 ساعة)
  async findByIdAndClient(bookingId, clientId) {
    const result = await db.query(
      `
      SELECT b.*, 
             f.departure_time, f.flight_number, f.origin_airport, f.destination_airport,
             rf.departure_time AS return_departure_time
      FROM bookings b
      JOIN flights f ON b.flight_id = f.id
      LEFT JOIN flights rf ON b.return_flight_id = rf.id
      WHERE b.id = $1 AND b.client_id = $2
      `,
      [bookingId, clientId]
    );
    return result.rows[0] || null;
  },

  // إلغاء حجز تذكرة
  async cancel(bookingId) {
    const result = await db.query(
      "UPDATE bookings SET status = 'cancelled' WHERE id = $1 RETURNING *",
      [bookingId]
    );
    return result.rows[0];
  },

  // مؤشرات وإحصائيات لوحة قيادة مدير النظام
  async getAdminStats() {
    const result = await db.query(`
      SELECT 
        (SELECT COUNT(*) FROM bookings) AS total_bookings,
        (SELECT COALESCE(SUM(total_price), 0) FROM bookings WHERE status = 'confirmed') AS total_revenue,
        (SELECT COUNT(*) FROM flights) AS total_flights,
        (SELECT COUNT(*) FROM providers) AS total_providers,
        (SELECT COUNT(*) FROM users WHERE role = 'client') AS total_clients
    `);
    return result.rows[0];
  },

  // أحدث الحجوزات المعروضة في لوحة تحكم المدير
  async getRecentBookings(limit = 15) {
    const result = await db.query(
      `
      SELECT b.*, c.name AS client_name, c.email AS client_email,
             f.flight_number, f.origin_airport, f.destination_airport, p.company_name,
             rf.flight_number AS return_flight_number, rf.origin_airport AS return_origin_airport,
             rf.destination_airport AS return_destination_airport, rp.company_name AS return_company_name
      FROM bookings b
      JOIN users c ON b.client_id = c.id
      JOIN flights f ON b.flight_id = f.id
      JOIN providers p ON f.provider_id = p.id
      LEFT JOIN flights rf ON b.return_flight_id = rf.id
      LEFT JOIN providers rp ON rf.provider_id = rp.id
      ORDER BY b.booking_date DESC
      LIMIT $1
      `,
      [limit]
    );
    return result.rows;
  },

  // جلب سجل الحجوزات الشامل للمدير مع إمكانية الفلترة بالحالة والبحث المتقدم
  async getAllBookings(filters = {}) {
    let query = `
      SELECT b.*, c.name AS client_name, c.phone AS client_phone, c.email AS client_email,
             f.flight_number, f.origin_airport, f.destination_airport, p.company_name,
             rf.flight_number AS return_flight_number, rf.origin_airport AS return_origin_airport,
             rf.destination_airport AS return_destination_airport, rp.company_name AS return_company_name
      FROM bookings b
      JOIN users c ON b.client_id = c.id
      JOIN flights f ON b.flight_id = f.id
      JOIN providers p ON f.provider_id = p.id
      LEFT JOIN flights rf ON b.return_flight_id = rf.id
      LEFT JOIN providers rp ON rf.provider_id = rp.id
      WHERE 1=1
    `;
    const params = [];

    const status = typeof filters === 'string' ? filters : filters.status;
    if (status && ['confirmed', 'cancelled', 'disputed', 'resolved'].includes(status)) {
      params.push(status);
      query += ` AND b.status = $${params.length}`;
    }

    if (typeof filters === 'object') {
      if (filters.search && filters.search.trim() !== '') {
        params.push(`%${filters.search.trim()}%`);
        query += ` AND (b.booking_reference ILIKE $${params.length} OR c.name ILIKE $${params.length} OR c.phone ILIKE $${params.length} OR f.flight_number ILIKE $${params.length})`;
      }

      if (filters.provider_id && filters.provider_id !== 'all' && String(filters.provider_id).trim() !== '') {
        params.push(parseInt(filters.provider_id));
        query += ` AND (f.provider_id = $${params.length} OR rf.provider_id = $${params.length})`;
      }

      // فلترة تقارير الحجوزات بنطاق التواريخ (Date Range) لخدمة تصدير CSV (US-06)
      if (filters.start_date && filters.start_date.trim() !== '') {
        params.push(filters.start_date.trim());
        query += ` AND DATE(b.booking_date) >= $${params.length}`;
      }

      if (filters.end_date && filters.end_date.trim() !== '') {
        params.push(filters.end_date.trim());
        query += ` AND DATE(b.booking_date) <= $${params.length}`;
      }
    }

    query += ' ORDER BY b.booking_date DESC';

    const result = await db.query(query, params);
    return result.rows;
  },

  // إجمالي عدد الحجوزات
  async getTotalCount() {
    const result = await db.query('SELECT COUNT(*) FROM bookings');
    return result.rows[0].count;
  },

  // تعديل حالة الحجز (مدير النظام)
  async updateStatus(bookingId, status) {
    const result = await db.query(
      'UPDATE bookings SET status = $1 WHERE id = $2 RETURNING *',
      [status, bookingId]
    );
    return result.rows[0];
  }
};

module.exports = BookingModel;
