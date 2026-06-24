const express = require('express');
const router = express.Router();
const { tablo, sorgu, uuidv4, paraDegeri } = require('../db');
const { mudurGerekli } = require('../middleware/auth');

const sar = fn => (req, res) => fn(req, res).catch(e => { console.error('[arsiv]', e); res.status(500).json({ hata: 'Sunucu hatası' }); });

router.post('/arsiv/kapat', mudurGerekli, sar(async (req, res) => {
  const simdi = new Date();
  const ay_adi = simdi.toLocaleDateString('tr-TR', { year: 'numeric', month: 'long' });
  const ay_kodu = `${simdi.getFullYear()}-${String(simdi.getMonth() + 1).padStart(2, '0')}`;

  const uyeler = await tablo('uyeler').hepsi();
  const yatirimlar = await tablo('yatirimlar').hepsi();
  const islemler = await tablo('islemler').hepsi();
  const arama_loglari = await tablo('arama_loglari').hepsi();
  const kullanicilar = (await tablo('kullanicilar').hepsi()).map(k => ({ ...k, sifre: undefined }));

  const toplam_uye = uyeler.length;
  const riskli = uyeler.filter(u => u.riskli).length;
  const toplam_yatirim = yatirimlar.reduce((acc, y) => acc + (paraDegeri(y.miktar)), 0);

  const temsilci_ozet = kullanicilar
    .filter(k => k.rol === 'temsilci')
    .map(t => {
      const benim = uyeler.filter(u => u.temsilci_id === t.id);
      const benimIds = benim.map(u => u.id);
      const benim_yatirim = yatirimlar.filter(y => benimIds.includes(y.uye_id));
      const tutar = benim_yatirim.reduce((acc, y) => acc + (paraDegeri(y.miktar)), 0);
      return {
        ad: t.ad, kullanici_adi: t.kullanici_adi,
        toplam_uye: benim.length,
        riskli: benim.filter(u => u.riskli).length,
        yatirim_adedi: benim_yatirim.length,
        toplam_tutar: tutar
      };
    });

  const arsiv = {
    id: uuidv4(), ay_adi, ay_kodu,
    kapatma_tarihi: simdi.toISOString(),
    kapatan: req.session.kullanici.ad,
    ozet: { toplam_uye, riskli, toplam_yatirim, toplam_yatirim_adedi: yatirimlar.length },
    temsilci_ozet, uyeler, yatirimlar, islemler, arama_loglari
  };

  await tablo('arsivler').ekle(arsiv);

  await sorgu('DELETE FROM uyeler');
  await sorgu('DELETE FROM yatirimlar');
  await sorgu('DELETE FROM islemler');
  await sorgu('DELETE FROM arama_loglari');
  await sorgu('DELETE FROM cekimler');

  res.json({
    basarili: true,
    mesaj: `${ay_adi} arşivlendi. ${toplam_uye} üye, ${yatirimlar.length} yatırım kaydedildi.`,
    arsiv_id: arsiv.id
  });
}));

router.get('/arsiv', mudurGerekli, sar(async (req, res) => {
  const arsivler = (await tablo('arsivler').hepsi())
    .map(a => ({
      id: a.id, ay_adi: a.ay_adi, ay_kodu: a.ay_kodu,
      kapatma_tarihi: a.kapatma_tarihi, kapatan: a.kapatan,
      ozet: a.ozet, temsilci_ozet: a.temsilci_ozet
    }))
    .sort((a, b) => b.ay_kodu.localeCompare(a.ay_kodu));
  res.json(arsivler);
}));

router.get('/arsiv/:id', mudurGerekli, sar(async (req, res) => {
  const arsiv = await tablo('arsivler').bul(req.params.id);
  if (!arsiv) return res.status(404).json({ hata: 'Arşiv bulunamadı' });
  res.json(arsiv);
}));

router.get('/arsiv/:id/export', mudurGerekli, sar(async (req, res) => {
  const arsiv = await tablo('arsivler').bul(req.params.id);
  if (!arsiv) return res.status(404).json({ hata: 'Arşiv bulunamadı' });

  const kullanicilar = await tablo('kullanicilar').hepsi();

  const satirlar = arsiv.uyeler.map(u => {
    const temsilci = kullanicilar.find(k => k.id === u.temsilci_id);
    const uye_yatirimlar = arsiv.yatirimlar.filter(y => y.uye_id === u.id);
    const toplam = uye_yatirimlar.reduce((acc, y) => acc + (paraDegeri(y.miktar)), 0);
    return [
      u.ad, u.kullanici_adi || '', u.telefon || '',
      u.yatirim_miktari || '', u.son_yatirim_tarihi,
      u.riskli ? 'Riskli' : 'Normal',
      temsilci ? temsilci.ad : '',
      uye_yatirimlar.length, toplam,
      u.not || ''
    ].map(v => `"${String(v).replace(/"/g, '""')}"`).join(',');
  });

  const baslik = '"Ad Soyad","Kullanıcı Adı","Telefon","Son Yatırım","Yatırım Tarihi","Durum","Temsilci","Yatırım Sayısı","Toplam Tutar","Not"';
  const csv = '\uFEFF' + baslik + '\n' + satirlar.join('\n');

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${arsiv.ay_kodu}_arsiv.csv"`);
  res.send(csv);
}));

module.exports = router;
