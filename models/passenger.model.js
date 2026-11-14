// models/passenger.model.js
// استعلامات ركاب الطائرة وتخصيص المقاعد (passengers)

const db = require('../db');

const PassengerModel = {
  // إضافة مسافر وتخصيص مقعد له في الرحلة
  async create({ booking_id, flight_id, seat_number, ticket_class, full_name, passport_number, phone }) {
    const result = await db.query(
      `
      INSERT INTO passengers (booking_id, flight_id, seat_number, ticket_class, full_name, passport_number, phone)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      RETURNING *
      `,
      [booking_id, flight_id, seat_number, ticket_class, full_name, passport_number, phone]
    );
    return result.rows[0];
  },

  // جلب كشف ركاب رحلة جوية معينة (Flight Passenger Manifest)
  async getByFlight(flightId) {
    const result = await db.query(
      `
      SELECT p.*, b.booking_reference, b.status AS booking_status, u.name AS client_name
      FROM passengers p
      JOIN bookings b ON p.booking_id = b.id
      JOIN users u ON b.client_id = u.id
      WHERE p.flight_id = $1
      ORDER BY p.ticket_class DESC, p.seat_number ASC
      `,
      [flightId]
    );
    return result.rows;
  }
};

module.exports = PassengerModel;
