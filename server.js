// ============================================================
// ✅ server.js - Complete NOVORA Backend with Razorpay
// ============================================================

require('dotenv').config();

const express = require('express');
const session = require('express-session');
const cors = require('cors');
const bodyParser = require('body-parser');
const { Pool } = require('pg');
const PgSession = require('connect-pg-simple')(session);
const path = require('path');
const Razorpay = require('razorpay');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 5000;

// ============================================================
// ✅ RENDER / PROXY
// ============================================================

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

const sessionStore = process.env.DATABASE_URL
  ? new PgSession({
      conString: process.env.DATABASE_URL,
      createTableIfMissing: true,
      tableName: 'user_sessions'
    })
  : undefined;

app.use(session({
  secret: process.env.SESSION_SECRET || 'novora_local_development_secret_change_me',
  resave: false,
  saveUninitialized: false,
  store: sessionStore,
  cookie: {
    maxAge: 24 * 60 * 60 * 1000,
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production'
  }
}));

// ============================================================
// ✅ CORS
// ============================================================

app.use((req, res, next) => {
  res.header('Access-Control-Allow-Credentials', 'true');
  res.header('Access-Control-Allow-Origin', req.headers.origin || '*');
  res.header(
    'Access-Control-Allow-Methods',
    'GET, POST, PUT, DELETE, OPTIONS'
  );
  res.header(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization'
  );

  if (req.method === 'OPTIONS') {
    return res.sendStatus(200);
  }

  next();
});

// ============================================================
// 💳 RAZORPAY
// ============================================================

const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID,
  key_secret: process.env.RAZORPAY_KEY_SECRET
});

console.log('✅ Razorpay initialized');

// ============================================================
// 🗄️ POSTGRESQL DATABASE
// ============================================================

if (!process.env.DATABASE_URL) {
  console.warn(
    '⚠️ DATABASE_URL is not set. Set it in Render Environment Variables or local .env.'
  );
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL
    ? { rejectUnauthorized: false }
    : false
});

pool.on('error', (err) => {
  console.error('❌ PostgreSQL pool error:', err.message);
});

// ============================================================
// 🔄 SQLITE STYLE QUERY COMPATIBILITY
// ============================================================

function normalizeSql(sql) {

  // PostgreSQL normally converts unquoted oldPrice to lowercase.
  // Keep oldPrice exactly as required by frontend/API.
  sql = sql.replace(/\boldPrice\b/g, '"oldPrice"');

  // Convert SQLite ? placeholders to PostgreSQL $1, $2...
  let index = 0;

  sql = sql.replace(/\?/g, () => `$${++index}`);

  // Convert SQLite INSERT OR REPLACE to PostgreSQL UPSERT.
  const replaceMatch = sql.match(
    /^INSERT OR REPLACE INTO\s+(cart|wishlist)\s*\(([^)]+)\)\s*VALUES\s*\(([^)]+)\)\s*$/is
  );

  if (replaceMatch) {

    const table = replaceMatch[1];

    const columns = replaceMatch[2]
      .split(',')
      .map(x => x.trim());

    const updateColumns = columns.filter(
      c => c !== 'user_id' && c !== 'product_id'
    );

    const updates = updateColumns
      .map(c => `${c} = EXCLUDED.${c}`)
      .join(', ');

    sql =
      `INSERT INTO ${table} (${columns.join(', ')}) ` +
      `VALUES (${replaceMatch[3]}) ` +
      `ON CONFLICT (user_id, product_id) ` +
      `DO UPDATE SET ${updates}`;
  }

  return sql;
}

// ============================================================
// ✅ DATABASE WRAPPER
// ============================================================

const db = {

  run(sql, params = [], callback = () => {}) {

    const normalized = normalizeSql(sql);

    const wantsInsertId =
      /^INSERT\s+/i.test(normalized) &&
      !/\bRETURNING\b/i.test(normalized);

    const query = wantsInsertId
      ? `${normalized} RETURNING id`
      : normalized;

    pool.query(query, params)
      .then(result => {

        const context = {
          lastID: result.rows?.[0]?.id ?? null,
          changes: result.rowCount || 0
        };

        callback.call(context, null);
      })
      .catch(err => {

        callback.call(
          {
            lastID: null,
            changes: 0
          },
          err
        );
      });
  },

  get(sql, params = [], callback = () => {}) {

    pool.query(
      normalizeSql(sql),
      params
    )
      .then(result => {
        callback(null, result.rows[0]);
      })
      .catch(err => {
        callback(err);
      });
  },

  all(sql, params = [], callback = () => {}) {

    pool.query(
      normalizeSql(sql),
      params
    )
      .then(result => {
        callback(null, result.rows);
      })
      .catch(err => {
        callback(err);
      });
  }
};

// ============================================================
// 🗄️ DATABASE INITIALIZATION
// ============================================================

async function initDatabase() {

  if (!process.env.DATABASE_URL) {
    throw new Error(
      'DATABASE_URL is required. Create a PostgreSQL database on Render and add its Internal Database URL to the web service.'
    );
  }

  // ==========================================================
  // USERS
  // ==========================================================

  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      phone TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // ==========================================================
  // PRODUCTS
  // ==========================================================

  await pool.query(`
    CREATE TABLE IF NOT EXISTS products (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      price DOUBLE PRECISION NOT NULL,
      "oldPrice" DOUBLE PRECISION NOT NULL,
      discount TEXT,
      rating DOUBLE PRECISION DEFAULT 4.0,
      reviews INTEGER DEFAULT 0,
      image TEXT,
      emoji TEXT,
      description TEXT,
      images TEXT
    )
  `);

  // ==========================================================
  // ORDERS
  // ==========================================================

  await pool.query(`
    CREATE TABLE IF NOT EXISTS orders (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id),
      product_id INTEGER NOT NULL,
      product_name TEXT NOT NULL,
      total DOUBLE PRECISION NOT NULL,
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
      status TEXT DEFAULT 'Pending',
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // ==========================================================
  // CART
  // ==========================================================

  await pool.query(`
    CREATE TABLE IF NOT EXISTS cart (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id),
      product_id INTEGER NOT NULL,
      product_name TEXT NOT NULL,
      price DOUBLE PRECISION NOT NULL,
      "oldPrice" DOUBLE PRECISION NOT NULL,
      discount TEXT,
      image TEXT,
      emoji TEXT,
      category TEXT,
      added_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(user_id, product_id)
    )
  `);

  // ==========================================================
  // WISHLIST
  // ==========================================================

  await pool.query(`
    CREATE TABLE IF NOT EXISTS wishlist (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id),
      product_id INTEGER NOT NULL,
      product_name TEXT NOT NULL,
      price DOUBLE PRECISION NOT NULL,
      "oldPrice" DOUBLE PRECISION NOT NULL,
      discount TEXT,
      image TEXT,
      emoji TEXT,
      category TEXT,
      added_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(user_id, product_id)
    )
  `);

  // ==========================================================
  // DEFAULT PRODUCTS
  // ==========================================================

  const countResult = await pool.query(
    'SELECT COUNT(*)::int AS count FROM products'
  );

  if (countResult.rows[0].count === 0) {

    const products = [

      [
        "Wireless Pro Earbuds",
        "Electronics",
        278,
        304,
        "9% OFF",
        4.1,
        128,
        "https://images.unsplash.com/photo-1606220945770-b5b6c2c55bf1?auto=format&fit=crop&w=600&q=80",
        "🎧",
        null,
        null
      ],

      [
        "Smart Fitness Band",
        "Electronics",
        499,
        799,
        "38% OFF",
        4.0,
        112,
        "https://images.unsplash.com/photo-1575311373937-040b8e1fd5b6?auto=format&fit=crop&w=600&q=80",
        "⌚",
        null,
        null
      ],

      [
        "Premium Cotton T-Shirt",
        "Fashion",
        349,
        499,
        "30% OFF",
        4.0,
        84,
        "https://images.unsplash.com/photo-1521572163474-6864f9cf17ab?auto=format&fit=crop&w=600&q=80",
        "👕",
        null,
        null
      ],

      [
        "Noise-Cancelling Headphones",
        "Electronics",
        1299,
        1999,
        "35% OFF",
        4.6,
        203,
        "https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=600&q=80",
        "🎧",
        null,
        null
      ],

      [
        "Smart LED Bulb",
        "Home",
        399,
        799,
        "50% OFF",
        4.3,
        156,
        "https://images.unsplash.com/photo-1550989460-0adf9ea622e2?auto=format&fit=crop&w=600&q=80",
        "💡",
        null,
        null
      ],

      [
        "Leather Backpack",
        "Accessories",
        899,
        1499,
        "40% OFF",
        4.4,
        89,
        "https://images.unsplash.com/photo-1553062407-98eeb64c6a62?auto=format&fit=crop&w=600&q=80",
        "🎒",
        null,
        null
      ],

      [
        "Aviator Sunglasses",
        "Fashion",
        499,
        999,
        "50% OFF",
        4.2,
        67,
        "https://images.unsplash.com/photo-1511499767150-a48a237f0083?auto=format&fit=crop&w=600&q=80",
        "🕶️",
        null,
        null
      ],

      [
        "Wireless Mouse",
        "Electronics",
        299,
        599,
        "50% OFF",
        4.0,
        45,
        "https://images.unsplash.com/photo-1527864550417-7fd91fc51a46?auto=format&fit=crop&w=600&q=80",
        "🖱️",
        null,
        null
      ],

      [
        "Premium Perfume",
        "Beauty",
        699,
        1299,
        "46% OFF",
        4.7,
        234,
        "https://images.unsplash.com/photo-1523293182086-7651a899d37f?auto=format&fit=crop&w=600&q=80",
        "🌸",
        null,
        null
      ],

      [
        "Coffee Mug Set",
        "Home",
        249,
        499,
        "50% OFF",
        4.1,
        78,
        "https://images.unsplash.com/photo-1514228742587-6b1558fcca3d?auto=format&fit=crop&w=600&q=80",
        "☕",
        null,
        null
      ],

      [
        "Fitness Water Bottle",
        "Sports",
        199,
        399,
        "50% OFF",
        4.3,
        112,
        "https://images.unsplash.com/photo-1602143407151-7111542de6e8?auto=format&fit=crop&w=600&q=80",
        "💧",
        null,
        null
      ],

      [
        "Cotton Bed Sheets",
        "Home",
        599,
        1199,
        "50% OFF",
        4.0,
        56,
        "https://images.unsplash.com/photo-1522771739844-6a9f6d5f14af?auto=format&fit=crop&w=600&q=80",
        "🛏️",
        null,
        null
      ],

      [
        "Organic Grocery Kit",
        "Grocery",
        499,
        799,
        "38% OFF",
        4.5,
        89,
        "https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=600&q=80",
        "🌿",
        null,
        null
      ],

      [
        "Building Blocks Toy",
        "Toys",
        299,
        499,
        "40% OFF",
        4.6,
        145,
        "https://images.unsplash.com/photo-1587654780291-39c9404d746b?auto=format&fit=crop&w=600&q=80",
        "🧱",
        null,
        null
      ],

      [
        "Yoga Mat",
        "Sports",
        399,
        699,
        "43% OFF",
        4.2,
        67,
        "https://images.unsplash.com/photo-1601925260368-ae2f83cf8b7f?auto=format&fit=crop&w=600&q=80",
        "🧘",
        null,
        null
      ],

      [
        "Novel Book Set",
        "Books",
        499,
        799,
        "38% OFF",
        4.8,
        156,
        "https://images.unsplash.com/photo-1495446815901-a7297e633e8d?auto=format&fit=crop&w=600&q=80",
        "📚",
        null,
        null
      ],

      [
        "Car Phone Holder",
        "Auto",
        299,
        499,
        "40% OFF",
        4.1,
        78,
        "https://images.unsplash.com/photo-1503376780353-7e6692767b70?auto=format&fit=crop&w=600&q=80",
        "🚗",
        null,
        null
      ]
    ];

    for (const product of products) {

      await pool.query(
        `INSERT INTO products
        (name, category, price, "oldPrice", discount, rating, reviews, image, emoji, description, images)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        product
      );
    }

    console.log('✅ Default products inserted');
  }

  console.log('✅ PostgreSQL database ready');
}

// ============================================================
// 👤 AUTH - REGISTER
// ============================================================

app.post('/api/auth/register', (req, res) => {

  console.log('📝 Registration attempt:', req.body);

  const {
    name,
    email,
    phone,
    password
  } = req.body;

  if (
    !name ||
    !email ||
    !phone ||
    !password ||
    password.length < 6
  ) {
    return res.status(400).json({
      error: 'All fields required (password min 6 chars)'
    });
  }

  db.run(
    `INSERT INTO users
     (name, email, phone, password)
     VALUES (?, ?, ?, ?)`,
    [
      name,
      email,
      phone,
      password
    ],
    function (err) {

      if (err) {

        console.error(
          '❌ Registration error:',
          err.message
        );

        if (
          err.message.includes('UNIQUE') ||
          err.message.includes('duplicate key')
        ) {
          return res.status(400).json({
            error: 'Email or phone already registered'
          });
        }

        return res.status(500).json({
          error: err.message
        });
      }

      req.session.userId = this.lastID;

      req.session.user = {
        id: this.lastID,
        name,
        email,
        phone
      };

      console.log(
        '✅ User registered:',
        name
      );

      res.json({
        success: true,
        user: req.session.user
      });
    }
  );
});

// ============================================================
// 🔐 AUTH - LOGIN
// ============================================================

app.post('/api/auth/login', (req, res) => {

  console.log(
    '🔐 Login attempt:',
    req.body.emailPhone
  );

  const {
    emailPhone,
    password
  } = req.body;

  if (!emailPhone || !password) {
    return res.status(400).json({
      error: 'All fields required'
    });
  }

  db.get(
    `SELECT *
     FROM users
     WHERE email = ? OR phone = ?`,
    [
      emailPhone,
      emailPhone
    ],
    (err, user) => {

      if (err) {
        return res.status(500).json({
          error: err.message
        });
      }

      if (!user) {
        return res.status(401).json({
          error: 'Invalid credentials'
        });
      }

      if (user.password !== password) {
        return res.status(401).json({
          error: 'Invalid credentials'
        });
      }

      req.session.userId = user.id;

      req.session.user = {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone
      };

      console.log(
        '✅ User logged in:',
        user.name
      );

      res.json({
        success: true,
        user: req.session.user
      });
    }
  );
});

// ============================================================
// 👤 AUTH - CURRENT USER
// ============================================================

app.get('/api/auth/me', (req, res) => {

  if (!req.session.userId) {
    return res.json({
      user: null
    });
  }

  db.get(
    `SELECT id, name, email, phone
     FROM users
     WHERE id = ?`,
    [
      req.session.userId
    ],
    (err, user) => {

      if (err || !user) {
        return res.json({
          user: null
        });
      }

      req.session.user = user;

      res.json({
        user
      });
    }
  );
});

// ============================================================
// 🚪 LOGOUT
// ============================================================

app.post('/api/auth/logout', (req, res) => {

  req.session.destroy(() => {
    res.json({
      success: true
    });
  });
});

// ============================================================
// 🛍️ PRODUCTS
// ============================================================

app.get('/api/products', (req, res) => {

  db.all(
    `SELECT *
     FROM products
     ORDER BY id`,
    (err, rows) => {

      if (err) {
        return res.status(500).json({
          error: err.message
        });
      }

      res.json({
        products: rows
      });
    }
  );
});

// ============================================================
// 🛒 CART - GET
// ============================================================

app.get('/api/cart', (req, res) => {

  if (!req.session.userId) {
    return res.status(401).json({
      error: 'Please login'
    });
  }

  db.all(
    `SELECT *
     FROM cart
     WHERE user_id = ?
     ORDER BY added_at DESC`,
    [
      req.session.userId
    ],
    (err, rows) => {

      if (err) {
        return res.status(500).json({
          error: err.message
        });
      }

      res.json({
        cart: rows
      });
    }
  );
});

// ============================================================
// 🛒 CART - ADD
// ============================================================

app.post('/api/cart', (req, res) => {

  if (!req.session.userId) {
    return res.status(401).json({
      error: 'Please login'
    });
  }

  const {
    product_id,
    product_name,
    price,
    oldPrice,
    discount,
    image,
    emoji,
    category
  } = req.body;

  if (!product_id || !product_name) {
    return res.status(400).json({
      error: 'Product details required'
    });
  }

  db.run(
    `INSERT OR REPLACE INTO cart
     (
       user_id,
       product_id,
       product_name,
       price,
       oldPrice,
       discount,
       image,
       emoji,
       category
     )
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      req.session.userId,
      product_id,
      product_name,
      price,
      oldPrice,
      discount,
      image,
      emoji,
      category
    ],
    function (err) {

      if (err) {
        return res.status(500).json({
          error: err.message
        });
      }

      res.json({
        success: true,
        id: this.lastID
      });
    }
  );
});

// ============================================================
// 🛒 CART - DELETE ONE
// ============================================================

app.delete('/api/cart/:product_id', (req, res) => {

  if (!req.session.userId) {
    return res.status(401).json({
      error: 'Please login'
    });
  }

  db.run(
    `DELETE FROM cart
     WHERE user_id = ?
     AND product_id = ?`,
    [
      req.session.userId,
      req.params.product_id
    ],
    function (err) {

      if (err) {
        return res.status(500).json({
          error: err.message
        });
      }

      res.json({
        success: true
      });
    }
  );
});

// ============================================================
// 🛒 CART - CLEAR
// ============================================================

app.delete('/api/cart', (req, res) => {

  if (!req.session.userId) {
    return res.status(401).json({
      error: 'Please login'
    });
  }

  db.run(
    `DELETE FROM cart
     WHERE user_id = ?`,
    [
      req.session.userId
    ],
    function (err) {

      if (err) {
        return res.status(500).json({
          error: err.message
        });
      }

      res.json({
        success: true
      });
    }
  );
});

// ============================================================
// ❤️ WISHLIST - GET
// ============================================================

app.get('/api/wishlist', (req, res) => {

  if (!req.session.userId) {
    return res.status(401).json({
      error: 'Please login'
    });
  }

  db.all(
    `SELECT *
     FROM wishlist
     WHERE user_id = ?
     ORDER BY added_at DESC`,
    [
      req.session.userId
    ],
    (err, rows) => {

      if (err) {
        return res.status(500).json({
          error: err.message
        });
      }

      res.json({
        wishlist: rows
      });
    }
  );
});

// ============================================================
// ❤️ WISHLIST - ADD
// ============================================================

app.post('/api/wishlist', (req, res) => {

  if (!req.session.userId) {
    return res.status(401).json({
      error: 'Please login'
    });
  }

  const {
    product_id,
    product_name,
    price,
    oldPrice,
    discount,
    image,
    emoji,
    category
  } = req.body;

  if (!product_id || !product_name) {
    return res.status(400).json({
      error: 'Product details required'
    });
  }

  db.run(
    `INSERT OR REPLACE INTO wishlist
     (
       user_id,
       product_id,
       product_name,
       price,
       oldPrice,
       discount,
       image,
       emoji,
       category
     )
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      req.session.userId,
      product_id,
      product_name,
      price,
      oldPrice,
      discount,
      image,
      emoji,
      category
    ],
    function (err) {

      if (err) {
        return res.status(500).json({
          error: err.message
        });
      }

      res.json({
        success: true,
        id: this.lastID
      });
    }
  );
});

// ============================================================
// ❤️ WISHLIST - DELETE
// ============================================================

app.delete('/api/wishlist/:product_id', (req, res) => {

  if (!req.session.userId) {
    return res.status(401).json({
      error: 'Please login'
    });
  }

  db.run(
    `DELETE FROM wishlist
     WHERE user_id = ?
     AND product_id = ?`,
    [
      req.session.userId,
      req.params.product_id
    ],
    function (err) {

      if (err) {
        return res.status(500).json({
          error: err.message
        });
      }

      res.json({
        success: true
      });
    }
  );
});

// ============================================================
// 📦 USER ORDERS - GET ALL
// ============================================================

app.get('/api/orders', (req, res) => {

  if (!req.session.userId) {
    return res.status(401).json({
      error: 'Please login'
    });
  }

  db.all(
    `SELECT *
     FROM orders
     WHERE user_id = ?
     ORDER BY created_at DESC`,
    [
      req.session.userId
    ],
    (err, rows) => {

      if (err) {
        return res.status(500).json({
          error: err.message
        });
      }

      const orders = rows.map(row => ({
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
          state: row.address_state
        }
      }));

      res.json({
        orders
      });
    }
  );
});

// ============================================================
// 📦 USER ORDER - GET ONE
// ============================================================

app.get('/api/orders/:id', (req, res) => {

  if (!req.session.userId) {
    return res.status(401).json({
      error: 'Please login'
    });
  }

  db.get(
    `SELECT *
     FROM orders
     WHERE id = ?
     AND user_id = ?`,
    [
      req.params.id,
      req.session.userId
    ],
    (err, row) => {

      if (err) {
        return res.status(500).json({
          error: err.message
        });
      }

      if (!row) {
        return res.status(404).json({
          error: 'Order not found'
        });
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
            state: row.address_state
          }
        }
      });
    }
  );
});

// ============================================================
// 📦 CREATE ORDER
// ============================================================

app.post('/api/orders', (req, res) => {

  if (!req.session.userId) {
    return res.status(401).json({
      error: 'Please login'
    });
  }

  const {
    product_id,
    product_name,
    total,
    payment_method,
    payment_id,
    address
  } = req.body;

  if (!product_id || !product_name || !total) {
    return res.status(400).json({
      error: 'Missing order details'
    });
  }

  db.run(
    `INSERT INTO orders
     (
       user_id,
       product_id,
       product_name,
       total,
       payment_method,
       payment_id,
       address_name,
       address_phone,
       address_house,
       address_area,
       address_pincode,
       address_city,
       address_state
     )
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      address?.state || ''
    ],
    function (err) {

      if (err) {

        console.error(
          '❌ Order insert error:',
          err
        );

        return res.status(500).json({
          error: err.message
        });
      }

      // Clear cart after successful order.
      db.run(
        `DELETE FROM cart WHERE user_id = ?`,
        [
          req.session.userId
        ]
      );

      res.json({
        success: true,
        orderId: this.lastID
      });
    }
  );
});

// ============================================================
// 📍 UPDATE ORDER ADDRESS
// ============================================================

app.put('/api/orders/:id/address', (req, res) => {

  if (!req.session.userId) {
    return res.status(401).json({
      error: 'Please login'
    });
  }

  const {
    address
  } = req.body;

  if (!address) {
    return res.status(400).json({
      error: 'Address required'
    });
  }

  db.run(
    `UPDATE orders SET
       address_name = ?,
       address_phone = ?,
       address_house = ?,
       address_area = ?,
       address_pincode = ?,
       address_city = ?,
       address_state = ?
     WHERE id = ?
     AND user_id = ?`,
    [
      address.name,
      address.phone,
      address.house,
      address.area,
      address.pincode,
      address.city,
      address.state,
      req.params.id,
      req.session.userId
    ],
    function (err) {

      if (err) {
        return res.status(500).json({
          error: err.message
        });
      }

      if (this.changes === 0) {
        return res.status(404).json({
          error: 'Order not found'
        });
      }

      res.json({
        success: true
      });
    }
  );
});

// ============================================================
// 📦 UPDATE USER ORDER STATUS
// ============================================================

app.put('/api/orders/:id/status', (req, res) => {

  if (!req.session.userId) {
    return res.status(401).json({
      error: 'Please login'
    });
  }

  const {
    status
  } = req.body;

  if (!status) {
    return res.status(400).json({
      error: 'Status required'
    });
  }

  db.run(
    `UPDATE orders
     SET status = ?
     WHERE id = ?
     AND user_id = ?`,
    [
      status,
      req.params.id,
      req.session.userId
    ],
    function (err) {

      if (err) {
        return res.status(500).json({
          error: err.message
        });
      }

      if (this.changes === 0) {
        return res.status(404).json({
          error: 'Order not found'
        });
      }

      res.json({
        success: true
      });
    }
  );
});

// ============================================================
// 🗑️ DELETE USER ORDER
// ============================================================

app.delete('/api/orders/:id', (req, res) => {

  if (!req.session.userId) {
    return res.status(401).json({
      error: 'Please login'
    });
  }

  db.run(
    `DELETE FROM orders
     WHERE id = ?
     AND user_id = ?`,
    [
      req.params.id,
      req.session.userId
    ],
    function (err) {

      if (err) {
        return res.status(500).json({
          error: err.message
        });
      }

      if (this.changes === 0) {
        return res.status(404).json({
          error: 'Order not found'
        });
      }

      res.json({
        success: true
      });
    }
  );
});

// ============================================================
// 💳 RAZORPAY - GET KEY
// ============================================================

app.get('/api/get-key', (req, res) => {

  res.json({
    key_id: process.env.RAZORPAY_KEY_ID
  });
});

// ============================================================
// 💳 RAZORPAY - CREATE ORDER
// ============================================================

app.post('/api/create-order', async (req, res) => {

  if (!req.session.userId) {
    return res.status(401).json({
      error: 'Please login'
    });
  }

  const {
    amount,
    currency,
    receipt
  } = req.body;

  try {

    const options = {
      amount: Math.round(amount * 100),
      currency: currency || 'INR',
      receipt: receipt || 'order_' + Date.now(),
      payment_capture: 1
    };

    const order =
      await razorpay.orders.create(options);

    res.json({
      success: true,
      orderId: order.id,
      amount: order.amount,
      currency: order.currency
    });

  } catch (err) {

    console.error(
      '❌ Razorpay error:',
      err
    );

    res.status(500).json({
      success: false,
      error:
        err.error?.description ||
        err.message
    });
  }
});

// ============================================================
// 💳 RAZORPAY - VERIFY PAYMENT
// ============================================================

app.post('/api/verify-payment', async (req, res) => {

  if (!req.session.userId) {
    return res.status(401).json({
      error: 'Please login'
    });
  }

  const {
    razorpay_order_id,
    razorpay_payment_id,
    razorpay_signature
  } = req.body;

  try {

    const body =
      razorpay_order_id +
      '|' +
      razorpay_payment_id;

    const expectedSignature =
      crypto
        .createHmac(
          'sha256',
          process.env.RAZORPAY_KEY_SECRET
        )
        .update(body.toString())
        .digest('hex');

    if (
      expectedSignature ===
      razorpay_signature
    ) {

      return res.json({
        success: true,
        payment_id:
          razorpay_payment_id
      });
    }

    return res.status(400).json({
      error: 'Invalid signature'
    });

  } catch (err) {

    return res.status(500).json({
      error: err.message
    });
  }
});

// ============================================================
// 🔐 ADMIN AUTH
// ============================================================

function requireAdmin(req, res, next) {

  if (
    req.session &&
    req.session.isAdmin === true
  ) {
    return next();
  }

  return res.status(401).json({
    error: 'Admin login required'
  });
}

// ============================================================
// 🔐 ADMIN LOGIN
// ============================================================

app.post('/api/admin/login', (req, res) => {

  const {
    username,
    password
  } = req.body || {};

  if (
    !process.env.ADMIN_USERNAME ||
    !process.env.ADMIN_PASSWORD
  ) {

    return res.status(500).json({
      error:
        'Admin credentials are not configured in .env'
    });
  }

  if (
    username === process.env.ADMIN_USERNAME &&
    password === process.env.ADMIN_PASSWORD
  ) {

    req.session.isAdmin = true;
    req.session.adminUsername = username;

    return res.json({
      success: true,
      username
    });
  }

  return res.status(401).json({
    error: 'Invalid username or password'
  });
});

// ============================================================
// 🔐 ADMIN CHECK
// ============================================================

app.get('/api/admin/check', (req, res) => {

  res.json({
    success: true,
    isAdmin:
      !!(
        req.session &&
        req.session.isAdmin
      ),
    username:
      req.session?.adminUsername ||
      null
  });
});

// ============================================================
// 🔐 ADMIN LOGOUT
// ============================================================

app.post(
  '/api/admin/logout',
  requireAdmin,
  (req, res) => {

    req.session.isAdmin = false;
    req.session.adminUsername = null;

    res.json({
      success: true
    });
  }
);

// ============================================================
// 👥 ADMIN - USERS
// ============================================================

app.get(
  '/api/users',
  requireAdmin,
  (req, res) => {

    db.all(
      `SELECT id, name, email, phone, created_at
       FROM users
       ORDER BY id DESC`,
      (err, rows) => {

        if (err) {
          return res.status(500).json({
            error: err.message
          });
        }

        res.json({
          users: rows
        });
      }
    );
  }
);

// ============================================================
// 📦 ADMIN - ORDERS
// ============================================================

app.get(
  '/api/admin/orders',
  requireAdmin,
  (req, res) => {

    db.all(
      `SELECT
         orders.*,
         users.name AS user_name,
         users.email AS user_email,
         users.phone AS user_phone
       FROM orders
       LEFT JOIN users
         ON users.id = orders.user_id
       ORDER BY orders.created_at DESC`,
      (err, rows) => {

        if (err) {
          return res.status(500).json({
            error: err.message
          });
        }

        res.json({
          orders: rows
        });
      }
    );
  }
);

// ============================================================
// 📦 ADMIN - UPDATE ORDER STATUS
// ============================================================

app.put(
  '/api/admin/orders/:id/status',
  requireAdmin,
  (req, res) => {

    const {
      status
    } = req.body || {};

    const allowed = [
      'Pending',
      'Confirmed',
      'Packed',
      'Shipped',
      'Delivered',
      'Cancelled'
    ];

    if (!allowed.includes(status)) {
      return res.status(400).json({
        error: 'Invalid order status'
      });
    }

    db.run(
      `UPDATE orders
       SET status = ?
       WHERE id = ?`,
      [
        status,
        req.params.id
      ],
      function (err) {

        if (err) {
          return res.status(500).json({
            error: err.message
          });
        }

        if (this.changes === 0) {
          return res.status(404).json({
            error: 'Order not found'
          });
        }

        res.json({
          success: true
        });
      }
    );
  }
);

// ============================================================
// ➕ ADMIN - ADD PRODUCT
// ============================================================

app.post(
  '/api/admin/products',
  requireAdmin,
  (req, res) => {

    const {
      name,
      category,
      price,
      oldPrice,
      discount,
      rating,
      reviews,
      emoji,
      description,
      image,
      images
    } = req.body || {};

    if (
      !name ||
      !category ||
      price === undefined ||
      price === ''
    ) {
      return res.status(400).json({
        error:
          'Name, category and price are required'
      });
    }

    const mainImage = image || '';

    const imagesJson =
      images && images.length
        ? JSON.stringify(images)
        : null;

    db.run(
      `INSERT INTO products
       (
         name,
         category,
         price,
         oldPrice,
         discount,
         rating,
         reviews,
         emoji,
         description,
         image,
         images
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      ],
      function (err) {

        if (err) {

          console.error(
            '❌ Error adding product:',
            err.message
          );

          return res.status(500).json({
            error: err.message
          });
        }

        console.log(
          '✅ Product added with ID:',
          this.lastID
        );

        res.json({
          success: true,
          id: this.lastID
        });
      }
    );
  }
);

// ============================================================
// ✏️ ADMIN - UPDATE PRODUCT
// ============================================================

app.put(
  '/api/admin/products/:id',
  requireAdmin,
  (req, res) => {

    const {
      name,
      category,
      price,
      oldPrice,
      discount,
      rating,
      reviews,
      emoji,
      description,
      image,
      images
    } = req.body || {};

    if (
      !name ||
      !category ||
      price === undefined ||
      price === ''
    ) {
      return res.status(400).json({
        error:
          'Name, category and price are required'
      });
    }

    const mainImage = image || '';

    const imagesJson =
      images && images.length
        ? JSON.stringify(images)
        : null;

    db.run(
      `UPDATE products SET
        name = ?,
        category = ?,
        price = ?,
        oldPrice = ?,
        discount = ?,
        rating = ?,
        reviews = ?,
        emoji = ?,
        description = ?,
        image = ?,
        images = ?
       WHERE id = ?`,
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
      ],
      function (err) {

        if (err) {

          console.error(
            '❌ Error updating product:',
            err.message
          );

          return res.status(500).json({
            error: err.message
          });
        }

        if (this.changes === 0) {
          return res.status(404).json({
            error: 'Product not found'
          });
        }

        res.json({
          success: true
        });
      }
    );
  }
);

// ============================================================
// 🗑️ ADMIN - DELETE PRODUCT
// ============================================================

app.delete(
  '/api/admin/products/:id',
  requireAdmin,
  (req, res) => {

    db.run(
      `DELETE FROM products
       WHERE id = ?`,
      [
        req.params.id
      ],
      function (err) {

        if (err) {
          return res.status(500).json({
            error: err.message
          });
        }

        if (this.changes === 0) {
          return res.status(404).json({
            error: 'Product not found'
          });
        }

        console.log(
          '🗑️ Product deleted:',
          req.params.id
        );

        res.json({
          success: true
        });
      }
    );
  }
);

// ============================================================
// ❤️ HEALTH CHECK
// ============================================================

app.get('/health', (req, res) => {

  res.json({
    success: true,
    service: 'NOVORA',
    status: 'ok'
  });
});

// ============================================================
// 🌐 SERVE FRONTEND
// ============================================================

app.use(
  express.static(
    path.join(__dirname, 'public')
  )
);

app.get('/admin', (req, res) => {

  res.sendFile(
    path.join(
      __dirname,
      'public',
      'admin.html'
    )
  );
});

app.get('/admin/', (req, res) => {

  res.sendFile(
    path.join(
      __dirname,
      'public',
      'admin.html'
    )
  );
});

// ============================================================
// 🌐 SPA FALLBACK
// ============================================================

app.use((req, res) => {

  if (req.path.startsWith('/api/')) {
    return res.status(404).json({
      error: 'API route not found'
    });
  }

  res.sendFile(
    path.join(
      __dirname,
      'public',
      'index.html'
    )
  );
});

// ============================================================
// 🚀 START SERVER
// ============================================================

initDatabase()
  .then(() => {

    app.listen(
      PORT,
      '0.0.0.0',
      () => {

        console.log(
          `🚀 NOVORA Server running on port ${PORT}`
        );

        console.log(
          '✅ All routes ready!'
        );
      }
    );
  })
  .catch((err) => {

    console.error(
      '❌ Database initialization failed:',
      err.message
    );

    process.exit(1);
  });
