'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { olustur } = require('./server.js');

async function ortam(t) {
  const s = olustur(':memory:');
  await new Promise((r) => s.listen(0, r));
  t.after(() => { s.closeAllConnections(); s.close(); });
  const adres = `http://127.0.0.1:${s.address().port}/api/`;
  const istek = async (cerez, yol, veri) => {
    const r = await fetch(adres + yol, {
      method: veri ? 'POST' : 'GET', headers: { cookie: cerez }, body: veri && JSON.stringify(veri),
    });
    return { kod: r.status, veri: await r.json(), cerez: (r.headers.get('set-cookie') || '').split(';')[0] };
  };
  const gir = async (id, pin) => {
    const { cerez } = await istek('', 'giris', { id, pin });
    return (yol, veri) => istek(cerez, yol, veri);
  };
  return { istek, gir };
}

test('sipariş, ödeme ve kasa toplamı', async (t) => {
  const { gir } = await ortam(t);
  const [kasa, g1, g2] = await Promise.all([gir(1, '1234'), gir(2, '1111'), gir(3, '2222')]);
  // İki garson aynı masaya aynı anda ekler; hiçbiri kaybolmaz.
  await Promise.all([1, 2, 3, 4, 5].flatMap(() => [g1('masa/3/urun', { urun: 1 }), g2('masa/3/urun', { urun: 1 })]));
  await g1('masa/3/urun', { ad: 'Günün Balığı', fiyat: 45050 });
  const s = (await kasa('durum')).veri.masalar[2].satirlar;
  assert.equal(s.reduce((n, x) => n + x.adet, 0), 11);

  assert.equal((await kasa('masa/3/ode', { odeme: 'nakit', toplam: 1 })).kod, 409);
  const iki = await Promise.all([1, 2].map(() => kasa('masa/3/ode', { odeme: 'nakit', toplam: 165050 })));
  assert.deepEqual(iki.map((x) => x.kod).sort(), [200, 409]); // çift dokunuş tek satış

  await g1('masa/8/urun', { urun: 9 });
  await kasa('masa/8/ode', { odeme: 'kart', toplam: 2000 });
  let k = (await kasa('kasa')).veri;
  assert.deepEqual(k.gunluk, { nakit: 165050, kart: 2000, toplam: 167050, adet: 2 });
  assert.equal((await kasa('durum')).veri.masalar[2].satirlar.length, 0);

  await kasa(`satis/${k.satislar[0].id}/iptal`, {});
  k = (await kasa('kasa')).veri;
  assert.equal(k.gunluk.toplam, 165050);
  assert.equal(k.aylik.toplam, 165050);
});

test('adet sıfıra inince satır silinir, not ayrı satır açar', async (t) => {
  const { gir } = await ortam(t);
  const g = await gir(2, '1111');
  const satirlar = async () => (await g('durum')).veri.masalar[0].satirlar;
  await g('masa/1/urun', { urun: 3 });
  const [{ id }] = await satirlar();
  await g('satir/' + id, { notu: 'az pişmiş' });
  await g('masa/1/urun', { urun: 3 });
  assert.equal((await satirlar()).length, 2);
  await g('satir/' + id, { fark: -1 });
  assert.equal((await satirlar()).length, 1);
  assert.equal((await g('satir/' + id, { fark: 1 })).kod, 404);
});

test('yetkiler ve geçersiz girişler', async (t) => {
  const { istek, gir } = await ortam(t);
  const g = await gir(2, '1111');
  assert.equal((await istek('', 'durum')).kod, 401);
  await g('masa/1/urun', { urun: 9 });
  assert.equal((await g('masa/1/ode', { odeme: 'nakit', toplam: 2000 })).kod, 403);
  assert.equal((await g('kasa')).kod, 403);
  assert.equal((await g('urun', { ad: 'x', kategori: 'y', fiyat: 1 })).kod, 403);
  assert.equal((await g('masa/9/urun', { urun: 1 })).kod, 404);
  assert.equal((await g('masa/1/urun', { ad: 'x', fiyat: -5 })).kod, 400);
  for (let i = 0; i < 5; i++) assert.equal((await istek('', 'giris', { id: 1, pin: '0000' })).kod, 401);
  assert.equal((await istek('', 'giris', { id: 1, pin: '1234' })).kod, 429);
});

test('şifre değişince eski oturum kapanır', async (t) => {
  const { istek, gir } = await ortam(t);
  const kasa = await gir(1, '1234');
  const g = await gir(2, '1111');
  assert.equal((await kasa('kullanici/2', { ad: 'Ayşe', pin: '9876' })).kod, 200);
  assert.equal((await g('durum')).kod, 401);
  assert.equal((await istek('', 'giris', { id: 2, pin: '9876' })).kod, 200);
});
