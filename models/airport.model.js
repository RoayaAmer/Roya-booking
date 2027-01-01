// models/airport.model.js
// استعلامات جدول المطارات العالمية والمحلية (airports)

const db = require('../db');

const AirportModel = {
  async getAll() {
    const result = await db.query(
      'SELECT * FROM airports ORDER BY country_code = \'LY\' DESC, city_name ASC'
    );
    return result.rows;
  },

  async findByCode(iataCode) {
    if (!iataCode) return null;
    const result = await db.query(
      'SELECT * FROM airports WHERE iata_code = $1',
      [iataCode.trim().toUpperCase()]
    );
    return result.rows[0] || null;
  }
};

module.exports = AirportModel;
