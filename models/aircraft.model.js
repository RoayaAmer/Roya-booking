// models/aircraft.model.js
// استعلامات أسطول الطائرات (aircrafts)

const db = require('../db');

const AircraftModel = {
  // جلب كافة طائرات أسطول شركة طيران معينة مع إحصائية عدد الرحلات المرتبطة
  async getByProvider(providerId) {
    const result = await db.query(
      `
      SELECT a.*, COUNT(f.id) AS flights_count
      FROM aircrafts a
      LEFT JOIN flights f ON a.id = f.aircraft_id
      WHERE a.provider_id = $1
      GROUP BY a.id
      ORDER BY a.id ASC
      `,
      [providerId]
    );
    return result.rows;
  },

  // التحقق من وجود طائرة بنفس رمز التسجيل للشركة
  async existsByRegistration(registrationCode, providerId) {
    const result = await db.query(
      'SELECT id FROM aircrafts WHERE UPPER(registration_code) = UPPER($1) AND provider_id = $2',
      [registrationCode.trim(), providerId]
    );
    return result.rows.length > 0;
  },

  // إضافة طائرة لأسطول الشركة
  async create({ provider_id, registration_code, model_name, economy_seats, business_seats }) {
    const result = await db.query(
      `
      INSERT INTO aircrafts (provider_id, registration_code, model_name, economy_seats, business_seats)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING *
      `,
      [
        provider_id,
        registration_code ? registration_code.trim().toUpperCase() : '5A-AIR',
        model_name ? model_name.trim() : 'Airbus A320-200',
        parseInt(economy_seats) || 120,
        parseInt(business_seats) || 16
      ]
    );
    return result.rows[0];
  },

  // حذف طائرة من الأسطول بعد التأكد من عدم ارتباطها برحلات مجدولة
  async delete(id, providerId) {
    const flightCheck = await db.query(
      'SELECT COUNT(*) FROM flights WHERE aircraft_id = $1',
      [id]
    );
    if (parseInt(flightCheck.rows[0].count) > 0) {
      throw new Error('لا يمكن حذف الطائرة لأنها مرتبطة برحلات جوية مجدولة.');
    }
    const result = await db.query(
      'DELETE FROM aircrafts WHERE id = $1 AND provider_id = $2 RETURNING *',
      [id, providerId]
    );
    return result.rows[0];
  }
};

module.exports = AircraftModel;
