const PRAYER_METHODS={
  Egypt:    { label:'Egyptian General Authority of Survey',  fajr:19.5, isha:17.5, asrFactor:1, maghrib:0,   ishaInterval:0  },
  MWL:      { label:'Muslim World League',                    fajr:18,   isha:17,   asrFactor:1, maghrib:0,   ishaInterval:0  },
  ISNA:     { label:'Islamic Society of North America',       fajr:15,   isha:15,   asrFactor:1, maghrib:0,   ishaInterval:0  },
  Makkah:   { label:'Umm al-Qura, Makkah',                    fajr:18.5, isha:0,    asrFactor:1, maghrib:0,   ishaInterval:90 },
  Karachi:  { label:'Univ. of Islamic Sciences, Karachi',     fajr:18,   isha:18,   asrFactor:1, maghrib:0,   ishaInterval:0  },
  Dubai:    { label:'Dubai (UAE)',                            fajr:18.2, isha:18.2, asrFactor:1, maghrib:0,   ishaInterval:0  },
  Kuwait:   { label:'Kuwait',                                 fajr:18,   isha:17.5, asrFactor:1, maghrib:0,   ishaInterval:0  },
  Qatar:    { label:'Qatar',                                  fajr:18,   isha:0,    asrFactor:1, maghrib:0,   ishaInterval:90 },
  Singapore:{ label:'Singapore (MUIS)',                       fajr:20,   isha:18,   asrFactor:1, maghrib:0,   ishaInterval:0  },
  Turkey:   { label:'Turkey (Diyanet)',                       fajr:18,   isha:17,   asrFactor:1, maghrib:0,   ishaInterval:0  },
  Tehran:   { label:'Institute of Geophysics, Tehran',        fajr:17.7, isha:14,   asrFactor:1, maghrib:4.5, ishaInterval:0  },
  Jafari:   { label:'Shia Ithna-Ashari, Qum',                 fajr:16,   isha:14,   asrFactor:1, maghrib:4,   ishaInterval:0  }
};
function computePrayerTimes(dateObj, lat, lng, methodKey, asrSchool, timezoneOffsetHours=0){
  const D2R = Math.PI/180, R2D = 180/Math.PI;
  const dsin = d => Math.sin(d*D2R); const dcos = d => Math.cos(d*D2R); const dtan = d => Math.tan(d*D2R);
  const darcsin = x => R2D*Math.asin(Math.max(-1, Math.min(1, x)));
  const darccos = x => R2D*Math.acos(Math.max(-1, Math.min(1, x)));
  const darctan2 = (y,x) => R2D*Math.atan2(y,x);
  const darccot = x => R2D*Math.atan(1/x);
  const fix = (a,b) => { a = a - b*Math.floor(a/b); return a < 0 ? a+b : a; };
  const fixAngle = a => fix(a, 360);
  const fixHour = a => fix(a, 24);
  function julian(y,m,d){ if(m <= 2){ y -= 1; m += 12; } const A = Math.floor(y/100); const B = 2 - A + Math.floor(A/4); return Math.floor(365.25*(y+4716)) + Math.floor(30.6001*(m+1)) + d + B - 1524.5; }
  const jDate = julian(dateObj.getFullYear(), dateObj.getMonth()+1, dateObj.getDate()) - lng/360;
  const tz    = timezoneOffsetHours;
  const P     = PRAYER_METHODS[methodKey] || PRAYER_METHODS.Egypt;
  const asrFactor = (asrSchool === 'Hanafi') ? 2 : 1;
  function sunPos(jd){ const D = jd - 2451545.0; const g = fixAngle(357.529 + 0.98560028*D); const q = fixAngle(280.459 + 0.98564736*D); const L = fixAngle(q + 1.915*dsin(g) + 0.020*dsin(2*g)); const e = 23.439 - 0.00000036*D; const RA = fixHour(darctan2(dcos(e)*dsin(L), dcos(L))/15); const eqt = q/15 - RA; const decl = darcsin(dsin(e)*dsin(L)); return { declination: decl, equation: eqt }; }
  function midDay(t){ return fixHour(12 - sunPos(jDate + t).equation); }
  function sunAngleTime(angle, t, ccw){ const decl = sunPos(jDate + t).declination; const noon = midDay(t); const x = (-dsin(angle) - dsin(decl)*dsin(lat)) / (dcos(decl)*dcos(lat)); if(x > 1 || x < -1) return NaN; const dt = darccos(x)/15; return noon + (ccw ? -dt : dt); }
  function asrTime(t){ const decl = sunPos(jDate + t).declination; const angle = -darccot(asrFactor + dtan(Math.abs(lat - decl))); return sunAngleTime(angle, t, false); }
  const T = { fajr:5/24, sunrise:6/24, dhuhr:12/24, asr:13/24, sunset:18/24, isha:18/24 };
  const RISE_SET_ANGLE = 0.833;
  let fajr    = sunAngleTime(P.fajr, T.fajr, true);
  let sunrise = sunAngleTime(RISE_SET_ANGLE, T.sunrise, true);
  let dhuhr   = midDay(T.dhuhr);
  let asr     = asrTime(T.asr);
  let sunset  = sunAngleTime(RISE_SET_ANGLE, T.sunset, false);
  let maghrib = (P.maghrib > 0) ? sunAngleTime(P.maghrib, T.sunset, false) : sunset;
  let isha    = (P.isha > 0) ? sunAngleTime(P.isha, T.isha, false) : NaN;
  if(isFinite(sunrise) && isFinite(sunset)){
    const dayLen = sunset - sunrise;
    if(dayLen > 0 && dayLen < 24){
      const halfNight = (24 - dayLen) / 2;
      const clampBefore = (t, base) => { if(!isFinite(t)) return base - halfNight; return (base - t > halfNight) ? base - halfNight : t; };
      const clampAfter = (t, base) => { if(!isFinite(t)) return base + halfNight; return (t - base > halfNight) ? base + halfNight : t; };
      fajr = clampBefore(fajr, sunrise);
      if(isFinite(isha)) isha = clampAfter(isha, sunset);
    }
  }
  const adj = tz - lng/15;
  const A = v => isFinite(v) ? v + adj : NaN;
  const out = { fajr: A(fajr), sunrise: A(sunrise), dhuhr: A(dhuhr), asr: A(asr), maghrib: A(maghrib), isha: A(isha) };
  if(P.ishaInterval > 0 && isFinite(out.maghrib)){ out.isha = out.maghrib + P.ishaInterval/60; }
  return out;
}
export {computePrayerTimes};
