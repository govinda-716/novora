// ============================================================
// ✅ server.js - NOVORA Backend (PostgreSQL for Render)
// ============================================================

require('dotenv').config();

const express = require('express');
const session = require('express-session');
const cors = require('cors');
const bodyParser = require('body-parser');
const { Pool } = require('pg');
const path = require('path');
const Razorpay = require('razorpay');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 5000;

app.set('trust proxy', 1);

// ============================================================
// ✅ MIDDLEWARE
// ============================================================

app.use(cors({
  origin: true,
  credentials: true
}));

app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

// ============================================================
// ✅ SESSION
// ============================================================

app.use(session({
  secret: process.env.SESSION_SECRET || 'novora_super_secret_key_2024',
  resave: false,
  saveUninitialized: false,
  cookie: {
    maxAge: 24 * 60 * 60 * 1000,
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production'
  }
}));

// ============================================================
// ✅ CORS FIX
// ============================================================

app.use((req, res, next) => {
  res.header('Access-Control-Allow-Credentials', 'true');
  res.header('Access-Control-Allow-Origin', req.headers.origin || '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(200);
  }
  next();
});

// ============================================================
// ✅ RAZORPAY
// ============================================================

const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID,
  key_secret: process.env.RAZORPAY_KEY_SECRET
});

console.log('✅ Razorpay initialized');

// ============================================================
// ✅ DATABASE - POSTGRESQL
// ============================================================

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: false
  }
});

pool.connect((err) => {
  if (err) {
    console.error('❌ Database connection error:', err.message);
  } else {
    console.log('✅ PostgreSQL database connected');
  }
});

// ============================================================
// ✅ CREATE TABLES
// ============================================================

async function initDatabase() {
  try {
    // USERS TABLE
    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT UNIQUE NOT NULL,
        phone TEXT UNIQUE NOT NULL,
        password TEXT NOT NULL,
        country TEXT DEFAULT 'IN',
        currency TEXT DEFAULT 'INR',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    console.log('✅ Users table ready');

    // PRODUCTS TABLE
    await pool.query(`
      CREATE TABLE IF NOT EXISTS products (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        price REAL NOT NULL,
        oldPrice REAL NOT NULL,
        discount TEXT,
        rating REAL DEFAULT 4.0,
        reviews INTEGER DEFAULT 0,
        image TEXT,
        emoji TEXT,
        description TEXT,
        images TEXT
      )
    `);
    console.log('✅ Products table ready');

    // ORDERS TABLE
    await pool.query(`
      CREATE TABLE IF NOT EXISTS orders (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL,
        product_id INTEGER NOT NULL,
        product_name TEXT NOT NULL,
        total REAL NOT NULL,
        payment_method TEXT NOT NULL,
        payment_id TEXT,
        order_id TEXT,
        address_name TEXT,
        address_phone TEXT,
        address_house TEXT,
        address_area TEXT,
        address_pincode TEXT,
        address_city TEXT,
        address_state TEXT,
        address_country TEXT DEFAULT 'IN',
        status TEXT DEFAULT 'Pending',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id)
      )
    `);
    console.log('✅ Orders table ready');

    // CART TABLE
    await pool.query(`
      CREATE TABLE IF NOT EXISTS cart (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL,
        product_id INTEGER NOT NULL,
        product_name TEXT NOT NULL,
        price REAL NOT NULL,
        oldPrice REAL NOT NULL,
        discount TEXT,
        image TEXT,
        emoji TEXT,
        category TEXT,
        added_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id),
        UNIQUE(user_id, product_id)
      )
    `);
    console.log('✅ Cart table ready');

    // WISHLIST TABLE
    await pool.query(`
      CREATE TABLE IF NOT EXISTS wishlist (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL,
        product_id INTEGER NOT NULL,
        product_name TEXT NOT NULL,
        price REAL NOT NULL,
        oldPrice REAL NOT NULL,
        discount TEXT,
        image TEXT,
        emoji TEXT,
        category TEXT,
        added_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (user_id) REFERENCES users(id),
        UNIQUE(user_id, product_id)
      )
    `);
    console.log('✅ Wishlist table ready');

    // DEFAULT PRODUCTS
    const productCount = await pool.query('SELECT COUNT(*) FROM products');
    if (parseInt(productCount.rows[0].count) === 0) {
      const products = [
        ["Wireless Pro Earbuds", "Electronics", 278, 304, "9% OFF", 4.1, 128, "https://images.unsplash.com/photo-1606220945770-b5b6c2c55bf1?auto=format&fit=crop&w=600&q=80", "🎧", null, null],
        ["Smart Fitness Band", "Electronics", 499, 799, "38% OFF", 4.0, 112, "https://images.unsplash.com/photo-1575311373937-040b8e1fd5b6?auto=format&fit=crop&w=600&q=80", "⌚", null, null],
        ["Premium Cotton T-Shirt", "Fashion", 349, 499, "30% OFF", 4.0, 84, "https://images.unsplash.com/photo-1521572163474-6864f9cf17ab?auto=format&fit=crop&w=600&q=80", "👕", null, null],
        ["Noise-Cancelling Headphones", "Electronics", 1299, 1999, "35% OFF", 4.6, 203, "https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=600&q=80", "🎧", null, null],
        ["Smart LED Bulb", "Home", 399, 799, "50% OFF", 4.3, 156, "https://images.unsplash.com/photo-1550989460-0adf9ea622e2?auto=format&fit=crop&w=600&q=80", "💡", null, null],
        ["Leather Backpack", "Accessories", 899, 1499, "40% OFF", 4.4, 89, "https://images.unsplash.com/photo-1553062407-98eeb64c6a62?auto=format&fit=crop&w=600&q=80", "🎒", null, null],
        ["Aviator Sunglasses", "Fashion", 499, 999, "50% OFF", 4.2, 67, "https://images.unsplash.com/photo-1511499767150-a48a237f0083?auto=format&fit=crop&w=600&q=80", "🕶️", null, null],
        ["Wireless Mouse", "Electronics", 299, 599, "50% OFF", 4.0, 45, "https://images.unsplash.com/photo-1527864550417-7fd91fc51a46?auto=format&fit=crop&w=600&q=80", "🖱️", null, null],
        ["Premium Perfume", "Beauty", 699, 1299, "46% OFF", 4.7, 234, "https://images.unsplash.com/photo-1523293182086-7651a899d37f?auto=format&fit=crop&w=600&q=80", "🌸", null, null],
        ["Coffee Mug Set", "Home", 249, 499, "50% OFF", 4.1, 78, "https://images.unsplash.com/photo-1514228742587-6b1558fcca3d?auto=format&fit=crop&w=600&q=80", "☕", null, null],
        ["Fitness Water Bottle", "Sports", 199, 399, "50% OFF", 4.3, 112, "https://images.unsplash.com/photo-1602143407151-7111542de6e8?auto=format&fit=crop&w=600&q=80", "💧", null, null],
        ["Cotton Bed Sheets", "Home", 599, 1199, "50% OFF", 4.0, 56, "https://images.unsplash.com/photo-1522771739844-6a9f6d5f14af?auto=format&fit=crop&w=600&q=80", "🛏️", null, null],
        ["Organic Grocery Kit", "Grocery", 499, 799, "38% OFF", 4.5, 89, "https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=600&q=80", "🌿", null, null],
        ["Building Blocks Toy", "Toys", 299, 499, "40% OFF", 4.6, 145, "https://images.unsplash.com/photo-1587654780291-39c9404d746b?auto=format&fit=crop&w=600&q=80", "🧱", null, null],
        ["Yoga Mat", "Sports", 399, 699, "43% OFF", 4.2, 67, "https://images.unsplash.com/photo-1601925260368-ae2f83cf8b7f?auto=format&fit=crop&w=600&q=80", "🧘", null, null],
        ["Novel Book Set", "Books", 499, 799, "38% OFF", 4.8, 156, "https://images.unsplash.com/photo-1495446815901-a7297e633e8d?auto=format&fit=crop&w=600&q=80", "📚", null, null],
        ["Car Phone Holder", "Auto", 299, 499, "40% OFF", 4.1, 78, "https://images.unsplash.com/photo-1503376780353-7e6692767b70?auto=format&fit=crop&w=600&q=80", "🚗", null, null]
      ];

      for (const product of products) {
        await pool.query(
          `INSERT INTO products (name, category, price, oldPrice, discount, rating, reviews, image, emoji, description, images)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
          product
        );
      }
      console.log("✅ Default products inserted");
    }

  } catch (err) {
    console.error('❌ Database init error:', err.message);
  }
}

initDatabase();

// ============================================================
// Helper: Convert db methods to use pool
// ============================================================

// For SELECT queries
function dbQuery(text, params) {
  return pool.query(text, params);
}

// For INSERT/UPDATE/DELETE with returning
function dbRun(text, params) {
  return pool.query(text, params);
}

// For single row
function dbGet(text, params) {
  return pool.query(text, params).then(result => result.rows[0] || null);
}

// For all rows
function dbAll(text, params) {
  return pool.query(text, params).then(result => result.rows);
}

// ============================================================
// 🌍 IP BASED COUNTRY DETECTION API
// ============================================================

const countryCurrencyMap = {
  'IN': 'INR', 'US': 'USD', 'PK': 'PKR', 'GB': 'GBP',
  'CA': 'CAD', 'AU': 'AUD', 'DE': 'EUR', 'FR': 'EUR',
  'AE': 'AED', 'SG': 'SGD', 'NZ': 'NZD', 'MY': 'MYR',
  'SA': 'SAR', 'CN': 'CNY', 'JP': 'JPY', 'KR': 'KRW'
};

app.get('/api/detect-country', async (req, res) => {
  try {
    let clientIP = req.headers['x-forwarded-for'] || req.connection.remoteAddress;
    if (clientIP && clientIP.includes(',')) {
      clientIP = clientIP.split(',')[0].trim();
    }

    if (clientIP === '::1' || clientIP === '127.0.0.1' || clientIP === 'localhost') {
      clientIP = '8.8.8.8';
    }

    const response = await fetch(`http://ip-api.com/json/${clientIP}?fields=status,country,countryCode,currency`);
    const data = await response.json();

    if (data.status === 'success') {
      const currency = countryCurrencyMap[data.countryCode] || 'INR';
      res.json({
        success: true,
        country: data.country,
        countryCode: data.countryCode,
        currency: currency
      });
    } else {
      res.json({ success: false, currency: 'INR', country: 'India', countryCode: 'IN' });
    }
  } catch (error) {
    console.error('❌ Country detection error:', error);
    res.json({ success: false, currency: 'INR', country: 'India', countryCode: 'IN' });
  }
});

// ============================================================
// ✅ USER AUTH ROUTES (PostgreSQL Version)
// ============================================================

app.post('/api/auth/register', async (req, res) => {
  console.log('📝 Registration attempt:', req.body);

  const { name, email, phone, password, country, currency } = req.body;

  if (!name || !email || !phone || !password || password.length < 6) {
    return res.status(400).json({
      error: 'All fields required (password min 6 chars)'
    });
  }

  try {
    const result = await pool.query(
      `INSERT INTO users (name, email, phone, password, country, currency) 
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, name, email, phone, country, currency`,
      [name, email, phone, password, country || 'IN', currency || 'INR']
    );

    const user = result.rows[0];
    req.session.userId = user.id;
    req.session.user = user;

    console.log('✅ User registered:', name);
    res.json({
      success: true,
      user: req.session.user
    });
  } catch (err) {
    console.error('❌ Registration error:', err.message);
    if (err.message.includes('duplicate key')) {
      return res.status(400).json({
        error: 'Email or phone already registered'
      });
    }
    return res.status(500).json({
      error: err.message
    });
  }
});

app.post('/api/auth/login', async (req, res) => {
  console.log('🔐 Login attempt:', req.body.emailPhone);

  const { emailPhone, password } = req.body;

  if (!emailPhone || !password) {
    return res.status(400).json({
      error: 'All fields required'
    });
  }

  try {
    const result = await pool.query(
      `SELECT * FROM users WHERE email = $1 OR phone = $1`,
      [emailPhone]
    );

    const user = result.rows[0];

    if (!user) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    if (user.password !== password) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    req.session.userId = user.id;
    req.session.user = {
      id: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      country: user.country || 'IN',
      currency: user.currency || 'INR'
    };

    console.log('✅ User logged in:', user.name);
    res.json({
      success: true,
      user: req.session.user
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/auth/me', async (req, res) => {
  if (!req.session.userId) {
    return res.json({ user: null });
  }

  try {
    const result = await pool.query(
      `SELECT id, name, email, phone, country, currency FROM users WHERE id = $1`,
      [req.session.userId]
    );

    const user = result.rows[0];
    if (!user) {
      return res.json({ user: null });
    }
    req.session.user = user;
    res.json({ user });
  } catch (err) {
    res.json({ user: null });
  }
});

app.post('/api/auth/logout', (req, res) => {
  req.session.destroy();
  res.json({ success: true });
});

// ============================================================
// ✅ PRODUCTS API
// ============================================================

app.get('/api/products', async (req, res) => {
  try {
    const result = await pool.query(`SELECT * FROM products ORDER BY id`);
    res.json({ products: result.rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================
// 🛒 CART ROUTES (PostgreSQL)
// ============================================================

app.get('/api/cart', async (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Please login' });
  }

  try {
    const result = await pool.query(
      `SELECT * FROM cart WHERE user_id = $1 ORDER BY added_at DESC`,
      [req.session.userId]
    );
    res.json({ cart: result.rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/cart', async (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Please login' });
  }

  const { product_id, product_name, price, oldPrice, discount, image, emoji, category } = req.body;

  if (!product_id || !product_name) {
    return res.status(400).json({ error: 'Product details required' });
  }

  try {
    await pool.query(
      `INSERT INTO cart (user_id, product_id, product_name, price, oldPrice, discount, image, emoji, category)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (user_id, product_id) DO UPDATE SET
         product_name = EXCLUDED.product_name,
         price = EXCLUDED.price,
         oldPrice = EXCLUDED.oldPrice,
         discount = EXCLUDED.discount,
         image = EXCLUDED.image,
         emoji = EXCLUDED.emoji,
         category = EXCLUDED.category,
         added_at = CURRENT_TIMESTAMP`,
      [req.session.userId, product_id, product_name, price, oldPrice, discount, image, emoji, category]
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/cart/:product_id', async (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Please login' });
  }

  try {
    await pool.query(
      `DELETE FROM cart WHERE user_id = $1 AND product_id = $2`,
      [req.session.userId, req.params.product_id]
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/cart', async (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Please login' });
  }

  try {
    await pool.query(
      `DELETE FROM cart WHERE user_id = $1`,
      [req.session.userId]
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================
// ❤️ WISHLIST ROUTES (PostgreSQL)
// ============================================================

app.get('/api/wishlist', async (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Please login' });
  }

  try {
    const result = await pool.query(
      `SELECT * FROM wishlist WHERE user_id = $1 ORDER BY added_at DESC`,
      [req.session.userId]
    );
    res.json({ wishlist: result.rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/wishlist', async (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Please login' });
  }

  const { product_id, product_name, price, oldPrice, discount, image, emoji, category } = req.body;

  if (!product_id || !product_name) {
    return res.status(400).json({ error: 'Product details required' });
  }

  try {
    await pool.query(
      `INSERT INTO wishlist (user_id, product_id, product_name, price, oldPrice, discount, image, emoji, category)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (user_id, product_id) DO UPDATE SET
         product_name = EXCLUDED.product_name,
         price = EXCLUDED.price,
         oldPrice = EXCLUDED.oldPrice,
         discount = EXCLUDED.discount,
         image = EXCLUDED.image,
         emoji = EXCLUDED.emoji,
         category = EXCLUDED.category,
         added_at = CURRENT_TIMESTAMP`,
      [req.session.userId, product_id, product_name, price, oldPrice, discount, image, emoji, category]
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/wishlist/:product_id', async (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Please login' });
  }

  try {
    await pool.query(
      `DELETE FROM wishlist WHERE user_id = $1 AND product_id = $2`,
      [req.session.userId, req.params.product_id]
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================
// 📦 USER ORDERS (PostgreSQL)
// ============================================================

app.get('/api/orders', async (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Please login' });
  }

  try {
    const result = await pool.query(
      `SELECT * FROM orders WHERE user_id = $1 ORDER BY created_at DESC`,
      [req.session.userId]
    );

    const orders = result.rows.map(row => ({
      id: row.id,
      product_id: row.product_id,
      product_name: row.product_name,
      total: row.total,
      payment_method: row.payment_method,
      payment_id: row.payment_id,
      status: row.status,
      created_at: row.created_at,
      address: {
        name: row.address_name,
        phone: row.address_phone,
        house: row.address_house,
        area: row.address_area,
        pincode: row.address_pincode,
        city: row.address_city,
        state: row.address_state,
        country: row.address_country || 'IN'
      }
    }));

    res.json({ orders });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/orders/:id', async (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Please login' });
  }

  try {
    const result = await pool.query(
      `SELECT * FROM orders WHERE id = $1 AND user_id = $2`,
      [req.params.id, req.session.userId]
    );

    const row = result.rows[0];
    if (!row) {
      return res.status(404).json({ error: 'Order not found' });
    }

    res.json({
      order: {
        id: row.id,
        product_id: row.product_id,
        product_name: row.product_name,
        total: row.total,
        payment_method: row.payment_method,
        payment_id: row.payment_id,
        status: row.status,
        created_at: row.created_at,
        address: {
          name: row.address_name,
          phone: row.address_phone,
          house: row.address_house,
          area: row.address_area,
          pincode: row.address_pincode,
          city: row.address_city,
          state: row.address_state,
          country: row.address_country || 'IN'
        }
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/orders', async (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Please login' });
  }

  const { product_id, product_name, total, payment_method, payment_id, address } = req.body;

  if (!product_id || !product_name || !total) {
    return res.status(400).json({ error: 'Missing order details' });
  }

  try {
    await pool.query(
      `INSERT INTO orders (
        user_id, product_id, product_name, total, payment_method, payment_id,
        address_name, address_phone, address_house, address_area, address_pincode, address_city, address_state, address_country
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
      [
        req.session.userId,
        product_id,
        product_name,
        total,
        payment_method || 'Cash on Delivery',
        payment_id || null,
        address?.name || '',
        address?.phone || '',
        address?.house || '',
        address?.area || '',
        address?.pincode || '',
        address?.city || '',
        address?.state || '',
        address?.country || 'IN'
      ]
    );

    await pool.query(`DELETE FROM cart WHERE user_id = $1`, [req.session.userId]);

    res.json({ success: true });
  } catch (err) {
    console.error('❌ Order insert error:', err);
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/orders/:id/address', async (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Please login' });
  }

  const { address } = req.body;

  if (!address) {
    return res.status(400).json({ error: 'Address required' });
  }

  try {
    const result = await pool.query(
      `UPDATE orders SET
        address_name = $1, address_phone = $2, address_house = $3, address_area = $4,
        address_pincode = $5, address_city = $6, address_state = $7, address_country = $8
       WHERE id = $9 AND user_id = $10`,
      [
        address.name, address.phone, address.house, address.area,
        address.pincode, address.city, address.state, address.country || 'IN',
        req.params.id, req.session.userId
      ]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Order not found' });
    }

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/orders/:id/status', async (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Please login' });
  }

  const { status } = req.body;

  if (!status) {
    return res.status(400).json({ error: 'Status required' });
  }

  try {
    const result = await pool.query(
      `UPDATE orders SET status = $1 WHERE id = $2 AND user_id = $3`,
      [status, req.params.id, req.session.userId]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Order not found' });
    }

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/orders/:id', async (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Please login' });
  }

  try {
    const result = await pool.query(
      `DELETE FROM orders WHERE id = $1 AND user_id = $2`,
      [req.params.id, req.session.userId]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Order not found' });
    }

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================
// 💳 RAZORPAY ROUTES
// ============================================================

app.get('/api/get-key', (req, res) => {
  res.json({ key_id: process.env.RAZORPAY_KEY_ID });
});

app.post('/api/create-order', async (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Please login' });
  }

  const { amount, currency, receipt } = req.body;

  try {
    const options = {
      amount: Math.round(amount * 100),
      currency: currency || 'INR',
      receipt: receipt || 'order_' + Date.now(),
      payment_capture: 1
    };

    const order = await razorpay.orders.create(options);

    res.json({
      success: true,
      orderId: order.id,
      amount: order.amount,
      currency: order.currency
    });
  } catch (err) {
    console.error('❌ Razorpay error:', err);
    res.status(500).json({
      success: false,
      error: err.error?.description || err.message
    });
  }
});

app.post('/api/verify-payment', async (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Please login' });
  }

  const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;

  try {
    const body = razorpay_order_id + '|' + razorpay_payment_id;
    const expectedSignature = crypto
      .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
      .update(body.toString())
      .digest('hex');

    if (expectedSignature === razorpay_signature) {
      res.json({ success: true, payment_id: razorpay_payment_id });
    } else {
      res.status(400).json({ error: 'Invalid signature' });
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================
// 🔐 ADMIN ROUTES (PostgreSQL)
// ============================================================

function requireAdmin(req, res, next) {
  if (req.session && req.session.isAdmin === true) {
    return next();
  }
  return res.status(401).json({ error: 'Admin login required' });
}

app.post('/api/admin/login', (req, res) => {
  const { username, password } = req.body || {};

  if (!process.env.ADMIN_USERNAME || !process.env.ADMIN_PASSWORD) {
    return res.status(500).json({
      error: 'Admin credentials are not configured in .env'
    });
  }

  if (username === process.env.ADMIN_USERNAME && password === process.env.ADMIN_PASSWORD) {
    req.session.isAdmin = true;
    req.session.adminUsername = username;
    return res.json({ success: true, username });
  }

  return res.status(401).json({ error: 'Invalid username or password' });
});

app.get('/api/admin/check', (req, res) => {
  res.json({
    success: true,
    isAdmin: !!(req.session && req.session.isAdmin),
    username: req.session?.adminUsername || null
  });
});

app.post('/api/admin/logout', requireAdmin, (req, res) => {
  req.session.isAdmin = false;
  req.session.adminUsername = null;
  res.json({ success: true });
});

app.get('/api/users', requireAdmin, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, name, email, phone, country, currency, created_at FROM users ORDER BY id DESC`
    );
    res.json({ users: result.rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/orders', requireAdmin, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT orders.*, users.name AS user_name, users.email AS user_email, users.phone AS user_phone
       FROM orders
       LEFT JOIN users ON users.id = orders.user_id
       ORDER BY orders.created_at DESC`
    );
    res.json({ orders: result.rows });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/admin/orders/:id/status', requireAdmin, async (req, res) => {
  const { status } = req.body || {};
  const allowed = ['Pending', 'Confirmed', 'Packed', 'Shipped', 'Delivered', 'Cancelled'];

  if (!allowed.includes(status)) {
    return res.status(400).json({ error: 'Invalid order status' });
  }

  try {
    const result = await pool.query(
      `UPDATE orders SET status = $1 WHERE id = $2`,
      [status, req.params.id]
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Order not found' });
    }
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/admin/products', requireAdmin, async (req, res) => {
  const { name, category, price, oldPrice, discount, rating, reviews, emoji, description, image, images } = req.body || {};

  if (!name || !category || price === undefined || price === '') {
    return res.status(400).json({ error: 'Name, category and price are required' });
  }

  const mainImage = image || '';
  const imagesJson = images && images.length ? JSON.stringify(images) : null;

  try {
    const result = await pool.query(
      `INSERT INTO products (name, category, price, oldPrice, discount, rating, reviews, emoji, description, image, images)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
      [
        String(name).trim(),
        String(category).trim(),
        Number(price),
        Number(oldPrice) || Number(price),
        String(discount || '').trim(),
        Number(rating) || 4.0,
        Number(reviews) || 0,
        String(emoji || '').trim(),
        String(description || '').trim(),
        mainImage,
        imagesJson
      ]
    );
    console.log('✅ Product added with ID:', result.rows[0].id);
    res.json({ success: true, id: result.rows[0].id });
  } catch (err) {
    console.error('❌ Error adding product:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/admin/products/:id', requireAdmin, async (req, res) => {
  const { name, category, price, oldPrice, discount, rating, reviews, emoji, description, image, images } = req.body || {};

  if (!name || !category || price === undefined || price === '') {
    return res.status(400).json({ error: 'Name, category and price are required' });
  }

  const mainImage = image || '';
  const imagesJson = images && images.length ? JSON.stringify(images) : null;

  try {
    const result = await pool.query(
      `UPDATE products SET
        name = $1, category = $2, price = $3, oldPrice = $4, discount = $5,
        rating = $6, reviews = $7, emoji = $8, description = $9, image = $10, images = $11
       WHERE id = $12`,
      [
        String(name).trim(),
        String(category).trim(),
        Number(price),
        Number(oldPrice) || Number(price),
        String(discount || '').trim(),
        Number(rating) || 4.0,
        Number(reviews) || 0,
        String(emoji || '').trim(),
        String(description || '').trim(),
        mainImage,
        imagesJson,
        req.params.id
      ]
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Product not found' });
    }
    res.json({ success: true });
  } catch (err) {
    console.error('❌ Error updating product:', err.message);
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/admin/products/:id', requireAdmin, async (req, res) => {
  try {
    const result = await pool.query(
      `DELETE FROM products WHERE id = $1`,
      [req.params.id]
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'Product not found' });
    }
    console.log('🗑️ Product deleted:', req.params.id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ============================================================
// 🌐 SERVE FRONTEND
// ============================================================

app.use(express.static(path.join(__dirname, 'public')));

app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

app.get('/admin/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

app.use((req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'API route not found' });
  }
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// ============================================================
// 🚀 START SERVER
// ============================================================

app.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 NOVORA Server running on http://localhost:${PORT}`);
  console.log(`📱 Access from phone: http://<your-ip>:${PORT}`);
  console.log(`✅ All routes ready!`);
});
