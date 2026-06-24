const express = require('express');
const router = express.Router();
const { tablo, uuidv4 } = require('../db');
const { girisGerekli, mudurGerekli } = require('../middleware/auth');

const sar = fn => (req, res) => fn(req, res).catch(e => { console.error('[departman]', e); res.status(500).json({ hata: 'Sunucu hatası' }); });

router.get('/departmanlar', girisGerekli, sar(async (req, res) => {
  const liste = (await tablo('departmanlar').hepsi()).filter(d => d.aktif);
  res.json(liste);
}));

router.post('/departmanlar', mudurGerekli, sar(async (req, res) => {
  const { ad } = req.body;
  if (!ad) return res.status(400).json({ hata: 'Departman adı zorunlu' });
  if (await tablo('departmanlar').bulAlan('ad', ad)) return res.status(400).json({ hata: 'Bu departman zaten var' });
  const dep = { id: uuidv4(), ad, aktif: true, olusturma_tarihi: new Date().toISOString() };
  await tablo('departmanlar').ekle(dep);
  res.json({ basarili: true, id: dep.id });
}));

router.put('/departmanlar/:id', mudurGerekli, sar(async (req, res) => {
  const { ad, aktif } = req.body;
  const guncelleme = {};
  if (ad !== undefined) guncelleme.ad = ad;
  if (aktif !== undefined) guncelleme.aktif = !!aktif;
  await tablo('departmanlar').guncelle(req.params.id, guncelleme);
  res.json({ basarili: true });
}));

router.get('/departman-ozet', mudurGerekli, sar(async (req, res) => {
  const departmanlar = (await tablo('departmanlar').hepsi()).filter(d => d.aktif);
  const tumUyeler = await tablo('uyeler').hepsi();
  const tumKullanicilar = await tablo('kullanicilar').hepsi();
  const bugun = new Date(); bugun.setHours(0,0,0,0);
  function gun(t) { return Math.floor((bugun - new Date(t + 'T00:00:00')) / 86400000); }

  const ozet = departmanlar.map(dep => {
    const dep_uyeler = tumUyeler.filter(u => u.departman_id === dep.id);
    const aktif = dep_uyeler;
    const acil = aktif.filter(u => {
      const t = u.son_iletisim_tarihi || u.son_yatirim_tarihi;
      return gun(t) >= 5;
    }).length;
    const temsilci_sayisi = tumKullanicilar.filter(k => k.departman_id === dep.id && k.rol === 'temsilci' && k.aktif).length;

    return {
      id: dep.id, ad: dep.ad,
      toplam_uye: dep_uyeler.length,
      aktif_uye: aktif.length,
      acil,
      riskli: dep_uyeler.filter(u => u.riskli).length,
      temsilci_sayisi
    };
  });
  res.json(ozet);
}));

module.exports = router;
