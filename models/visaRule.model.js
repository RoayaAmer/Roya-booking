// models/visaRule.model.js
// استعلامات إدارة قواعد تأشيرات العبور وجوازات السفر (visa_rules)

const db = require('../db');

const VisaRuleModel = {
  async getAll() {
    const result = await db.query(
      'SELECT * FROM visa_rules ORDER BY passport_country ASC, transit_country ASC'
    );
    return result.rows;
  },

  async upsert({
    passport_country,
    transit_country,
    requires_airside_visa,
    requires_landside_visa,
    max_visa_free_hours,
    exemption_visas,
    min_passport_validity_months,
    advisory_note
  }) {
    const passport = passport_country.trim().toUpperCase();
    const transit = transit_country.trim().toUpperCase();
    const airside = Boolean(requires_airside_visa);
    const landside = Boolean(requires_landside_visa);
    const maxHours = parseInt(max_visa_free_hours, 10);
    const minValidity = parseInt(min_passport_validity_months, 10) || 6;
    const exemptions = Array.isArray(exemption_visas)
      ? exemption_visas.map(v => String(v).trim().toUpperCase()).filter(Boolean)
      : [];

    const result = await db.query(
      `
      INSERT INTO visa_rules (
        passport_country, transit_country, requires_airside_visa, requires_landside_visa,
        max_visa_free_hours, exemption_visas, min_passport_validity_months, advisory_note
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      ON CONFLICT (passport_country, transit_country) DO UPDATE SET
        requires_airside_visa = EXCLUDED.requires_airside_visa,
        requires_landside_visa = EXCLUDED.requires_landside_visa,
        max_visa_free_hours = EXCLUDED.max_visa_free_hours,
        exemption_visas = EXCLUDED.exemption_visas,
        min_passport_validity_months = EXCLUDED.min_passport_validity_months,
        advisory_note = EXCLUDED.advisory_note
      RETURNING *
      `,
      [
        passport,
        transit,
        airside,
        landside,
        isNaN(maxHours) ? 24 : maxHours,
        exemptions,
        minValidity,
        advisory_note.trim()
      ]
    );
    return result.rows[0];
  },

  async delete(id) {
    const result = await db.query('DELETE FROM visa_rules WHERE id = $1 RETURNING *', [id]);
    return result.rows[0];
  }
};

module.exports = VisaRuleModel;
