// models/provider.model.js
// استعلامات وعمليات شركات الطيران (providers)

const db = require('../db');

const ProviderModel = {
  // جلب كافة شركات الطيران النشطة (للقوائم المنسدلة في الفلترة)
  async getActiveProviders() {
    const result = await db.query(
      'SELECT id, company_name, iata_code FROM providers WHERE status = $1 ORDER BY company_name ASC',
      ['active']
    );
    return result.rows;
  },

  // جلب شركة طيران بواسطة المعرف
  async findById(id) {
    const result = await db.query(
      'SELECT * FROM providers WHERE id = $1',
      [id]
    );
    return result.rows[0] || null;
  },

  // إنشاء شركة طيران جديدة
  async create({ company_name, iata_code, license_number, city, address, phone, email }) {
    const result = await db.query(
      `
      INSERT INTO providers (company_name, iata_code, license_number, city, address, phone, email, status)
      VALUES ($1, $2, $3, $4, $5, $6, $7, 'active')
      RETURNING id, company_name, iata_code
      `,
      [
        company_name.trim(),
        iata_code ? iata_code.trim().toUpperCase() : 'AIR',
        license_number.trim(),
        city.trim(),
        address ? address.trim() : null,
        phone ? phone.trim() : null,
        email.trim().toLowerCase()
      ]
    );
    return result.rows[0];
  },

  // جلب كافة شركات الطيران مع إحصائيات الأسطول والرحلات لمدير النظام
  async getAllWithStats() {
    const result = await db.query(`
      SELECT p.*,
             COUNT(DISTINCT a.id) AS aircraft_count,
             COUNT(DISTINCT f.id) AS flights_count
      FROM providers p
      LEFT JOIN aircrafts a ON p.id = a.provider_id
      LEFT JOIN flights f ON p.id = f.provider_id
      GROUP BY p.id
      ORDER BY p.created_at ASC
    `);
    return result.rows;
  },

  // تبديل حالة اعتماد وترخيص شركة الطيران (نشطة / معلقة)
  async toggleStatus(id) {
    const result = await db.query(
      `
      UPDATE providers 
      SET status = CASE WHEN status = 'active' THEN 'suspended' ELSE 'active' END
      WHERE id = $1
      RETURNING status
      `,
      [id]
    );
    return result.rows[0];
  }
};

module.exports = ProviderModel;
