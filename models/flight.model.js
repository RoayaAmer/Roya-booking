// models/flight.model.js
// استعلامات وعمليات جدول الرحلات الجوية (flights)

const db = require('../db');

const FlightModel = {
  // البحث في الرحلات الجوية وفق معايير متعددة (المطار، التاريخ، الشركة)
  async searchFlights({ origin, destination, date, provider_id }) {
    let query = `
      SELECT f.*, p.company_name, p.iata_code, a.model_name, a.registration_code
      FROM flights f 
      JOIN providers p ON f.provider_id = p.id 
      LEFT JOIN aircrafts a ON f.aircraft_id = a.id
      WHERE f.status = 'active'
    `;
    const params = [];

    if (origin && origin.trim() !== '') {
      params.push(`%${origin.trim()}%`);
      query += ` AND f.origin_airport ILIKE $${params.length}`;
    }
    if (destination && destination.trim() !== '') {
      params.push(`%${destination.trim()}%`);
      query += ` AND f.destination_airport ILIKE $${params.length}`;
    }
    if (date && date.trim() !== '') {
      params.push(date.trim());
      query += ` AND DATE(f.departure_time) = $${params.length}`;
    }
    if (provider_id && String(provider_id).trim() !== '') {
      params.push(parseInt(provider_id));
      query += ` AND f.provider_id = $${params.length}`;
    }

    query += ' ORDER BY f.departure_time ASC';

    const result = await db.query(query, params);
    return result.rows;
  },

  // جلب تفاصيل رحلة جوية معينة بواسطة المعرف
  async findById(id) {
    const result = await db.query(
      `
      SELECT f.*, p.company_name, p.iata_code, a.model_name, a.registration_code
      FROM flights f 
      JOIN providers p ON f.provider_id = p.id 
      LEFT JOIN aircrafts a ON f.aircraft_id = a.id
      WHERE f.id = $1 AND f.status = 'active'
      `,
      [id]
    );
    return result.rows[0] || null;
  },

  // جلب تفاصيل رحلة مع إمكانية التحقق للمزود
  async findByProviderAndId(flightId, providerId) {
    const result = await db.query(
      `
      SELECT f.*, a.model_name, a.registration_code, p.company_name
      FROM flights f
      JOIN providers p ON f.provider_id = p.id
      LEFT JOIN aircrafts a ON f.aircraft_id = a.id
      WHERE f.id = $1 AND f.provider_id = $2
      `,
      [flightId, providerId]
    );
    return result.rows[0] || null;
  },

  // جلب كافة رحلات شركة الطيران مع إحصائيات المقاعد والمبيعات للوحة المزود
  async getByProviderWithStats(providerId) {
    const result = await db.query(
      `
      SELECT f.*, a.model_name, a.registration_code,
             COALESCE(SUM(CASE WHEN b.status = 'confirmed' THEN b.seats_count ELSE 0 END), 0) AS total_booked,
             COALESCE(SUM(CASE WHEN b.status = 'confirmed' AND b.ticket_class = 'economy' THEN b.seats_count ELSE 0 END), 0) AS economy_booked,
             COALESCE(SUM(CASE WHEN b.status = 'confirmed' AND b.ticket_class = 'business' THEN b.seats_count ELSE 0 END), 0) AS business_booked,
             COALESCE(SUM(CASE WHEN b.status = 'confirmed' THEN b.total_price ELSE 0 END), 0) AS total_sales
      FROM flights f
      LEFT JOIN aircrafts a ON f.aircraft_id = a.id
      LEFT JOIN bookings b ON f.id = b.flight_id
      WHERE f.provider_id = $1
      GROUP BY f.id, a.model_name, a.registration_code
      ORDER BY f.departure_time DESC
      `,
      [providerId]
    );
    return result.rows;
  },

  // إضافة رحلة جوية جديدة
  async create({
    provider_id, aircraft_id, flight_number, origin_airport, destination_airport,
    departure_time, arrival_time, economy_price, business_price,
    economy_seats, business_seats, baggage_allowance
  }) {
    const result = await db.query(
      `
      INSERT INTO flights (
        provider_id, aircraft_id, flight_number, trip_type,
        origin_airport, destination_airport, departure_time, arrival_time,
        economy_price, business_price, economy_available_seats, business_available_seats,
        baggage_allowance, status
      ) VALUES ($1, $2, $3, 'one_way', $4, $5, $6, $7, $8, $9, $10, $11, $12, 'active')
      RETURNING *
      `,
      [
        provider_id,
        aircraft_id ? parseInt(aircraft_id) : null,
        flight_number.trim().toUpperCase(),
        origin_airport.trim(),
        destination_airport.trim(),
        departure_time,
        arrival_time,
        economy_price,
        business_price,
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

  // تعليق أو تفعيل الرحلة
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
  }
};

module.exports = FlightModel;
