// Trainingslogik ohne Oberfläche und ohne Datenbank: Gewichtsvorschlag, Ziel-Wdh., Aufwärmgewicht,
// Rekorde, „Als Nächstes dran“ und Trainingsplan (0.6.0). Regeln und Testfälle: Agent Trainingsexperte.
// Nur Arbeitssätze zählen; Aufwärmsätze werden hier immer herausgefiltert.
import { VORLAGEN } from './startdaten.js';

const rund = (x, stellen = 3) => Math.round(x * 10 ** stellen) / 10 ** stellen;

const istCardio = (u) => u.typ === 'cardio';
const istKoerpergewicht = (u) => u.geraet === 'kg';
const istNurWdh = (u) => istKoerpergewicht(u) && u.modus === 'nurWdh';
const istZusatz = (u) => istKoerpergewicht(u) && u.modus === 'zusatz';
const istZeit = (u) => istKoerpergewicht(u) && u.modus === 'zeit';

const arbeit = (saetze) => (saetze || []).filter((s) => !s.aufwaermen);

/**
 * Gewichtsvorschlag aus den Sätzen vom letzten Mal (in Reihenfolge). Gilt für Übungen mit Gewicht
 * und für das Zusatzgewicht. Liefert { wert, basis } oder null (erstes Mal, Cardio, Nur Wdh.).
 */
export function gewichtsVorschlag(uebung, saetzeLetztesMal) {
  if (istCardio(uebung) || istNurWdh(uebung)) return null;
  const s = arbeit(saetzeLetztesMal).filter((x) => typeof x.gewicht === 'number');
  if (s.length === 0) return null;
  const stufe = uebung.stufe || 2.5;
  const basis = Math.max(...s.map((x) => x.gewicht));
  let wert = basis;
  if (s.every((x) => x.gewicht === basis && x.wdh >= 10)) wert = basis + stufe;
  else if (s.slice(0, -1).some((x) => x.wdh < 6)) wert = Math.max(0, basis - stufe);
  return { wert: rund(wert), basis };
}

/** Nur Wdh.: beste Wdh. eines Arbeitssatzes vom letzten Mal + 1, sonst null. */
export function zielWdh(uebung, saetzeLetztesMal) {
  if (!istNurWdh(uebung)) return null;
  const s = arbeit(saetzeLetztesMal);
  if (s.length === 0) return null;
  return Math.max(...s.map((x) => x.wdh)) + 1;
}

/**
 * Vorschlag für Karte und Satz-Fenster.
 * { art: 'gewicht' | 'zusatz' | 'wdh' | 'cardio' | 'erstes', wert, diff }
 */
export function vorschlag(uebung, eintraegeLetztesMal) {
  const e = eintraegeLetztesMal || [];
  if (istCardio(uebung)) return e.length ? { art: 'cardio', wert: e.at(-1).dauerMin, diff: 0 } : { art: 'erstes', wert: null, diff: 0 };
  if (istZeit(uebung)) {
    const s = arbeit(e);
    // Ziel-Zeit = längster Arbeitssatz vom letzten Mal + 5 s (Trainingsexperte).
    return s.length ? { art: 'zeit', wert: Math.max(...s.map((x) => x.wdh)) + 5, diff: 0 } : { art: 'erstes', wert: null, diff: 0 };
  }
  if (istNurWdh(uebung)) {
    const ziel = zielWdh(uebung, e);
    return ziel === null ? { art: 'erstes', wert: null, diff: 0 } : { art: 'wdh', wert: ziel, diff: 0 };
  }
  const v = gewichtsVorschlag(uebung, e);
  if (!v) return { art: 'erstes', wert: null, diff: 0 };
  return { art: istZusatz(uebung) ? 'zusatz' : 'gewicht', wert: v.wert, diff: rund(v.wert - v.basis) };
}

/**
 * Aufwärmgewicht: 65 % des Arbeitsgewichts, auf ein Vielfaches der Stufe abgerundet.
 * Ergibt das Abrunden 0, bei Körpergewicht-Übungen und ohne Gewicht: null.
 */
export function aufwaermGewicht(uebung, arbeitsgewicht) {
  if (istCardio(uebung) || istKoerpergewicht(uebung)) return null;
  if (typeof arbeitsgewicht !== 'number' || !(arbeitsgewicht > 0)) return null;
  const stufe = uebung.stufe || 2.5;
  const stufen = Math.floor(rund((arbeitsgewicht * 65) / (stufe * 100), 6));
  // Abgerundet auf die Stufe; ergibt das 0, gibt es kein Aufwärmgewicht (Schalter markiert nur).
  if (stufen < 1) return null;
  return rund(stufen * stufe);
}

// ---------- Rekorde ----------

/** 1RM eines Satzes: genau 1 Wdh. = belegt, sonst geschätzt nach Epley; auf 0,1 kg gerundet. */
export function einerMax(satz) {
  if (satz.wdh === 1) return { wert: rund(satz.gewicht, 1), belegt: true };
  return { wert: rund(satz.gewicht * (1 + satz.wdh / 30), 1), belegt: false };
}

/**
 * Rekorde einer Übung aus ihren Sätzen (Kraft) bzw. Cardio-Einträgen. Aufwärmsätze zählen nicht.
 * Jeder Wert ist null, solange es keinen passenden Satz gibt.
 * - Gewicht: schwerstes ({ gewicht, wdh }, ≥ 6 Wdh.), einerMax ({ wert, belegt })
 * - Nur Wdh.: meisteWdh
 * - Zusatzgewicht: meisteWdhOhne (Wdh. ohne Zusatz), schwerstesZusatz ({ gewicht, wdh }, ≥ 6 Wdh.)
 * - Cardio: laengsteDauer (min), laengsteStrecke (km)
 */
export function rekorde(uebung, eintraege) {
  if (istCardio(uebung)) {
    const c = eintraege || [];
    const dauer = c.map((x) => x.dauerMin);
    const km = c.map((x) => x.km).filter((x) => typeof x === 'number' && x > 0);
    return {
      art: 'cardio',
      laengsteDauer: dauer.length ? Math.max(...dauer) : null,
      laengsteStrecke: km.length ? Math.max(...km) : null
    };
  }
  const s = arbeit(eintraege);
  if (istNurWdh(uebung)) {
    return { art: 'wdh', meisteWdh: s.length ? Math.max(...s.map((x) => x.wdh)) : null };
  }
  const mitGewicht = s.filter((x) => typeof x.gewicht === 'number');
  const schwerster = (liste) => liste.reduce((best, x) => (!best || x.gewicht > best.gewicht
    || (x.gewicht === best.gewicht && x.wdh > best.wdh) ? { gewicht: x.gewicht, wdh: x.wdh } : best), null);
  if (istZeit(uebung)) {
    const zeiten = s.filter((x) => typeof x.wdh === 'number');
    return { art: 'zeit', laengsteZeit: zeiten.length ? Math.max(...zeiten.map((x) => x.wdh)) : null };
  }
  if (istZusatz(uebung)) {
    const ohne = mitGewicht.filter((x) => x.gewicht === 0);
    return {
      art: 'zusatz',
      meisteWdhOhne: ohne.length ? Math.max(...ohne.map((x) => x.wdh)) : null,
      schwerstesZusatz: schwerster(mitGewicht.filter((x) => x.gewicht > 0 && x.wdh >= 6))
    };
  }
  let best = null;
  for (const x of mitGewicht) {
    const e = einerMax(x);
    if (!best || e.wert > best.wert || (e.wert === best.wert && e.belegt && !best.belegt)) best = e;
  }
  return { art: 'gewicht', schwerstes: schwerster(mitGewicht.filter((x) => x.wdh >= 6)), einerMax: best };
}

const formatZeit = (sekunden) => {
  if (sekunden < 60) return `${sekunden} Sek.`;
  const min = Math.floor(sekunden / 60);
  const sek = sekunden % 60;
  return `${min}:${String(sek).padStart(2, '0')}`;
};

const zahl = (w) => String(w).replace('.', ',');

/**
 * Neue Rekorde durch genau einen neuen Eintrag: vergleicht alle früheren Arbeitssätze der Übung
 * (`vorher`, ohne den neuen) mit `vorher + neu`. Nur echt größer zählt; Aufwärmsätze nie.
 * Liefert eine Liste { lang, kurz } (lang = Text bei einem Rekord, kurz = Teil bei zweien).
 */
export function neueRekorde(uebung, vorher, neu) {
  if (!neu || neu.aufwaermen) return [];
  const a = rekorde(uebung, vorher);
  const b = rekorde(uebung, [...(vorher || []), neu]);
  const groesser = (x, y) => y !== null && (x === null || y > x);
  const liste = [];
  if (b.art === 'cardio') {
    if (groesser(a.laengsteDauer, b.laengsteDauer)) liste.push({ lang: `Längste Dauer: ${zahl(b.laengsteDauer)} min`, kurz: `${zahl(b.laengsteDauer)} min` });
    if (groesser(a.laengsteStrecke, b.laengsteStrecke)) liste.push({ lang: `Längste Strecke: ${zahl(b.laengsteStrecke)} km`, kurz: `${zahl(b.laengsteStrecke)} km` });
  } else if (b.art === 'wdh') {
    if (groesser(a.meisteWdh, b.meisteWdh)) liste.push({ lang: `Meiste Wdh.: ${b.meisteWdh}`, kurz: `${b.meisteWdh} Wdh.` });
  } else if (b.art === 'zeit') {
    if (groesser(a.laengsteZeit, b.laengsteZeit)) liste.push({ lang: `Längste Zeit: ${formatZeit(b.laengsteZeit)}`, kurz: `${formatZeit(b.laengsteZeit)}` });
  } else if (b.art === 'zusatz') {
    if (groesser(a.meisteWdhOhne, b.meisteWdhOhne)) liste.push({ lang: `Meiste Wdh. ohne Zusatz: ${b.meisteWdhOhne}`, kurz: `${b.meisteWdhOhne} Wdh. ohne Zusatz` });
    if (b.schwerstesZusatz && groesser(a.schwerstesZusatz?.gewicht ?? null, b.schwerstesZusatz.gewicht)) {
      const t = `+${zahl(b.schwerstesZusatz.gewicht)} kg × ${b.schwerstesZusatz.wdh}`;
      liste.push({ lang: `Schwerstes Zusatzgewicht: ${t}`, kurz: t });
    }
  } else {
    if (b.schwerstes && groesser(a.schwerstes?.gewicht ?? null, b.schwerstes.gewicht)) {
      const t = `${zahl(b.schwerstes.gewicht)} kg × ${b.schwerstes.wdh}`;
      liste.push({ lang: `Schwerstes Gewicht: ${t}`, kurz: t });
    }
    if (b.einerMax && groesser(a.einerMax?.wert ?? null, b.einerMax.wert)) {
      const label = b.einerMax.belegt ? 'belegt' : 'geschätzt';
      liste.push({ lang: `1RM: ${zahl(b.einerMax.wert)} kg (${label})`, kurz: `1RM ${zahl(b.einerMax.wert)} kg (${label})` });
    }
  }
  return liste;
}

/** Text für den Rekord-Hinweis oder null. */
export function rekordHinweis(uebung, liste) {
  if (!liste || liste.length === 0) return null;
  if (liste.length === 1) return { titel: `Neuer Rekord · ${uebung.name}`, text: liste[0].lang };
  return { titel: `${liste.length} neue Rekorde · ${uebung.name}`, text: liste.map((r) => r.kurz).join(' · ') };
}

// ---------- Als Nächstes dran ----------

const tagNummer = (iso) => {
  const d = new Date(iso);
  return Math.round(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / 86400000);
};

/**
 * Vorschlagbare Art, die am längsten her ist (nach Kalendertagen). Noch nie trainierte Arten
 * werden übersprungen, Gleichstand → Reihenfolge der Liste. zuletzt: Map artId → ISO-Beginn
 * (nur die gewählte Art zählt). Liefert { art, zuletzt } oder null.
 */
export function alsNaechstesDran(arten, zuletzt) {
  let best = null;
  for (const art of [...arten].sort((a, b) => a.reihenfolge - b.reihenfolge)) {
    if (!art.vorschlagbar || art.ausgeblendet) continue;
    const iso = zuletzt.get(art.id);
    if (!iso) continue;
    if (!best || tagNummer(iso) < tagNummer(best.zuletzt)) best = { art, zuletzt: iso };
  }
  return best;
}

// ---------- Trainingsplan (0.6.0, Backlog #39) ----------
// Eine Vorlage ist ein Zyklus von Trainingsart-IDs (Tage). Der Stand je Vorlage ist der Index des
// zuletzt trainierten Tags (null = keiner). Ein Tag ohne Treffer ändert den Stand nicht.

const istIndex = (w, n) => Number.isInteger(w) && w >= 0 && w < n;

/**
 * Neuer Stand nach einem beendeten Training der Art `artId` (nur wenn es mindestens einen Eintrag hat).
 * Nächster Tag mit dieser Art zyklisch vorwärts nach L; ohne Stand ab dem ersten Tag. Gibt es keinen
 * Tag mit dieser Art, bleibt L. Liegt der Treffer bei L selbst, bleibt L (idempotent).
 */
export function aktualisiereStand(vorlage, L, artId) {
  const tage = vorlage.tage;
  const n = tage.length;
  const start = L === null || L === undefined ? 0 : (L + 1) % n;
  for (let k = 0; k < n; k++) {
    const i = (start + k) % n;
    if (tage[i] === artId) return i;
  }
  return L ?? null;
}

/** Vorschlag = Tag (L + 1) im Zyklus; ohne Stand der erste Tag. Liefert { index, artId, n }. */
export function planVorschlag(vorlage, L) {
  const n = vorlage.tage.length;
  const index = L === null || L === undefined ? 0 : (L + 1) % n;
  return { index, artId: vorlage.tage[index], n };
}

/**
 * Prüft Trainingsplan-Daten aus dem Speicher oder aus einer Sicherung streng. Liefert
 * { vorlage, stand } oder null (= ohne Plan, kein Stand). Ungültig ist alles, was nicht passt:
 * unbekannte Vorlage, unbekannte Stand-ID, Index außerhalb des Zyklus.
 */
export function pruefeTrainingsplan(roh, vorlagen = VORLAGEN) {
  if (!roh || typeof roh !== 'object' || Array.isArray(roh)) return null;
  const nach = new Map(vorlagen.map((v) => [v.id, v]));
  const vorlage = roh.vorlage ?? null;
  if (vorlage !== null && !nach.has(vorlage)) return null;
  const stand = roh.stand ?? {};
  if (typeof stand !== 'object' || Array.isArray(stand)) return null;
  const ergebnis = {};
  for (const [id, idx] of Object.entries(stand)) {
    const v = nach.get(id);
    if (!v) return null;
    if (idx !== null && !istIndex(idx, v.tage.length)) return null;
    ergebnis[id] = idx;
  }
  return { vorlage, stand: ergebnis };
}

// ---------- Gesamtfortschritt (0.7.0, Backlog #40) ----------
// Regeln: Agenten/Trainingsexperte/Ausgang/Gesamtfortschritt.md. Nur Gewichtsübungen (kein Körpergewicht,
// keine Zeit, kein Cardio), nur Arbeitssätze mit Gewicht > 0 und ≥ 1 Wdh., nur beendete Trainings mit
// ihrem Beginn als Datum. Die Obergrenze 10 Wdh. gilt nur hier, nicht im 1RM-Rekord (einerMax).

export const GF_ZEITRAEUME = ['monat', 'drei', 'gesamt'];
export const GF_MINDESTENS = 5;
const GF_AUSREISSER = 50;
const GF_OBERGRENZE_WDH = 10;
const GF_TOLERANZ = 1e-9;

/** Satzwert: bei 1 Wdh. das Gewicht selbst, sonst Gewicht × (1 + min(Wdh.; 10) ÷ 30). */
export function gfSatzwert(satz) {
  if (satz.wdh === 1) return satz.gewicht;
  return satz.gewicht * (1 + Math.min(satz.wdh, GF_OBERGRENZE_WDH) / 30);
}

/** Gewichtsübung = Modus „Gewicht“: kein Cardio, kein Körpergewicht (Gerät KG mit Modus Zusatz/Nur Wdh./Zeit). */
const gfGewichtsUebung = (u) => u.typ !== 'cardio' && u.geraet !== 'kg';
const gfZaehlt = (s) => !s.aufwaermen && typeof s.gewicht === 'number' && s.gewicht > 0
  && typeof s.wdh === 'number' && s.wdh >= 1;

/** Kaufmännisch auf ganze Zahl, 0,5 weg von 0. Null ohne Vorzeichen. */
const gfRunden = (x) => {
  const r = Math.floor(Math.abs(x) + 0.5 + GF_TOLERANZ);
  if (r === 0) return 0;
  return x < 0 ? -r : r;
};

const gfMedian = (liste) => {
  const s = [...liste].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * Gesamtfortschritt für einen Zeitraum ('monat' | 'drei' | 'gesamt'). Reine Funktion ohne Datenbank:
 * `daten` wie db.leseDaten(), `jetzt` ein Datum (Tag 0 = heute, lokale Kalenderzeit).
 * Liefert { zeitraum, wert, n, grund, uebungen }:
 * - wert: ganze Prozent (kaufmännisch) oder null
 * - n: Zahl der gewerteten Übungen nach dem Ausreißer-Filter
 * - grund: 'ok' | 'wenigDaten' (n < 5) | 'spanne' (Gesamt: Datenspanne unter 60 Tage)
 * - uebungen: je Übung mit Fenstern { id, c (in %, ungerundet), zaehlt (|c| ≤ 50 %) }
 */
export function gesamtfortschritt(daten, zeitraum, jetzt = new Date()) {
  const heute = tagNummer(jetzt);
  const uebungNach = new Map((daten.uebungen || []).map((u) => [u.id, u]));
  const beendet = new Map((daten.trainings || []).filter((t) => t.endedAt && t.startedAt).map((t) => [t.id, t]));
  const saetze = [];
  for (const s of daten.saetze || []) {
    const t = beendet.get(s.trainingId);
    const u = uebungNach.get(s.uebungId);
    if (!t || !u || !gfGewichtsUebung(u) || !gfZaehlt(s)) continue;
    saetze.push({ uebungId: s.uebungId, tag: tagNummer(t.startedAt), wert: gfSatzwert(s) });
  }

  let jetztFenster;
  let davorFenster;
  if (zeitraum === 'gesamt') {
    // Erster Monat = 30 Tage ab dem ersten zählenden Training; letzter Monat = Tag −29 bis 0.
    // Die Datenspanne (E bis heute, inklusive) muss mindestens 60 Tage sein.
    const erster = saetze.length ? Math.min(...saetze.map((z) => z.tag)) : null;
    if (erster === null || heute - erster + 1 < 60) {
      return { zeitraum, wert: null, n: 0, grund: 'spanne', uebungen: [] };
    }
    jetztFenster = [heute - 29, heute];
    davorFenster = [erster, erster + 29];
  } else {
    const tage = zeitraum === 'drei' ? 90 : 30;
    jetztFenster = [heute - tage + 1, heute];
    davorFenster = [heute - 2 * tage + 1, heute - tage];
  }

  const bestwerte = ([von, bis]) => {
    const m = new Map();
    for (const z of saetze) {
      if (z.tag < von || z.tag > bis) continue;
      m.set(z.uebungId, Math.max(m.get(z.uebungId) ?? -Infinity, z.wert));
    }
    return m;
  };
  const jetztBest = bestwerte(jetztFenster);
  const davorBest = bestwerte(davorFenster);

  const uebungen = [];
  for (const [id, b] of davorBest) {
    if (!jetztBest.has(id) || !(b > 0)) continue;
    const c = ((jetztBest.get(id) - b) / b) * 100;
    uebungen.push({ id, c, zaehlt: Math.abs(c) <= GF_AUSREISSER + GF_TOLERANZ });
  }

  const gezaehlt = uebungen.filter((u) => u.zaehlt).map((u) => u.c);
  const n = gezaehlt.length;
  if (n < GF_MINDESTENS) return { zeitraum, wert: null, n, grund: 'wenigDaten', uebungen };
  return { zeitraum, wert: gfRunden(gfMedian(gezaehlt)), n, grund: 'ok', uebungen };
}
