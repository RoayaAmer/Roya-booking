// models/flight.model.js
// استعلامات وعمليات جدول الرحلات الجوية (flights) مع دعم المقارنة المرنة والشفافية السعرية
// وفحص مخاطر تأشيرات العبور (Passport-Aware Visa Risk Guard) وحساب المسافات الجوية

const db = require('../db');
const { enrichFlightWithVisaAndDistance } = require('../services/visaGuard');

const FlightModel = {
  // البحث في الرحلات الجوية وفق معايير متعددة مع ربط المطارات وقواعد التأشيرات
  async searchFlights({
    origin,
    destination,
    date,
    provider_id,
    passport_country = 'LY',
    passport_expiry = null,
    held_exemptions = []
  }) {
    const passport = (passport_country || 'LY').trim().toUpperCase();

    let query = `
      SELECT f.*, 
             ROUND(COALESCE(f.base_fare, f.economy_price * 0.70), 2) AS base_fare,
             ROUND(COALESCE(f.taxes, f.economy_price * 0.15), 2) AS taxes,
             ROUND(COALESCE(f.baggage_fee, f.economy_price * 0.10), 2) AS baggage_fee,
             ROUND(COALESCE(f.service_fee, f.economy_price * 0.05), 2) AS service_fee,
             ROUND(COALESCE(f.base_fare, f.economy_price * 0.70) + 
                   COALESCE(f.taxes, f.economy_price * 0.15) + 
                   COALESCE(f.baggage_fee, f.economy_price * 0.10) + 
                   COALESCE(f.service_fee, f.economy_price * 0.05), 2) AS total_final_price,
             p.company_name, p.iata_code, a.model_name, a.registration_code,
             -- مطار الإقلاع
             COALESCE(f.origin_iata, orig.iata_code) AS origin_iata,
             orig.airport_name AS orig_airport_name, orig.city_name AS orig_city, orig.country_code AS orig_country,
             orig.latitude AS orig_lat, orig.longitude AS orig_lon,
             -- مطار الوصول
             COALESCE(f.destination_iata, dest.iata_code) AS destination_iata,
             dest.airport_name AS dest_airport_name, dest.city_name AS dest_city, dest.country_code AS dest_country,
             dest.latitude AS dest_lat, dest.longitude AS dest_lon,
             -- مطار الترانزيت
             f.transit_iata,
             trans.airport_name AS trans_airport_name, trans.city_name AS trans_city, trans.country_code AS trans_country,
             trans.latitude AS trans_lat, trans.longitude AS trans_lon,
             -- قواعد التأشيرة للترانزيت والوجهة
             vr_trans.requires_airside_visa,
             vr_trans.requires_landside_visa,
             vr_trans.max_visa_free_hours,
             vr_trans.exemption_visas,
             COALESCE(vr_dest.min_passport_validity_months, vr_trans.min_passport_validity_months, 6) AS min_passport_validity_months,
             COALESCE(vr_trans.advisory_note, vr_dest.advisory_note, '') AS advisory_note
      FROM flights f 
      JOIN providers p ON f.provider_id = p.id 
      LEFT JOIN aircrafts a ON f.aircraft_id = a.id
      LEFT JOIN airports orig ON orig.iata_code = COALESCE(f.origin_iata, substring(f.origin_airport FROM '\\(([A-Z]{3})\\)'))
      LEFT JOIN airports dest ON dest.iata_code = COALESCE(f.destination_iata, substring(f.destination_airport FROM '\\(([A-Z]{3})\\)'))
      LEFT JOIN airports trans ON f.transit_iata = trans.iata_code
      LEFT JOIN visa_rules vr_trans ON vr_trans.passport_country = $1 AND vr_trans.transit_country = trans.country_code
      LEFT JOIN visa_rules vr_dest ON vr_dest.passport_country = $1 AND vr_dest.transit_country = dest.country_code
      WHERE f.status = 'active' AND f.departure_time >= NOW()
    `;
    const params = [passport];
    const hasOrigin = Boolean(origin && origin.trim() !== '');
    const hasDest = Boolean(destination && destination.trim() !== '');
    const hasDate = Boolean(date && date.trim() !== '');
    const hasProv = Boolean(provider_id && String(provider_id).trim() !== '');

    if (hasOrigin) {
      params.push(`%${origin.trim()}%`);
      const pIdx = params.length;
      query += ` AND (f.origin_airport ILIKE $${pIdx} OR orig.iata_code ILIKE $${pIdx} OR orig.city_name ILIKE $${pIdx})`;
    }
    if (hasDest) {
      params.push(`%${destination.trim()}%`);
      const pIdx = params.length;
      query += ` AND (f.destination_airport ILIKE $${pIdx} OR dest.iata_code ILIKE $${pIdx} OR dest.city_name ILIKE $${pIdx})`;
    }

    // شرط نافذة الـ 7 أيام (+/- 3 أيام) باستخدام BETWEEN
    if (hasDate) {
      const target = new Date(date.trim());
      if (!isNaN(target.getTime())) {
        const start = new Date(target);
        start.setDate(start.getDate() - 3);
        const end = new Date(target);
        end.setDate(end.getDate() + 3);

        const startStr = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`;
        const endStr = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(2, '0')}`;

        params.push(startStr);
        const pStart = params.length;
        params.push(endStr);
        const pEnd = params.length;

        query += ` AND DATE(f.departure_time) BETWEEN $${pStart} AND $${pEnd}`;
      }
    } else if (hasOrigin || hasDest || hasProv) {
      // عند البحث دون تحديد تاريخ، نعرض الأيام الـ 7 القادمة بما يطابق مصفوفة الأسعار
      query += ` AND DATE(f.departure_time) <= CURRENT_DATE + INTERVAL '6 days'`;
    } else {
      // العرض الافتراضي للصفحة الرئيسية بدون فلاتر: أقرب يومين مع حد 40 رحلة للسرعة القصوى
      query += ` AND DATE(f.departure_time) <= CURRENT_DATE + INTERVAL '2 days'`;
    }

    if (hasProv) {
      params.push(parseInt(provider_id));
      query += ` AND f.provider_id = $${params.length}`;
    }

    query += ' ORDER BY f.departure_time ASC';

    if (!hasOrigin && !hasDest && !hasDate && !hasProv) {
      query += ' LIMIT 40';
    }

    const result = await db.query(query, params);

    // تزويد كل رحلة بتقييم الامتثال للتأشيرات وحساب المسافات الجوية
    return result.rows.map(flight =>
      enrichFlightWithVisaAndDistance(flight, passport, passport_expiry, held_exemptions)
    );
  },

  // جلب أرخص رحلة لكل وجهة لاكتشاف الميزانية الصادقة على الخريطة التفاعلية (Honest Budget Discovery)
  async getExploreDestinations({
    origin = 'MJI',
    passport_country = 'LY',
    passport_expiry = null,
    held_exemptions = []
  }) {
    const passport = (passport_country || 'LY').trim().toUpperCase();
    const origCode = (origin || 'MJI').trim().toUpperCase();

    const query = `
      SELECT DISTINCT ON (COALESCE(f.destination_iata, dest.iata_code))
             f.*,
             ROUND(COALESCE(f.base_fare, f.economy_price * 0.70), 2) AS base_fare,
             ROUND(COALESCE(f.taxes, f.economy_price * 0.15), 2) AS taxes,
             ROUND(COALESCE(f.baggage_fee, f.economy_price * 0.10), 2) AS baggage_fee,
             ROUND(COALESCE(f.service_fee, f.economy_price * 0.05), 2) AS service_fee,
             ROUND(COALESCE(f.base_fare, f.economy_price * 0.70) + 
                   COALESCE(f.taxes, f.economy_price * 0.15) + 
                   COALESCE(f.baggage_fee, f.economy_price * 0.10) + 
                   COALESCE(f.service_fee, f.economy_price * 0.05), 2) AS total_final_price,
             p.company_name, p.iata_code,
             COALESCE(f.origin_iata, orig.iata_code) AS origin_iata,
             orig.city_name AS orig_city, orig.country_code AS orig_country,
             orig.latitude AS orig_lat, orig.longitude AS orig_lon,
             COALESCE(f.destination_iata, dest.iata_code) AS destination_iata,
             dest.airport_name AS dest_airport_name, dest.city_name AS dest_city,
             dest.country_code AS dest_country, dest.country_name AS dest_country_name,
             dest.latitude AS dest_lat, dest.longitude AS dest_lon,
             f.transit_iata,
             trans.airport_name AS trans_airport_name, trans.city_name AS trans_city, trans.country_code AS trans_country,
             trans.latitude AS trans_lat, trans.longitude AS trans_lon,
             vr_trans.requires_airside_visa, vr_trans.requires_landside_visa, vr_trans.max_visa_free_hours, vr_trans.exemption_visas,
             COALESCE(vr_dest.min_passport_validity_months, vr_trans.min_passport_validity_months, 6) AS min_passport_validity_months,
             COALESCE(vr_trans.advisory_note, vr_dest.advisory_note, '') AS advisory_note
      FROM flights f
      JOIN providers p ON f.provider_id = p.id
      LEFT JOIN airports orig ON (f.origin_iata = orig.iata_code OR f.origin_airport ILIKE '%' || orig.iata_code || '%')
      LEFT JOIN airports dest ON (f.destination_iata = dest.iata_code OR f.destination_airport ILIKE '%' || dest.iata_code || '%')
      LEFT JOIN airports trans ON f.transit_iata = trans.iata_code
      LEFT JOIN visa_rules vr_trans ON vr_trans.passport_country = $1 AND vr_trans.transit_country = trans.country_code
      LEFT JOIN visa_rules vr_dest ON vr_dest.passport_country = $1 AND vr_dest.transit_country = dest.country_code
      WHERE f.status = 'active' AND f.departure_time >= NOW()
        AND (f.origin_iata = $2 OR f.origin_airport ILIKE '%' || $2 || '%')
      ORDER BY COALESCE(f.destination_iata, dest.iata_code),
               ROUND(COALESCE(f.base_fare, f.economy_price * 0.70) + 
                     COALESCE(f.taxes, f.economy_price * 0.15) + 
                     COALESCE(f.baggage_fee, f.economy_price * 0.10) + 
                     COALESCE(f.service_fee, f.economy_price * 0.05), 2) ASC
    `;

    const result = await db.query(query, [passport, origCode]);

    return result.rows.map(flight =>
      enrichFlightWithVisaAndDistance(flight, passport, passport_expiry, held_exemptions)
    );
  },

  // جلب تفاصيل رحلة جوية معينة بواسطة المعرف
  async findById(id, passport_country = 'LY', passport_expiry = null, held_exemptions = []) {
    const passport = (passport_country || 'LY').trim().toUpperCase();

    const result = await db.query(
      `
      SELECT f.*, 
             ROUND(COALESCE(f.base_fare, f.economy_price * 0.70), 2) AS base_fare,
             ROUND(COALESCE(f.taxes, f.economy_price * 0.15), 2) AS taxes,
             ROUND(COALESCE(f.baggage_fee, f.economy_price * 0.10), 2) AS baggage_fee,
             ROUND(COALESCE(f.service_fee, f.economy_price * 0.05), 2) AS service_fee,
             ROUND(COALESCE(f.base_fare, f.economy_price * 0.70) + 
                   COALESCE(f.taxes, f.economy_price * 0.15) + 
                   COALESCE(f.baggage_fee, f.economy_price * 0.10) + 
                   COALESCE(f.service_fee, f.economy_price * 0.05), 2) AS total_final_price,
             p.company_name, p.iata_code, a.model_name, a.registration_code,
             COALESCE(f.origin_iata, orig.iata_code) AS origin_iata,
             orig.airport_name AS orig_airport_name, orig.city_name AS orig_city, orig.country_code AS orig_country,
             orig.latitude AS orig_lat, orig.longitude AS orig_lon,
             COALESCE(f.destination_iata, dest.iata_code) AS destination_iata,
             dest.airport_name AS dest_airport_name, dest.city_name AS dest_city, dest.country_code AS dest_country,
             dest.latitude AS dest_lat, dest.longitude AS dest_lon,
             f.transit_iata,
             trans.airport_name AS trans_airport_name, trans.city_name AS trans_city, trans.country_code AS trans_country,
             trans.latitude AS trans_lat, trans.longitude AS trans_lon,
             vr_trans.requires_airside_visa, vr_trans.requires_landside_visa, vr_trans.max_visa_free_hours, vr_trans.exemption_visas,
             COALESCE(vr_dest.min_passport_validity_months, vr_trans.min_passport_validity_months, 6) AS min_passport_validity_months,
             COALESCE(vr_trans.advisory_note, vr_dest.advisory_note, '') AS advisory_note
      FROM flights f 
      JOIN providers p ON f.provider_id = p.id 
      LEFT JOIN aircrafts a ON f.aircraft_id = a.id
      LEFT JOIN airports orig ON (f.origin_iata = orig.iata_code OR f.origin_airport ILIKE '%' || orig.iata_code || '%')
      LEFT JOIN airports dest ON (f.destination_iata = dest.iata_code OR f.destination_airport ILIKE '%' || dest.iata_code || '%')
      LEFT JOIN airports trans ON f.transit_iata = trans.iata_code
      LEFT JOIN visa_rules vr_trans ON vr_trans.passport_country = $2 AND vr_trans.transit_country = trans.country_code
      LEFT JOIN visa_rules vr_dest ON vr_dest.passport_country = $2 AND vr_dest.transit_country = dest.country_code
      WHERE f.id = $1 AND f.status = 'active'
      `,
      [id, passport]
    );

    if (!result.rows[0]) return null;
    return enrichFlightWithVisaAndDistance(result.rows[0], passport, passport_expiry, held_exemptions);
  },

  // جلب تفاصيل رحلة مع التحقق للمزود
  async findByProviderAndId(flightId, providerId) {
    const result = await db.query(
      `
      SELECT f.*, 
             ROUND(COALESCE(f.base_fare, f.economy_price * 0.70), 2) AS base_fare,
             ROUND(COALESCE(f.taxes, f.economy_price * 0.15), 2) AS taxes,
             ROUND(COALESCE(f.baggage_fee, f.economy_price * 0.10), 2) AS baggage_fee,
             ROUND(COALESCE(f.service_fee, f.economy_price * 0.05), 2) AS service_fee,
             ROUND(COALESCE(f.base_fare, f.economy_price * 0.70) + 
                   COALESCE(f.taxes, f.economy_price * 0.15) + 
                   COALESCE(f.baggage_fee, f.economy_price * 0.10) + 
                   COALESCE(f.service_fee, f.economy_price * 0.05), 2) AS total_final_price,
             a.model_name, a.registration_code, p.company_name
      FROM flights f
      JOIN providers p ON f.provider_id = p.id
      LEFT JOIN aircrafts a ON f.aircraft_id = a.id
      WHERE f.id = $1 AND f.provider_id = $2
      `,
      [flightId, providerId]
    );
    return result.rows[0] || null;
  },

  // جلب رحلات شركة الطيران مع إحصائيات المقاعد والمبيعات والفلترة
  async getByProviderWithStats(providerId, filters = {}, limit = null) {
    let query = `
      SELECT f.*, a.model_name, a.registration_code,
             ROUND(COALESCE(f.base_fare, f.economy_price * 0.70), 2) AS base_fare,
             ROUND(COALESCE(f.taxes, f.economy_price * 0.15), 2) AS taxes,
             ROUND(COALESCE(f.baggage_fee, f.economy_price * 0.10), 2) AS baggage_fee,
             ROUND(COALESCE(f.service_fee, f.economy_price * 0.05), 2) AS service_fee,
             ROUND(COALESCE(f.base_fare, f.economy_price * 0.70) + 
                   COALESCE(f.taxes, f.economy_price * 0.15) + 
                   COALESCE(f.baggage_fee, f.economy_price * 0.10) + 
                   COALESCE(f.service_fee, f.economy_price * 0.05), 2) AS total_final_price,
             COALESCE(SUM(CASE WHEN b.status = 'confirmed' THEN b.seats_count ELSE 0 END), 0) AS total_booked,
             COALESCE(SUM(CASE WHEN b.status = 'confirmed' AND b.ticket_class = 'economy' THEN b.seats_count ELSE 0 END), 0) AS economy_booked,
             COALESCE(SUM(CASE WHEN b.status = 'confirmed' AND b.ticket_class = 'business' THEN b.seats_count ELSE 0 END), 0) AS business_booked,
             COALESCE(SUM(CASE WHEN b.status = 'confirmed' THEN b.total_price ELSE 0 END), 0) AS total_sales
      FROM flights f
      LEFT JOIN aircrafts a ON f.aircraft_id = a.id
      LEFT JOIN bookings b ON f.id = b.flight_id
      WHERE f.provider_id = $1
    `;
    const params = [providerId];

    if (filters.flight_number && filters.flight_number.trim() !== '') {
      params.push(`%${filters.flight_number.trim()}%`);
      query += ` AND f.flight_number ILIKE $${params.length}`;
    }

    if (filters.airport && filters.airport.trim() !== '') {
      params.push(`%${filters.airport.trim()}%`);
      query += ` AND (f.origin_airport ILIKE $${params.length} OR f.destination_airport ILIKE $${params.length})`;
    }

    if (filters.status && filters.status !== 'all' && filters.status.trim() !== '') {
      params.push(filters.status.trim());
      query += ` AND f.status = $${params.length}`;
    }

    if (filters.trip_type && filters.trip_type !== 'all' && filters.trip_type.trim() !== '') {
      params.push(filters.trip_type.trim());
      query += ` AND f.trip_type = $${params.length}`;
    }

    if (filters.aircraft_id && filters.aircraft_id !== 'all' && String(filters.aircraft_id).trim() !== '') {
      params.push(parseInt(filters.aircraft_id));
      query += ` AND f.aircraft_id = $${params.length}`;
    }

    query += `
      GROUP BY f.id, a.model_name, a.registration_code
      ORDER BY f.departure_time DESC
    `;

    if (limit && parseInt(limit) > 0) {
      params.push(parseInt(limit));
      query += ` LIMIT $${params.length}`;
    }

    const result = await db.query(query, params);
    return result.rows;
  },

  // جلب كافة الرحلات لمدير النظام مع الفلترة الشاملة
  async getAllForAdmin(filters = {}, limit = null) {
    let query = `
      SELECT f.*, p.company_name, p.iata_code, a.model_name, a.registration_code,
             ROUND(COALESCE(f.base_fare, f.economy_price * 0.70), 2) AS base_fare,
             ROUND(COALESCE(f.taxes, f.economy_price * 0.15), 2) AS taxes,
             ROUND(COALESCE(f.baggage_fee, f.economy_price * 0.10), 2) AS baggage_fee,
             ROUND(COALESCE(f.service_fee, f.economy_price * 0.05), 2) AS service_fee,
             ROUND(COALESCE(f.base_fare, f.economy_price * 0.70) + 
                   COALESCE(f.taxes, f.economy_price * 0.15) + 
                   COALESCE(f.baggage_fee, f.economy_price * 0.10) + 
                   COALESCE(f.service_fee, f.economy_price * 0.05), 2) AS total_final_price,
             COALESCE(SUM(CASE WHEN b.status = 'confirmed' THEN b.seats_count ELSE 0 END), 0) AS total_booked,
             COALESCE(SUM(CASE WHEN b.status = 'confirmed' THEN b.total_price ELSE 0 END), 0) AS total_sales
      FROM flights f
      JOIN providers p ON f.provider_id = p.id
      LEFT JOIN aircrafts a ON f.aircraft_id = a.id
      LEFT JOIN bookings b ON f.id = b.flight_id
      WHERE 1=1
    `;
    const params = [];

    if (filters.provider_id && filters.provider_id !== 'all' && String(filters.provider_id).trim() !== '') {
      params.push(parseInt(filters.provider_id));
      query += ` AND f.provider_id = $${params.length}`;
    }

    if (filters.flight_number && filters.flight_number.trim() !== '') {
      params.push(`%${filters.flight_number.trim()}%`);
      query += ` AND f.flight_number ILIKE $${params.length}`;
    }

    if (filters.airport && filters.airport.trim() !== '') {
      params.push(`%${filters.airport.trim()}%`);
      query += ` AND (f.origin_airport ILIKE $${params.length} OR f.destination_airport ILIKE $${params.length})`;
    }

    if (filters.status && filters.status !== 'all' && filters.status.trim() !== '') {
      params.push(filters.status.trim());
      query += ` AND f.status = $${params.length}`;
    }

    query += `
      GROUP BY f.id, p.company_name, p.iata_code, a.model_name, a.registration_code
      ORDER BY f.departure_time DESC
    `;

    if (limit && parseInt(limit) > 0) {
      params.push(parseInt(limit));
      query += ` LIMIT $${params.length}`;
    }

    const result = await db.query(query, params);
    return result.rows;
  },

  // إضافة رحلة جوية جديدة مع حفظ تفاصيل التسعير الشفاف
  async create({
    provider_id, aircraft_id, flight_number, origin_airport, destination_airport,
    departure_time, arrival_time, economy_price, business_price,
    base_fare, taxes, baggage_fee, service_fee,
    economy_seats, business_seats, baggage_allowance,
    origin_iata, destination_iata, transit_iata, layover_hours, is_self_transfer
  }) {
    const ecoPrice = parseFloat(economy_price);
    const base = base_fare ? parseFloat(base_fare) : parseFloat((ecoPrice * 0.70).toFixed(2));
    const tax = taxes ? parseFloat(taxes) : parseFloat((ecoPrice * 0.15).toFixed(2));
    const baggage = baggage_fee ? parseFloat(baggage_fee) : parseFloat((ecoPrice * 0.10).toFixed(2));
    const service = service_fee ? parseFloat(service_fee) : parseFloat((ecoPrice * 0.05).toFixed(2));

    const result = await db.query(
      `
      INSERT INTO flights (
        provider_id, aircraft_id, flight_number, trip_type,
        origin_airport, destination_airport, origin_iata, destination_iata, transit_iata,
        layover_hours, is_self_transfer,
        departure_time, arrival_time,
        economy_price, business_price, base_fare, taxes, baggage_fee, service_fee,
        economy_available_seats, business_available_seats,
        baggage_allowance, status
      ) VALUES ($1, $2, $3, 'one_way', $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, 'active')
      RETURNING *
      `,
      [
        provider_id,
        aircraft_id ? parseInt(aircraft_id) : null,
        flight_number.trim().toUpperCase(),
        origin_airport.trim(),
        destination_airport.trim(),
        origin_iata ? origin_iata.trim().toUpperCase() : null,
        destination_iata ? destination_iata.trim().toUpperCase() : null,
        transit_iata ? transit_iata.trim().toUpperCase() : null,
        layover_hours ? parseFloat(layover_hours) : 0,
        is_self_transfer === true || is_self_transfer === 'true',
        departure_time,
        arrival_time,
        ecoPrice,
        business_price,
        base,
        tax,
        baggage,
        service,
        economy_seats,
        business_seats,
        baggage_allowance || '30 كجم مسجل + 7 كجم حقيبة يد'
      ]
    );
    return result.rows[0];
  },

  // خصم المقاعد عند الحجز
  async deductSeats(flightId, count, ticketClass) {
    if (ticketClass === 'business') {
      await db.query(
        'UPDATE flights SET business_available_seats = business_available_seats - $1 WHERE id = $2',
        [count, flightId]
      );
    } else {
      await db.query(
        'UPDATE flights SET economy_available_seats = economy_available_seats - $1 WHERE id = $2',
        [count, flightId]
      );
    }
  },

  // استرجاع المقاعد عند الإلغاء
  async restoreSeats(flightId, count, ticketClass) {
    if (ticketClass === 'business') {
      await db.query(
        'UPDATE flights SET business_available_seats = business_available_seats + $1 WHERE id = $2',
        [count, flightId]
      );
    } else {
      await db.query(
        'UPDATE flights SET economy_available_seats = economy_available_seats + $1 WHERE id = $2',
        [count, flightId]
      );
    }
  },

  // تعليق أو تفعيل الرحلة بواسطة المزود
  async toggleStatus(flightId, providerId) {
    const result = await db.query(
      `
      UPDATE flights 
      SET status = CASE WHEN status = 'active' THEN 'blocked' ELSE 'active' END
      WHERE id = $1 AND provider_id = $2
      RETURNING status
      `,
      [flightId, providerId]
    );
    return result.rows[0];
  },

  // تعليق أو تفعيل الرحلة بواسطة مدير النظام
  async toggleStatusByAdmin(flightId) {
    const result = await db.query(
      `
      UPDATE flights 
      SET status = CASE WHEN status = 'active' THEN 'blocked' ELSE 'active' END
      WHERE id = $1
      RETURNING status
      `,
      [flightId]
    );
    return result.rows[0];
  }
};

module.exports = FlightModel;
