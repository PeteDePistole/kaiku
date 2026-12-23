// Kaiun savutesti: avaa sovelluksen Chromiumissa testimikrofonilla ja käy läpi tärkeimmät toiminnot.
// Ajo: npm test   (ensimmäisellä kerralla: npm install && npx playwright install chromium)
import { chromium, devices } from 'playwright';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const URL = pathToFileURL(path.join(root, 'index.html')).href;
const ARGS = ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'];
let failed = 0;
const check = (ok, msg) => { console.log((ok ? '  ok   ' : '  FAIL ') + msg); if (!ok) failed++; };

async function page(browser, opts) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, permissions: ['microphone'], ...opts });
  const p = await ctx.newPage(); p.errors = [];
  p.on('pageerror', e => p.errors.push(e.message));
  await p.goto(URL); await p.waitForTimeout(2500);
  return p;
}
const recording = p => p.evaluate(() => document.body.classList.contains('recording'));

const browser = await chromium.launch({ args: ARGS });
try {
  console.log('Käynnistys ja esimerkkinauhoitus');
  let p = await page(browser);
  check((await p.$$('#secList li')).length === 3, 'esimerkissä 3 osiota');

  console.log('Äänitys hiirellä (aloitus/lopetus yhdellä painalluksella)');
  const box = await p.locator('#bRec').boundingBox();
  const tap = async () => { await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await p.mouse.down(); await p.mouse.up(); };
  for (let i = 0; i < 3; i++) {
    await p.click('#bAddSec'); await p.waitForTimeout(300);
    await tap(); await p.waitForTimeout(2500); const on = await recording(p);
    await tap(); await p.waitForTimeout(1500); const off = !(await recording(p));
    const dur = await p.textContent('#shDur');
    check(on && off && !dur.startsWith('0:00'), `uusi osio + äänitys ${i + 1}: ${dur}`);
  }
  console.log('Pysäytys heti käynnistyksen aikana');
  await tap(); await p.waitForTimeout(300); await tap(); await p.waitForTimeout(2500);
  check(!(await recording(p)), 'äänitys pysähtyi');

  console.log('Toisto äänitysten jälkeen');
  await p.click('#bPlay'); await p.waitForTimeout(800);
  check(await p.getAttribute('#bPlay', 'aria-label') === 'Pysäytä', 'toisto käynnistyi');
  await p.click('#bPlay');

  console.log('Mikrofonin valinta');
  await p.click('#bMic'); await p.waitForTimeout(800);
  const items = await p.$$eval('.menu button', bs => bs.map(b => b.textContent));
  check(items[0] && items[0].startsWith('Automaattinen'), 'valikossa automaattinen + ' + (items.length - 1) + ' mikkiä');
  await p.keyboard.press('Escape'); await p.mouse.click(5, 5);

  console.log('Vienti');
  await p.click('#secList li:first-child .go'); await p.waitForTimeout(300);
  check(!(await p.$('#tNr')) && !(await p.$('#bTx')), 'kohinanpoisto ja Teksti/AI poistettu');
  await p.click('#bExport'); await p.waitForTimeout(800);
  check((await p.getAttribute('.choice.on', 'data-f')) === 'wav', 'vienti oletuksena WAV');
  check(p.errors.length === 0, 'ei JavaScript-virheitä: ' + JSON.stringify(p.errors));

  console.log('Kosketus (iPhone-näkymä)');
  const t = await page(browser, { ...devices['iPhone 13 landscape'] });
  for (let i = 0; i < 2; i++) {
    await t.tap('#bRec'); await t.waitForTimeout(1800); const on = await recording(t);
    await t.tap('#bRec'); await t.waitForTimeout(1200); const off = !(await recording(t));
    check(on && off, `kosketus ${i + 1}: alkaa ja loppuu`);
  }
  check(t.errors.length === 0, 'ei JavaScript-virheitä kosketuksessa');
} finally { await browser.close(); }
console.log(failed ? `\n${failed} tarkistusta epäonnistui` : '\nKaikki tarkistukset ok');
process.exit(failed ? 1 : 0);
