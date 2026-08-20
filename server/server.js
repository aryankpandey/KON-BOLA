require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const path = require('path');

const roomsRouter = require('./routes/rooms');
const messagesRouter = require('./routes/messages');
const { initSocket } = require('./socket');

const app = express();
const server = http.createServer(app);

// ── Socket.IO ────────────────────────────────────────────────────────────────
const io = new Server(server, {
  cors: {
    origin: process.env.CLIENT_URL || 'http://localhost:3000',
    methods: ['GET', 'POST']
  }
});

initSocket(io);

// ── Middleware ────────────────────────────────────────────────────────────────
app.use(cors({ origin: process.env.CLIENT_URL || 'http://localhost:3000' }));
app.use(express.json());

// Rate limiting — 100 requests per minute per IP
const limiter = rateLimit({
  windowMs: 60 * 1000,
  max: 100,
  message: { error: 'Too many requests. Please slow down.' }
});
app.use('/api', limiter);

// Serve static frontend files
app.use(express.static(path.join(__dirname, '..', 'public')));

// ── API Routes ────────────────────────────────────────────────────────────────
app.use('/api/rooms', roomsRouter);
app.use('/api/messages', messagesRouter);

// ── Config endpoint: exposes ONLY the public anon key to the frontend ─────────
// Never exposes SUPABASE_SERVICE_ROLE_KEY — that stays server-side only.
app.get('/api/config', (req, res) => {
  res.json({
    url: process.env.SUPABASE_URL || '',
    anonKey: process.env.SUPABASE_ANON_KEY || ''
  });
});

// ── Helper: inject __KB_CONFIG__ into an HTML file before serving ─────────────
// This avoids hardcoding keys into static files while keeping them off the URL.
const fs = require('fs');

function serveWithConfig(res, filePath) {
  fs.readFile(filePath, 'utf8', (err, html) => {
    if (err) return res.status(404).send('Not found');
    const configScript = `<script>
window.__KB_CONFIG__ = {
  url: ${JSON.stringify(process.env.SUPABASE_URL || '')},
  anonKey: ${JSON.stringify(process.env.SUPABASE_ANON_KEY || '')}
};
</script>`;
    // Inject just before </head>
    const injected = html.replace('</head>', configScript + '\n</head>');
    res.setHeader('Content-Type', 'text/html');
    res.send(injected);
  });
}

// ── Page Routes ───────────────────────────────────────────────────────────────
const pages = ['login', 'signup', 'dashboard', 'room'];
pages.forEach(page => {
  const filePath = path.join(__dirname, '..', 'public', `${page}.html`);
  app.get(`/${page}`, (req, res) => serveWithConfig(res, filePath));
  app.get(`/${page}.html`, (req, res) => serveWithConfig(res, filePath));
});

// Join by code link handler
app.get('/join/:code', (req, res) => {
  serveWithConfig(res, path.join(__dirname, '..', 'public', 'join.html'));
});

// Room route
app.get('/room/:code', (req, res) => {
  serveWithConfig(res, path.join(__dirname, '..', 'public', 'room.html'));
});

// Catch-all → index
app.get('*', (req, res) => {
  serveWithConfig(res, path.join(__dirname, '..', 'public', 'index.html'));
});

// ── Start ─────────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`\n🔮 KON-BOLA? running at http://localhost:${PORT}\n`);
});
