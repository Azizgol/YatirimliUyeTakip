const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
const { randomUUID: uuidv4 } = require('crypto');

const BAGLANTI = process.env.DATABASE_URL;

function sslAyari() {
  if (process.env.PGSSL === 'disable') return false;
  if (process.env.PGSSL === 'require') return { rejectUnauthorized: false };
  if (!BAGLANTI) return false;
  if (/localhost|127\.0\.0\.1|\.railway\.internal/.test(BAGLANTI)) return false;
  return { rejectUnauthorized: false };
}

const pool = new Pool({
  connectionString: BAGLANTI,
  ssl: sslAyari(),
  max: 10,
  idleTimeoutMillis: 30000
});

const TABLOLAR = ['kullanicilar', 'uyeler', 'islemler', 'yatirimlar', 'cekimler', 'arama_loglari', 'giris_loglari', 'arsivler', 'departmanlar'];

function tabloKontrol(ad) {
  if (!TABLOLAR.includes(ad)) throw new Error('Bilinmeyen tablo: ' + ad);
  return ad;
}
function alanKontrol(alan) {
  if (!/^[a-z_]+$/.test(alan)) throw new Error('Geçersiz alan: ' + alan);
  return alan;
}

async function sorgu(text, params) {
  const r = await pool.query(text, params);
  return r.rows;
}

function tablo(ad) {
  tabloKontrol(ad);
  return {
    async hepsi() {
      const r = await pool.query(`SELECT veri FROM ${ad}`);
      return r.rows.map(x => x.veri);
    },
    async bul(id) {
      if (id == null) return null;
      const r = await pool.query(`SELECT veri FROM ${ad} WHERE id = $1`, [id]);
      return r.rows[0] ? r.rows[0].veri : null;
    },
    async bulAlan(alan, deger) {
      alanKontrol(alan);
      const r = await pool.query(`SELECT veri FROM ${ad} WHERE veri->>'${alan}' = $1 LIMIT 1`, [deger == null ? null : String(deger)]);
      return r.rows[0] ? r.rows[0].veri : null;
    },
    async nerede(alan, deger) {
      alanKontrol(alan);
      const r = await pool.query(`SELECT veri FROM ${ad} WHERE veri->>'${alan}' = $1`, [deger == null ? null : String(deger)]);
      return r.rows.map(x => x.veri);
    },
    async ekle(obj) {
      await pool.query(`INSERT INTO ${ad}(id, veri) VALUES ($1, $2::jsonb)`, [obj.id, JSON.stringify(obj)]);
      return obj;
    },
    async guncelle(id, yeni) {
      const mevcut = await this.bul(id);
      if (!mevcut) return null;
      const g = Object.assign({}, mevcut, yeni);
      await pool.query(`UPDATE ${ad} SET veri = $2::jsonb WHERE id = $1`, [id, JSON.stringify(g)]);
      return g;
    },
    async kaydet(obj) {
      await pool.query(`INSERT INTO ${ad}(id, veri) VALUES ($1, $2::jsonb) ON CONFLICT (id) DO UPDATE SET veri = EXCLUDED.veri`, [obj.id, JSON.stringify(obj)]);
      return obj;
    },
    async sil(id) {
      await pool.query(`DELETE FROM ${ad} WHERE id = $1`, [id]);
    },
    async say() {
      const r = await pool.query(`SELECT COUNT(*)::int AS c FROM ${ad}`);
      return r.rows[0].c;
    }
  };
}

const VARSAYILAN_DEPARTMANLAR = ['Dönüşüm', 'Retention', 'Hoş Geldin', 'Yatırımlı Pasif'];

async function hazirla() {
  for (const t of TABLOLAR) {
    await pool.query(`CREATE TABLE IF NOT EXISTS ${t} (id TEXT PRIMARY KEY, veri JSONB NOT NULL)`);
  }
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_kull_kadi ON kullanicilar ((veri->>'kullanici_adi'))`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_kull_dep ON kullanicilar ((veri->>'departman_id'))`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_uye_kadi ON uyeler ((veri->>'kullanici_adi'))`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_uye_dep ON uyeler ((veri->>'departman_id'))`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_uye_tem ON uyeler ((veri->>'temsilci_id'))`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_yat_uye ON yatirimlar ((veri->>'uye_id'))`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_yat_tarih ON yatirimlar ((veri->>'tarih'))`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_cek_uye ON cekimler ((veri->>'uye_id'))`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_log_uye ON arama_loglari ((veri->>'uye_id'))`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_islem_uye ON islemler ((veri->>'uye_id'))`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_giris_kull ON giris_loglari ((veri->>'kullanici_id'))`);

  if (await tablo('departmanlar').say() === 0) {
    for (const ad of VARSAYILAN_DEPARTMANLAR) {
      await tablo('departmanlar').ekle({ id: uuidv4(), ad, aktif: true, olusturma_tarihi: new Date().toISOString() });
    }
    console.log('Varsayılan departmanlar oluşturuldu:', VARSAYILAN_DEPARTMANLAR.join(', '));
  }

  if (!await tablo('kullanicilar').bulAlan('kullanici_adi', 'mudur')) {
    const hash = bcrypt.hashSync(process.env.MUDUR_SIFRE || 'mudur123', 10);
    await tablo('kullanicilar').ekle({
      id: uuidv4(), ad: 'Behzat Bey', kullanici_adi: 'mudur',
      sifre: hash, rol: 'mudur', departman_id: null, aktif: true,
      olusturma_tarihi: new Date().toISOString()
    });
    console.log('Müdür hesabı oluşturuldu (kullanıcı: mudur)');
  }

  if (!await tablo('kullanicilar').bulAlan('kullanici_adi', 'admin')) {
    const depler = await tablo('departmanlar').hepsi();
    const ilk = depler.find(d => d.ad === 'Dönüşüm') || depler[0];
    const hash = bcrypt.hashSync(process.env.ADMIN_SIFRE || 'admin123', 10);
    await tablo('kullanicilar').ekle({
      id: uuidv4(), ad: 'Departman Yöneticisi', kullanici_adi: 'admin',
      sifre: hash, rol: 'yonetici', departman_id: ilk ? ilk.id : null, aktif: true,
      olusturma_tarihi: new Date().toISOString()
    });
    console.log('Departman yöneticisi oluşturuldu (kullanıcı: admin)');
  }
}

function paraDegeri(str) {
  if (str == null) return 0;
  if (typeof str === 'number') return isFinite(str) ? Math.round(str * 100) / 100 : 0;
  let s = String(str).trim().replace(/[^0-9.,-]/g, '');
  if (s === '' || s === '-' || s === '.' || s === ',') return 0;
  const virgulVar = s.indexOf(',') !== -1;
  const noktaSayisi = (s.match(/\./g) || []).length;
  if (virgulVar) {
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (noktaSayisi > 1) {
    s = s.replace(/\./g, '');
  } else if (noktaSayisi === 1) {
    if (s.split('.')[1].length === 3) s = s.replace(/\./g, '');
  }
  const n = parseFloat(s);
  return isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

module.exports = { pool, sorgu, tablo, hazirla, uuidv4, paraDegeri };
