const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const { tablo, uuidv4 } = require('../db');

const sar = fn => (req, res) => fn(req, res).catch(e => { console.error('[auth]', e); res.status(500).json({ hata: 'Sunucu hatası' }); });

router.post('/giris', sar(async (req, res) => {
  const { kullanici_adi, sifre } = req.body;
  if (!kullanici_adi || !sifre) return res.status(400).json({ hata: 'Gerekli alanlar eksik' });
  const kullanici = await tablo('kullanicilar').bulAlan('kullanici_adi', kullanici_adi);
  if (!kullanici || !kullanici.aktif || !bcrypt.compareSync(sifre, kullanici.sifre)) {
    await tablo('giris_loglari').ekle({ id: uuidv4(), kullanici_adi, basarili: false, tarih: new Date().toISOString(), ip: req.ip });
    return res.status(401).json({ hata: 'Kullanıcı adı veya şifre hatalı' });
  }
  await tablo('giris_loglari').ekle({ id: uuidv4(), kullanici_id: kullanici.id, kullanici_adi, kullanici_ad: kullanici.ad, basarili: true, tarih: new Date().toISOString(), ip: req.ip });
  const departman = kullanici.departman_id ? await tablo('departmanlar').bul(kullanici.departman_id) : null;
  req.session.kullanici = {
    id: kullanici.id, ad: kullanici.ad, rol: kullanici.rol, kullanici_adi: kullanici.kullanici_adi,
    departman_id: kullanici.departman_id || null,
    departman_ad: departman ? departman.ad : null
  };
  res.json({ basarili: true, kullanici: req.session.kullanici });
}));

router.post('/cikis', (req, res) => { req.session.destroy(); res.json({ basarili: true }); });

router.get('/ben', (req, res) => {
  if (!req.session.kullanici) return res.status(401).json({ giris: false });
  res.json({ giris: true, kullanici: req.session.kullanici });
});

module.exports = router;
