// models/user.model.js
// استعلامات وعمليات جدول المستخدمين (users)

const db = require('../db');

const UserModel = {
  // البحث عن مستخدم بواسطة البريد الإلكتروني مع بيانات شركة الطيران إن وجدت
  async findByEmail(email) {
    const result = await db.query(
      `
      SELECT u.*, p.company_name, p.iata_code
      FROM users u
      LEFT JOIN providers p ON u.provider_id = p.id
      WHERE u.email = $1
      `,
      [email.trim().toLowerCase()]
    );
    return result.rows[0] || null;
  },

  // التحقق من وجود مستخدم بواسطة البريد الإلكتروني
  async existsByEmail(email) {
    const result = await db.query(
      'SELECT id FROM users WHERE email = $1',
      [email.trim().toLowerCase()]
    );
    return result.rows.length > 0;
  },

  // إنشاء مستخدم جديد
  async create({ provider_id, name, email, phone, passport_number, role, password }) {
    const result = await db.query(
      `
      INSERT INTO users (provider_id, name, email, phone, passport_number, role, password)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      RETURNING id, provider_id, name, email, phone, passport_number, role
      `,
      [
        provider_id || null,
        name.trim(),
        email.trim().toLowerCase(),
        phone ? phone.trim() : null,
        passport_number ? passport_number.trim().toUpperCase() : null,
        role,
        password
      ]
    );
    return result.rows[0];
  }
};

module.exports = UserModel;
