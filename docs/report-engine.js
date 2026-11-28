// ═══════════════════════════════════════════════════════════════
// Monthly report engine (report.html) — builds all data for the
// "חיזוק אמונה" monthly report: end-of-month mornings, conjunction day,
// first evenings, horizon diagrams data and the comparison table.
// Depends on astro.js (loaded before it in the browser; required in Node).
// ═══════════════════════════════════════════════════════════════
(function (root) {
  // astro.js functions/constants are globals in the browser; in Node we load them into globalThis.
  if (typeof module !== 'undefined' && module.exports && typeof sunPosition === 'undefined')
    Object.assign(globalThis, require('./astro.js'));

  // Observer height above the eastern horizon (m) used for all morning (sunrise/moonrise) data.
  const MORNING_ALT_M = 50;

  const DAYS = ['ראשון','שני','שלישי','רביעי','חמישי','שישי','שבת'];

  // ── Hebrew calendar helpers ──
  const EPOCH = -1373427;
  function elapsed(y) {
    const months = Math.floor((235*y - 234)/19);
    const parts = 12084 + 13753*months;
    const day = 29*months + Math.floor(parts/25920);
    return ((3*(day+1)) % 7) < 3 ? day + 1 : day;
  }
  function delay(y) {
    const a = elapsed(y-1), b = elapsed(y), c = elapsed(y+1);
    if (c - b === 356) return 2;
    if (b - a === 382) return 1;
    return 0;
  }
  function newYearRD(y) { return EPOCH + elapsed(y) + delay(y); }
  function monthLengths(y) {
    const len = newYearRD(y+1) - newYearRD(y);
    const hesh = (len % 10 === 5) ? 30 : 29, kis = (len % 10 === 3) ? 29 : 30;
    return isHebLeap(y)
      ? [30,hesh,kis,29,30,30,29,30,29,30,29,30,29]
      : [30,hesh,kis,29,30,29,30,29,30,29,30,29];
  }
  function monthNames(y) { return isHebLeap(y) ? MONTHS_LEAP : MONTHS_REG; }
  // RD of the 1st day of Hebrew month (y, mi)
  function monthStartRD(y, mi) {
    const L = monthLengths(y);
    let rd = newYearRD(y);
    for (let i = 0; i < mi; i++) rd += L[i];
    return rd;
  }
  function rdToCivil(rd) {
    const g = jdToGregorian(rd + 1721424.5 + 0.5);
    return { y: g.year, m: g.month, d: g.day };
  }
  function prevMonth(y, mi) {
    if (mi > 0) return { y, mi: mi - 1 };
    return { y: y - 1, mi: monthNames(y - 1).length - 1 };
  }
  function nextMonth(y, mi) {
    if (mi < monthNames(y).length - 1) return { y, mi: mi + 1 };
    return { y: y + 1, mi: 0 };
  }
  // Month name in construct form for "בחודש X" / "לר"ח X"
  function heYear(y) { return 'ה׳' + hebYearDigits(y).replace('"', '״'); }

  // ── Local time ──
  function offsetAt(loc, jd) {
    if (loc.zone) { try { return tzOffsetHours(loc.zone, jdToMs(jd)); } catch (e) {} }
    return loc.tz;
  }
  function localMidnightJD(loc, y, m, d) {
    if (loc.zone) { try { return msToJD(zonedLocalToMs(loc.zone, y, m, d, 0, 0)); } catch (e) {} }
    return dateToJD(y, m, d, 0) - loc.tz/24;
  }
  function local(jd, loc) {
    const off = offsetAt(loc, jd);
    const ms = Math.round((jdToMs(jd) + off*3600000)/60000)*60000;
    const t = new Date(ms);
    return { y: t.getUTCFullYear(), m: t.getUTCMonth()+1, d: t.getUTCDate(),
             h: t.getUTCHours(), mi: t.getUTCMinutes(), dow: t.getUTCDay(), off };
  }
  const p2 = n => String(n).padStart(2, '0');
  const hm = P => `${P.h}:${p2(P.mi)}`;
  const dmy = (y, m, d) => `${p2(d)}/${p2(m)}/${String(y).slice(-2)}`;
  function civilInfo(y, m, d) {
    const h = gregorianToHebrew(y, m, d);
    const dow = new Date(Date.UTC(y, m-1, d)).getUTCDay();
    return { y, m, d, dow, dayName: DAYS[dow], date: dmy(y, m, d),
             heb: h, hebDay: hebDayNumeral(h.day), hebMonth: h.monthName, hebYear: h.year };
  }
  function addDays(c, n) {
    const g = jdToGregorian(dateToJD(c.y, c.m, c.d) + n);
    return { y: g.year, m: g.month, d: g.day };
  }

  // Rise/set events of one civil day in a location
  function dayEvents(loc, c) {
    const j0 = localMidnightJD(loc, c.y, c.m, c.d);
    const j1 = localMidnightJD(loc, ...Object.values(addDays(c, 1)));
    const sun  = findCrossings(sunHorizonFn(loc.lat, loc.lon, loc.alt),  j0, j1, 10);
    const moon = findCrossings(moonHorizonFn(loc.lat, loc.lon, loc.alt), j0, j1, 10);
    const pick = (ev, t) => { const e = ev.find(x => x.type === t); return e ? e.jd : null; };
    return { j0, j1, sunrise: pick(sun, 'rise'), sunset: pick(sun, 'set'),
             moonrise: pick(moon, 'rise'), moonset: pick(moon, 'set') };
  }

  // Compact sky snapshot used by text and diagrams
  function snap(jd, loc) {
    const s = skyAtInstant(jd, loc.lat, loc.lon, loc.alt);
    return {
      jd, sunAz: s.sun.az, sunAlt: s.sun.altApp, moonAz: s.moon.az, moonAlt: s.moon.altApp,
      illum: s.illumTrue, distKm: s.moon.distKm, limb: s.brightLimbFromZenith,
      eclLat: s.moon.lat, elong: s.elongTopo,
    };
  }

  // Azimuth of the moon at the moment it sets / rises
  function azAt(jd, loc) { return skyAtInstant(jd, loc.lat, loc.lon, loc.alt).moon.az; }

  // ── Morning (old moon) ──
  function morning(loc, c) {
    const ev = dayEvents(loc, c);
    const info = civilInfo(c.y, c.m, c.d);
    const out = { ...info, sunriseJD: ev.sunrise, moonriseJD: ev.moonrise };
    if (ev.sunrise == null) return out;
    out.sunrise = hm(local(ev.sunrise, loc));
    out.atSunrise = snap(ev.sunrise, loc);
    if (ev.moonrise != null) {
      out.moonrise = hm(local(ev.moonrise, loc));
      out.lagMin = (ev.sunrise - ev.moonrise)*1440;       // >0: moon rises before the sun
      out.moonriseAz = azAt(ev.moonrise, loc);
    }
    if (out.lagMin > 0) {
      const b = bestTimeCriteria(ev.sunrise - out.lagMin*4/9/1440, loc.lat, loc.lon, loc.alt);
      out.best = b;
    }
    return out;
  }

  // ── Evening (new moon) ──
  function evening(loc, c) {
    const info = civilInfo(c.y, c.m, c.d);
    const vis = visibilityAtSunset(c.y, c.m, c.d, loc.lat, loc.lon, loc.alt);
    const out = { ...info, vis };
    if (!vis) return out;
    out.sunsetJD = vis.jdSS;
    out.sunset = hm(local(vis.jdSS, loc));
    out.atSunset = snap(vis.jdSS, loc);
    out.lagMin = vis.lagMin;
    out.moonsetJD = vis.moonset;
    if (vis.moonset != null) {
      out.moonset = hm(local(vis.moonset, loc));
      out.moonsetAz = azAt(vis.moonset, loc);
    }
    out.assess = assess(vis);
    out.distKkm = vis.moonDistKkm;
    return out;
  }

  // Time before sunset at which the sun stood at a given apparent altitude
  function sunAtAltitude(loc, sunsetJD, altApp) {
    const f = jd => { const a = sunAltitude(jd, loc.lat, loc.lon); return a + refraction(a) - altApp; };
    const ev = findCrossings(f, sunsetJD - 0.25, sunsetJD, 2).filter(x => x.type === 'set');
    return ev.length ? ev[ev.length-1].jd : null;
  }

  // Grade of a morning observation (Yallop, mirrored for the dawn sky)
  function morningGrade(m) {
    if (!(m.lagMin > 0) || !m.best) return { code: 'F', cls: 'vis-no', text: 'הירח זורח אחרי השמש' };
    const y = m.best.yallop;
    const txt = { A:'נראה בבירור', B:'נראה בתנאים טובים', C:'ספק – אולי במשקפת',
                  D:'רק במשקפת/טלסקופ', E:'לא נראה', F:'לא נראה' }[y.code];
    return { code: y.code, cls: y.cls, text: txt };
  }
  const goodCode = c => c === 'A' || c === 'B' || c === 'C';

  // ═════════════════════════════════════════════════════════════
  // Build a full report for Hebrew month (hy, mi) — the month whose
  // Rosh Chodesh is announced.
  // ═════════════════════════════════════════════════════════════
  function buildMonth(hy, mi, loc, south) {
    const mLoc = { ...loc, alt: MORNING_ALT_M };
    const names = monthNames(hy);
    const pm = prevMonth(hy, mi);
    const prevName = monthNames(pm.y)[pm.mi];
    const prevLen = monthLengths(pm.y)[pm.mi];
    const rd1 = monthStartRD(hy, mi);
    const day1 = rdToCivil(rd1);
    const rcDays = [];
    if (prevLen === 30) rcDays.push(civilInfo(...Object.values(rdToCivil(rd1 - 1))));
    rcDays.push(civilInfo(day1.y, day1.m, day1.d));

    // Conjunction nearest to Rosh Chodesh
    const ref = dateToJD(day1.y, day1.m, day1.d, 12);
    const ca = conjunctionsAround(ref);
    const conjJD = (ref - ca.prev < ca.next - ref) ? ca.prev : ca.next;
    const C = local(conjJD, loc);
    const conjCivil = { y: C.y, m: C.m, d: C.d };
    const conjSnap = snap(conjJD, loc);

    // Mornings: from 4 days before the conjunction's date to that date
    const mornings = [];
    for (let k = -4; k <= 0; k++) {
      const m = morning(mLoc, addDays(conjCivil, k));
      m.grade = morningGrade(m);
      mornings.push(m);
    }
    // Last morning that is still observable (Yallop A–C) → "end-of-month observation"
    let lastIdx = -1;
    mornings.forEach((m, i) => { if (goodCode(m.grade.code)) lastIdx = i; });
    if (lastIdx < 0) mornings.forEach((m, i) => { if (m.lagMin > 0) lastIdx = i; });
    mornings.forEach((m, i) => {
      m.role = i === lastIdx ? 'last' : (i === lastIdx - 1 ? 'prep' : (i > lastIdx ? 'none' : ''));
    });
    // Mornings for the diagram: the last observable one and the two before it
    // ...plus the mornings after it on which the moon still rises before the sun but cannot be seen
    const diagMornings = mornings.slice(Math.max(0, lastIdx - 2)).filter(m => m.lagMin > 0).slice(-3);

    // Conjunction day story (the civil day of the conjunction)
    const cday = dayEvents(loc, conjCivil);          // sunset / moonset (evening height)
    const cdayM = dayEvents(mLoc, conjCivil);        // sunrise / moonrise (morning height)
    const conjDay = { ...civilInfo(conjCivil.y, conjCivil.m, conjCivil.d),
      conjTime: hm(C), eclLat: moonPosition(tt(conjJD)).lat, illumAtConj: conjSnap.illum,
      sunrise: cdayM.sunrise ? hm(local(cdayM.sunrise, loc)) : null,
      moonrise: cdayM.moonrise ? hm(local(cdayM.moonrise, loc)) : null,
      moonset: cday.moonset ? hm(local(cday.moonset, loc)) : null,
      sunset: cday.sunset ? hm(local(cday.sunset, loc)) : null,
      illumAtSunrise: cdayM.sunrise ? snap(cdayM.sunrise, mLoc).illum : null,
      illumAtMoonset: cday.moonset ? snap(cday.moonset, loc).illum : null,
      illumAtSunset: cday.sunset ? snap(cday.sunset, loc).illum : null,
      moonriseRelMin: (cdayM.moonrise && cdayM.sunrise) ? (cdayM.moonrise - cdayM.sunrise)*1440 : null,
      moonsetRelMin: (cday.moonset && cday.sunset) ? (cday.moonset - cday.sunset)*1440 : null,
      conjBeforeSunset: cday.sunset ? conjJD < cday.sunset : true,
      distKm: conjSnap.distKm,
    };

    // Evenings: first sunset after the conjunction + 2 more
    let firstEve = conjCivil;
    const ss0 = computeSunset(conjCivil.y, conjCivil.m, conjCivil.d, loc.lat, loc.lon, loc.alt);
    if (ss0 != null && ss0 < conjJD) firstEve = addDays(conjCivil, 1);
    // also include the conjunction evening itself if it is after the conjunction (it is firstEve)
    const evenings = [0, 1, 2, 3].map(k => evening(loc, addDays(firstEve, k)));
    evenings.forEach(e => { e.ageH = e.sunsetJD ? (e.sunsetJD - conjJD)*24 : null; });

    // Observation evening = first evening where the moon sets after the sun and is not hopeless,
    // otherwise the first with positive lag.
    let obsIdx = evenings.findIndex(e => e.lagMin > 0 && e.assess && goodCode(e.assess.code));
    if (obsIdx < 0) obsIdx = evenings.findIndex(e => e.lagMin > 0);
    if (obsIdx < 0) obsIdx = 0;
    const firstPossible = evenings.findIndex(e => e.lagMin > 0);

    // Southern site for the first evening with positive lag (if it is hard here)
    let southEve = null;
    const fp = firstPossible >= 0 ? evenings[firstPossible] : null;
    if (south && fp && fp.assess && !['A','B'].includes(fp.assess.code)) {
      southEve = evening(south, { y: fp.y, m: fp.m, d: fp.d });
      const ok = southEve.assess && southEve.assess.code !== 'F' &&
                 (southEve.assess.code < fp.assess.code || southEve.lagMin - fp.lagMin > 1.5);
      if (!ok) southEve = null;
    }

    // "Where will the moon be" — for the first observable evening (southern site if recommended)
    const whereLoc = southEve ? south : loc;
    const whereEve = southEve || evenings[obsIdx];
    let where = null;
    if (whereEve && whereEve.atSunset && whereEve.lagMin > 0) {
      const s = whereEve.atSunset;
      const tAlt = sunAtAltitude(whereLoc, whereEve.sunsetJD, s.moonAlt);
      where = {
        loc: whereLoc, eve: whereEve,
        sunAz: s.sunAz, moonAz: s.moonAz, moonAlt: s.moonAlt,
        dAz: s.moonAz - s.sunAz,                  // <0: moon south of the sun (in the west)
        moonsetAz: whereEve.moonsetAz,
        pathOffset: whereEve.moonsetAz != null ? whereEve.moonsetAz - s.sunAz : null,
        sunAtMoonAlt: tAlt ? hm(local(tAlt, whereLoc)) : null,
      };
    }

    // Diagram evenings: all three (with positive lag)
    const diagEvenings = evenings.filter(e => e.lagMin > 0);

    // Comparison row (first observable evening; southern site if recommended)
    const cmpEve = southEve || (evenings[obsIdx].lagMin > 0 ? evenings[obsIdx] : null);
    const cmpRow = cmpEve ? {
      month: `${names[mi]} ${heYear(hy)}`,
      lag: Math.round(cmpEve.lagMin), illum: cmpEve.atSunset.illum,
      dist: Math.round(cmpEve.distKkm), place: southEve ? south.name : loc.name, current: true,
    } : null;

    const dst = C.off !== (loc.tz ?? C.off);

    return {
      hy, mi, monthName: names[mi], yearStr: heYear(hy), prevName, prevYearStr: heYear(pm.y), prevLen,
      rcDays, conjJD, conj: { ...civilInfo(C.y, C.m, C.d), time: hm(C), off: C.off },
      mornings, diagMornings, conjDay, evenings, obsIdx, firstPossible, diagEvenings,
      southEve, south, where, cmpRow, loc, dst,
    };
  }

  // Default month: the one whose conjunction is next (or was less than 2 days ago)
  function currentTarget(now) {
    const t = now || new Date();
    const jd = msToJD(t.getTime()) - 2;
    const ca = conjunctionsAround(jd);
    const g = jdToGregorian(ca.next + 2);               // a couple of days after the conjunction
    const h = gregorianToHebrew(g.year, g.month, g.day);
    // The Hebrew month that starts nearest that conjunction
    let y = h.year, mi = h.monthIndex;
    if (h.day > 15) { const n = nextMonth(y, mi); y = n.y; mi = n.mi; }
    return { y, mi };
  }

  const api = { MORNING_ALT_M, buildMonth, currentTarget, prevMonth, nextMonth, monthNames, heYear, civilInfo, DAYS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ReportEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
