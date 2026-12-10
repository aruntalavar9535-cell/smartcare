require('dotenv').config();
const path = require('path');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const pool = require('./config/db');
const { runMigrations } = require('./config/migrate');
const { authenticate } = require('./middleware/auth');

const app = express();

const allowedOrigins = (process.env.CLIENT_URL || 'http://localhost:5173,http://localhost:5174')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

const corsOptions = {
  origin(origin, callback) {
    if (!origin) return callback(null, true);
    if (allowedOrigins.includes(origin)) return callback(null, true);
    if (
      process.env.NODE_ENV !== 'production' &&
      /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)
    ) {
      return callback(null, true);
    }
    return callback(new Error(`CORS blocked for origin: ${origin}`));
  },
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  credentials: true,
  optionsSuccessStatus: 204
};

app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(cors(corsOptions));
app.options('*', cors(corsOptions));
app.use(express.json({ limit: '8mb' }));

// Static serving for uploaded lab reports
app.use('/uploads', express.static(path.join(__dirname, '..', 'uploads')));

// Rate limit login attempts without blocking authenticated session checks
app.use('/api/auth/login', rateLimit({ windowMs: 15 * 60 * 1000, limit: 60, standardHeaders: true, legacyHeaders: false }));
app.use('/api/auth', require('./routes/auth'));

app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', database: 'connected' });
  } catch (e) {
    res.status(503).json({ status: 'error', database: 'disconnected' });
  }
});

// Protected hospital operations APIs
app.use('/api', authenticate, require('./routes/dashboard'));
app.use('/api', authenticate, require('./routes/departments'));
app.use('/api', authenticate, require('./routes/doctors'));
app.use('/api', authenticate, require('./routes/patients'));
app.use('/api', authenticate, require('./routes/appointments'));
app.use('/api', authenticate, require('./routes/prescriptions'));
app.use('/api', authenticate, require('./routes/pharmacy'));
app.use('/api', authenticate, require('./routes/laboratory'));
app.use('/api', authenticate, require('./routes/billing'));
app.use('/api', authenticate, require('./routes/staff'));
app.use('/api', authenticate, require('./routes/users'));

app.use('/api/*', (req, res) => {
  res.status(404).json({ message: 'API endpoint not found' });
});

app.use((err, req, res, next) => {
  console.error(err);
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ message: 'Uploaded payload exceeds 8MB limit' });
  }
  res.status(err.status || 500).json({ message: err.message || 'Internal server error' });
});

const port = process.env.PORT || 5000;

runMigrations()
  .then(() => {
    app.listen(port, () => console.log(`SmartCare API running on http://localhost:${port}`));
  })
  .catch((err) => {
    console.error('Startup migration failed:', err);
    process.exit(1);
  });
