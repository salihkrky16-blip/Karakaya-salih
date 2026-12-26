'use strict';
// Kod.gs ile Index.html'i tek yapıştırmalık Restoran-tek-dosya.gs dosyasında birleştirir: node birlestir.js
const fs = require('node:fs');
process.chdir(__dirname);
const eski = "HtmlService.createHtmlOutputFromFile('Index')";
const kod = fs.readFileSync('Kod.gs', 'utf8');
if (!kod.includes(eski)) throw new Error('Kod.gs içinde Index çağrısı bulunamadı');
const satirlar = fs.readFileSync('Index.html', 'utf8').split('\n').map((s) => '  ' + JSON.stringify(s) + ',').join('\n');
fs.writeFileSync('Restoran-tek-dosya.gs',
  kod.replace(eski, () => "HtmlService.createHtmlOutput(EKRAN_.join('\\n'))") + '\n/* ---- Ekran (Index.html) ---- */\nvar EKRAN_ = [\n' + satirlar + '\n];\n');
