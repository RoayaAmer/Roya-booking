const express = require('express');
const path = require('path');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const db = require('./db');
require('dotenv').config();

const app = express();

// إعداد محرك القوالب EJS
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// الملفات الثابتة ومعالجة بيانات النماذج
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// إعداد الجلسات المشفرة
app.use(session({
    secret: process.env.SESSION_SECRET || 'roya_booking_secret_session_2026',
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 1000 * 60 * 60 * 24 } // 24 ساعة
}));

// الوسيط العام لنقل بيانات المستخدم والرسائل التنبيهية للقوالب
app.use((req, res, next) => {
    res.locals.currentUser = req.session.user || null;
    res.locals.errorMsg = req.session.errorMsg || null;
    res.locals.successMsg = req.session.successMsg || null;
    delete req.session.errorMsg;
    delete req.session.successMsg;
    next();
});

// ==========================================
// وسطاء التحقق من الصلاحيات (RBAC Middleware)
// ==========================================
function requireAuth(req, res, next) {
    if (!req.session.user) {
        req.session.errorMsg = 'يرجى تسجيل الدخول أولاً للمتابعة.';
        return res.redirect('/login');
    }
    next();
}

function requireRole(...allowedRoles) {
    return (req, res, next) => {
        if (!req.session.user) {
            req.session.errorMsg = 'يرجى تسجيل الدخول أولاً للمتابعة.';
            return res.redirect('/login');
        }
        if (!allowedRoles.includes(req.session.user.role)) {
            req.session.errorMsg = 'غير مصرح لك بالوصول إلى هذه الصفحة.';
            return res.redirect('/');
        }
        next();
    };
}

// ==========================================
// 1. مسارات المصادقة الحقيقية (Auth Routes)
// ==========================================

// صفحة تسجيل الدخول
app.get('/login', (req, res) => {
    if (req.session.user) {
        if (req.session.user.role === 'provider') return res.redirect('/provider');
        if (req.session.user.role === 'admin') return res.redirect('/admin');
        return res.redirect('/');
    }
    res.render('auth/login', { title: 'تسجيل الدخول' });
});

// تنفيذ تسجيل الدخول
app.post('/login', async (req, res) => {
    const { email, password } = req.body;

    if (!email || !password) {
        req.session.errorMsg = 'يرجى ملء جميع الحقول المطلوبة.';
        return res.redirect('/login');
    }

    try {
        const result = await db.query(`
            SELECT u.*, p.company_name 
            FROM users u
            LEFT JOIN providers p ON u.provider_id = p.id
            WHERE u.email = $1
        `, [email.trim().toLowerCase()]);
        const user = result.rows[0];

        if (!user) {
            req.session.errorMsg = 'البريد الإلكتروني أو كلمة المرور غير صحيحة.';
            return res.redirect('/login');
        }

        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) {
            req.session.errorMsg = 'البريد الإلكتروني أو كلمة المرور غير صحيحة.';
            return res.redirect('/login');
        }

        // حفظ بيانات المستخدم والشركة في الجلسة
        req.session.user = {
            id: user.id,
            provider_id: user.provider_id,
            name: user.name,
            company_name: user.company_name || null,
            email: user.email,
            phone: user.phone,
            role: user.role
        };

        req.session.successMsg = `أهلاً بك مجدداً، ${user.name}!`;

        if (user.role === 'provider') {
            return res.redirect('/provider');
        } else if (user.role === 'admin') {
            return res.redirect('/admin');
        } else {
            return res.redirect('/');
        }
    } catch (err) {
        console.error('Login error:', err);
        req.session.errorMsg = 'حدث خطأ أثناء معالجة تسجيل الدخول.';
        res.redirect('/login');
    }
});

// صفحة إنشاء الحساب
app.get('/register', (req, res) => {
    if (req.session.user) return res.redirect('/');
    res.render('auth/register', { title: 'إنشاء حساب جديد' });
});

// تنفيذ إنشاء الحساب (مع دعم تفاصيل شركة ومزود الخدمة)
app.post('/register', async (req, res) => {
    const { 
        name, email, phone, role, password, confirm_password,
        company_name, license_number, city, address, company_phone
    } = req.body;

    if (!name || !email || !role || !password || !confirm_password) {
        req.session.errorMsg = 'يرجى ملء كافة الحقول الأساسية المطلوبة.';
        return res.redirect('/register');
    }

    if (password !== confirm_password) {
        req.session.errorMsg = 'كلمة المرور وتأكيدها غير متطابقين.';
        return res.redirect('/register');
    }

    if (!['client', 'provider'].includes(role)) {
        req.session.errorMsg = 'نوع الحساب المحدد غير صالح.';
        return res.redirect('/register');
    }

    try {
        // التحقق من تكرار البريد
        const existing = await db.query('SELECT id FROM users WHERE email = $1', [email.trim().toLowerCase()]);
        if (existing.rows.length > 0) {
            req.session.errorMsg = 'البريد الإلكتروني مسجل مسبقاً، يرجى تسجيل الدخول.';
            return res.redirect('/register');
        }

        const hashedPassword = await bcrypt.hash(password, 10);
        let assignedProviderId = null;

        // في حال التسجيل كمزود خدمة / شركة نقل
        if (role === 'provider') {
            if (!company_name || !license_number || !city) {
                req.session.errorMsg = 'يرجى استكمال بيانات شركة النقل (اسم الشركة، رقم الترخيص، المدينة).';
                return res.redirect('/register');
            }

            // إدراج شركة النقل في جدول providers
            const provRes = await db.query(`
                INSERT INTO providers (company_name, license_number, city, address, phone, email, status)
                VALUES ($1, $2, $3, $4, $5, $6, 'active')
                RETURNING id, company_name
            `, [
                company_name.trim(), 
                license_number.trim(), 
                city.trim(), 
                address ? address.trim() : null, 
                company_phone ? company_phone.trim() : phone.trim(), 
                email.trim().toLowerCase()
            ]);

            assignedProviderId = provRes.rows[0].id;

            // إنشاء حافلة افتراضية لأسطول الشركة الجديدة
            await db.query(`
                INSERT INTO vehicles (provider_id, plate_number, model_name, capacity)
                VALUES ($1, 'LIB-101', 'حافلة سياحية مجهزة', 30)
            `, [assignedProviderId]);
        }

        // إدراج المستخدم في جدول users وربطه بشركة النقل إن وجدت
        const userRes = await db.query(`
            INSERT INTO users (provider_id, name, email, phone, role, password)
            VALUES ($1, $2, $3, $4, $5, $6)
            RETURNING id, provider_id, name, email, phone, role
        `, [assignedProviderId, name.trim(), email.trim().toLowerCase(), phone ? phone.trim() : null, role, hashedPassword]);

        const newUser = userRes.rows[0];
        newUser.company_name = role === 'provider' ? company_name.trim() : null;

        // تسجيل الدخول التلقائي
        req.session.user = newUser;
        req.session.successMsg = 'تم إنشاء الحساب بنجاح! مرحباً بك في منصة رؤيا.';

        if (newUser.role === 'provider') {
            res.redirect('/provider');
        } else {
            res.redirect('/');
        }
    } catch (err) {
        console.error('Registration error:', err);
        req.session.errorMsg = 'فشل في إتمام عملية التسجيل. قد يكون رقم الترخيص أو البريد مسجلاً مسبقاً.';
        res.redirect('/register');
    }
});

// تسجيل الخروج
app.post('/logout', (req, res) => {
    req.session.destroy((err) => {
        if (err) console.error('Logout error:', err);
        res.redirect('/');
    });
});

// ==========================================
// 2. مسارات العميل / المسافر (Client Routes) ⭐
// ==========================================

// الصفحة الرئيسية: تصفح وبحث الرحلات المرتبطة بالـ Providers والـ Vehicles
app.get('/', async (req, res) => {
    try {
        const { origin, destination } = req.query;
        let query = `
            SELECT t.*, p.company_name, p.city AS provider_city, v.model_name, v.plate_number
            FROM trips t 
            JOIN providers p ON t.provider_id = p.id 
            LEFT JOIN vehicles v ON t.vehicle_id = v.id
            WHERE t.status = 'active'
        `;
        const params = [];

        if (origin && origin.trim() !== '') {
            params.push(`%${origin.trim()}%`);
            query += ` AND t.origin ILIKE $${params.length}`;
        }
        if (destination && destination.trim() !== '') {
            params.push(`%${destination.trim()}%`);
            query += ` AND t.destination ILIKE $${params.length}`;
        }

        query += ' ORDER BY t.departure_time ASC';

        const result = await db.query(query, params);
        res.render('client/index', { 
            trips: result.rows, 
            search: { origin, destination },
            title: 'الصفحة الرئيسية - الرحلات المتاحة'
        });
    } catch (err) {
        console.error('Homepage error:', err);
        res.status(500).render('error', { message: 'تعذر الاتصال بقاعدة البيانات أو تحميل الرحلات حالياً.' });
    }
});

// صفحة حجز المقاعد
app.get('/book/:id', requireRole('client'), async (req, res) => {
    try {
        const result = await db.query(`
            SELECT t.*, p.company_name, v.model_name, v.plate_number
            FROM trips t 
            JOIN providers p ON t.provider_id = p.id 
            LEFT JOIN vehicles v ON t.vehicle_id = v.id
            WHERE t.id = $1 AND t.status = 'active'
        `, [req.params.id]);

        const trip = result.rows[0];
        if (!trip) {
            return res.status(404).render('error', { message: 'الرحلة المطلوبة غير موجودة أو تم تعطيلها مؤقتاً.' });
        }
        if (trip.available_seats <= 0) {
            return res.render('error', { message: 'عذراً، اكتملت جميع مقاعد هذه الرحلة بالفعل.' });
        }

        res.render('client/book', { trip, title: 'حجز تذكرة رحلة' });
    } catch (err) {
        console.error('Trip fetch error:', err);
        res.status(500).render('error', { message: 'حدث خطأ أثناء جلب تفاصيل الرحلة.' });
    }
});

// تنفيذ الحجز الفعلي وتوليد الركاب في جدول passengers
app.post('/book/:id', requireRole('client'), async (req, res) => {
    const tripId = req.params.id;
    const seatsRequested = parseInt(req.body.seats_count) || 1;
    const passengerName = req.body.passenger_name || req.session.user.name;
    const passengerPhone = req.body.passenger_phone || req.session.user.phone || '';
    const nationalId = req.body.national_id || '';
    const clientId = req.session.user.id;

    if (seatsRequested < 1) {
        return res.render('error', { message: 'عدد المقاعد المطلوب غير صالح.' });
    }

    try {
        const tripRes = await db.query(`
            SELECT t.*, p.company_name 
            FROM trips t
            JOIN providers p ON t.provider_id = p.id
            WHERE t.id = $1 FOR UPDATE
        `, [tripId]);
        const trip = tripRes.rows[0];

        if (!trip || trip.status !== 'active') {
            return res.render('error', { message: 'هذه الرحلة غير متاحة للحجز حالياً.' });
        }

        if (trip.available_seats < seatsRequested) {
            return res.render('error', { message: `عذراً، المقاعد المتبقية في هذه الرحلة (${trip.available_seats}) أقل من العدد المطلوب.` });
        }

        const totalPrice = (parseFloat(trip.price) * seatsRequested).toFixed(2);
        const bookingRef = `ROYA-${Date.now().toString().slice(-6)}`;

        // خصم المقاعد من الرحلة
        await db.query('UPDATE trips SET available_seats = available_seats - $1 WHERE id = $2', [seatsRequested, tripId]);

        // 1. إنشاء الحجز في جدول bookings
        const bookingRes = await db.query(`
            INSERT INTO bookings (booking_reference, trip_id, client_id, seats_count, total_price, status)
            VALUES ($1, $2, $3, $4, $5, 'confirmed')
            RETURNING id
        `, [bookingRef, tripId, clientId, seatsRequested, totalPrice]);

        const bookingId = bookingRes.rows[0].id;

        // 2. إدراج ركاب الرحلة في جدول passengers
        const currentBookedCount = trip.total_seats - trip.available_seats;
        for (let i = 0; i < seatsRequested; i++) {
            const seatNum = currentBookedCount + i + 1;
            const pName = i === 0 ? passengerName : `${passengerName} (مرافق ${i})`;
            await db.query(`
                INSERT INTO passengers (booking_id, trip_id, seat_number, full_name, national_id, phone)
                VALUES ($1, $2, $3, $4, $5, $6)
            `, [bookingId, tripId, seatNum, pName, nationalId, passengerPhone]);
        }

        res.render('client/success', {
            bookingReference: bookingRef,
            trip,
            seats: seatsRequested,
            passengerName,
            totalPrice,
            title: 'تم تأكيد الحجز وإصدار التذكرة'
        });
    } catch (err) {
        console.error('Booking submission error:', err);
        res.status(500).render('error', { message: 'حدث خطأ أثناء معالجة الحجز، يرجى المحاولة مرة أخرى.' });
    }
});

// صفحة "حجوزاتي" للعميل
app.get('/my-bookings', requireRole('client'), async (req, res) => {
    try {
        const result = await db.query(`
            SELECT b.*, t.origin, t.destination, t.departure_time, p.company_name
            FROM bookings b
            JOIN trips t ON b.trip_id = t.id
            JOIN providers p ON t.provider_id = p.id
            WHERE b.client_id = $1
            ORDER BY b.booking_date DESC
        `, [req.session.user.id]);

        res.render('client/my-bookings', { bookings: result.rows, title: 'حجوزاتي' });
    } catch (err) {
        console.error('Fetch bookings error:', err);
        res.status(500).render('error', { message: 'خطأ أثناء استرجاع قائمة الحجوزات الخاصة بك.' });
    }
});

// إلغاء الحجز من طرف العميل
app.post('/bookings/cancel/:id', requireRole('client'), async (req, res) => {
    try {
        const bookingRes = await db.query(
            'SELECT * FROM bookings WHERE id = $1 AND client_id = $2',
            [req.params.id, req.session.user.id]
        );
        const booking = bookingRes.rows[0];

        if (!booking) {
            req.session.errorMsg = 'الحجز غير موجود أو لا تملك الصلاحية لإلغائه.';
            return res.redirect('/my-bookings');
        }

        if (booking.status === 'cancelled') {
            req.session.errorMsg = 'هذا الحجز ملغي مسبقاً.';
            return res.redirect('/my-bookings');
        }

        // استرجاع المقاعد للرحلة
        await db.query('UPDATE trips SET available_seats = available_seats + $1 WHERE id = $2', [booking.seats_count, booking.trip_id]);
        // تحديث حالة الحجز إلى ملغي
        await db.query("UPDATE bookings SET status = 'cancelled' WHERE id = $1", [booking.id]);

        req.session.successMsg = 'تم إلغاء الحجز بنجاح وإعادة المقاعد للرحلة.';
        res.redirect('/my-bookings');
    } catch (err) {
        console.error('Cancel booking error:', err);
        req.session.errorMsg = 'تعذر إلغاء الحجز حالياً.';
        res.redirect('/my-bookings');
    }
});

// ==========================================
// 3. مسارات مزود الخدمة (Provider Routes)
// ==========================================

// لوحة تحكم مزود الخدمة - مع ملف الشركة والأسطول والرحلات
app.get('/provider', requireRole('provider'), async (req, res) => {
    try {
        const providerId = req.session.user.provider_id;

        // جلب بيانات ملف شركة النقل (Provider Profile)
        const provRes = await db.query('SELECT * FROM providers WHERE id = $1', [providerId]);
        const provider = provRes.rows[0] || {};

        // جلب أسطول الحافلات
        const vehiclesRes = await db.query('SELECT * FROM vehicles WHERE provider_id = $1', [providerId]);

        // جلب رحلات المزود
        const tripsRes = await db.query(`
            SELECT t.*, v.model_name, v.plate_number,
                   COALESCE(SUM(CASE WHEN b.status = 'confirmed' THEN b.seats_count ELSE 0 END), 0) AS booked_seats
            FROM trips t
            LEFT JOIN vehicles v ON t.vehicle_id = v.id
            LEFT JOIN bookings b ON t.id = b.trip_id
            WHERE t.provider_id = $1
            GROUP BY t.id, v.model_name, v.plate_number
            ORDER BY t.departure_time DESC
        `, [providerId]);

        res.render('provider/dashboard', { 
            provider, 
            vehicles: vehiclesRes.rows, 
            trips: tripsRes.rows, 
            title: 'لوحة تحكم مزود الخدمة' 
        });
    } catch (err) {
        console.error('Provider dashboard error:', err);
        res.status(500).render('error', { message: 'خطأ في جلب بيانات لوحة مزود الخدمة.' });
    }
});

// صفحة استعراض قائمة ركاب رحلة معينة (Passenger Manifest)
app.get('/provider/trips/:id/passengers', requireRole('provider'), async (req, res) => {
    const tripId = req.params.id;
    const providerId = req.session.user.provider_id;

    try {
        // التحقق من أن الرحلة تخص مزود الخدمة الحالي
        const tripRes = await db.query(`
            SELECT t.*, v.model_name, v.plate_number, p.company_name
            FROM trips t
            JOIN providers p ON t.provider_id = p.id
            LEFT JOIN vehicles v ON t.vehicle_id = v.id
            WHERE t.id = $1 AND t.provider_id = $2
        `, [tripId, providerId]);

        const trip = tripRes.rows[0];
        if (!trip) {
            req.session.errorMsg = 'الرحلة غير موجودة أو غير تابعة لشركتكم.';
            return res.redirect('/provider');
        }

        // جلب قائمة ركاب هذه الرحلة من جدول passengers
        const passengersRes = await db.query(`
            SELECT p.*, b.booking_reference, b.status AS booking_status, u.name AS client_name
            FROM passengers p
            JOIN bookings b ON p.booking_id = b.id
            JOIN users u ON b.client_id = u.id
            WHERE p.trip_id = $1
            ORDER BY p.seat_number ASC
        `, [tripId]);

        res.render('provider/passengers', {
            trip,
            passengers: passengersRes.rows,
            title: `كشف ركاب الرحلة ${trip.trip_number}`
        });
    } catch (err) {
        console.error('Fetch passengers error:', err);
        res.status(500).render('error', { message: 'تعذر جلب كشف ركاب الرحلة.' });
    }
});

// صفحة جدولة رحلة جديدة
app.get('/provider/add-trip', requireRole('provider'), async (req, res) => {
    try {
        const vehiclesRes = await db.query('SELECT * FROM vehicles WHERE provider_id = $1', [req.session.user.provider_id]);
        res.render('provider/add-trip', { vehicles: vehiclesRes.rows, title: 'جدولة رحلة جديدة' });
    } catch (err) {
        res.status(500).render('error', { message: 'تعذر فتح نموذج إضافة الرحلة.' });
    }
});

// إرسال وحفظ الرحلة الجديدة
app.post('/provider/add-trip', requireRole('provider'), async (req, res) => {
    const { origin, destination, vehicle_id, departure_time, arrival_time, price, total_seats } = req.body;
    const providerId = req.session.user.provider_id;

    if (!origin || !destination || !departure_time || !price || !total_seats) {
        req.session.errorMsg = 'يرجى استكمال جميع بيانات الرحلة الأساسية.';
        return res.redirect('/provider/add-trip');
    }

    try {
        const seats = parseInt(total_seats);
        const tripNum = `TRP-${Math.floor(1000 + Math.random() * 9000)}`;

        await db.query(`
            INSERT INTO trips (provider_id, vehicle_id, trip_number, origin, destination, departure_time, arrival_time, price, total_seats, available_seats, status)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9, 'active')
        `, [
            providerId, 
            vehicle_id ? parseInt(vehicle_id) : null, 
            tripNum, 
            origin.trim(), 
            destination.trim(), 
            departure_time, 
            arrival_time || null, 
            parseFloat(price), 
            seats
        ]);

        req.session.successMsg = `تمت جدولة ونشر الرحلة رقم (${tripNum}) بنجاح!`;
        res.redirect('/provider');
    } catch (err) {
        console.error('Add trip error:', err);
        req.session.errorMsg = 'فشل في حفظ الرحلة الجديدة.';
        res.redirect('/provider/add-trip');
    }
});

// تبديل حالة الرحلة (حظر / إتاحة)
app.post('/provider/toggle-trip/:id', requireRole('provider'), async (req, res) => {
    try {
        await db.query(`
            UPDATE trips 
            SET status = CASE WHEN status = 'active' THEN 'blocked' ELSE 'active' END
            WHERE id = $1 AND provider_id = $2
        `, [req.params.id, req.session.user.provider_id]);

        req.session.successMsg = 'تم تحديث حالة توفر الرحلة بنجاح.';
        res.redirect('/provider');
    } catch (err) {
        console.error('Toggle trip error:', err);
        req.session.errorMsg = 'تعذر تحديث حالة الرحلة.';
        res.redirect('/provider');
    }
});

// ==========================================
// 4. مسارات مدير النظام (Admin Routes)
// ==========================================

// لوحة القيادة المركزية والتقارير الموسعة
app.get('/admin', requireRole('admin'), async (req, res) => {
    try {
        const statsRes = await db.query(`
            SELECT 
                (SELECT COUNT(*) FROM bookings) AS total_bookings,
                (SELECT COALESCE(SUM(total_price), 0) FROM bookings WHERE status = 'confirmed') AS total_revenue,
                (SELECT COUNT(*) FROM trips) AS total_trips,
                (SELECT COUNT(*) FROM providers) AS total_providers,
                (SELECT COUNT(*) FROM users WHERE role = 'client') AS total_clients
        `);

        const bookingsRes = await db.query(`
            SELECT b.*, c.name AS client_name, c.email AS client_email,
                   t.origin, t.destination, p.company_name
            FROM bookings b
            JOIN users c ON b.client_id = c.id
            JOIN trips t ON b.trip_id = t.id
            JOIN providers p ON t.provider_id = p.id
            ORDER BY b.booking_date DESC
            LIMIT 15
        `);

        res.render('admin/dashboard', {
            stats: statsRes.rows[0],
            bookings: bookingsRes.rows,
            title: 'لوحة القيادة الإدارية'
        });
    } catch (err) {
        console.error('Admin dashboard error:', err);
        res.status(500).render('error', { message: 'خطأ في استخراج تقارير الإدارة.' });
    }
});

// سجل الحجوزات والنزاعات الشامل
app.get('/admin/bookings', requireRole('admin'), async (req, res) => {
    try {
        const { status } = req.query;
        let query = `
            SELECT b.*, c.name AS client_name, c.phone AS client_phone,
                   t.origin, t.destination, p.company_name
            FROM bookings b
            JOIN users c ON b.client_id = c.id
            JOIN trips t ON b.trip_id = t.id
            JOIN providers p ON t.provider_id = p.id
        `;
        const params = [];

        if (status && ['confirmed', 'cancelled', 'disputed', 'resolved'].includes(status)) {
            params.push(status);
            query += ' WHERE b.status = $1';
        }

        query += ' ORDER BY b.booking_date DESC';

        const result = await db.query(query, params);
        const countRes = await db.query('SELECT COUNT(*) FROM bookings');

        res.render('admin/bookings', {
            bookings: result.rows,
            allCount: countRes.rows[0].count,
            selectedStatus: status || '',
            title: 'سجل الحجوزات وإدارة النزاعات'
        });
    } catch (err) {
        console.error('Admin bookings fetch error:', err);
        res.status(500).render('error', { message: 'خطأ في جلب سجل الحجوزات.' });
    }
});

// تعديل حالة الحجز لحل النزاعات من قبل الإدارة
app.post('/admin/bookings/update-status/:id', requireRole('admin'), async (req, res) => {
    const { status } = req.body;
    if (!['confirmed', 'cancelled', 'disputed', 'resolved'].includes(status)) {
        req.session.errorMsg = 'الحالة المحددة غير صالحة.';
        return res.redirect('back');
    }

    try {
        await db.query('UPDATE bookings SET status = $1 WHERE id = $2', [status, req.params.id]);
        req.session.successMsg = `تم تحديث حالة الحجز إلى (${status}) بنجاح.`;
        res.redirect('/admin/bookings');
    } catch (err) {
        console.error('Update status error:', err);
        req.session.errorMsg = 'تعذر تحديث حالة الحجز.';
        res.redirect('/admin/bookings');
    }
});

// معالجة الروابط غير الموجودة (404)
app.use((req, res) => {
    res.status(404).render('error', { message: 'عذراً، الصفحة التي تحاول الوصول إليها غير موجودة.' });
});

// بدء تشغيل الخادم
const PORT = process.env.PORT || 3000;
app.listen(PORT, async () => {
    console.log(`====================================================`);
    console.log(`🚀 خادم منصة رؤيا لحجز التذاكر يعمل الآن`);
    console.log(`🌐 الرابط المحلي: http://localhost:${PORT}`);
    console.log(`====================================================`);
    await db.initDb();
});
