#!/usr/bin/env node
'use strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(HERE, 'wordbank.json');
const OUT = process.argv[2] || path.join(HERE, 'wordbank.js');

const data = JSON.parse(fs.readFileSync(SRC, 'utf8'));

if (!Array.isArray(data) || data.length < 10) {
  console.error('ERROR: wordbank.json must be an array with at least 10 entries');
  process.exit(1);
}
const ids = new Set();
for (const w of data) {
  if (!w.id || !w.en || !w.cat) {
    console.error('ERROR: entry missing required field:', JSON.stringify(w));
    process.exit(1);
  }
  if (ids.has(w.id)) {
    console.error('ERROR: duplicate id:', w.id);
    process.exit(1);
  }
  ids.add(w.id);
}

const js = `/* Generated from wordbank.json — do not edit by hand. */\nwindow.WORDBANK = ${JSON.stringify(data, null, 2)};\n`;
fs.writeFileSync(OUT, js, 'utf8');
console.log(`wordbank.js: ${data.length} entries written to ${OUT}`);
