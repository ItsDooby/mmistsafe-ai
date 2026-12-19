import { build } from 'esbuild';
import fs from 'fs';
const r = await build({ entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'iife', target: 'es2020', write: false, legalComments: 'none' });
const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const html = fs.readFileSync('template.html', 'utf8').replace('<!--APP-->', () => `<script>${js}</script>`);
fs.writeFileSync('../public/digital-twin.html', html);
console.log('ok', (html.length / 1024).toFixed(0) + ' KB');
