const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const { tablo, uuidv4 } = require('../db');
const { yoneticiGerekli, girisGerekli, personeliYonetebilir } = require('../middleware/auth');

const sar = fn => (req, res) => fn(req, res).catch(e => { console.error('[kullanicilar]', e); res.status(500).json({ hata: 'Sunucu hatası' }); });

router.get('/kullanicilar', yoneticiGerekli, sar(async (req, res) => {
  const k = req.session.kullanici;
  const depler = await tablo('departmanlar').hepsi();
  const depAd = id => { if (!id) return '—'; const d = depler.find(x => x.id === id); return d ? d.ad : '—'; };
  let liste = await tablo('kullanicilar').hepsi();
  if (k.rol === 'yonetici') liste = liste.filter(u => u.departman_id === k.departman_id);
  liste = liste.map(u => ({ ...u, sifre: undefined, departman_ad: depAd(u.departman_id) }));
  res.json(liste);
}));

router.post('/kullanicilar', yoneticiGerekli, sar(async (req, res) => {
  const k = req.session.kullanici;
  const { ad, kullanici_adi, sifre, rol } = req.body;
  let { departman_id } = req.body;
  if (!ad || !kullanici_adi || !sifre || !rol) return res.status(400).json({ hata: 'Tüm alanlar zorunlu' });
  if (await tablo('kullanicilar').bulAlan('kullanici_adi', kullanici_adi)) return res.status(400).json({ hata: 'Bu kullanıcı adı zaten kullanılıyor' });

  if (k.rol === 'yonetici') departman_id = k.departman_id;
  if (rol === 'mudur' && k.rol !== 'mudur') return res.status(403).json({ hata: 'Müdür rolü atayamazsınız' });
  if (rol === 'mudur') departman_id = null;

  const hash = bcrypt.hashSync(sifre, 10);
  const yeni = { id: uuidv4(), ad, kullanici_adi, sifre: hash, rol, departman_id: departman_id || null, aktif: true, olusturma_tarihi: new Date().toISOString() };
  await tablo('kullanicilar').ekle(yeni);
  res.json({ basarili: true, id: yeni.id });
}));

router.put('/kullanicilar/:id/sifre', girisGerekli, sar(async (req, res) => {
  const { yeni_sifre } = req.body;
  const k = req.session.kullanici;
  const hedef = await tablo('kullanicilar').bul(req.params.id);
  if (!hedef) return res.status(404).json({ hata: 'Kullanıcı bulunamadı' });

  const kendisi = req.params.id === k.id;
  if (!kendisi && !personeliYonetebilir(k, hedef)) return res.status(403).json({ hata: 'Bu kullanıcı üzerinde yetkiniz yok' });
  if (!yeni_sifre || !yeni_sifre.trim()) return res.status(400).json({ hata: 'Yeni şifre boş olamaz' });
  await tablo('kullanicilar').guncelle(req.params.id, { sifre: bcrypt.hashSync(yeni_sifre, 10) });
  res.json({ basarili: true });
}));

router.put('/kullanicilar/:id', yoneticiGerekli, sar(async (req, res) => {
  const k = req.session.kullanici;
  const hedef = await tablo('kullanicilar').bul(req.params.id);
  if (!hedef) return res.status(404).json({ hata: 'Kullanıcı bulunamadı' });
  if (!personeliYonetebilir(k, hedef)) return res.status(403).json({ hata: 'Bu kullanıcı üzerinde yetkiniz yok' });

  const { ad, kullanici_adi, rol, yeni_sifre } = req.body;
  let { departman_id } = req.body;
  if (!ad || !kullanici_adi) return res.status(400).json({ hata: 'Ad ve kullanıcı adı zorunlu' });

  const mevcutKadi = await tablo('kullanicilar').bulAlan('kullanici_adi', kullanici_adi);
  if (mevcutKadi && mevcutKadi.id !== req.params.id) return res.status(400).json({ hata: 'Bu kullanıcı adı zaten kullanılıyor' });
  if (rol === 'mudur' && k.rol !== 'mudur') return res.status(403).json({ hata: 'Müdür rolü atayamazsınız' });

  const guncellemeler = { ad, kullanici_adi, rol };
  if (k.rol === 'mudur' && departman_id !== undefined) guncellemeler.departman_id = departman_id || null;
  if (rol === 'mudur') guncellemeler.departman_id = null;
  if (yeni_sifre && yeni_sifre.trim()) guncellemeler.sifre = bcrypt.hashSync(yeni_sifre, 10);

  await tablo('kullanicilar').guncelle(req.params.id, guncellemeler);
  res.json({ basarili: true });
}));

router.put('/kullanicilar/:id/durum', yoneticiGerekli, sar(async (req, res) => {
  const k = req.session.kullanici;
  const hedef = await tablo('kullanicilar').bul(req.params.id);
  if (!hedef) return res.status(404).json({ hata: 'Kullanıcı bulunamadı' });
  if (!personeliYonetebilir(k, hedef)) return res.status(403).json({ hata: 'Bu kullanıcı üzerinde yetkiniz yok' });
  await tablo('kullanicilar').guncelle(req.params.id, { aktif: !!req.body.aktif });
  res.json({ basarili: true });
}));

router.delete('/kullanicilar/:id', yoneticiGerekli, sar(async (req, res) => {
  const k = req.session.kullanici;
  const hedef = await tablo('kullanicilar').bul(req.params.id);
  if (!hedef) return res.status(404).json({ hata: 'Kullanıcı bulunamadı' });
  if (hedef.kullanici_adi === 'admin' || hedef.kullanici_adi === 'mudur') return res.status(400).json({ hata: 'Bu hesap silinemez' });
  if (!personeliYonetebilir(k, hedef)) return res.status(403).json({ hata: 'Bu kullanıcı üzerinde yetkiniz yok' });
  await tablo('kullanicilar').sil(req.params.id);
  res.json({ basarili: true });
}));

router.get('/temsilciler', girisGerekli, sar(async (req, res) => {
  const k = req.session.kullanici;
  let liste = (await tablo('kullanicilar').nerede('rol', 'temsilci')).filter(u => u.aktif);
  if (k.rol === 'yonetici') liste = liste.filter(u => u.departman_id === k.departman_id);
  liste = liste.map(u => ({ id: u.id, ad: u.ad, departman_id: u.departman_id }));
  res.json(liste);
}));

module.exports = router;
