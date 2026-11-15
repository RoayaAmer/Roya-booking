DROP TABLE IF EXISTS disputes CASCADE;
DROP TABLE IF EXISTS passengers CASCADE;
DROP TABLE IF EXISTS bookings CASCADE;
DROP TABLE IF EXISTS flights CASCADE;
DROP TABLE IF EXISTS aircrafts CASCADE;
DROP TABLE IF EXISTS users CASCADE;
DROP TABLE IF EXISTS providers CASCADE;

CREATE TABLE providers (
    id SERIAL PRIMARY KEY,
    company_name VARCHAR(150) NOT NULL,
    iata_code VARCHAR(10) NOT NULL,
    license_number VARCHAR(100) UNIQUE NOT NULL,
    city VARCHAR(100) NOT NULL,
    address VARCHAR(200),
    phone VARCHAR(50) NOT NULL,
    email VARCHAR(150) UNIQUE NOT NULL,
    status VARCHAR(20) DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE users (
    id SERIAL PRIMARY KEY,
    provider_id INT REFERENCES providers(id) ON DELETE SET NULL,
    name VARCHAR(100) NOT NULL,
    email VARCHAR(150) UNIQUE NOT NULL,
    password VARCHAR(255) NOT NULL,
    phone VARCHAR(50),
    passport_number VARCHAR(50),
    role VARCHAR(20) NOT NULL CHECK (role IN ('client', 'provider', 'admin')),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE aircrafts (
    id SERIAL PRIMARY KEY,
    provider_id INT NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
    registration_code VARCHAR(50) NOT NULL, 
    model_name VARCHAR(100) NOT NULL,       
    economy_seats INT NOT NULL DEFAULT 120,
    business_seats INT NOT NULL DEFAULT 16,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE flights (
    id SERIAL PRIMARY KEY,
    provider_id INT NOT NULL REFERENCES providers(id) ON DELETE CASCADE,
    aircraft_id INT REFERENCES aircrafts(id) ON DELETE SET NULL,
    flight_number VARCHAR(50) UNIQUE NOT NULL, 
    trip_type VARCHAR(20) DEFAULT 'one_way' CHECK (trip_type IN ('one_way', 'round_trip')),
    origin_airport VARCHAR(150) NOT NULL,      
    destination_airport VARCHAR(150) NOT NULL, 
    departure_time TIMESTAMP NOT NULL,         
    arrival_time TIMESTAMP NOT NULL,           
    return_departure_time TIMESTAMP,          
    return_arrival_time TIMESTAMP,             
    economy_price DECIMAL(10, 2) NOT NULL,     
    business_price DECIMAL(10, 2) NOT NULL,    
    base_fare DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    taxes DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    baggage_fee DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    service_fee DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
    economy_available_seats INT NOT NULL,
    business_available_seats INT NOT NULL,
    baggage_allowance VARCHAR(50) DEFAULT '20 كجم + 7 كجم حقيبة يد',
    status VARCHAR(20) DEFAULT 'active' CHECK (status IN ('active', 'blocked', 'delayed', 'departed')),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE bookings (
    id SERIAL PRIMARY KEY,
    booking_reference VARCHAR(50) UNIQUE NOT NULL,
    flight_id INT NOT NULL REFERENCES flights(id) ON DELETE CASCADE,
    return_flight_id INT REFERENCES flights(id) ON DELETE SET NULL,
    client_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    trip_type VARCHAR(20) NOT NULL DEFAULT 'one_way' CHECK (trip_type IN ('one_way', 'round_trip')),
    ticket_class VARCHAR(20) NOT NULL CHECK (ticket_class IN ('economy', 'business')),
    seats_count INT NOT NULL DEFAULT 1,
    unit_price DECIMAL(10, 2) NOT NULL,
    total_price DECIMAL(10, 2) NOT NULL,
    status VARCHAR(20) DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'cancelled', 'disputed', 'resolved')),
    booking_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE passengers (
    id SERIAL PRIMARY KEY,
    booking_id INT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
    flight_id INT NOT NULL REFERENCES flights(id) ON DELETE CASCADE,
    seat_number VARCHAR(20) NOT NULL,
    ticket_class VARCHAR(20) NOT NULL CHECK (ticket_class IN ('economy', 'business')),
    full_name VARCHAR(150) NOT NULL,
    passport_number VARCHAR(50) NOT NULL,
    phone VARCHAR(50),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE disputes (
    id SERIAL PRIMARY KEY,
    booking_id INT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
    client_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    reason TEXT NOT NULL,
    admin_notes TEXT,
    status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'resolved', 'rejected')),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
