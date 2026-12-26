'use strict';
// Kod.gs'yi Google olmadan denemek için küçük bir E-Tablo taklidi.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

module.exports = function yukle(dosyaAdi = 'Kod.gs', bagimsiz = false) {
  const ozellikler = {};
  const sayac = { olusturma: 0 };
  const sayfalar = {};
  const bos = (h) => h === undefined || h === '';
  const sayfa = () => {
    const v = [];
    return {
      v,
      getLastRow() { let n = v.length; while (n && (v[n - 1] || []).every(bos)) n--; return n; },
      setFrozenRows() {},
      getRange(r, c, n = 1, m = 1) {
        const alan = {
          getValues: () => Array.from({ length: n }, (_, i) => Array.from({ length: m }, (_, j) => v[r - 1 + i]?.[c - 1 + j] ?? '')),
          setValues(d) {
            if (d.length !== n || d.some((x) => x.length !== m)) throw new Error('Aralık boyutu uyuşmuyor');
            d.forEach((x, i) => x.forEach((h, j) => {
              if (typeof h === 'string' && h[0] === '=') throw new Error('Formül yazıldı');
              (v[r - 1 + i] ||= [])[c - 1 + j] = typeof h === 'string' ? h.replace(/^'/, '') : h;
            }));
            return alan;
          },
          setValue: (h) => alan.setValues([[h]]),
          clearContent: () => alan.setValues(Array.from({ length: n }, () => Array(m).fill(''))),
          setFontWeight: () => alan,
        };
        return alan;
      },
    };
  };
  const onbellek = new Map();
  const dosya = {
    getId: () => 'T1',
    getSheetByName: (a) => sayfalar[a] || null,
    insertSheet: (a) => (sayfalar[a] = sayfa()),
    getSpreadsheetTimeZone: () => 'Africa/Dakar',
  };
  const cikti = { setTitle: () => cikti, addMetaTag: () => cikti };
  const g = vm.createContext({
    console,
    SpreadsheetApp: { getActiveSpreadsheet: () => (bagimsiz ? null : dosya), create: () => { sayac.olusturma++; return dosya; }, openById: (id) => { if (id !== 'T1') throw new Error('Yanlış tablo'); return dosya; }, flush() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => ozellikler[k] ?? null, setProperty: (k, d) => { ozellikler[k] = d; } }) },
    CacheService: { getScriptCache: () => ({ get: (k) => onbellek.get(k) ?? null, put: (k, d) => onbellek.set(k, d), remove: (k) => onbellek.delete(k) }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    HtmlService: { createHtmlOutputFromFile: () => cikti, createHtmlOutput: (h) => { cikti.html = h; return cikti; } },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      DigestAlgorithm: { SHA_256: 1 },
      computeDigest: (_, s) => [...new Int8Array(crypto.createHash('sha256').update(s).digest())],
      formatDate: (t, _, b) => { const s = new Date(t).toISOString(); return b === 'HH:mm' ? s.slice(11, 16) : s.slice(0, 10); },
    },
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', dosyaAdi), 'utf8'), g);
  const yeni = () => { g.TABLO_ = undefined; };
  g.doGet();
  const kod = (i) => sayfalar.Ayarlar.v[i + 1][2];
  return { sayfalar, kod, sayac, istek: (k, is, v) => yeni() || JSON.parse(g.istek(k, is, v && JSON.parse(JSON.stringify(v)))), ham: g.istek, ac: () => yeni() || g.doGet() };
};
