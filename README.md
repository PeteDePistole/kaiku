# Kaiku

Äänipäiväkirja ja podcast-äänitin selaimeen, tehty erityisesti iPhonelle ja iPadille.

**Sovellus:** https://petedepistole.github.io/kaiku/

## Ominaisuudet

- Äänitys osioihin, USB-C-mikin automaattinen valinta ja oma mikrofonivalikko
- Muokkaus: valinta, poisto, rajaus, jako, omaksi osioksi, kumoa / tee uudelleen
- Taukojen ja kohinan poisto
- Taustamusiikki (tiedostosta tai ulkoisesta laitteesta), väistää puhetta automaattisesti
- Litterointi äänittäessä, tekoälyn kommentti ja koonti (oma Anthropic API -avain)
- Vienti WAV- (häviötön 24-bit) tai M4A-tiedostoksi
- Kaikki tallentuu vain omalle laitteelle

## Kehitys

Ei build-vaihetta: avaa `index.html` tai käynnistä paikallinen palvelin.

```
npm install
npx playwright install chromium
npm start     # http://localhost:8080
npm test      # savutesti
```

Rakenne ja kehitysohjeet: [CLAUDE.md](CLAUDE.md).

Mikrofoni toimii vain https-osoitteessa (tai localhostissa).
