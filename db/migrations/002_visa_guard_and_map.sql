-- db/migrations/002_visa_guard_and_map.sql
-- Migration: Passport-Aware Visa Risk Guard, World Airports & Route Map

-- 1. جدول المطارات العالمية والليبية (Airports Table)
CREATE TABLE IF NOT EXISTS airports (
  iata_code VARCHAR(3) PRIMARY KEY,
  airport_name VARCHAR(120) NOT NULL,
  city_name VARCHAR(80) NOT NULL,
  country_code VARCHAR(2) NOT NULL, -- ISO 3166-1 alpha-2 (LY, DE, TR, GB, FR, IT, TN, EG, AE, US, CA, etc.)
  country_name VARCHAR(80) NOT NULL,
  latitude NUMERIC(9, 6) NOT NULL,
  longitude NUMERIC(9, 6) NOT NULL
);

-- 2. جدول قواعد التأشيرات والعبور الدولي (Visa Rules Table)
CREATE TABLE IF NOT EXISTS visa_rules (
  id SERIAL PRIMARY KEY,
  passport_country VARCHAR(2) NOT NULL,         -- e.g., 'LY'
  transit_country VARCHAR(2) NOT NULL,          -- ISO-A2 of transit or destination hub
  requires_airside_visa BOOLEAN NOT NULL DEFAULT FALSE,
  requires_landside_visa BOOLEAN NOT NULL DEFAULT TRUE,
  max_visa_free_hours INTEGER DEFAULT 24,
  exemption_visas TEXT[] DEFAULT '{}',          -- e.g., ARRAY['SCHENGEN', 'US', 'UK']
  min_passport_validity_months INTEGER NOT NULL DEFAULT 6,
  advisory_note TEXT NOT NULL,
  UNIQUE (passport_country, transit_country)
);

-- 3. تحديث جداول الرحلات والمستخدمين
ALTER TABLE flights ADD COLUMN IF NOT EXISTS origin_iata VARCHAR(3) REFERENCES airports(iata_code);
ALTER TABLE flights ADD COLUMN IF NOT EXISTS destination_iata VARCHAR(3) REFERENCES airports(iata_code);
ALTER TABLE flights ADD COLUMN IF NOT EXISTS transit_iata VARCHAR(3) REFERENCES airports(iata_code);
ALTER TABLE flights ADD COLUMN IF NOT EXISTS layover_hours NUMERIC(4, 1) DEFAULT 0;
ALTER TABLE flights ADD COLUMN IF NOT EXISTS is_self_transfer BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE users ADD COLUMN IF NOT EXISTS passport_country VARCHAR(2) DEFAULT 'LY';
ALTER TABLE users ADD COLUMN IF NOT EXISTS passport_expiry DATE;

-- 4. إدراج المطارات الحقيقية بإحداثيات GPS دقيقة (Idempotent Seed)
INSERT INTO airports (iata_code, airport_name, city_name, country_code, country_name, latitude, longitude)
VALUES
  ('MJI', 'مطار معيتيقة الدولي', 'طرابلس', 'LY', 'ليبيا', 32.894100, 13.276000),
  ('BEN', 'مطار بنينا الدولي', 'بنغازي', 'LY', 'ليبيا', 32.096800, 20.269500),
  ('MRA', 'مطار مصراتة الدولي', 'مصراتة', 'LY', 'ليبيا', 32.325600, 15.060800),
  ('SEB', 'مطار سبها الدولي', 'سبها', 'LY', 'ليبيا', 26.987800, 14.471900),
  ('TUN', 'مطار تونس قرطاج الدولي', 'تونس', 'TN', 'تونس', 36.851000, 10.227200),
  ('CAI', 'مطار القاهرة الدولي', 'القاهرة', 'EG', 'مصر', 30.121900, 31.405600),
  ('IST', 'مطار إسطنبول الدولي', 'إسطنبول', 'TR', 'تركيا', 41.275300, 28.751900),
  ('DXB', 'مطار دبي الدولي', 'دبي', 'AE', 'الإمارات', 25.253200, 55.365700),
  ('FRA', 'مطار فرانكفورت الدولي', 'فرانكفورت', 'DE', 'ألمانيا', 50.037900, 8.562200),
  ('FCO', 'مطار روما فيوميتشينو', 'روما', 'IT', 'إيطاليا', 41.800300, 12.238900),
  ('CDG', 'مطار باريس شارل ديغول', 'باريس', 'FR', 'فرنسا', 49.009700, 2.547900),
  ('LHR', 'مطار لندن هيثرو', 'لندن', 'GB', 'المملكة المتحدة', 51.470000, -0.454300),
  ('JFK', 'مطار جون إف كينيدي الدولي', 'نيويورك', 'US', 'الولايات المتحدة', 40.641300, -73.778100),
  ('YYZ', 'مطار تورونتو بيرسون الدولي', 'تورونتو', 'CA', 'كندا', 43.677700, -79.624800),
  ('AMM', 'مطار الملكة علياء الدولي', 'عمان', 'JO', 'الأردن', 31.722600, 35.993200),
  ('JED', 'مطار الملك عبد العزيز الدولي', 'جدة', 'SA', 'السعودية', 21.679600, 39.156500),
  ('HBE', 'مطار برج العرب الدولي', 'الإسكندرية', 'EG', 'مصر', 30.917700, 29.696400)
ON CONFLICT (iata_code) DO UPDATE SET
  latitude = EXCLUDED.latitude,
  longitude = EXCLUDED.longitude,
  country_code = EXCLUDED.country_code,
  city_name = EXCLUDED.city_name;

-- 5. إدراج قواعد التأشيرات لمختلف الجوازات (الجواز الليبي LY والمقارنات)
INSERT INTO visa_rules (passport_country, transit_country, requires_airside_visa, requires_landside_visa, max_visa_free_hours, exemption_visas, min_passport_validity_months, advisory_note)
VALUES
  -- الجواز الليبي (LY)
  ('LY', 'DE', TRUE, TRUE, 0, ARRAY['SCHENGEN', 'US', 'UK'], 6, 'تتطلب ألمانيا تأشيرة عبور مطار (ATV) لحاملي الجواز الليبي حتى عند البقاء داخل المنطقة الدولية دون مغادرتها ما لم يحملوا تأشيرة شنغن أو أمريكية أو بريطانية سارية.'),
  ('LY', 'FR', TRUE, TRUE, 0, ARRAY['SCHENGEN', 'US', 'UK'], 6, 'تتطلب فرنسا تأشيرة ترانزيت مطار (ATV) للمواطنين الليبيين إلا في حال حيازة تأشيرة شنغن أو تأشيرة صالحة للولايات المتحدة/بريطانيا.'),
  ('LY', 'TR', FALSE, TRUE, 24, ARRAY['SCHENGEN', 'US', 'UK'], 6, 'عبور دولي (ترانزيت جوي) مسموح بدون تأشيرة عبر مطار إسطنبول لمدة تصل إلى 24 ساعة على تذكرة طيران واحدة.'),
  ('LY', 'TN', FALSE, FALSE, 48, '{}', 6, 'عبور ودخول بدون تأشيرة للمواطنين الليبيين الشقيقين في تونس.'),
  ('LY', 'AE', FALSE, TRUE, 24, '{}', 6, 'ترانزيت جوي دولي عبر مطار دبي مسموح بدون تأشيرة حتى 24 ساعة دون مغادرة صالة الركاب الدولية.'),
  ('LY', 'EG', FALSE, TRUE, 24, '{}', 6, 'عبور دولي جوي مؤكد ومسموح حتى 24 ساعة مع وجود تذكرة سفر للمواصلة.'),
  ('LY', 'IT', FALSE, TRUE, 24, ARRAY['SCHENGEN'], 6, 'ترانزيت جوي دولي مسموح بدون تأشيرة حتى 24 ساعة لرحلات المواصلة خارج منطقة الشنغن.'),
  ('LY', 'GB', TRUE, TRUE, 24, ARRAY['UK', 'US', 'SCHENGEN'], 6, 'المملكة المتحدة تتطلب تأشيرة Direct Airside Transit Visa (DATV) لحاملي الجواز الليبي ما لم يحملوا تأشيرة بريطانية أو أمريكية سارية.'),
  ('LY', 'US', TRUE, TRUE, 0, ARRAY['US'], 6, 'الولايات المتحدة تتطلب تأشيرة عبور C-1 أو تأشيرة دخول سارية لجميع ركاب الترانزيت.'),
  ('LY', 'CA', TRUE, TRUE, 0, ARRAY['US'], 6, 'كندا تتطلب تأشيرة ترانزيت مسبقة لجميع المسافرين عبر مطاراتها.'),
  ('LY', 'JO', FALSE, TRUE, 24, '{}', 6, 'ترانزيت جوي بدون تأشيرة متاح حتى 24 ساعة في مطار الملكة علياء.'),
  ('LY', 'SA', FALSE, TRUE, 12, '{}', 6, 'ترانزيت جوي مسموح حتى 12 ساعة مع تذكرة متابعة مؤكدة.'),

  -- جوازات سفر للمقارنة (تونس TN، تركيا TR، بريطانيا GB)
  ('TN', 'DE', FALSE, TRUE, 24, ARRAY['SCHENGEN'], 6, 'ترانزيت جوي مسموح للجواز التونسي في فرانكفورت دون مغادرة المنطقة الدولية.'),
  ('TN', 'TR', FALSE, FALSE, 90, '{}', 6, 'دخول وترانزيت بدون تأشيرة للجواز التونسي في تركيا حتى 90 يوماً.'),
  ('TN', 'FR', FALSE, TRUE, 24, ARRAY['SCHENGEN'], 6, 'ترانزيت جوي دولي مسموح في باريس.'),
  ('TN', 'GB', TRUE, TRUE, 24, ARRAY['UK', 'US', 'SCHENGEN'], 6, 'تأشيرة عبور مطار مطلوبة في بريطانيا ما لم توجد تأشيرة معفية.'),

  ('TR', 'DE', FALSE, TRUE, 24, ARRAY['SCHENGEN'], 6, 'ترانزيت جوي مسموح في ألمانيا دون مغادرة المنطقة الدولية.'),
  ('TR', 'GB', TRUE, TRUE, 24, ARRAY['UK', 'US', 'SCHENGEN'], 6, 'تأشيرة ترانزيت مطلوبة في لندن ما لم توجد تأشيرة معفية.'),
  ('TR', 'US', TRUE, TRUE, 0, ARRAY['US'], 6, 'تأشيرة عبور مطلوبة في الولايات المتحدة.'),
  ('TR', 'LY', FALSE, TRUE, 24, '{}', 6, 'ترانزيت جوي متاح في المطارات الليبية.'),

  ('GB', 'DE', FALSE, FALSE, 90, '{}', 6, 'دخول وترانزيت بدون تأشيرة للجواز البريطاني في ألمانيا.'),
  ('GB', 'TR', FALSE, FALSE, 90, '{}', 6, 'دخول وترانزيت بدون تأشيرة للجواز البريطاني في تركيا.'),
  ('GB', 'US', FALSE, FALSE, 90, ARRAY['ESTA'], 6, 'ترانزيت ودخول عبر نظام ESTA الإلكتروني.'),
  ('GB', 'LY', TRUE, TRUE, 24, '{}', 6, 'تأشيرة مسبقة مطلوبة لدخول ليبيا.')
ON CONFLICT (passport_country, transit_country) DO UPDATE SET
  requires_airside_visa = EXCLUDED.requires_airside_visa,
  requires_landside_visa = EXCLUDED.requires_landside_visa,
  max_visa_free_hours = EXCLUDED.max_visa_free_hours,
  exemption_visas = EXCLUDED.exemption_visas,
  advisory_note = EXCLUDED.advisory_note;

-- 6. تحديث رموز IATA للرحلات الحالية في قاعدة البيانات
UPDATE flights SET origin_iata = 'MJI' WHERE origin_airport ILIKE '%MJI%' OR origin_airport ILIKE '%معيتيقة%';
UPDATE flights SET origin_iata = 'BEN' WHERE origin_airport ILIKE '%BEN%' OR origin_airport ILIKE '%بنينا%';
UPDATE flights SET origin_iata = 'TUN' WHERE origin_airport ILIKE '%TUN%' OR origin_airport ILIKE '%تونس%';
UPDATE flights SET origin_iata = 'CAI' WHERE origin_airport ILIKE '%CAI%' OR origin_airport ILIKE '%القاهرة%';
UPDATE flights SET origin_iata = 'IST' WHERE origin_airport ILIKE '%IST%' OR origin_airport ILIKE '%إسطنبول%' OR origin_airport ILIKE '%اسطنبول%';
UPDATE flights SET origin_iata = 'DXB' WHERE origin_airport ILIKE '%DXB%' OR origin_airport ILIKE '%دبي%';
UPDATE flights SET origin_iata = 'AMM' WHERE origin_airport ILIKE '%AMM%' OR origin_airport ILIKE '%عمان%';
UPDATE flights SET origin_iata = 'JED' WHERE origin_airport ILIKE '%JED%' OR origin_airport ILIKE '%جدة%';
UPDATE flights SET origin_iata = 'HBE' WHERE origin_airport ILIKE '%HBE%' OR origin_airport ILIKE '%الإسكندرية%' OR origin_airport ILIKE '%الاسكندرية%';
UPDATE flights SET origin_iata = 'SEB' WHERE origin_airport ILIKE '%SEB%' OR origin_airport ILIKE '%سبها%';
UPDATE flights SET origin_iata = 'MRA' WHERE origin_airport ILIKE '%MRA%' OR origin_airport ILIKE '%مصراتة%';

UPDATE flights SET destination_iata = 'MJI' WHERE destination_airport ILIKE '%MJI%' OR destination_airport ILIKE '%معيتيقة%';
UPDATE flights SET destination_iata = 'BEN' WHERE destination_airport ILIKE '%BEN%' OR destination_airport ILIKE '%بنينا%';
UPDATE flights SET destination_iata = 'TUN' WHERE destination_airport ILIKE '%TUN%' OR destination_airport ILIKE '%تونس%';
UPDATE flights SET destination_iata = 'CAI' WHERE destination_airport ILIKE '%CAI%' OR destination_airport ILIKE '%القاهرة%';
UPDATE flights SET destination_iata = 'IST' WHERE destination_airport ILIKE '%IST%' OR destination_airport ILIKE '%إسطنبول%' OR destination_airport ILIKE '%اسطنبول%';
UPDATE flights SET destination_iata = 'DXB' WHERE destination_airport ILIKE '%DXB%' OR destination_airport ILIKE '%دبي%';
UPDATE flights SET destination_iata = 'AMM' WHERE destination_airport ILIKE '%AMM%' OR destination_airport ILIKE '%عمان%';
UPDATE flights SET destination_iata = 'JED' WHERE destination_airport ILIKE '%JED%' OR destination_airport ILIKE '%جدة%';
UPDATE flights SET destination_iata = 'HBE' WHERE destination_airport ILIKE '%HBE%' OR destination_airport ILIKE '%الإسكندرية%' OR destination_airport ILIKE '%الاسكندرية%';
UPDATE flights SET destination_iata = 'SEB' WHERE destination_airport ILIKE '%SEB%' OR destination_airport ILIKE '%سبها%';
UPDATE flights SET destination_iata = 'MRA' WHERE destination_airport ILIKE '%MRA%' OR destination_airport ILIKE '%مصراتة%';
