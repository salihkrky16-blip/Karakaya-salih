'use strict';
// Restoran adisyon + kasa sunucusu. Harici paket gerektirmez.
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const MASA_SAYISI = 8;
const ORNEK_MENU = [ // fiyatlar kuruş cinsinden
  ['Çorbalar', 'Mercimek Çorbası', 12000], ['Çorbalar', 'Ezogelin Çorbası', 12000],
  ['Ana Yemek', 'Izgara Köfte', 32000], ['Ana Yemek', 'Tavuk Şiş', 28000],
  ['Ana Yemek', 'Adana Kebap', 36000], ['Ana Yemek', 'Karışık Izgara', 52000],
  ['Salata', 'Çoban Salata', 14000], ['Salata', 'Mevsim Salata', 13000],
  ['İçecek', 'Su', 2000], ['İçecek', 'Ayran', 5000], ['İçecek', 'Kola', 7000],
  ['İçecek', 'Çay', 3000], ['İçecek', 'Türk Kahvesi', 8000],
  ['Tatlı', 'Künefe', 18000], ['Tatlı', 'Sütlaç', 12000],
];

class Hata extends Error {
  constructor(kod, mesaj) { super(mesaj); this.kod = kod; }
}

const pinOzet = (pin, tuz = crypto.randomBytes(16).toString('hex')) =>
  tuz + ':' + crypto.scryptSync(pin, tuz, 32).toString('hex');
const pinDogru = (pin, kayit) =>
  crypto.timingSafeEqual(Buffer.from(pinOzet(pin, kayit.split(':')[0])), Buffer.from(kayit));

const gun = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function metin(v, ad, max, zorunlu = true) {
  const s = typeof v === 'string' ? v.trim() : '';
  if (zorunlu && !s) throw new Hata(400, `${ad} boş olamaz.`);
  if (s.length > max) throw new Hata(400, `${ad} çok uzun.`);
  return s;
}
function tutar(v) {
  if (!Number.isInteger(v) || v < 0 || v > 100000000) throw new Hata(400, 'Geçerli bir fiyat yazın.');
  return v;
}

function veritabani(dosya) {
  const db = new DatabaseSync(dosya);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS ayar (ad TEXT PRIMARY KEY, deger TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS kullanici (id INTEGER PRIMARY KEY, ad TEXT NOT NULL, rol TEXT NOT NULL, pin TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS oturum (anahtar TEXT PRIMARY KEY, kullanici INTEGER NOT NULL REFERENCES kullanici(id));
    CREATE TABLE IF NOT EXISTS urun (id INTEGER PRIMARY KEY, kategori TEXT NOT NULL, ad TEXT NOT NULL, fiyat INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS satir (
      id INTEGER PRIMARY KEY AUTOINCREMENT, masa INTEGER NOT NULL, ad TEXT NOT NULL, fiyat INTEGER NOT NULL,
      adet INTEGER NOT NULL, notu TEXT NOT NULL DEFAULT '', garson TEXT NOT NULL, zaman INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS satis (
      id INTEGER PRIMARY KEY AUTOINCREMENT, masa INTEGER NOT NULL, toplam INTEGER NOT NULL, odeme TEXT NOT NULL,
      gun TEXT NOT NULL, zaman INTEGER NOT NULL, garsonlar TEXT NOT NULL, urunler TEXT NOT NULL,
      iptal INTEGER NOT NULL DEFAULT 0);
    CREATE INDEX IF NOT EXISTS satis_gun ON satis(gun);
  `);
  if (!db.prepare('SELECT 1 FROM kullanici').get()) {
    db.exec('BEGIN');
    const k = db.prepare('INSERT INTO kullanici (ad, rol, pin) VALUES (?, ?, ?)');
    k.run('Kasa', 'kasa', pinOzet('1234'));
    for (let i = 1; i <= 4; i++) k.run(`Garson ${i}`, 'garson', pinOzet(String(i).repeat(4)));
    const u = db.prepare('INSERT INTO urun (kategori, ad, fiyat) VALUES (?, ?, ?)');
    for (const m of ORNEK_MENU) u.run(...m);
    const a = db.prepare('INSERT INTO ayar VALUES (?, ?)');
    a.run('isletme', 'Restoran');
    a.run('para', '₺');
    db.exec('COMMIT');
  }
  return db;
}

function olustur(dosya) {
  const db = veritabani(dosya);
  const tek = (sql, ...p) => db.prepare(sql).get(...p);
  const hepsi = (sql, ...p) => db.prepare(sql).all(...p);
  const calistir = (sql, ...p) => db.prepare(sql).run(...p);
  const islem = (fn) => {
    db.exec('BEGIN IMMEDIATE');
    try { const r = fn(); db.exec('COMMIT'); return r; }
    catch (e) { db.exec('ROLLBACK'); throw e; }
  };

  const dinleyenler = new Set();
  const duyur = () => { for (const r of dinleyenler) r.write('data: degisti\n\n'); };
  const nabiz = setInterval(() => { for (const r of dinleyenler) r.write(': \n\n'); }, 25000);
  nabiz.unref();

  const denemeler = new Map(); // kullanıcı id -> { sayi, kilit }

  const ayarlar = () => Object.fromEntries(hepsi('SELECT * FROM ayar').map((a) => [a.ad, a.deger]));
  const masaNo = (v) => {
    const n = Number(v);
    if (!Number.isInteger(n) || n < 1 || n > MASA_SAYISI) throw new Hata(404, 'Masa bulunamadı.');
    return n;
  };
  const bul = (tablo, id, mesaj) => {
    const r = tek(`SELECT * FROM ${tablo} WHERE id = ?`, Number(id));
    if (!r) throw new Hata(404, mesaj);
    return r;
  };

  // [yöntem, yol, yetki (herkes | giris | kasa), işlev, değişikliği duyur]
  const yollar = [
    ['GET', '/api/giris', 'herkes', () => ({
      isletme: ayarlar().isletme, kullanicilar: hepsi('SELECT id, ad, rol FROM kullanici ORDER BY id'),
    })],
    ['POST', '/api/giris', 'herkes', ({ g, res }) => {
      const k = bul('kullanici', g.id, 'Kullanıcı bulunamadı.');
      const d = denemeler.get(k.id) || { sayi: 0, kilit: 0 };
      if (d.kilit > Date.now()) throw new Hata(429, 'Çok fazla hatalı deneme. Yarım dakika bekleyin.');
      if (!pinDogru(String(g.pin ?? '').slice(0, 20), k.pin)) {
        d.sayi++;
        if (d.sayi >= 5) { d.sayi = 0; d.kilit = Date.now() + 30000; }
        denemeler.set(k.id, d);
        throw new Hata(401, 'Şifre yanlış.');
      }
      denemeler.delete(k.id);
      const anahtar = crypto.randomBytes(32).toString('hex');
      calistir('INSERT INTO oturum VALUES (?, ?)', anahtar, k.id);
      res.setHeader('Set-Cookie', `oturum=${anahtar}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000`);
    }],
    ['POST', '/api/cikis', 'giris', ({ anahtar, res }) => {
      calistir('DELETE FROM oturum WHERE anahtar = ?', anahtar);
      res.setHeader('Set-Cookie', 'oturum=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0');
    }],
    ['GET', '/api/durum', 'giris', ({ ben }) => ({
      ben: { id: ben.id, ad: ben.ad, rol: ben.rol },
      ayar: ayarlar(),
      urunler: hepsi('SELECT * FROM urun ORDER BY id'),
      masalar: Array.from({ length: MASA_SAYISI }, (_, i) => ({
        no: i + 1, satirlar: hepsi('SELECT * FROM satir WHERE masa = ? ORDER BY id', i + 1),
      })),
    })],

    // Sipariş
    ['POST', '/api/masa/:id/urun', 'giris', ({ id, g, ben }) => {
      const masa = masaNo(id);
      const u = g.urun ? bul('urun', g.urun, 'Ürün menüden kaldırılmış.')
        : { ad: metin(g.ad, 'Ürün adı', 60), fiyat: tutar(g.fiyat) };
      const ayni = tek("SELECT id FROM satir WHERE masa = ? AND ad = ? AND fiyat = ? AND garson = ? AND notu = ''",
        masa, u.ad, u.fiyat, ben.ad);
      if (ayni) calistir('UPDATE satir SET adet = adet + 1 WHERE id = ?', ayni.id);
      else calistir('INSERT INTO satir (masa, ad, fiyat, adet, garson, zaman) VALUES (?, ?, ?, 1, ?, ?)',
        masa, u.ad, u.fiyat, ben.ad, Date.now());
    }, true],
    ['POST', '/api/satir/:id', 'giris', ({ id, g }) => islem(() => {
      const s = bul('satir', id, 'Bu ürün artık masada değil.');
      if (g.fark !== undefined) {
        if (g.fark !== 1 && g.fark !== -1) throw new Hata(400, 'Geçersiz adet.');
        if (s.adet + g.fark < 1) calistir('DELETE FROM satir WHERE id = ?', s.id);
        else calistir('UPDATE satir SET adet = adet + ? WHERE id = ?', g.fark, s.id);
      } else calistir('UPDATE satir SET notu = ? WHERE id = ?', metin(g.notu, 'Not', 120, false), s.id);
    }), true],

    // Kasa
    ['POST', '/api/masa/:id/ode', 'kasa', ({ id, g }) => islem(() => {
      const masa = masaNo(id);
      if (!['nakit', 'kart'].includes(g.odeme)) throw new Hata(400, 'Ödeme türünü seçin.');
      const s = hepsi('SELECT * FROM satir WHERE masa = ? ORDER BY id', masa);
      if (!s.length) throw new Hata(409, 'Bu masada açık hesap yok.');
      const toplam = s.reduce((t, x) => t + x.fiyat * x.adet, 0);
      // Ödeme alınırken garson ürün eklediyse eski tutarla kapatma.
      if (toplam !== g.toplam) throw new Hata(409, 'Hesap az önce değişti. Yeni tutarı kontrol edin.');
      const simdi = new Date();
      calistir('INSERT INTO satis (masa, toplam, odeme, gun, zaman, garsonlar, urunler) VALUES (?, ?, ?, ?, ?, ?, ?)',
        masa, toplam, g.odeme, gun(simdi), simdi.getTime(), [...new Set(s.map((x) => x.garson))].join(', '),
        JSON.stringify(s.map(({ ad, fiyat, adet, notu }) => ({ ad, fiyat, adet, notu }))));
      calistir('DELETE FROM satir WHERE masa = ?', masa);
    }), true],
    ['GET', '/api/kasa', 'kasa', ({ sorgu }) => {
      const g = sorgu.get('gun') || gun();
      if (!/^\d{4}-\d\d-\d\d$/.test(g)) throw new Hata(400, 'Geçersiz tarih.');
      const topla = (kosul, p) => {
        const r = { nakit: 0, kart: 0, toplam: 0, adet: 0 };
        for (const x of hepsi(`SELECT odeme, SUM(toplam) t, COUNT(*) n FROM satis WHERE iptal = 0 AND ${kosul} GROUP BY odeme`, p)) {
          r[x.odeme] = x.t; r.toplam += x.t; r.adet += x.n;
        }
        return r;
      };
      return {
        gun: g, bugun: gun(), gunluk: topla('gun = ?', g), aylik: topla('substr(gun, 1, 7) = ?', g.slice(0, 7)),
        satislar: hepsi('SELECT * FROM satis WHERE gun = ? ORDER BY id DESC', g)
          .map((x) => ({ ...x, urunler: JSON.parse(x.urunler) })),
      };
    }],
    ['POST', '/api/satis/:id/iptal', 'kasa', ({ id }) => {
      bul('satis', id, 'Satış bulunamadı.');
      calistir('UPDATE satis SET iptal = 1 WHERE id = ?', Number(id));
    }, true],

    // Yönetim
    ['POST', '/api/urun', 'kasa', ({ g }) => {
      const v = [metin(g.kategori, 'Kategori', 40), metin(g.ad, 'Ürün adı', 60), tutar(g.fiyat)];
      if (g.id) {
        bul('urun', g.id, 'Ürün bulunamadı.');
        calistir('UPDATE urun SET kategori = ?, ad = ?, fiyat = ? WHERE id = ?', ...v, g.id);
      } else calistir('INSERT INTO urun (kategori, ad, fiyat) VALUES (?, ?, ?)', ...v);
    }, true],
    ['POST', '/api/urun/:id/sil', 'kasa', ({ id }) => {
      calistir('DELETE FROM urun WHERE id = ?', Number(id));
    }, true],
    ['GET', '/api/kullanici', 'kasa', () => hepsi('SELECT id, ad, rol FROM kullanici ORDER BY id')],
    ['POST', '/api/kullanici/:id', 'kasa', ({ id, g, anahtar }) => islem(() => {
      const k = bul('kullanici', id, 'Kullanıcı bulunamadı.');
      const ad = metin(g.ad, 'İsim', 30);
      calistir('UPDATE kullanici SET ad = ? WHERE id = ?', ad, k.id);
      if (g.pin) {
        if (!/^\d{4,8}$/.test(g.pin)) throw new Hata(400, 'Şifre 4-8 rakam olmalı.');
        calistir('UPDATE kullanici SET pin = ? WHERE id = ?', pinOzet(g.pin), k.id);
        calistir('DELETE FROM oturum WHERE kullanici = ? AND anahtar <> ?', k.id, anahtar);
      }
    }), true],
    ['POST', '/api/ayar', 'kasa', ({ g }) => {
      const isletme = metin(g.isletme, 'İşletme adı', 40);
      if (!['₺', '€', '$'].includes(g.para)) throw new Hata(400, 'Geçersiz para birimi.');
      calistir("UPDATE ayar SET deger = ? WHERE ad = 'isletme'", isletme);
      calistir("UPDATE ayar SET deger = ? WHERE ad = 'para'", g.para);
    }, true],
  ].map(([yontem, yol, ...kalan]) => [yontem, new RegExp('^' + yol.replace(':id', '(\\d+)') + '$'), ...kalan]);

  async function govde(req) {
    let s = '';
    req.setEncoding('utf8');
    for await (const p of req) {
      s += p;
      if (s.length > 10000) throw new Hata(413, 'İstek çok büyük.');
    }
    if (!s) return {};
    try {
      const j = JSON.parse(s);
      if (j && typeof j === 'object') return j;
    } catch { /* aşağıda */ }
    throw new Hata(400, 'Geçersiz istek.');
  }

  const sunucu = http.createServer(async (req, res) => {
    const yanit = (kod, veri) => {
      res.writeHead(kod, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(veri ?? {}));
    };
    try {
      const url = new URL(req.url, 'http://yerel');
      if (req.method === 'GET' && url.pathname === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
        return res.end(fs.readFileSync(path.join(__dirname, 'arayuz.html')));
      }
      const anahtar = /(?:^|;\s*)oturum=([0-9a-f]{64})/.exec(req.headers.cookie || '')?.[1] || '';
      const ben = anahtar && tek(
        'SELECT k.* FROM oturum o JOIN kullanici k ON k.id = o.kullanici WHERE o.anahtar = ?', anahtar);

      if (req.method === 'GET' && url.pathname === '/api/canli') {
        if (!ben) throw new Hata(401, 'Giriş yapın.');
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
        res.write('retry: 2000\ndata: baglandi\n\n');
        dinleyenler.add(res);
        return res.on('close', () => dinleyenler.delete(res));
      }
      for (const [yontem, desen, yetki, islev, duyurulsun] of yollar) {
        const m = req.method === yontem && desen.exec(url.pathname);
        if (!m) continue;
        if (yetki !== 'herkes' && !ben) throw new Hata(401, 'Giriş yapın.');
        if (yetki === 'kasa' && ben.rol !== 'kasa') throw new Hata(403, 'Bu işlem sadece kasada yapılır.');
        const g = yontem === 'POST' ? await govde(req) : {};
        const sonuc = islev({ id: m[1], g, ben, anahtar, res, sorgu: url.searchParams });
        if (duyurulsun) duyur();
        return yanit(200, sonuc);
      }
      throw new Hata(404, 'Bulunamadı.');
    } catch (e) {
      if (!(e instanceof Hata)) console.error(e);
      yanit(e.kod >= 400 && e.kod < 600 ? e.kod : 500, { hata: e instanceof Hata ? e.message : 'Beklenmeyen bir hata oldu.' });
    }
  });
  sunucu.on('close', () => { clearInterval(nabiz); db.close(); });
  return sunucu;
}

if (require.main === module) {
  const klasor = path.join(__dirname, 'veri');
  fs.mkdirSync(klasor, { recursive: true });
  const port = Number(process.env.PORT) || 3000;
  const sunucu = olustur(path.join(klasor, 'restoran.db'));
  sunucu.on('error', (e) => {
    console.error(e.code === 'EADDRINUSE' ? `Uygulama zaten açık (port ${port} kullanımda).` : e);
    process.exit(1);
  });
  sunucu.listen(port, () => {
    console.log('\nRestoran uygulaması çalışıyor. Bu pencereyi kapatmayın.\n');
    console.log(`  Bu bilgisayarda : http://localhost:${port}`);
    for (const a of Object.values(os.networkInterfaces()).flat()) {
      if (a.family === 'IPv4' && !a.internal) console.log(`  Telefonlarda    : http://${a.address}:${port}`);
    }
    console.log('\nTelefonlar bu bilgisayarla aynı Wi-Fi ağında olmalı.\n');
  });
}

module.exports = { olustur };
