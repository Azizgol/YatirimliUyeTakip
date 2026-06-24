const express = require('express');
const session = require('express-session');
const path = require('path');
const { hazirla } = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;

app.set('trust proxy', 1);

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

app.use(session({
  secret: process.env.SESSION_SECRET || 'crm-golbet-gizli-anahtar-degistir',
  resave: false,
  saveUninitialized: false,
  cookie: {
    maxAge: 8 * 60 * 60 * 1000,
    secure: process.env.SECURE_COOKIE === 'true'
  }
}));

app.use('/api', require('./routes/auth'));
app.use('/api', require('./routes/uyeler'));
app.use('/api', require('./routes/kullanicilar'));
app.use('/api', require('./routes/raporlar'));
app.use('/api', require('./routes/arsiv'));
app.use('/api', require('./routes/webhook'));
app.use('/api', require('./routes/departman'));
app.use('/api', require('./routes/toplu'));

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

hazirla()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`\n========================================`);
      console.log(`  Yatırımlı Üye Takip Sistemi: http://localhost:${PORT}`);
      console.log(`========================================\n`);
    });
  })
  .catch(err => {
    console.error('Veritabanı başlatılamadı:', err.message);
    process.exit(1);
  });
