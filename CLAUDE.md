# Kaiku – ohjeet Claude Codelle

Kaiku on selaimessa toimiva äänipäiväkirja ja podcast-äänitin, jota käytetään pääasiassa iPhonella ja iPadilla Safarissa. Sovellus julkaistaan GitHub Pagesissa (repo `PeteDePistole/kaiku`, osoite https://petedepistole.github.io/kaiku/). Käyttöliittymän kieli on suomi.

## Periaatteet

- **Ei build-vaihetta.** Pelkkää HTML:ää, CSS:ää ja tavallista JavaScriptiä. Ei npm-riippuvuuksia sovelluksessa (Playwright on vain testeille). Ei frameworkeja.
- **Kaikki data pysyy laitteella** (IndexedDB + localStorage). Ulkoiset kutsut vain: Google Fonts, mp4-muxer CDN:stä M4A-vientiin ja Anthropic API, kun käyttäjä painaa tekoälynappia omalla avaimellaan.
- **Suomenkieliset tekstit ja kommentit.** Termit: *äänitys* (ei "nauhoitus" uusissa teksteissä), *osio*, *taustamusiikki*, *litterointi*, *Teksti/AI*. Sinuttelu.
- Ulkoasu: tumma teema, CSS-muuttujat `:root`issa (`--accent` kulta, `--rec` punainen, `--music` vihreä). Otsikot Cormorant Garamond.

## Rakenne

```
index.html          HTML-runko + skriptien latausjärjestys
css/styles.css      kaikki tyylit
js/*.js             sovelluslogiikka (tavallisia skriptejä, EI ES-moduuleja)
tests/smoke.mjs     Playwright-savutesti
```

Skriptit jakavat yhteisen globaalin näkyvyysalueen (top-level `const`/`let`/`function` näkyvät kaikille tiedostoille). **Latausjärjestys `index.html`:ssä on merkityksellinen** vain koodille, joka ajetaan heti latauksessa; funktiot voivat kutsua toisiaan tiedostorajojen yli. Käynnistys (`boot()`) on viimeisenä `main.js`:ssä. Uusi tiedosto lisätään `index.html`:n script-listaan ennen `main.js`:ää. Vältä nimiä, jotka törmäävät `window`-olion ominaisuuksiin (esim. `name`, `status`, `top`, `close`).

| Tiedosto | Sisältö |
|---|---|
| `util.js` | apufunktiot (`$`, `el`, `fmt`, `clamp`…), ikonit `IC` / `icon()` |
| `storage.js` | IndexedDB-kääre `DB` (storet: entries, sources, chunks) |
| `state.js` | sovelluksen tila `S` |
| `audio.js` | `AudioContext` (`ac()`), äänilähteet `SRC`, musiikit `MUS`, analyysi, PCM-tallennus paloina |
| `demo.js` | syntetisoitu esimerkkinauhoitus ensimmäiselle käynnistykselle |
| `model.js` | nauhoitus → osiot → leikkeet, `edit()` / kumoa / tee uudelleen, `changed()`, tallennus |
| `analysis.js` | aikajana, huiput, tilastot (normalisointi), taukojen tunnistus, musiikin väistö (`duckEnv`) |
| `playback.js` | miksaus (`mixBlock`, sama polku toistolle ja viennille) ja `Player` |
| `record.js` | äänitys (`startRec`/`stopRec`), mikrofonin valinta (`openMic`, `micMenu`), iOS-äänisessio |
| `music-record.js` | taustamusiikin äänitys ulkoisesta laitteesta (USB-C / 3,5 mm) |
| `import-export.js` | äänitteen ja kappaleen tuonti, WAV/M4A-vienti, `deliver()` |
| `ui.js` | renderöinti (`renderAll` ja osat), työkalurivi, osiotoiminnot |
| `denoise.js` | kohinanpoisto (FFT, spektrinen portitus, luo uuden lähteen) |
| `ui-actions.js` | taukojen poisto, toisto, `follow()` |
| `library.js` | Äänitykset-näkymä, nauhoitusten luonti/avaus/poisto, roskien keruu, palautus |
| `export-dialog.js` | vientiikkuna |
| `transcript-ai.js` | litterointi (Web Speech API äänittäessä), Teksti/AI-paneeli, Anthropic-kutsut |
| `dialogs.js` | `dialog()`, `micDialog()`, `menu()`, `toast()` |
| `draw.js` | canvas-piirto: aaltomuoto, musiikkiraita (1/3 korkeudesta), yleisnäkymä |
| `gestures.js` | napautus, valinta, nipistyszoomi, yleisnäkymän selaus |
| `main.js` | piirtosilmukka, staattiset kytkennät (`bindStatic`), `boot()` |

## Tietomalli

- Nauhoitus (`entry`): `{ id, title, created, updated, normalize, sections[], music, trans?, ai? }`.
- Osio: `{ id, name, hue, clips: [{ src, in, out }] }` – leikkeet viittaavat äänilähteeseen sekunteina. Muokkaus ei koskaan muuta ääntä, vaan leikkeitä (paitsi kohinanpoisto, joka luo uuden lähteen).
- Äänilähteet tallennetaan IndexedDB:hen 4 s paloina (`chunks`), metatieto `sources`-storeen.
- `trans[srcId]` = litterointilauseet `{ a, b, text }` lähteen ajassa; osion teksti johdetaan leikkeistä (`secText`).
- `ai.summary` / `ai.comment` = tekoälyn tulokset.
- Kaikki muutokset, jotka pitää voida kumota, tehdään `edit(() => { ... })`-kutsun sisällä. `S.ver` kasvaa jokaisesta muutoksesta ja mitätöi `memo()`-välimuistit.

## iOS-opit (älä riko näitä)

- **Äänitysnappi reagoi `pointerup`-tapahtumaan** (pointer capturella). Kosketuksessa `pointerdown` ei anna sivulle käyttäjän lupaa, jolloin `AudioContext.resume()` jää roikkumaan ja sovellus jumiutuu.
- **AudioContext luodaan uudelleen vasta, kun mikrofoni on auki** (`startRec`: `openMic()` → `closeAC()` → `ac()`). Muuten iOS:n äänisession vaihto jättää kontekstin mykäksi (ensimmäinen äänitys tallentui tyhjänä).
- **Äänityksen jälkeen `releaseAudio()`**: `navigator.audioSession.type = 'auto'` ja kontekstin sulkeminen, jotta toisto noudattaa järjestelmän ulostulovalintaa (USB-laite kytkettynä). Älä aseta sessiota `playback`/`play-and-record`-tilaan ennen äänitystä – se mykisti USB-mikin.
- **Peräkkäiset äänitykset:** `startRec` odottaa, kunnes edellisestä `releaseAudio()`-kutsusta on kulunut `SETTLE_MS`, koska USB-reitti asettuu hitaasti. `openMic` tarkistaa, että avattu raita on pyydetty laite (iOS voi antaa iPhonen oman mikin), ja yrittää kerran uudelleen. Vahtikoira (`watchCapture`/`healCapture`) avaa mykän mikin uudelleen kesken äänityksen.
- Kaikilla iOS:n lupauksilla on aikaraja (`withTimeout`), jotta sovellus ei jää jumiin.
- `MediaRecorder` tallentaa rinnalla varmuuskopiona; sitä käytetään, jos Web Audio -kaappaus jäi vajaaksi.
- Puheentunnistus (litterointi) soittaa iOS:ssä järjestelmän äänimerkin alussa ja lopussa – sitä ei voi estää. Litterointi on oletuksena päällä (`kaiku.tx3`).
- Mikrofoni ei toimi claude.ai:n artefaktikehyksessä; vain omassa https-osoitteessa.
- `AudioContext` pyydetään aina samalla näytteenottotaajuudella (`SR`), koska tallennetut lähteet olettavat sen.

## Testaus

```
npm install
npx playwright install chromium
npm test          # savutesti: äänitys (hiiri + kosketus), toisto, mikin valinta, kohinanpoisto, vienti
npm run check     # JavaScriptin syntaksitarkistus
npm start         # paikallinen palvelin http://localhost:8080
```

Testi käyttää Chromiumin testimikrofonia, joten iOS-käytös pitää aina varmistaa oikealla laitteella. Aja `npm test` jokaisen muutoksen jälkeen ja kerro käyttäjälle, mitä ei voitu testata.

## Julkaisu

Projektikansio on GitHub Pages -repo `PeteDePistole/kaiku` (haara `main`, juurikansio; osoite https://petedepistole.github.io/kaiku/). Käytä sovelluksessa vain suhteellisia polkuja (ei alkuvinoviivaa), koska sivusto on alikansiossa. Julkaisu: commit + `git push`; sivusto päivittyy noin minuutissa. Commit-viestit suomeksi. Älä julkaise ilman käyttäjän lupaa.
