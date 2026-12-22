import { readFileSync } from 'node:fs';

// Static catalog data. Cars and locations rarely change, so they live in code.
// Bookings are dynamic and are kept by a store in src/store/ (JSON file or PostgreSQL).

export const locations = [
  { id: 'jfk', name: 'New York – JFK Airport', city: 'New York' },
  { id: 'nyc', name: 'New York – Midtown', city: 'New York' },
  { id: 'lax', name: 'Los Angeles – LAX Airport', city: 'Los Angeles' },
  { id: 'sfo', name: 'San Francisco – SFO Airport', city: 'San Francisco' },
  { id: 'sea', name: 'Seattle – Downtown', city: 'Seattle' },
  { id: 'mia', name: 'Miami – International Airport', city: 'Miami' },
  { id: 'chi', name: 'Chicago – O’Hare Airport', city: 'Chicago' },
  { id: 'aus', name: 'Austin – Downtown', city: 'Austin' },
];

export const categories = ['Economy', 'Sedan', 'SUV', 'Electric', 'Luxury', 'Sports', 'Van'];

// shape: sedan | suv | sports | van  (drives the SVG illustration)
export const cars = [
  {
    id: 'toyota-corolla',
    make: 'Toyota', model: 'Corolla', year: 2025,
    category: 'Economy', shape: 'sedan', color: '#f1f5f9',
    seats: 5, doors: 4, bags: 2, transmission: 'Automatic', fuel: 'Hybrid', efficiency: '50 mpg',
    dailyRate: 39, rating: 4.6, reviews: 412,
    features: ['Apple CarPlay', 'Adaptive cruise control', 'Lane keep assist', 'Bluetooth'],
    description: 'Reliable, frugal and easy to park. The hybrid Corolla is the smart pick for city trips and long commutes alike.',
  },
  {
    id: 'honda-civic',
    make: 'Honda', model: 'Civic', year: 2025,
    category: 'Economy', shape: 'sedan', color: '#cbd5e1',
    seats: 5, doors: 4, bags: 2, transmission: 'Manual', fuel: 'Petrol', efficiency: '36 mpg',
    dailyRate: 42, rating: 4.5, reviews: 298,
    features: ['Android Auto', 'Rear camera', 'Heated seats', 'Keyless entry'],
    description: 'A sharp-handling compact with a six-speed manual for drivers who still enjoy changing gears themselves.',
  },
  {
    id: 'hyundai-sonata',
    make: 'Hyundai', model: 'Sonata', year: 2024,
    category: 'Sedan', shape: 'sedan', color: '#f1f5f9',
    seats: 5, doors: 4, bags: 3, transmission: 'Automatic', fuel: 'Petrol', efficiency: '32 mpg',
    dailyRate: 55, rating: 4.4, reviews: 187,
    features: ['Digital key', 'Wireless charging', 'Blind-spot monitor', '12.3" display'],
    description: 'Spacious mid-size comfort with a big boot and a quiet cabin – ideal for business travel.',
  },
  {
    id: 'tesla-model-3',
    make: 'Tesla', model: 'Model 3', year: 2025,
    category: 'Electric', shape: 'sedan', color: '#dc2626',
    seats: 5, doors: 4, bags: 2, transmission: 'Automatic', fuel: 'Electric', efficiency: '340 mi range',
    dailyRate: 79, rating: 4.8, reviews: 526,
    features: ['Autopilot', 'Supercharger access', 'Glass roof', 'Premium audio'],
    description: 'Instant torque, minimal running costs and access to fast charging across the country.',
  },
  {
    id: 'hyundai-ioniq-5',
    make: 'Hyundai', model: 'Ioniq 5', year: 2025,
    category: 'Electric', shape: 'suv', color: '#94a3b8',
    seats: 5, doors: 4, bags: 3, transmission: 'Automatic', fuel: 'Electric', efficiency: '300 mi range',
    dailyRate: 74, rating: 4.7, reviews: 233,
    features: ['800V ultra-fast charging', 'Vehicle-to-load', 'Head-up display', 'Reclining seats'],
    description: 'Retro-futuristic styling, a lounge-like interior and 10–80% charging in about 18 minutes.',
  },
  {
    id: 'toyota-rav4',
    make: 'Toyota', model: 'RAV4', year: 2025,
    category: 'SUV', shape: 'suv', color: '#cbd5e1',
    seats: 5, doors: 4, bags: 4, transmission: 'Automatic', fuel: 'Hybrid', efficiency: '40 mpg',
    dailyRate: 65, rating: 4.6, reviews: 389,
    features: ['All-wheel drive', 'Roof rails', 'Apple CarPlay', 'Pre-collision system'],
    description: 'The do-it-all SUV: room for the family, the luggage and a weekend in the mountains.',
  },
  {
    id: 'jeep-grand-cherokee',
    make: 'Jeep', model: 'Grand Cherokee', year: 2024,
    category: 'SUV', shape: 'suv', color: '#f1f5f9',
    seats: 7, doors: 4, bags: 5, transmission: 'Automatic', fuel: 'Petrol', efficiency: '23 mpg',
    dailyRate: 89, rating: 4.5, reviews: 154,
    features: ['4x4', 'Third-row seating', 'Panoramic roof', 'Tow package'],
    description: 'Seven seats and genuine off-road ability, wrapped in a premium cabin.',
  },
  {
    id: 'bmw-5-series',
    make: 'BMW', model: '5 Series', year: 2025,
    category: 'Luxury', shape: 'sedan', color: '#e2e8f0',
    seats: 5, doors: 4, bags: 3, transmission: 'Automatic', fuel: 'Petrol', efficiency: '30 mpg',
    dailyRate: 129, rating: 4.8, reviews: 201,
    features: ['Leather massage seats', 'Harman Kardon audio', 'Parking assistant', 'Ambient lighting'],
    description: 'Executive comfort and effortless performance for when the journey matters as much as the destination.',
  },
  {
    id: 'mercedes-gle',
    make: 'Mercedes-Benz', model: 'GLE', year: 2025,
    category: 'Luxury', shape: 'suv', color: '#f8fafc',
    seats: 5, doors: 4, bags: 4, transmission: 'Automatic', fuel: 'Hybrid', efficiency: '28 mpg',
    dailyRate: 149, rating: 4.7, reviews: 118,
    features: ['MBUX hyperscreen', 'Air suspension', 'Burmester audio', '360° camera'],
    description: 'A luxury SUV that glides over every road, with technology that feels a generation ahead.',
  },
  {
    id: 'ford-mustang',
    make: 'Ford', model: 'Mustang GT', year: 2025,
    category: 'Sports', shape: 'sports', color: '#6b7280',
    seats: 4, doors: 2, bags: 1, transmission: 'Manual', fuel: 'Petrol', efficiency: '18 mpg',
    dailyRate: 119, rating: 4.9, reviews: 342,
    features: ['5.0L V8', 'Track apps', 'Recaro seats', 'Active exhaust'],
    description: 'An all-American V8 icon. Book it for the coast road and thank us later.',
  },
  {
    id: 'porsche-911',
    make: 'Porsche', model: '911 Carrera', year: 2024,
    category: 'Sports', shape: 'sports', color: '#a5c4c9',
    seats: 4, doors: 2, bags: 1, transmission: 'Automatic', fuel: 'Petrol', efficiency: '22 mpg',
    dailyRate: 299, rating: 5.0, reviews: 64,
    features: ['Sport Chrono', 'PDK gearbox', 'Bose audio', 'Launch control'],
    description: 'Precision engineering you can feel in every corner. A bucket-list drive, by the day.',
  },
  {
    id: 'chrysler-pacifica',
    make: 'Chrysler', model: 'Pacifica', year: 2024,
    category: 'Van', shape: 'van', color: '#f1f5f9',
    seats: 8, doors: 5, bags: 6, transmission: 'Automatic', fuel: 'Hybrid', efficiency: '30 mpg',
    dailyRate: 85, rating: 4.4, reviews: 97,
    features: ['Stow ’n Go seating', 'Rear entertainment', 'Power sliding doors', 'Tri-zone climate'],
    description: 'Eight seats, sliding doors and screens for the kids. The road-trip machine.',
  },
];

// Real photos (freely licensed, from Wikimedia Commons). See /credits.
// A car without an entry falls back to the SVG illustration.
const photos = JSON.parse(readFileSync(new URL('./photo-credits.json', import.meta.url), 'utf8'));
for (const car of cars) car.photo = photos[car.id] || null;

export const extras = [
  { id: 'insurance', label: 'Full protection', description: 'Zero excess on damage and theft', perDay: 18 },
  { id: 'driver', label: 'Additional driver', description: 'Share the driving', perDay: 9 },
  { id: 'gps', label: 'GPS navigation', description: 'Offline maps included', perDay: 5 },
  { id: 'childSeat', label: 'Child seat', description: 'For ages 1–4', perDay: 7 },
];

export const findCar = (id) => cars.find((car) => car.id === id);
export const findLocation = (id) => locations.find((loc) => loc.id === id);
