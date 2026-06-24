# Yatırımlı Üye Takip Sistemi

Yatırım yapan üyelerin takibini yöneten web tabanlı CRM. Bir üye yatırım yaptığında 5 gün içinde iletişime geçilmesi gerekir; sistem bu süreci otomatik takip eder, geç kalınan üyeleri kırmızıya çevirir.

Veritabanı: **PostgreSQL**. Bu rehber sistemi **lokalde çalıştırmayı** ve **online'a almayı** anlatır.

---

## 1. Lokalde çalıştırma (test için)

Bilgisayarında **Node.js 18+** ve bir **PostgreSQL** kurulu olmalı.

1. Boş bir veritabanı oluştur (örn. `crmtest`).
2. Bağlantı adresini `.env` dosyasına yaz (`.env.example`'ı kopyala):

```
DATABASE_URL=postgres://kullanici:sifre@localhost:5432/crmtest
```

3. Kur ve başlat:

```bash
npm install          # bağımlılıkları yükle
npm start            # sunucuyu başlat (tabloları otomatik oluşturur)
```

Tarayıcıdan `http://localhost:3000` adresine git.

---

## 2. Online'a alma (GitHub + Railway)

### Adım 1 — Kodu GitHub'a koy

1. github.com'da yeni bir **private repo** oluştur.
2. Bu klasörü repoya yükle:

```bash
git init
git add .
git commit -m "İlk sürüm"
git branch -M main
git remote add origin https://github.com/KULLANICI/REPO.git
git push -u origin main
```

> `.gitignore` sayesinde `node_modules` yüklenmez — bu doğru olandır.

### Adım 2 — Railway'e bağla

1. railway.app hesabı aç (GitHub ile giriş yapabilirsin).
2. **New Project → Deploy from GitHub repo** → repo'yu seç.
3. Railway, Node projesini otomatik tanır, `npm install` + `npm start` çalıştırır.

### Adım 3 — PostgreSQL veritabanı ekle (ÖNEMLİ)

1. Aynı proje içinde **New → Database → Add PostgreSQL** tıkla.
2. Railway veritabanını oluşturur ve **`DATABASE_URL`** değişkenini uygulamana **otomatik bağlar** — ekstra ayar gerekmez.
3. Uygulama ilk açılışta tabloları kendisi oluşturur.

> Postgres verisi kalıcıdır — güncellemelerde/yeniden başlatmalarda **silinmez**. (Eski JSON yönteminin aksine ayrıca volume bağlamana gerek yok.)

### Adım 4 — Ortam değişkenlerini gir

Uygulama servisinin **Variables** sekmesinden ekle (`.env.example`'a bak):

| Değişken | Açıklama |
|---|---|
| SESSION_SECRET | Uzun, rastgele bir metin (güvenlik) |
| MUDUR_SIFRE | Müdür hesabının şifresi |
| ADMIN_SIFRE | Yönetici hesabının şifresi |
| SECURE_COOKIE | true yaparsan HTTPS zorunlu olur |

> `DATABASE_URL`'i elle girme — Postgres servisi onu otomatik sağlar.
> Şifreleri ilk açılıştan **önce** girersen, hesaplar o şifrelerle oluşur.

### Adım 5 — Domain

1. **Settings → Networking → Generate Domain** ile herkese açık link al (`xxx.up.railway.app`).

---

## 3. Güncellemeler nasıl yapılır?

```bash
git add .
git commit -m "değişiklik açıklaması"
git push
```

Railway push'u görür görmez otomatik yeniden yayınlar. **Veri etkilenmez** — kod ve veritabanı ayrıdır (Postgres'te durur).

---

## 4. Giriş bilgileri

İlk açılışta iki hesap oluşur:

| Rol | Kullanıcı | Şifre |
|---|---|---|
| Müdür (tüm departmanlar) | mudur | MUDUR_SIFRE (yoksa mudur123) |
| Departman yöneticisi (Dönüşüm) | admin | ADMIN_SIFRE (yoksa admin123) |

> Online ortamda varsayılan şifrelerle bırakma — mutlaka kendi şifrelerini gir.

---

## 5. Roller

- **Müdür** — tüm departmanları görür ve yönetir, ay arşivler, departman açar.
- **Departman yöneticisi** — sadece kendi departmanını görür/yönetir.
- **Temsilci** — sadece kendi üyelerini görür, iletişim kaydı tutar.

---

## Notlar

- Veritabanı PostgreSQL'dir; veriler tablolarda `JSONB` olarak tutulur. Yüksek kullanıma (çok sayıda eşzamanlı personel, aylık on binlerce kayıt) uygundur.
- Betco webhook adresi (`/api/webhook/yatirim`) şu an şifresizdir. Gerçek kullanımda gizli anahtar eklenmelidir.
