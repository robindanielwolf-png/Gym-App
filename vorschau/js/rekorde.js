// Mehr → Rekorde (Backlog #33, Design Screen 09): Suche nach jeder Übung und bis zu 4 Hauptübungen mit Stern.
// Je Hauptübung: Rekordwert, Liniendiagramm über die Zeit und Umschalter Arbeitssatz-Max ↔ 1RM.
// Rechnung wie im Übungsdetail (uebungsdetail.js) und aus regeln.js (einerMax, rekorde).
// 0.7.0 (#40): Gesamtfortschritt-Karte oben (Rechnung: gesamtfortschritt() in regeln.js).
import * as db from './db.js';
import { datumKurz, kommaZahl } from './format.js';
import { istCardio, istNurWdh, istZeit, istZusatz } from './logik.js';
import { einerMax, gesamtfortschritt, GF_MINDESTENS, GF_ZEITRAEUME, rekorde } from './regeln.js';
import { einmalig, griff, h, icon, leerHinweis, oeffneSheet, sheetKopf, zeigeHinweis } from './ui.js';
import { achse, messart, oeffneUebungsdetail, trainingsDerUebung } from './uebungsdetail.js';
import { WDH_UEBUNGEN, wdhKarte, wdhLetzte14 } from './wdh-verlauf.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
// Gesamtfortschritt (0.7.0, #40): Texte wörtlich nach Design-Vorgabe; Zeitraum-Zeile je Umschalter-Wahl.
const GF_TEXTE = {
  monat: { seg: 'Monat', zeile: 'letzte 30 Tage' },
  drei: { seg: '3 Monate', zeile: 'letzte 90 Tage' },
  gesamt: { seg: 'Gesamt', zeile: 'erster gegen letzten Monat' }
};
// Vorbelegung, solange noch nichts gewählt ist (IDs aus startdaten.js).
export const STANDARD_HAUPTUEBUNGEN = ['s-bankdruecken-frei', 's-kniebeuge', 's-kreuzheben', 's-klimmzuege'];
const HAUPT_MAX = 4;

const zeit = (iso) => (iso ? Date.parse(iso) : 0);

function svg(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

/** Gewichtsübungen ohne Zusatz, Wdh. und Zeit haben ein 1RM. */
const hatEinerMax = (u) => !istCardio(u) && !istNurWdh(u) && !istZeit(u) && !istZusatz(u);

/** Arten einer Übung: Arbeitssatz-Max (immer, wie im Übungsdetail) und 1RM (nur Gewichtsübungen). */
function artenVon(u) {
  return {
    basis: messart(u),
    einer: hatEinerMax(u) ? { titel: '1RM (kg)', wert: (e) => einerMax(e).wert, text: (w) => `${kommaZahl(w)} kg` } : null
  };
}

/** Punkte je Training, älteste zuerst; Werte von 0 zählen nicht (z. B. Zusatzgewicht ohne Zusatz). */
function punkteVon(daten, u, art) {
  return trainingsDerUebung(daten, u, art).filter((p) => p.wert > 0);
}

/** Gewichts- und Zusatzübungen: Arbeitssatz-Max nach Regel R1 (Bugfix 0.5.0-2). */
const nachR1 = (u) => hatEinerMax(u) || istZusatz(u);

/**
 * Arbeitssatz-Max nach R1, je Training: schwerster Satz mit ≥ 6 Wdh. (Zusatz: schwerstesZusatz),
 * berechnet mit rekorde() aus regeln.js. Trainings ohne passenden Satz entfallen.
 */
function schwersteJeTraining(daten, u) {
  return trainingsDerUebung(daten, u, messart(u)).flatMap((p) => {
    const r = rekorde(u, p.eintraege);
    const s = istZusatz(u) ? r.schwerstesZusatz : r.schwerstes;
    return s ? [{ training: p.training, eintraege: p.eintraege, wert: s.gewicht, satz: s }] : [];
  });
}

/** Liniendiagramm 315 × 112 (Design Screen 09), Achse wie im Übungsdetail. */
function minidiagramm(pk, art) {
  const B = 315, H = 112, L = 30, R = 308, O = 10, U = 88;
  const bild = svg('svg', { viewBox: `0 0 ${B} ${H}`, class: 'rk-chart', role: 'img', 'aria-label': art.titel });
  const werte = pk.map((p) => p.wert);
  const { unten, oben, ticks } = achse(Math.min(...werte), Math.max(...werte));
  const t0 = zeit(pk[0].training.startedAt);
  const t1 = zeit(pk.at(-1).training.startedAt);
  const x = (t) => (t1 === t0 ? (L + R) / 2 : L + ((t - t0) / (t1 - t0)) * (R - L));
  const y = (v) => O + (1 - (v - unten) / (oben - unten)) * (U - O);

  const raster = svg('g', { class: 'rk-raster' });
  const beschriftung = svg('g');
  for (const v of ticks) {
    raster.append(svg('line', { x1: L, x2: R, y1: y(v), y2: y(v) }));
    const text = svg('text', { x: L - 6, y: y(v) + 4, 'text-anchor': 'end' });
    text.textContent = kommaZahl(v);
    beschriftung.append(text);
  }
  const xy = pk.map((p) => [x(zeit(p.training.startedAt)), y(p.wert)]);
  const letzter = xy.at(-1);
  bild.append(raster, beschriftung,
    svg('polyline', { class: 'rk-linie', points: xy.map((p) => p.join(',')).join(' ') }),
    ...xy.map(([cx, cy]) => svg('circle', { class: 'rk-punkt', cx, cy, r: 2.6 })),
    svg('circle', { class: 'rk-letzter', cx: letzter[0], cy: letzter[1], r: 5 }));
  return bild;
}

/**
 * Füllt den Platz (slot) der Unterseite Mehr → Rekorde. Gibt die Funktion zurück, die beim Öffnen
 * und nach Datenänderungen die Daten neu lädt.
 */
export function initRekorde(slot) {
  let daten = null;
  let haupt = [];
  const modusWahl = new Map(); // Übungs-ID → 'einer', sonst Arbeitssatz-Max
  const eingabe = h('input', {
    type: 'search',
    placeholder: 'Übung suchen',
    'aria-label': 'Übung suchen',
    oninput: () => zeichne()
  });
  const inhalt = h('div');

  // Gesamtfortschritt-Karte (0.7.0, #40). Der Zeitraum gilt nur für diese Sitzung (keine Speicherung).
  // Aufbau bleibt stehen; bei Umschalten werden nur Inhalt und Zustand der Knöpfe geändert, damit der Fokus bleibt.
  let gfZeitraum = 'monat';
  const gfWert = h('div', { class: 'gf-wert-bereich', 'aria-live': 'polite' });
  const gfKnoepfe = GF_ZEITRAEUME.map((id) => h('button', {
    type: 'button',
    role: 'radio',
    'aria-checked': 'false',
    tabindex: '-1',
    'data-zeitraum': id,
    text: GF_TEXTE[id].seg,
    onclick: () => gfWaehle(id)
  }));
  const gfSeg = h('div', { class: 'seg gf-seg', role: 'radiogroup', 'aria-label': 'Zeitraum', onkeydown: (ev) => gfTaste(ev) }, gfKnoepfe);
  const gfKarte = h('section', { class: 'gf-karte', 'aria-labelledby': 'gf-titel', hidden: true },
    h('h2', { class: 'gf-titel', id: 'gf-titel', text: 'Gesamtfortschritt' }),
    gfWert,
    gfSeg);

  slot.replaceChildren(
    h('div', { class: 'title-row' }, h('h1', { class: 'largetitle', text: 'Rekorde' })),
    gfKarte,
    h('div', { class: 'search rk-suche' }, icon('i-search', 's16'), eingabe),
    inhalt);

  function gfWaehle(id) {
    gfZeitraum = id;
    gfZeichne();
  }

  /** Pfeiltasten links/rechts wechseln den Zeitraum (mit Umlauf) und setzen den Fokus mit.
   *  Ausgangspunkt ist die fokussierte Stufe (Radiogruppen-Muster), sonst die gewählte. */
  function gfTaste(ev) {
    const schritt = { ArrowRight: 1, ArrowLeft: -1 }[ev.key];
    if (!schritt) return;
    ev.preventDefault();
    const n = GF_ZEITRAEUME.length;
    const fokus = gfKnoepfe.indexOf(document.activeElement);
    const von = fokus >= 0 ? fokus : GF_ZEITRAEUME.indexOf(gfZeitraum);
    const neu = GF_ZEITRAEUME[(von + schritt + n) % n];
    gfWaehle(neu);
    gfKnoepfe[GF_ZEITRAEUME.indexOf(neu)].focus();
  }

  /** Zeichnet die Karte aus den geladenen Daten neu. Vor dem Laden bleibt sie ausgeblendet. */
  function gfZeichne() {
    if (!daten) { gfKarte.hidden = true; return; }
    gfKarte.hidden = false;
    for (const k of gfKnoepfe) {
      const an = k.dataset.zeitraum === gfZeitraum;
      k.className = an ? 'on' : '';
      k.setAttribute('aria-checked', String(an));
      k.tabIndex = an ? 0 : -1;
    }
    gfWert.replaceChildren(...gfInhalt(gesamtfortschritt(daten, gfZeitraum)));
  }

  /** Inhalt der Karte (Zahl bzw. Hinweis, Zeitraum-Zeile, Info) aus dem Ergebnis der Rechnung. */
  function gfInhalt(e) {
    const zeile = h('div', { class: 'gf-unter', text: GF_TEXTE[e.zeitraum].zeile });
    if (e.grund === 'spanne') {
      return [
        h('div', { class: 'gf-zahl-text', text: 'zu wenig Daten' }),
        zeile,
        h('p', { class: 'gf-hinweis', text: 'Gesamt braucht Training über mindestens 60 Tage.' })
      ];
    }
    if (e.grund === 'wenigDaten') {
      return [
        h('div', { class: 'gf-zahl-text', text: `zu wenig Daten (${e.n} von ${GF_MINDESTENS})` }),
        zeile,
        h('p', { class: 'gf-hinweis', text: `Braucht ${GF_MINDESTENS} vergleichbare Gewichtsübungen aus beiden Zeiträumen.` })
      ];
    }
    const w = e.wert;
    const zahl = w > 0 ? { text: `+${w} %`, aria: `Plus ${w} Prozent` }
      : w < 0 ? { text: `−${-w} %`, aria: `Minus ${-w} Prozent` }
        : { text: '0 %', aria: '0 Prozent' };
    return [
      h('div', { class: 'gf-zahl', role: 'img', 'aria-label': zahl.aria, text: zahl.text }),
      zeile,
      h('p', { class: 'gf-info', text: `Median über ${e.n} Übungen · nur Gewichtsübungen` })
    ];
  }

  const umschalten = async (u) => {
    let neu;
    if (haupt.includes(u.id)) {
      neu = haupt.filter((id) => id !== u.id);
    } else if (haupt.length >= HAUPT_MAX) {
      zeigeHinweis({ titel: 'Höchstens 4 Hauptübungen', text: 'Wähle zuerst eine ab (Stern antippen).', iconName: 'i-star' });
      return;
    } else {
      neu = [...haupt, u.id];
    }
    haupt = neu;
    zeichne();
    try {
      await db.setzeHauptuebungen(neu);
    } catch (e) {
      console.error('Hauptübungen konnten nicht gespeichert werden:', e);
    }
  };

  const stern = (u) => {
    const an = haupt.includes(u.id);
    return h('button', {
      class: `rk-stern${an ? ' on' : ''}`,
      type: 'button',
      'aria-label': an ? `${u.name} nicht mehr als Hauptübung` : `${u.name} als Hauptübung`,
      'aria-pressed': String(an),
      onclick: () => umschalten(u)
    }, icon('i-star', 's24'));
  };

  /** Kopfzeile der Karte: Rekordwert und Zusatz, wie in Screen 09. */
  const kopfText = (u, a, modus, pk, alle) => {
    if (modus === 'einer') {
      const r = rekorde(u, alle).einerMax;
      if (!r) return { wert: '–', unter: 'Noch kein Arbeitssatz' };
      const quelle = alle.find((e) => { const m = einerMax(e); return m.wert === r.wert && m.belegt === r.belegt; });
      const unter = r.belegt ? 'belegt · 1 Wdh.' : `geschätzt${quelle ? ` · aus ${kommaZahl(quelle.gewicht)} × ${quelle.wdh}` : ''}`;
      return { wert: `${kommaZahl(r.wert)} kg`, unter };
    }
    if (nachR1(u)) {
      const r = rekorde(u, alle);
      const s = istZusatz(u) ? r.schwerstesZusatz : r.schwerstes;
      if (!s) return { wert: '–', unter: 'Kein Satz mit ≥ 6 Wdh.' };
      const treffer = pk.find((p) => p.eintraege.some((x) => x.gewicht === s.gewicht && x.wdh === s.wdh));
      const datum = treffer ? datumKurz(treffer.training.startedAt) : '';
      return { wert: a.basis.text(s.gewicht), unter: `× ${s.wdh}${datum ? ` · ${datum}` : ''}` };
    }
    if (pk.length === 0) return { wert: '–', unter: 'Noch kein Arbeitssatz' };
    const best = pk.reduce((b, p) => (p.wert > b.wert || (p.wert === b.wert && zeit(p.training.startedAt) > zeit(b.training.startedAt)) ? p : b));
    const datum = datumKurz(best.training.startedAt);
    const satz = best.eintraege.find((e) => a.basis.wert(e) === best.wert);
    const mitWdh = hatEinerMax(u) || istZusatz(u);
    return { wert: a.basis.text(best.wert), unter: mitWdh && satz ? `× ${satz.wdh} · ${datum}` : datum };
  };

  const karte = (u) => {
    const a = artenVon(u);
    const modus = a.einer && modusWahl.get(u.id) === 'einer' ? 'einer' : 'max';
    const art = modus === 'einer' ? a.einer : a.basis;
    const alle = trainingsDerUebung(daten, u, a.basis).flatMap((p) => p.eintraege);
    const pk = modus === 'max' && nachR1(u) ? schwersteJeTraining(daten, u) : punkteVon(daten, u, art);
    const k = kopfText(u, a, modus, pk, alle);
    const umschalter = a.einer && h('div', { class: 'seg rk-seg' },
      [['max', 'Arbeitssatz-Max'], ['einer', '1RM']].map(([id, text]) => h('button', {
        type: 'button',
        class: id === modus ? 'on' : '',
        text,
        onclick: () => { modusWahl.set(u.id, id); zeichne(); }
      })));
    return h('div', { class: 'rk-karte' },
      h('div', { class: 'rk-kopf' },
        h('button', { class: 'rk-name', type: 'button', text: u.name, onclick: () => oeffneUebungsdetail(daten, u) }),
        stern(u)),
      h('div', { class: 'rk-wert', text: k.wert }),
      h('div', { class: 'rk-unter', text: k.unter }),
      pk.length > 0 && h('div', { class: 'rk-grafik', onclick: () => oeffneUebungsdetail(daten, u) }, minidiagramm(pk, art)),
      umschalter,
      WDH_UEBUNGEN.includes(u.id) && wdhKarte(wdhLetzte14(daten, u.id)));
  };

  const hauptTeil = () => {
    const liste = haupt.map((id) => daten.uebungen.find((u) => u.id === id)).filter(Boolean);
    return [
      h('div', { class: 'section-h', text: 'Hauptübungen' }),
      liste.length
        ? h('div', { class: 'rk-liste' }, liste.map(karte))
        : leerHinweis({ iconName: 'i-star', headline: 'Noch keine Hauptübung', subhead: 'Suche eine Übung und tippe auf den Stern.' }),
      h('p', { class: 'foot-links', text: 'Bis zu 4 Hauptübungen. Stern antippen zum Wählen oder Abwählen.' })
    ];
  };

  const sucheTeil = (text) => {
    const treffer = daten.uebungen
      .filter((u) => u.name.toLowerCase().includes(text))
      .sort((a, b) => a.name.localeCompare(b.name, 'de'));
    if (treffer.length === 0) return [leerHinweis({ iconName: 'i-search', headline: 'Keine Übung gefunden' })];
    return [h('div', { class: 'list oben-16' }, treffer.map((u) =>
      h('div', { class: 'row rk-zeile' },
        h('button', { class: 'rk-name-knopf', type: 'button', onclick: () => oeffneUebungsdetail(daten, u), text: u.name }),
        stern(u))))];
  };

  const koerpergewichtZeile = () => {
    const kg = (daten.koerpergewicht || [])[0]?.kg || null;
    return h('div', { class: 'list oben-16' },
      h('button', { class: 'row', type: 'button', onclick: () => oeffneKoerpergewichtEdit(kg) },
        h('div', { class: 'main' },
          h('div', { class: 't', text: 'Körpergewicht' }),
          h('div', { class: 'val', text: kg !== null ? `${kommaZahl(kg)} kg` : '–' })),
        h('span', { class: 'weiter' }, icon('i-chev', 's16 chev'))));
  };

  function zeichne() {
    if (!daten) return;
    const text = eingabe.value.trim().toLowerCase();
    const teil = text ? sucheTeil(text) : hauptTeil();
    inhalt.replaceChildren(...teil, koerpergewichtZeile(), h('div', { class: 'abstand-16' }));
  }

  /** Körpergewicht bearbeiten (wie bisher auf dem Tab Rekorde). */
  function oeffneKoerpergewichtEdit(aktuellesKg) {
    const { schliessen } = oeffneSheet({
      klasse: 'kg-sheet',
      fokusBleibt: true,
      baue: (zu) => [
        griff(),
        sheetKopf('Körpergewicht', zu),
        h('div', { class: 'sheet-content' },
          h('div', { class: 'sheet-item' },
            h('label', { text: 'Gewicht (kg)' }),
            h('input', {
              id: 'kg-eingabe',
              type: 'number',
              step: '0.1',
              min: '0',
              value: aktuellesKg ? kommaZahl(aktuellesKg) : '',
              placeholder: 'z.B. 78,5',
              onchange: async (e) => {
                const wert = e.target.value.trim();
                if (!wert) return;
                const neuesKg = parseFloat(wert.replace(',', '.'));
                if (isNaN(neuesKg) || neuesKg <= 0) return;
                try {
                  await db.speichereKoerpergewicht(neuesKg);
                  window.dispatchEvent(new Event('gym-daten-geaendert'));
                  schliessen();
                } catch (err) {
                  console.error('Fehler beim Speichern des Körpergewichts:', err);
                }
              }
            })))
      ]
    });
  }

  const aktualisiere = einmalig(async () => {
    try {
      const [geladen, gespeichert] = await Promise.all([db.leseDaten(), db.leseHauptuebungen()]);
      daten = geladen;
      const ids = gespeichert ?? STANDARD_HAUPTUEBUNGEN;
      haupt = ids.filter((id) => daten.uebungen.some((u) => u.id === id)).slice(0, HAUPT_MAX);
      gfZeichne();
      zeichne();
    } catch (e) {
      console.error('Rekorde konnten nicht geladen werden:', e);
    }
  }, 'Rekorde laden', { fensterSchliessen: false });
  return aktualisiere;
}
