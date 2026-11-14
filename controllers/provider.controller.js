// controllers/provider.controller.js
// التحكم في عمليات ولوحة تحكم شركات الطيران وإدارة الرحلات والأسطول والركاب

const ProviderModel = require('../models/provider.model');
const AircraftModel = require('../models/aircraft.model');
const FlightModel = require('../models/flight.model');
const PassengerModel = require('../models/passenger.model');

const ProviderController = {
  // لوحة تحكم شركة الطيران
  async showDashboard(req, res) {
    try {
      const providerId = req.session.user.provider_id;

      const [provider, aircrafts, flights] = await Promise.all([
        ProviderModel.findById(providerId),
        AircraftModel.getByProvider(providerId),
        FlightModel.getByProviderWithStats(providerId)
      ]);

      res.render('provider/dashboard', {
        provider: provider || {},
        aircrafts,
        flights,
        title: 'لوحة تحكم شركة الطيران'
      });
    } catch (err) {
      console.error('Provider dashboard error:', err);
      res.status(500).render('error', {
        message: 'خطأ في جلب بيانات لوحة شركة الطيران.'
      });
    }
  },

  // إضافة طائرة جديدة لأسطول الشركة
  async addAircraft(req, res) {
    const { registration_code, model_name, economy_seats, business_seats } = req.body;
    const providerId = req.session.user.provider_id;

    if (!registration_code || !model_name) {
      req.session.errorMsg = 'يرجى إدخال رمز تسجيل الطائرة وطرازها.';
      return res.redirect('/provider');
    }

    try {
      const exists = await AircraftModel.existsByRegistration(registration_code, providerId);
      if (exists) {
        req.session.errorMsg = `الطائرة ذات رمز التسجيل (${registration_code.trim().toUpperCase()}) مسجلة بالفعل ضمن أسطولكم.`;
        return res.redirect('/provider');
      }

      await AircraftModel.create({
        provider_id: providerId,
        registration_code: registration_code.trim().toUpperCase(),
        model_name: model_name.trim(),
        economy_seats: parseInt(economy_seats) || 120,
        business_seats: parseInt(business_seats) || 0
      });

      req.session.successMsg = `تمت إضافة الطائرة (${registration_code.trim().toUpperCase()}) بنجاح إلى أسطول شركتكم.`;
      res.redirect('/provider');
    } catch (err) {
      console.error('Add aircraft error:', err);
      req.session.errorMsg = 'تعذر إضافة الطائرة إلى الأسطول.';
      res.redirect('/provider');
    }
  },

  // حذف طائرة من الأسطول (إن لم تكن مرتبطة برحلات مجدولة)
  async deleteAircraft(req, res) {
    try {
      await AircraftModel.delete(req.params.id, req.session.user.provider_id);
      req.session.successMsg = 'تم حذف الطائرة من أسطول شركتكم بنجاح.';
      res.redirect('/provider');
    } catch (err) {
      console.error('Delete aircraft error:', err);
      req.session.errorMsg = err.message || 'تعذر حذف الطائرة من الأسطول.';
      res.redirect('/provider');
    }
  },

  // كشف ركاب الرحلة الجوية (Flight Passenger Manifest)
  async showFlightPassengers(req, res) {
    const flightId = req.params.id;
    const providerId = req.session.user.provider_id;

    try {
      const flight = await FlightModel.findByProviderAndId(flightId, providerId);

      if (!flight) {
        req.session.errorMsg = 'الرحلة غير موجودة أو غير تابعة لشركتكم.';
        return res.redirect('/provider');
      }

      const passengers = await PassengerModel.getByFlight(flightId);

      res.render('provider/passengers', {
        flight,
        passengers,
        title: `كشف ركاب الرحلة ${flight.flight_number}`
      });
    } catch (err) {
      console.error('Fetch flight passengers error:', err);
      res.status(500).render('error', {
        message: 'تعذر جلب كشف ركاب الرحلة الجوية.'
      });
    }
  },

  // صفحة نموذج جدولة رحلة جوية جديدة
  async showAddFlightPage(req, res) {
    try {
      const aircrafts = await AircraftModel.getByProvider(req.session.user.provider_id);
      res.render('provider/add-trip', {
        aircrafts,
        title: 'جدولة رحلة جوية جديدة'
      });
    } catch (err) {
      res.status(500).render('error', {
        message: 'تعذر فتح نموذج جدولة الرحلة.'
      });
    }
  },

  // حفظ وجدولة الرحلة الجوية (ذهاب فقط أو ذهاب وعودة كمسارين مستقلين)
  async addFlight(req, res) {
    const {
      flight_number,
      trip_type,
      aircraft_id,
      origin_airport,
      destination_airport,
      departure_time,
      arrival_time,
      return_flight_number,
      return_departure_time,
      return_arrival_time,
      economy_price,
      business_price,
      economy_seats,
      business_seats,
      baggage_allowance
    } = req.body;
    const providerId = req.session.user.provider_id;

    if (
      !flight_number ||
      !origin_airport ||
      !destination_airport ||
      !departure_time ||
      !arrival_time ||
      !economy_price
    ) {
      req.session.errorMsg = 'يرجى استكمال جميع بيانات الرحلة الأساسية.';
      return res.redirect('/provider/add-trip');
    }

    try {
      const ecoSeats = parseInt(economy_seats) || 120;
      const bizSeats = parseInt(business_seats) || 16;
      const ecoPrice = parseFloat(economy_price);
      const bizPrice = parseFloat(business_price) || ecoPrice * 1.8;
      const baggage = baggage_allowance
        ? baggage_allowance.trim()
        : '30 كجم مسجل + 7 كجم حقيبة يد';

      // 1. إدراج رحلة الذهاب الأساسية
      await FlightModel.create({
        provider_id: providerId,
        aircraft_id,
        flight_number,
        origin_airport,
        destination_airport,
        departure_time,
        arrival_time,
        economy_price: ecoPrice,
        business_price: bizPrice,
        economy_seats: ecoSeats,
        business_seats: bizSeats,
        baggage_allowance: baggage
      });

      // 2. إذا كانت ذهاب وعودة، ندرج رحلة العودة المقابلة كرحلة طيران مستقلة تماماً بمسار معكوس
      if (trip_type === 'round_trip' && return_departure_time && return_arrival_time) {
        const retNum = (return_flight_number && return_flight_number.trim() !== '')
          ? return_flight_number.trim().toUpperCase()
          : `${flight_number.trim().toUpperCase()}-R`;

        await FlightModel.create({
          provider_id: providerId,
          aircraft_id,
          flight_number: retNum,
          origin_airport: destination_airport, // مسار معاكس
          destination_airport: origin_airport,
          departure_time: return_departure_time,
          arrival_time: return_arrival_time,
          economy_price: ecoPrice,
          business_price: bizPrice,
          economy_seats: ecoSeats,
          business_seats: bizSeats,
          baggage_allowance: baggage
        });
      }

      req.session.successMsg = trip_type === 'round_trip'
        ? 'تمت جدولة رحلتي الذهاب والعودة المستقلتين بنجاح!'
        : `تمت جدولة الرحلة الجوية رقم (${flight_number.trim().toUpperCase()}) بنجاح!`;

      res.redirect('/provider');
    } catch (err) {
      console.error('Add flight error:', err);
      req.session.errorMsg = 'فشل في حفظ الرحلة الجوية. تأكد من عدم تكرار أرقام الرحلات.';
      res.redirect('/provider/add-trip');
    }
  },

  // تعليق أو إعادة فتح حجز رحلة جوية
  async toggleFlightStatus(req, res) {
    try {
      await FlightModel.toggleStatus(req.params.id, req.session.user.provider_id);
      req.session.successMsg = 'تم تحديث حالة الرحلة الجوية بنجاح.';
      res.redirect('/provider');
    } catch (err) {
      console.error('Toggle flight error:', err);
      req.session.errorMsg = 'تعذر تحديث حالة الرحلة.';
      res.redirect('/provider');
    }
  }
};

module.exports = ProviderController;
