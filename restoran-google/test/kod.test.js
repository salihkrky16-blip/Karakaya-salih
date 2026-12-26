'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const yukle = require('./sahte-google.js');

const cay = (adet) => ({ kategori: 'İçecek', ad: 'Çay', adet });

test('sipariş, ödeme, kasa ve iptal', () => {
  const { istek, kod, sayfalar } = yukle();
  const [kasa, g1, g2] = [kod(0), kod(1), kod(2)];
  const siparis = { masa: 3, islem: 'a', urunler: [cay(2), { ad: '=1+1', fiyat: 125050, adet: 1, serbest: true }] };
  istek(g1, 'siparis', siparis);
  istek(g1, 'siparis', siparis); // aynı gönderimin tekrarı yazılmaz
  istek(g2, 'siparis', { masa: 3, islem: 'b', urunler: [cay(1)] });
  istek(g2, 'siparis', { masa: 5, islem: 'c', urunler: [cay(1)] });
  const s = istek(kasa, 'durum').sonuc.masalar[2].satirlar;
  assert.deepEqual(s.map((x) => [x.ad, x.adet]), [['Çay', 2], ['=1+1', 1], ['Çay', 1]]);

  assert.match(istek(kasa, 'ode', { masa: 3, odeme: 'Nakit', toplam: 5 }).hata, /değişti/);
  const t = 3 * 50000 + 125050;
  assert.equal(istek(kasa, 'ode', { masa: 3, odeme: 'Nakit', toplam: t }).hata, undefined);
  assert.match(istek(kasa, 'ode', { masa: 3, odeme: 'Nakit', toplam: t }).hata, /açık hesap yok/);
  istek(kasa, 'ode', { masa: 5, odeme: 'Kart', toplam: 50000 });
  let k = istek(kasa, 'kasa').sonuc;
  assert.deepEqual(k.gunluk, { Nakit: t, Kart: 50000, toplam: t + 50000, adet: 2 });
  assert.equal(sayfalar['Satışlar'].v[1][3], 2750.5); // tabloda gerçek tutar
  assert.ok(istek(kasa, 'durum').sonuc.masalar.every((m) => !m.satirlar.length));
  istek(kasa, 'satisIptal', { no: 2 });
  k = istek(kasa, 'kasa').sonuc;
  assert.equal(k.gunluk.toplam, t);
  assert.equal(k.aylik, t);
});

test('adet, not ve yetkiler', () => {
  const { istek, kod } = yukle();
  const g = kod(1);
  const satirlar = () => istek(g, 'durum').sonuc.masalar[0].satirlar;
  istek(g, 'siparis', { masa: 1, islem: 'a', urunler: [cay(1)] });
  const { id } = satirlar()[0];
  istek(g, 'satir', { id, notu: '1/2' });
  istek(g, 'siparis', { masa: 1, islem: 'b', urunler: [cay(1)] });
  assert.deepEqual(satirlar().map((x) => x.notu), ['1/2', '']);
  istek(g, 'satir', { id, fark: -1 });
  assert.equal(satirlar().length, 1);
  assert.match(istek(g, 'satir', { id, fark: 1 }).hata, /artık masada değil/);

  for (const is of ['ode', 'bosalt', 'kasa', 'satisIptal', 'urun', 'urunSil']) assert.match(istek(g, is, {}).hata, /sadece kasada/);
  for (const k of ['', 'YANLIS99', null]) assert.equal(istek(k, 'durum').tur, 'giris');
  assert.ok(istek(g, 'constructor').hata);
  assert.ok(istek(g, 'siparis', { masa: 9, islem: 'x', urunler: [cay(1)] }).hata);
  assert.ok(istek(g, 'siparis', { masa: 1, islem: 'x', urunler: [cay(-1)] }).hata);
});

test('menü düzenleme; yeniden açmak verileri ve kodları bozmaz', () => {
  const { istek, kod, ac } = yukle();
  const k = kod(0);
  const menu = () => istek(k, 'durum').sonuc.urunler;
  const n = menu().length;
  istek(k, 'urun', { eski: { kategori: 'İçecek', ad: 'Çay' }, kategori: 'Sıcak', ad: 'Demli Çay', fiyat: 60000 });
  assert.match(istek(k, 'urun', { eski: null, kategori: 'Sıcak', ad: 'Demli Çay', fiyat: 1 }).hata, /zaten var/);
  istek(k, 'urunSil', { kategori: 'İçecek', ad: 'Su' });
  ac();
  assert.equal(menu().length, n - 1);
  assert.equal(menu().find((u) => u.ad === 'Demli Çay').fiyat, 60000);
  assert.equal(kod(0), k);
  assert.match(k, /^[2-9A-HJ-NP-Z]{8}$/);
});

test('tek dosyalık sürüm günceldir ve aynı ekranı verir', () => {
  const { ac, istek, kod } = yukle('Restoran-tek-dosya.gs');
  const html = require('node:fs').readFileSync(require('node:path').join(__dirname, '../Index.html'), 'utf8');
  assert.equal(ac().html, html);
  assert.equal(istek(kod(1), 'durum').sonuc.masalar.length, 8);
});

test('tabloya bağlı olmayan proje kendi tablosunu bir kez açar', () => {
  const { ac, istek, kod, sayac } = yukle('Restoran-tek-dosya.gs', true);
  ac();
  istek(kod(1), 'siparis', { masa: 2, islem: 'a', urunler: [cay(1)] });
  assert.equal(istek(kod(0), 'durum').sonuc.masalar[1].satirlar.length, 1);
  assert.equal(sayac.olusturma, 1);
});

test('ürün satırı silme ve masayı boşaltma kasaya para yazmaz', () => {
  const { istek, kod } = yukle();
  const k = kod(0);
  istek(k, 'siparis', { masa: 4, islem: 'a', urunler: [cay(3), { kategori: 'İçecek', ad: 'Su', adet: 1 }] });
  istek(k, 'siparis', { masa: 5, islem: 'b', urunler: [cay(1)] });
  const satirlar = (m) => istek(k, 'durum').sonuc.masalar[m - 1].satirlar;
  istek(k, 'satir', { id: satirlar(4)[0].id, sil: true });
  assert.deepEqual(satirlar(4).map((x) => x.ad), ['Su']);
  assert.match(istek(k, 'bosalt', { masa: 4, toplam: 1 }).hata, /değişti/);
  assert.equal(istek(k, 'bosalt', { masa: 4, toplam: 50000 }).hata, undefined);
  assert.equal(satirlar(4).length, 0);
  assert.equal(satirlar(5).length, 1);
  assert.equal(istek(k, 'kasa').sonuc.gunluk.toplam, 0);
});
