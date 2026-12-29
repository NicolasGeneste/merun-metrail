/* MeRun-MeTrail v4.16.0 - genere : core.js + fitparser.js + ui.js */
/* ================================================================
   MeRun-MeTrail v3 - noyau : allures, structure des seances, encodeur FIT
   ================================================================ */
/* Allures de reference par bloc (sec/km, [rapide, lent]) : onglet "Allures & FC" du classeur v4,
   calees pour VC = 12,5 km/h (SV2 du test CHU). Valeur unique du classeur => fenetre de +/- 5 s. */
const REF_VC = 12.5;
const REF = {
  EF:     {A:[370,405],B:[365,400],C:[360,395],D:[355,390]},
  AM:     {A:[325,335],B:[315,325],C:[307,317],D:[303,310]},
  SEMI:   {A:[295,305],B:[295,305],C:[295,305],D:[292,302]},
  '10K':  {A:[290,295],B:[290,295],C:[280,290],D:[280,290]},
  SEUIL:  {A:[310,315],B:[300,305],C:[290,300],D:[285,295]},
  VMA:    {A:[263,273],B:[263,273],C:[257,267],D:[253,263]},
  VMA400: {A:[258,268],B:[258,268],C:[253,263],D:[248,258]},
  LIGNES: {A:[240,250],B:[235,245],C:[230,240],D:[230,240]},
};
/* Objectifs de course (classeur, onglet Objectifs) : non recalcules par la VC */
const RACE = { R10:[279,285], RSEMI:[293,301], RMARA:[299,306] };
const ZLABEL = {EF:'Endurance fond.',EFD:'Endurance avec dénivelé',RECUP:'Recup',AM:'Allure marathon',SEMI:'Allure semi','10K':'Allure 10 km',SEUIL:'Seuil',
  VMA:'VMA',VMA400:'VMA courte',LIGNES:'Lignes droites',OPEN:'Libre',R10:'Objectif 10 km',RSEMI:'Objectif semi',RMARA:'Objectif marathon'};
const ZCOLOR = {RECUP:'#4dabf7',EF:'#2f9e44',EFD:'#2f9e44',AM:'#94d82d',SEMI:'#f0a020','10K':'#f0a020',SEUIL:'#f0a020',VMA:'#ff6b35',VMA400:'#ff3d8a',
  LIGNES:'#ff3d8a',OPEN:'#9aa3b2',R10:'#f0a020',RSEMI:'#f0a020',RMARA:'#94d82d'};

function paceRange(z, bloc, vc){
  if (RACE[z]) return RACE[z];
  const sc = REF_VC / vc;
  if (z === 'RECUP'){ const ef = REF.EF[bloc]; return [Math.round(ef[1]*sc), Math.round((ef[1]+40)*sc)]; }
  if (!REF[z]) return null;
  return REF[z][bloc].map(s => Math.round(s*sc));
}
const fmtPace = s => Math.floor(s/60)+':'+String(Math.round(s%60)).padStart(2,'0');
function paceLabel(z, bloc, vc){
  const r = paceRange(z, bloc, vc); if (!r) return '';
  return r[0]===r[1] ? fmtPace(r[0]) : fmtPace(r[0])+'-'+fmtPace(r[1]);
}
/* Aplatit la structure en segments [{n,z,k,sec}] pour l'affichage et la duree estimee */
function flatSteps(steps, bloc, vc){
  const out = [];
  const secOf = st => {
    if (st.t) return st.t;
    const r = paceRange(st.z, bloc, vc);
    if (st.d && r) return st.d/1000 * (r[0]+r[1])/2;
    if (st.d) return st.d/1000 * 300;
    return st.z==='OPEN' ? (st.k==='rest' ? 75 : 780) : 0;   // estimation des etapes libres
  };
  for (const st of steps){
    if (st.rep){ for (let i=0;i<st.rep;i++) for (const x of st.steps) out.push({...x, sec:secOf(x)}); }
    else out.push({...st, sec:secOf(st)});
  }
  return out;
}
const fmtDur = s => { s=Math.round(s/60); const h=Math.floor(s/60), m=s%60; return h ? h+' h '+String(m).padStart(2,'0') : m+' min'; };

/* ---------------- Encodeur FIT (fichier workout) ----------------
   Spec : Garmin FIT SDK, Protocol & Profile (https://developer.garmin.com/fit/protocol/).
   Messages : file_id (0), workout (26), workout_step (27). */
const FIT_EPOCH_S = 631065600;
const CRC_T = [0x0000,0xCC01,0xD801,0x1400,0xF001,0x3C00,0x2800,0xE401,0xA001,0x6C00,0x7800,0xB401,0x5000,0x9C01,0x8801,0x4400];
function fitCrc(bytes, crc=0){
  for (const b of bytes){
    let t = CRC_T[crc & 0xF]; crc = (crc>>4)&0x0FFF; crc = crc ^ t ^ CRC_T[b & 0xF];
    t = CRC_T[crc & 0xF]; crc = (crc>>4)&0x0FFF; crc = crc ^ t ^ CRC_T[(b>>4) & 0xF];
  }
  return crc;
}
function encodeWorkoutFit(name, steps, bloc, vc){
  const out = [];
  const u8=v=>out.push(v&0xFF), u16=v=>{u8(v);u8(v>>8);}, u32=v=>{u16(v&0xFFFF);u16((v>>>16)&0xFFFF);};
  const str=(s,n)=>{ const b=new TextEncoder().encode(s).slice(0,n-1); for(let i=0;i<n;i++) u8(i<b.length?b[i]:0); };
  const def=(local,global,fields)=>{ u8(0x40|local); u8(0); u8(0); u16(global); u8(fields.length); for(const f of fields){u8(f[0]);u8(f[1]);u8(f[2]);} };
  const NAMELEN=24;
  // file_id
  def(0,0,[[3,4,0x8C],[4,4,0x86],[1,2,0x84],[2,2,0x84],[0,1,0x00]]);
  u8(0); u32(0x10000002); u32(Math.floor(Date.now()/1000)-FIT_EPOCH_S); u16(255); u16(0); u8(5);
  // steps a plat avec repetitions
  const flat=[];
  for (const st of steps){
    if (st.rep){ const first=flat.length; for(const x of st.steps) flat.push(x); flat.push({repeat:true, back:first, count:st.rep}); }
    else flat.push(st);
  }
  // workout
  def(1,26,[[8,NAMELEN,0x07],[4,1,0x00],[6,2,0x84]]);
  u8(1); str(name,NAMELEN); u8(1); u16(flat.length);
  // workout_step
  def(2,27,[[254,2,0x84],[0,NAMELEN,0x07],[1,1,0x00],[2,4,0x86],[3,1,0x00],[4,4,0x86],[5,4,0x86],[6,4,0x86],[7,1,0x00]]);
  const INT={active:0,rest:1,warmup:2,cooldown:3};
  flat.forEach((st,i)=>{
    u8(2); u16(i);
    if (st.repeat){ str('Repeter x'+st.count,NAMELEN); u8(6); u32(st.back); u8(2); u32(st.count); u32(0); u32(0); u8(0); return; }
    str(st.n,NAMELEN);
    if (st.t){ u8(0); u32(st.t*1000); } else if (st.d){ u8(1); u32(Math.round(st.d*100)); } else { u8(5); u32(0); }
    const r = st.z==='OPEN' ? null : paceRange(st.z,bloc,vc);
    if (r){ u8(0); u32(0); u32(Math.round(1000/r[1]*1000)); u32(Math.round(1000/r[0]*1000)); }   // m/s * 1000, bas = allure lente
    else { u8(2); u32(0); u32(0); u32(0); }
    u8(INT[st.k] ?? 0);
  });
  const data = Uint8Array.from(out);
  const hdr = new Uint8Array(14); const dv = new DataView(hdr.buffer);
  hdr[0]=14; hdr[1]=0x10; dv.setUint16(2,2132,true); dv.setUint32(4,data.length,true); hdr.set([46,70,73,84],8);
  dv.setUint16(12, fitCrc(hdr.subarray(0,12)), true);
  const crc = fitCrc(data, fitCrc(hdr));
  const file = new Uint8Array(14+data.length+2); file.set(hdr,0); file.set(data,14);
  file[file.length-2]=crc&0xFF; file[file.length-1]=crc>>8;
  return file;
}
function parseFitFile(buffer) {
  const view = new DataView(buffer);
  let pos = 0;

  // Header
  const headerSize = view.getUint8(0);
  const protocolVersion = view.getUint8(1);
  const dataSize = view.getUint32(4, true);
  const dataType = String.fromCharCode(
    view.getUint8(8), view.getUint8(9), view.getUint8(10), view.getUint8(11)
  );
  if (dataType !== '.FIT') throw new Error('Pas un fichier .FIT valide');

  pos = headerSize;
  const dataEnd = headerSize + dataSize;

  // Définitions de messages indexées par local_message_type
  const defs = {};
  const result = { session: null, activity: null, records: [], file_id: null };

  // FIT epoch = 1989-12-31T00:00:00Z (unix 631065600)
  const FIT_EPOCH = 631065600;

  // Globals message numbers d'intérêt
  const MSG_FILE_ID = 0;
  const MSG_SESSION = 18;
  const MSG_ACTIVITY = 34;
  const MSG_RECORD = 20;

  while (pos < dataEnd) {
    const recordHeader = view.getUint8(pos++);
    const isDefinition = (recordHeader & 0x40) !== 0;
    const isCompressedTimestamp = (recordHeader & 0x80) !== 0;

    if (isCompressedTimestamp) {
      // Compressed timestamp header - on saute, on n'a pas besoin de ces records
      const localMsgType = (recordHeader >> 5) & 0x03;
      const def = defs[localMsgType];
      if (def) pos += def.totalSize;
      continue;
    }

    const localMsgType = recordHeader & 0x0F;

    if (isDefinition) {
      // Lecture d'une définition de message
      pos++; // reserved
      const arch = view.getUint8(pos++); // 0 = little endian
      const globalMsgNum = arch === 0 ? view.getUint16(pos, true) : view.getUint16(pos, false);
      pos += 2;
      const numFields = view.getUint8(pos++);

      const fields = [];
      let totalSize = 0;
      for (let i = 0; i < numFields; i++) {
        const fieldNum = view.getUint8(pos++);
        const size = view.getUint8(pos++);
        const baseType = view.getUint8(pos++);
        fields.push({ fieldNum, size, baseType });
        totalSize += size;
      }

      // Developer fields (si header bit 5 = 1)
      let devFieldsSize = 0;
      if ((recordHeader & 0x20) !== 0) {
        const numDevFields = view.getUint8(pos++);
        for (let i = 0; i < numDevFields; i++) {
          const size = view.getUint8(pos + 1);
          pos += 3;
          devFieldsSize += size;
        }
      }

      defs[localMsgType] = { globalMsgNum, fields, totalSize: totalSize + devFieldsSize, arch };
    } else {
      // Lecture d'un data message
      const def = defs[localMsgType];
      if (!def) {
        // Définition manquante - on essaie de continuer en sautant 1 byte
        continue;
      }

      const data = {};
      const littleEndian = def.arch === 0;

      for (const field of def.fields) {
        let value = null;
        try {
          value = readFitField(view, pos, field.baseType, field.size, littleEndian);
        } catch (e) {}
        data[field.fieldNum] = value;
        pos += field.size;
      }

      // Traiter les messages qui nous intéressent
      if (def.globalMsgNum === MSG_SESSION) {
        result.session = {
          start_time: data[2] != null ? new Date((data[2] + FIT_EPOCH) * 1000) : null,
          total_elapsed_time: data[7] != null ? data[7] / 1000 : null, // secondes (était en ms)
          total_timer_time: data[8] != null ? data[8] / 1000 : null,
          total_distance: data[9] != null ? data[9] / 100 : null, // mètres (était en cm)
          avg_heart_rate: data[16] || null,
          max_heart_rate: data[17] || null,
          avg_cadence: data[18] != null ? data[18] * 2 : null, // ppm (FIT stocke en rpm pour 1 pied; * 2 pour les 2 pieds)
          total_ascent: data[22] || null,
          sport: data[5] || null,
        };
      } else if (def.globalMsgNum === MSG_RECORD) {
        // v4 : timestamp (253) + frequence cardiaque (3) pour le temps passe par zone
        const ts = data[253], hr = data[3];
        if (ts != null && hr != null && hr !== 255) result.records.push([ts, hr]);
      } else if (def.globalMsgNum === MSG_ACTIVITY) {
        result.activity = {
          timestamp: data[253] != null ? new Date((data[253] + FIT_EPOCH) * 1000) : null,
          total_timer_time: data[0] != null ? data[0] / 1000 : null,
          num_sessions: data[1] || null,
        };
      } else if (def.globalMsgNum === MSG_FILE_ID) {
        result.file_id = {
          type: data[0] || null,
          manufacturer: data[1] || null,
          time_created: data[4] != null ? new Date((data[4] + FIT_EPOCH) * 1000) : null,
        };
      }
    }
  }

  return result;
}

function readFitField(view, pos, baseType, size, littleEndian) {
  // Types de base FIT - on supporte les principaux
  const baseTypeNum = baseType & 0x1F;
  try {
    switch (baseTypeNum) {
      case 0x00: // enum
      case 0x02: // uint8
        return view.getUint8(pos);
      case 0x01: // sint8
        return view.getInt8(pos);
      case 0x83: // sint16
      case 0x03: // sint16
        return view.getInt16(pos, littleEndian);
      case 0x84: // uint16
      case 0x04: // uint16
        return view.getUint16(pos, littleEndian);
      case 0x85: // sint32
      case 0x05:
        return view.getInt32(pos, littleEndian);
      case 0x86: // uint32
      case 0x06:
        return view.getUint32(pos, littleEndian);
      case 0x07: // string
        const bytes = new Uint8Array(view.buffer, view.byteOffset + pos, size);
        let str = '';
        for (let i = 0; i < size; i++) {
          if (bytes[i] === 0) break;
          str += String.fromCharCode(bytes[i]);
        }
        return str;
      case 0x88: // float32
      case 0x08:
        return view.getFloat32(pos, littleEndian);
      case 0x89: // float64
      case 0x09:
        return view.getFloat64(pos, littleEndian);
      case 0x0A: // uint8z
      case 0x8B: // uint16z
      case 0x0B:
        return baseTypeNum === 0x0A ? view.getUint8(pos) : view.getUint16(pos, littleEndian);
      case 0x8C: // uint32z
      case 0x0C:
        return view.getUint32(pos, littleEndian);
      default:
        return null;
    }
  } catch (e) {
    return null;
  }
}
/* ================================================================
   MeRun-MeTrail v4 - interface "L'ascension"
   v4.0.0 : semaine type Campus (apercu hebdo, seance cle, difficulte), validation en 3 temps
   (donnees, ressenti + mood, pourquoi), plan adaptatif, onglet Objectif (temps, regularite,
   volume, cycles), onglet Profil (radar 6 axes, confiance), visuel "Ma semaine" partageable.
   ================================================================ */
const APP_VERSION = 'v4.28.5';
const STORE = 'merun_v3';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const C = {bg:'#0a0e14',orange:'#ff6b35',teal:'#00d4b8',pink:'#ff4d94',amber:'#f0a020',surface:'#151b26',surface2:'#1f2733',text:'#f5f1ea',muted:'#9aa3b2',body:'#d6d2cb'};
const KIND = {foot:{l:'Footing',c:C.teal},q:{l:'Qualité',c:C.orange},sl:{l:'Sortie longue',c:C.pink},race:{l:'Course',c:C.amber},test:{l:'Test',c:C.amber}};
const BLOC = {
  A:{n:'Reprise',c:C.orange,d:"Deux semaines de footings, de lignes droites et de sorties longues courtes pour relancer la machine après la pré-saison (VAMEVAL et 5 km en octobre)."},
  B:{n:'Base + vitesse',c:C.teal,d:"Réactivation de la VMA, spécifique 10 km et course du 29 novembre, puis une semaine de récupération active."},
  C:{n:'Seuil & spécifique',c:C.pink,d:"Bascule vers le seuil : fractions longues, allure semi dans les sorties longues, volume maximal du bloc à 55 km."},
  D:{n:'Spécifique marathon',c:C.amber,d:"Entrée en allure marathon, pic à 29 km en sortie longue, Semi de Paris le 7 mars, puis affûtage jusqu'au 4 avril."},
};
const ALL = PLAN.flatMap(w => w.sessions);
/* v4.2 : semaines marquees "pre" = pre-saison (5/10-1/11), gardees en historique mais hors stats ; debut officiel = premiere semaine non "pre" */
const PRE = PLAN.filter(w => w.pre).length, OFF = PLAN.filter(w => !w.pre), NW = OFF.length, OFF_START = OFF[0].start;
const wNo = w => w.pre ? 'P' + w.num : String(w.num - PRE);
const wLab = w => w.pre ? 'Pré-saison · ' + w.num : 'Semaine ' + (w.num - PRE);
const MONTHS = ['janv.','févr.','mars','avr.','mai','juin','juil.','août','sept.','oct.','nov.','déc.'];
const DOW = {Lun:'Lun',Mar:'Mar',Mer:'Mer',Jeu:'Jeu',Ven:'Ven',Sam:'Sam',Dim:'Dim'};
const d8 = s => { const [y,m,d] = s.split('-').map(Number); return new Date(y,m-1,d); };
const iso = d => d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const addDays = (s,n) => iso(new Date(d8(s).getTime()+n*864e5+36e5));
const todayIso = () => iso(new Date());
const shortDate = s => { const d=d8(s); return d.getDate()+' '+MONTHS[d.getMonth()]; };
const daysTo = s => Math.round((d8(s) - d8(todayIso()))/864e5);
const weekEnd = w => addDays(w.start, 6);
const fmtN = v => (Math.round(v*10)/10).toString().replace('.',',');
const fmtHMS = s => { s=Math.round(s); const h=Math.floor(s/3600), m=Math.floor(s%3600/60), x=s%60; return h ? h+':'+String(m).padStart(2,'0')+':'+String(x).padStart(2,'0') : m+':'+String(x).padStart(2,'0'); };
const fmtHM = s => { s=Math.floor(s/60); return Math.floor(s/60)+'h'+String(s%60).padStart(2,'0'); };
const riegel = (sec, km, to=42.195) => sec * Math.pow(to/km, 1.06);   /* Riegel, American Scientist 1981 */

/* ---------------- etat ---------------- */
const BASE = {src:"export Strava du 08/10/2026, 12 mois", kmWeek:18, wAct:37, wTot:53, z12:44};
let S = { name:'Nicolas', vc:12.5, fcmax:187, beeps:true, schema:481, done:{}, ppgDone:[], acts:[], vcHist:[{date:'2025-03-13',vc:12.5,src:'SV2 test CHU'}],
  races:[], joined:{}, fb:{}, adj:[], mobDone:[], wk:{},
  goal:{name:'Marathon de Paris', target:3*3600+35*60, startSec:3*3600+59*60+33},
  perfs:[
    {id:'p1',date:'2025-09-19',km:5,sec:24*60+7,l:'5 km',src:"segment d'entraînement (Strava)"},
    {id:'p2',date:'2025-10-06',km:10,sec:50*60+54,l:'10 km',src:"segment d'entraînement (Strava)"},
    {id:'p3',date:'2025-03-22',km:21.0975,sec:3600+55*60+4,l:'Semi',src:'course'},
    {id:'p4',date:'2026-04-26',km:42.195,sec:3*3600+59*60+33,l:'Marathon',src:'course, temps déclaré'},
  ] };
function load(){
  try{
    const raw = localStorage.getItem(STORE);
    if (raw) { const o = JSON.parse(raw); S = {...S, ...o};
      if (!(o.schema >= 310)) { if (S.fcmax === 186) S.fcmax = 196;
        for (const k of Object.keys(S.done)) if (/^S0[1-4]_/.test(k)) delete S.done[k]; }
      if (!(o.schema >= 400)) { S.fb = S.fb || {}; S.adj = S.adj || []; S.schema = 400; save(); }
      /* v4.11.0 : FC max 196 (valeur isolee du 31/05/2026) remplacee par 187, choix du coureur le 30/10/2026 */
      if (!(o.schema >= 481)) { if (S.fcmax === 196) S.fcmax = 187; S.schema = 481; save(); }
      return; }
    const old = JSON.parse(localStorage.getItem('merunmetrail_v2') || 'null');
    if (old){ if (old.races) S.races = old.races; if (old.cv && old.cv.vc) S.vc = old.cv.vc; if (old.soundEnabled === false) S.beeps = false; }
    else S.races = [{date:'2026-07-18',name:"TVO, Trail de la Vallée d'Ossau",dist:24.9,dplus:1469,time:'4:41:54',hr:159}];
    save();
  }catch(e){ console.warn(e); }
}
const save = () => { try{ localStorage.setItem(STORE, JSON.stringify(S)); }catch(e){} };

/* ---------------- vue ---------------- */
const V = { tab:'home', layers:[], week:null, zmode:'pace', nut:null, routine:'P1', flow:null, ax:null, cyc:null, openW:null, verdict:null };
const ICON = {
  home:'<path d="M3 10.5 12 3l9 7.5V21H3z"/><path d="M9 21v-6h6v6"/>',
  list:'<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  target:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  user:'<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
  zap:'<path d="M13 2 3 14h9l-1 8 10-12h-9z"/>',
  activity:'<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>',
  grid:'<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/>',
  back:'<path d="m15 18-6-6 6-6"/>', next:'<path d="m9 18 6-6-6-6"/>', arrow:'<path d="M5 12h14M13 6l6 6-6 6"/>', close:'<path d="M6 6l12 12M18 6 6 18"/>',
  play:'<path d="M7 4v16l13-8z" fill="currentColor"/>', pause:'<path d="M7 4h4v16H7zM14 4h4v16h-4z" fill="currentColor"/>',
  reset:'<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>', skip:'<path d="M5 4l10 8-10 8zM19 5v14"/>',
  share:'<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5 15.4 17.5M15.4 6.5 8.6 10.5"/>',
  upload:'<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v4h16v-4"/>', edit:'<path d="M4 20h4L20 8l-4-4L4 16z"/>', check:'<path d="M5 12l5 5L20 7"/>', thumb:'<path d="M7 10v11"/><path d="M15 5.9L14 10h5.8a2 2 0 0 1 1.9 2.6l-2.3 7a2 2 0 0 1-1.9 1.4H4a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1h3l4-8a3 3 0 0 1 4 3.9z"/>',
};
const ico = (k, sz=21) => `<svg class="ico" viewBox="0 0 24 24" style="width:${sz}px;height:${sz}px" aria-hidden="true">${ICON[k]}</svg>`;
const TABS = [['home','Accueil','home'],['plan','Séances','list'],['goal','Objectif','target'],['profil','Profil','user'],['ppg','Corps','zap'],['plus','Plus','grid']];

function render(){
  try { retitle(); } catch(e){ console.warn('titres', e); }
  $('#nav').innerHTML = TABS.map(([k,l,i]) => `<button class="${V.tab===k?'on':''}" data-tab="${k}" aria-label="${l}">${ico(i)}<span>${l}</span></button>`).join('');
  $('#screen').innerHTML = ({home:Home,plan:Plan,goal:Goal,profil:Profil,ppg:PPG,plus:Plus})[V.tab]();
  /* animation d'entree seulement pour une couche qui vient d'etre ouverte (pas a chaque rendu) */
  const nl = V.layers.length, enter = nl > (V._ln||0); V._ln = nl;
  $('#layer').innerHTML = V.layers.map((l,i) => `<div class="overlay${enter&&i===nl-1?' enter':''}" style="z-index:${30+i}"><div class="scroll">${LAYER[l.k](l)}</div></div>`).join('');
  if (V.tab==='ppg' && !V.layers.length) ppgPaint();
}
function go(tab){ if (V.layers.length){ V.layers=[]; history.replaceState({l:0},''); } V.tab = tab; render(); $('#screen').scrollTop = 0; }
function openLayer(k, extra={}){ V.layers.push({k, ...extra}); history.pushState({l:V.layers.length}, ''); render(); }
function closeLayer(){ if (V.layers.length) history.back(); }
function closeAll(){ const n=V.layers.length; if (n) history.go(-n); }
window.addEventListener('popstate', e => { const l = (e.state && e.state.l) || 0;
  if (l < V.layers.length){ V.layers = V.layers.slice(0, l); render(); } else if (!V.layers.length && V.tab!=='home'){ go('home'); } });
function toast(msg){ const t=$('#toast'); t.textContent=msg; t.style.display='block'; clearTimeout(t._h); t._h=setTimeout(()=>t.style.display='none',2600); }

/* ---------------- plan adaptatif ----------------
   Regles MeRun (choix de conception, pas une norme) :
   - seance "difficile" pour maladie ou douleur      -> 7 jours a 70 % du volume
   - seance "difficile" pour fatigue ou sommeil      -> 7 jours a 85 %
   - 2 seances "difficiles" sur les 3 dernieres       -> 7 jours a 85 %
   - mood <= 2/5 sur 2 des 3 dernieres seances        -> 5 jours a 85 %
   - allure trop rapide, motivation, conditions       -> plan inchange, conseil
   - "trop facile" 2 fois de suite sur seances cles   -> conseil : refaire un test (pas de hausse automatique)
   Les tests et les courses ne sont jamais modifies. */
function adjFactor(s){ let f=1, a=null; if (s.xs) return {f, a}; /* v4.28 : une sortie en plus garde la duree choisie */ for (const x of S.adj) if (!x.off && s.date>=x.from && s.date<=x.to && x.f<f){ f=x.f; a=x; } return {f,a}; }
function scaleSteps(steps, f){
  return steps.map(st => {
    if (st.rep) return {...st, rep:Math.max(1, Math.round(st.rep*f))};
    if (st.k==='warmup' || st.k==='cooldown') return st;
    const o = {...st};
    if (st.t) o.t = Math.max(60, Math.round(st.t*f/60)*60);
    if (st.d) o.d = Math.max(500, Math.round(st.d*f/500)*500);
    return o;
  });
}
const frozen = s => s.kind==='race' || s.kind==='test';
function stepsOfBase(s){ const {f}=adjFactor(s); return (f===1 || frozen(s)) ? s.steps : scaleSteps(s.steps, f); }
function kmOfBase(s){ const {f}=adjFactor(s); return (f===1 || frozen(s)) ? s.km : Math.round(s.km*f*10)/10; }
/* v4.28 : version choisie au check-in (courte ou allegee) */
function stepsOf(s){ const o = (S.ovr||{})[s.code]; return o && !frozen(s) ? o.steps : stepsOfBase(s); }
function kmOf(s){ const o = (S.ovr||{})[s.code]; return o && !frozen(s) ? o.km : kmOfBase(s); }
/* v4.27 : titre aligne sur la seance ajustee (repetitions, duree totale, bloc "dont ...") */
const tParse = v => { let m = v.match(/^(\d+) h(?: (\d{2}))?$/); if (m) return (+m[1]*60 + (+m[2]||0))*60; m = v.match(/^(\d+) min$/); return m ? +m[1]*60 : null; };
const tFmt = sec => { const m = Math.max(5, Math.round(sec/300)*5); return m < 60 ? m+' min' : Math.floor(m/60)+' h'+(m%60 ? ' '+String(m%60).padStart(2,'0') : ''); };
const repsOf = st => st.flatMap(x => x.rep ? [x.rep, ...repsOf(x.steps||[])] : []);
function titleOf(s){
  const t0 = s.title0 || s.title, {f} = adjFactor(s), ov = (S.ovr||{})[s.code];
  if (ov && ov.title && !frozen(s)) return ov.title;
  if ((f===1 && !ov) || frozen(s) || !s.steps) return t0;
  const so = s.steps, sn = stepsOf(s), ro = repsOf(so), rn = repsOf(sn); let i = 0, t = t0;
  t = t.replace(/(\d+) × /g, (m, n) => { const k = i++; return ro[k]===+n && rn[k] ? rn[k]+' × ' : m; });
  const qty = (v, num) => { const sec = tParse(v); if (sec) return tFmt(sec*num); const k = v.match(/^(\d+) km$/); return k ? Math.max(1, Math.round(+k[1]*num))+' km' : v; };
  t = t.replace(/^(EF|Sortie longue) (\d+ h(?: \d{2})?|\d+ min|\d+ km)/, (m, a, v) => {
    const r = /km$/.test(v) ? kmOf(s)/(s.km||1) : sessDur(s) / (flatSteps(so, s.bloc, S.vc).reduce((x,y)=>x+y.sec,0)||1); return a+' '+qty(v, r); });
  const io = so.findIndex(x => !x.rep && x.k==='active' && !['EF','EFD','RECUP'].includes(x.z));
  if (io >= 0) t = t.replace(/dont (\d+ h(?: \d{2})?|\d+ min|\d+ km) /, (m, v) => { const a = so[io], b = sn[io];
    const r = a.t ? (b.t||a.t)/a.t : a.d ? (b.d||a.d)/a.d : 1; return 'dont '+qty(v, r)+' '; });
  return t;
}
/* title0 = titre d'origine ; _tg = dernier titre genere. Si le titre a ete change ailleurs (ex. +1 repetition), il redevient l'origine. */
function retitle(){ for (const s of ALL){ if (s._tg === undefined || s.title !== s._tg) s.title0 = s.title; s.title = s._tg = titleOf(s); } }
function addAdj(from, days, f, why){ S.adj.push({id:'a'+Date.now(), from, to:addDays(from, days-1), f, why}); }
const activeAdj = () => S.adj.filter(a => !a.off && a.to >= todayIso());

/* ---------------- calculs communs ---------------- */
const isDone = s => S.done[s.code] != null;
const isKey = s => ['q','sl','test','race'].includes(s.kind);
function sessDur(s){ return flatSteps(stepsOf(s), s.bloc, S.vc).reduce((a,x)=>a+x.sec,0); }
function mainZone(s){ const f=flatSteps(stepsOf(s),s.bloc,S.vc).filter(x=>x.k==='active'); const hard=f.find(x=>!['EF','EFD','RECUP','OPEN'].includes(x.z)); return (hard||f[0]||{z:'EF'}).z; }
/* Difficulte estimee 1-5 a partir de la zone la plus intense et de la duree (regle MeRun) */
const ZLV = {EF:1,EFD:1,RECUP:1,LIGNES:2,OPEN:3,AM:3,RMARA:3,SEMI:4,RSEMI:4,'10K':4,R10:4,SEUIL:4,VMA:5,VMA400:5};
function diffOf(s){
  if (frozen(s)) return 5;
  const act = flatSteps(stepsOf(s), s.bloc, S.vc).filter(x=>x.k==='active');
  let lv = Math.max(1, ...act.map(x=>ZLV[x.z]||1));
  if (s.kind==='sl'){ const h = sessDur(s)/3600; if (h >= 1.75) lv = Math.min(5, Math.max(lv+1, 3)); else lv = Math.max(lv, 2); }
  return lv;
}
const bolts = (n, col=C.text) => `<span class="bolts" aria-label="Difficulté ${n} sur 5">${[1,2,3,4,5].map(i=>`<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M13 2 3 14h9l-1 8 10-12h-9z" fill="${i<=n?col:'rgba(154,163,178,.28)'}"/></svg>`).join('')}</span>`;
const actOf = code => S.acts.find(a => a.code === code);
const inWeek = (d, w) => d >= w.start && d <= weekEnd(w);
function realWeek(w){
  let km=0, dur=0;
  for (const a of S.acts) if (inWeek(a.date, w)){ km += a.km||0; dur += a.dur||0; }
  for (const s of w.sessions) if (isDone(s) && !actOf(s.code)){ km += kmOf(s); dur += sessDur(s); }
  return {km, dur};
}
function curWeek(){ const t=todayIso(); const w = PLAN.find(w => t >= w.start && t <= weekEnd(w)); return w || (t < PLAN[0].start ? PLAN[0] : PLAN[PLAN.length-1]); }
function nextSession(){ const t=todayIso(), ok = s => !isDone(s) && !skipOf(s); return ALL.find(s => s.date >= t && ok(s)) || ALL.find(ok) || ALL[ALL.length-1]; }
const doneKm = () => OFF.reduce((a,w)=>a+realWeek(w).km, 0);
let TOTAL_KM = OFF.reduce((a,w)=>a+w.sessions.reduce((x,s)=>x+s.km,0),0);
const MILES = [
  {k:'start',l:'Départ',date:'2026-10-26',sub:'lundi 26 oct.',c:C.pink,frac:0},
  {k:'10k',l:'Camp 1',date:'2026-11-29',sub:'10 km · 29 nov.',c:C.orange},
  {k:'semi',l:'Camp 2',date:'2027-03-07',sub:'semi · 7 mars',c:C.amber},
  {k:'mara',l:'Sommet',date:'2027-04-04',sub:'marathon · 4 avr.',c:C.teal},
];
function calcMiles(){ let cum=0; const cut={'10k':8,'semi':22,'mara':26}; OFF.forEach(w=>{ cum+=w.km; for(const m of MILES) if(cut[m.k]===w.num) m.frac=cum/TOTAL_KM; }); }
calcMiles();
/* Seances passees sans retour (7 derniers jours) */
const pending = () => { const t=todayIso(), lim=addDays(t,-7); return ALL.filter(s => s.date < t && s.date >= lim && !isDone(s) && !skipOf(s) && s.week > PRE); };
/* v4.20 : seance non faite declaree (maladie, douleur, temps, autre). S.skip = {code: {r, at}} */
const SKIP_R = {maladie:'Malade', douleur:'Douleur / blessure', temps:'Pas le temps', autre:'Autre raison'};
const skipOf = s => (S.skip||{})[s.code] || null;
const MOOD = ['À plat','Fatigué','Correct','Bien','Au top'];

/* ---------------- Accueil ---------------- */
function Home(){
  const t = new Date();
  const label = t.toLocaleDateString('fr-FR',{weekday:'long',day:'numeric',month:'long'});
  const km = doneKm(), cwk = curWeek(), cw = wNo(cwk);
  const rest = MILES.slice(0,3).filter(m => daysTo(m.date) >= 0); const up = [...(rest.length>=2?rest.slice(0,2):MILES.slice(1,3)), MILES[3]];
  const n = nextSession(), k = KIND[n.kind];
  const pend = pending(); const adj = activeAdj()[0];
  return `<div class="hero" style="aspect-ratio:412/430;height:auto">
    <svg class="land" viewBox="0 0 412 430" role="img" aria-label="Piste de préparation : ${cwk.pre?'pré-saison':'semaine '+cw+' sur '+NW}, ${Math.round(km)} km parcourus" style="height:100%">${hexTrailSVG({x:14,y:104,w:384,h:312},{w:412,h:430},'hm')}</svg>
    <div style="position:absolute;left:18px;top:12px"><div class="anton h1">L'ascension</div><div class="muted" style="font-size:12.5px;margin-top:5px">Salut ${esc(S.name)} · ${label}</div><div style="font-size:12.5px;margin-top:3px;color:${C.orange}">${cwk.pre?'Pré-saison · départ officiel le '+shortDate(OFF_START):'S'+cw+'/'+NW+' · '+Math.round(km)+' / '+Math.round(TOTAL_KM)+' km parcourus'}</div></div>
  </div>
  <div class="pad">
    <div class="row muted" style="gap:12px;font-size:11.5px;flex-wrap:wrap;margin-top:-4px">${['done','part','miss','cur','fut'].map(k=>`<span class="row" style="gap:5px"><i class="lg" style="background:${HX_COL[k][0]};box-shadow:inset 0 0 0 1.5px ${HX_COL[k][1]}"></i>${HX_LABEL[k]}</span>`).join('')}<span class="row" style="gap:5px"><i class="lg" style="box-shadow:inset 0 0 0 2px ${C.amber}"></i>course</span></div>
    <div class="grid3">${up.map(m => { const d=daysTo(m.date); return `<div class="card" style="border-radius:20px;padding:12px 14px">
      <div class="mono muted" style="font-size:10px">${m.l}</div><div class="anton" style="font-size:28px;color:${m.c}">${d>0?'J-'+d:d===0?'Jour J':'✓'}</div><div class="muted" style="font-size:11px">${m.sub}</div></div>`; }).join('')}</div>
    ${pend.length ? `<button class="card row" style="text-align:left;border:2px solid ${C.orange}" onclick="startFlow('${pend[pend.length-1].code}')">
      <span class="dot" style="background:${C.orange}">${ico('check',20)}</span><span style="flex:1;min-width:0"><span class="mono" style="color:${C.orange};display:block">Retour attendu</span>
      <span style="font-weight:700;display:block">${esc(pend[pend.length-1].title)} · ${DOW[pend[pend.length-1].day]} ${shortDate(pend[pend.length-1].date)}</span><span class="muted" style="font-size:12.5px">Comment ça s'est passé ? Ton retour ajuste le plan.</span></span>${ico('next')}</button>` : ''}
    ${pend.length ? `<button class="muted" style="font-size:13px;text-align:left;padding:0 4px;text-decoration:underline" onclick="V.sk={code:'${pend[pend.length-1].code}',r:null,all:${pend.length>1}};openLayer('skip',{code:'${pend[pend.length-1].code}'})">Pas faite ? Malade, pas le temps… déclare-le</button>` : ''}
    ${adj ? adjBanner(adj) : ''}
    ${debriefCard()}
    ${jalCard()}
    ${coachCard()}
    ${checkinCard()}
    ${expressCard()}
    ${new Date().getHours()>=17 ? nightCard(true) : ''}
    ${(() => { const nw = PLAN[curWeek().num], dw = new Date().getDay(); return nw && wkOpen(nw) && (dw===6||dw===0) && !S.wk[nw.num] ? `<button class="card row" style="text-align:left;border:2px solid ${C.teal}" onclick="wkOpenSet(${nw.num})"><span class="kdot" style="background:${C.teal}">${ico('edit',20)}</span><span style="flex:1;min-width:0"><span class="mono" style="color:${C.teal};display:block">Semaine prochaine</span><span style="font-weight:700;display:block">${wLab(nw)} · ${fmtN(nw.km)} km prévus</span><span class="muted" style="font-size:12.5px">Une sortie en plus ou en moins ? Plus ou moins d'intensité ?</span></span>${ico('next')}</button>` : ''; })()}
    <button onclick="openS('${n.code}')" style="background:${k.c};color:${C.bg};border-radius:28px;padding:20px;display:flex;flex-direction:column;gap:10px;text-align:left">
      <div class="mono" style="font-size:11px">Prochaine · ${DOW[n.day]} ${shortDate(n.date)}${isKey(n)?' · séance clé':''}</div>
      <div class="anton" style="font-size:32px;line-height:1.05">${esc(n.title)}</div>
      <div class="row" style="justify-content:space-between;width:100%"><div class="row" style="gap:8px"><span class="chip">${fmtN(kmOf(n))} km</span><span class="chip">${fmtDur(sessDur(n))}</span>${bolts(diffOf(n), C.bg)}</div>
      <span style="width:44px;height:44px;border-radius:50%;background:${C.bg};color:${k.c};display:grid;place-items:center">${ico('arrow')}</span></div>
    </button>
    
  </div>`;
}
function adjBanner(a){
  return `<div class="card" style="border:2px solid ${C.amber}"><div class="row" style="justify-content:space-between;align-items:flex-start">
    <div style="min-width:0"><div class="mono" style="color:${C.amber}">Plan allégé · -${Math.round((1-a.f)*100)} %</div>
    <div style="font-weight:700;margin-top:4px">Du ${shortDate(a.from)} au ${shortDate(a.to)}</div><div class="muted" style="font-size:12.5px;margin-top:2px">${esc(a.why)}</div></div>
    <button class="pill" style="background:${C.surface2};padding:9px 13px;font-size:12.5px;flex:none" onclick="offAdj('${a.id}')">Annuler</button></div>
    <p class="muted" style="font-size:11.5px;margin-top:8px">Durées et répétitions réduites, tests et courses inchangés. Les exports .fit suivent.</p></div>`;
}
window.offAdj = id => { const a=S.adj.find(x=>x.id===id); if(a){ a.off=true; save(); render(); toast('↺ Allègement annulé'); ivResync(); } };
window.openS = code => openLayer('detail',{code});

/* ---------------- Seances (semaine) ---------------- */
function Plan(){
  /* v4.11.0 : la pre-saison n'apparait plus dans les Seances (donnees conservees pour l'historique) */
  const w = PLAN.find(x=>x.num===V.week && !x.pre) || (curWeek().pre ? OFF[0] : curWeek()); V.week = w.num;
  const b = BLOC[w.bloc], done = w.sessions.filter(isDone);
  const far = !w.pre && w.num > curWeek().num + 1;
  const r = realWeek(w), pKm = w.sessions.reduce((a,s)=>a+kmOf(s),0), pDur = w.sessions.reduce((a,s)=>a+sessDur(s),0);
  const moods = w.sessions.map(s=>S.fb[s.code]&&S.fb[s.code].mood).filter(Boolean);
  const adj = S.adj.find(a => !a.off && a.from <= weekEnd(w) && a.to >= w.start);
  const max = Math.max(...OFF.map(x=>x.km));
  const days = ['Lun','Mar','Mer','Jeu','Ven','Sam','Dim'];
  let idx = 0;
  const items = days.map(dd => {
    const ss = w.sessions.filter(x=>x.day===dd); const p = w.ppg.find(x=>x.day===dd);
    if (ss.length) return ss.map(s => { idx++; return sessCard(s, idx, w.sessions.length); }).join('');
    if (p){ const pi = w.ppg.indexOf(p), ok = ppgWeekDone(w) > pi; return `<button class="ppgline" onclick="V.routine='${p.routine||'P1'}';go('ppg')"><span style="color:${ok?C.pink:C.muted}">${ok?'✓':'◇'}</span>${dd} ${shortDate(p.date)} · ${esc(p.name)}</button>`; }
    return '';
  }).join('');
  const st = (l, v, sub) => `<div><div class="muted" style="font-size:11.5px">${l}</div><div class="anton" style="font-size:26px;line-height:1.1">${v}</div><div class="muted" style="font-size:11px">${sub}</div></div>`;
  return `<div class="pad">
    <div class="row" style="justify-content:space-between">
      <button class="back" onclick="V.week=Math.max(${PRE+1},V.week-1);render()" aria-label="Semaine précédente" ${w.num===PRE+1?'disabled style="opacity:.3"':''}>${ico('back')}</button>
      <div style="text-align:center"><div class="anton" style="font-size:26px;line-height:1">${w.num===curWeek().num?'Cette semaine':wLab(w)}</div>
        <div class="muted" style="font-size:12px;margin-top:4px">${(w.num-PRE)+' sur '+NW} · ${shortDate(w.start)} → ${shortDate(weekEnd(w))}</div></div>
      <button class="back" onclick="V.week=Math.min(${PLAN.length},V.week+1);render()" aria-label="Semaine suivante" ${w.num===PLAN.length?'disabled style="opacity:.3"':''}>${ico('next')}</button></div>
    <div class="card">
      <div class="row" style="justify-content:space-between"><div style="font-weight:800">Ton aperçu hebdomadaire</div><span class="mono" style="color:${b.c}">Bloc ${w.bloc}</span></div>
      <div class="muted" style="font-size:12.5px;margin-top:3px">${esc(w.title)}</div>
      <div class="grid3" style="margin-top:12px">${st('Séances', done.length+'/'+w.sessions.length, w.ppg.length?w.ppg.length+' PPG prévues':'&nbsp;')}${st('Durée', r.dur?fmtHM(r.dur):'0h00', 'sur '+fmtHM(pDur))}${st('Distance', fmtN(r.km), 'sur '+fmtN(pKm)+' km')}</div>
      ${moods.length?`<div class="muted" style="font-size:12px;margin-top:10px">Mood moyen ${fmtN(moods.reduce((a,x)=>a+x,0)/moods.length)} / 5 sur ${moods.length} séance(s)</div>`:''}
      <div class="row" style="gap:8px;margin-top:12px"><button class="pill" style="flex:1;background:${C.surface2};font-size:13px;padding:10px" onclick="openLayer('share',{week:${w.num}})">${ico('share',16)} Partager ma semaine</button>
        <button class="pill" style="background:${C.surface2};font-size:13px;padding:10px" onclick="openLayer('acts')">Activités</button></div>
      <button class="pill" style="width:100%;margin-top:8px;background:${C.surface2};font-size:13px;padding:10px" onclick="bilanOpen(${w.num})">${ico('edit',16)} Mon bilan pour Claude</button>
    </div>
    ${adj ? adjBanner(adj) : ''}
    ${wkOpen(w) && !far ? `<button class="card row" style="text-align:left;border:2px solid ${S.wk[w.num]?C.teal:C.surface2}" onclick="wkOpenSet(${w.num})"><span class="kdot" style="background:${C.teal}">${ico('edit',20)}</span><span style="flex:1;min-width:0"><span style="font-weight:800;display:block">Ajuster ma semaine</span><span class="muted" style="font-size:12.5px">${wkSummary(w)||'Sorties en plus ou en moins, intensité'}</span></span>${ico('next',18)}</button>` : ''}
    ${(() => { const t = todayIso(), miss = w.sessions.filter(x => !isDone(x) && !skipOf(x) && x.date <= t); return miss.length && !far ? `<button class="card row" style="text-align:left" onclick="V.sk={code:'${miss[0].code}',r:'maladie',all:true};openLayer('skip',{code:'${miss[0].code}'})"><span class="kdot" style="background:${C.pink}">${ico('close',20)}</span><span style="flex:1;min-width:0"><span style="font-weight:800;display:block">Séances pas faites ?</span><span class="muted" style="font-size:12.5px">Malade, blessé, pas le temps : déclare-le, le plan s'adapte</span></span>${ico('next',18)}</button>` : ''; })()}
    ${!w.pre && w.start <= todayIso() ? `<button class="card row" style="text-align:left" onclick="dbOpen(${w.num})"><span class="kdot" style="background:${C.amber}">${ico('check',20)}</span><span style="flex:1;min-width:0"><span style="font-weight:800;display:block">Debrief de la semaine</span><span class="muted" style="font-size:12.5px">Note, réussi, à améliorer, semaine prochaine</span></span>${ico('next',18)}</button>` : ''}
    ${wkOpen(w) && !far ? `<button class="card row" style="text-align:left" onclick="xsOpen(${w.num})"><span class="kdot" style="background:${C.orange}">${ico('arrow',20)}</span><span style="flex:1;min-width:0"><span style="font-weight:800;display:block">Ajouter une sortie</span><span class="muted" style="font-size:12.5px">Un footing EF en plus, avec des amis par exemple</span></span>${ico('next',18)}</button>` : ''}
    ${(() => { const ex = S.acts.map((a,i)=>[a,i]).filter(([a]) => !a.code && inWeek(a.date, w) && a.km > 1 && !w.sessions.some(s => s.date===a.date && !isDone(s))); return ex.length ? `<div class="card"><div class="mono muted">Hors plan</div>${ex.map(([a,i]) => `<div class="row" style="justify-content:space-between;gap:8px;margin-top:10px"><span style="font-size:13.5px;min-width:0"><b>${DOW[WDAYS[(d8(a.date).getDay()+6)%7]]} ${shortDate(a.date)}</b> · ${fmtN(a.km)} km${a.dur?' · '+fmtHMS(a.dur):''}${a.hr?' · FC '+a.hr:''}</span><button class="pill" style="flex:none;background:${C.surface2};font-size:12px;padding:8px 11px" onclick="xsAttach(${i})">Sortie en plus</button></div>`).join('')}<p class="muted" style="font-size:11.5px;margin-top:8px">Déjà comptées dans les km de la semaine. « Sortie en plus » les range dans ta semaine pour que tu puisses donner ton ressenti.</p></div>` : ''; })()}
    ${far ? `<div class="card"><div class="row" style="justify-content:space-between"><span style="font-weight:800">Semaine provisoire</span><span class="mono muted" style="font-size:10.5px">${w.sessions.length} séances</span></div>
      <p class="muted" style="font-size:12.5px;margin-top:6px">Le détail s'ouvre la semaine d'avant : tes retours, tes allègements et tes sorties en plus vont encore ajuster ces séances.</p>
      <div style="display:flex;flex-direction:column;gap:6px;margin-top:10px">${w.sessions.map(s=>`<div class="row" style="gap:10px;font-size:13.5px"><span class="muted" style="width:34px">${s.day}</span><span style="flex:1;font-weight:600">${isKey(s)?KIND[s.kind].l:s.kind==='foot'?'Footing':KIND[s.kind].l}</span>${isKey(s)?`<span class="badge key" style="font-size:10px">Clé</span>`:''}</div>`).join('')}</div></div>`
    : `<div style="display:flex;flex-direction:column;gap:10px">${items.trim()||`<div class="card"><p style="color:var(--body)">${esc(w.title)}. Aucune séance programmée.</p></div>`}</div>`}
    ${ivCode() ? '' : `<div class="row" style="gap:8px">
      <button class="pill" style="flex:1;background:${C.text};color:${C.bg}" onclick="exportWeek(${w.num})">Semaine vers Garmin (.zip)</button>
      <button class="pill" style="background:${C.surface}" onclick="exportAll()">Plan complet</button></div>`}
    <div class="card"><div class="mono muted" style="margin-bottom:14px">Le parcours · ${NW} semaines dès le ${shortDate(OFF_START)} · ${Math.round(TOTAL_KM)} km</div>
      <div class="hist" role="group" aria-label="Volume par semaine">${OFF.map(x => { const dk=Math.min(x.km, realWeek(x).km);
      return `<button aria-label="Semaine ${x.num}, ${x.km} km" onclick="V.week=${x.num};render()" style="height:${Math.max(4,x.km/max*100)}%;background:${BLOC[x.bloc].c};opacity:${x.num===w.num?1:.45}">
      ${x.sessions.some(s=>s.kind==='race')?'<span class="fl"></span>':''}<i style="position:absolute;left:0;right:0;bottom:0;height:${x.km?dk/x.km*100:0}%;background:rgba(245,241,234,.55);border-radius:4px 4px 0 0"></i></button>`; }).join('')}</div>
      <div class="row muted" style="gap:14px;font-size:11px;margin-top:12px;flex-wrap:wrap">${Object.entries(BLOC).map(([k,v])=>`<span class="row" style="gap:6px"><i style="width:9px;height:9px;border-radius:50%;background:${v.c}"></i>${k} · ${v.n}</span>`).join('')}</div></div>
  </div>`;
}
function sessCard(s, i, n){
  const k = KIND[s.kind], fb = S.fb[s.code], {f} = adjFactor(s);
  const st = (l, v) => `<div><div class="muted" style="font-size:11.5px">${l}</div><div style="margin-top:3px">${v}</div></div>`;
  const tag = isDone(s) ? `<span class="badge" style="background:${C.teal};color:${C.bg}">✓ ${fb?({easy:'Trop facile',ok:'Adapté',hard:'Difficile'})[fb.effort]:'Faite'}</span>`
    : s.date < todayIso() ? `<span class="badge" style="background:rgba(255,77,148,.18);color:${C.pink}">Retour attendu</span>` : '';
  const xs = sxState(s), nx = sxNext(s);
  return `<button class="scard" onclick="openS('${s.code}')" style="${nx?'box-shadow:inset 0 0 0 2px '+C.teal:''}">
    <div class="row" style="gap:12px;align-items:center">
      <span style="flex:1;min-width:0"><span class="row" style="gap:8px;flex-wrap:wrap">${isKey(s)?`<span class="badge key">Séance clé</span>`:''}${nx?`<span class="badge" style="background:rgba(0,212,184,.16);color:${C.teal}">Prochaine</span>`:''}${skipOf(s)?`<span class="badge" style="background:rgba(255,77,141,.16);color:${C.pink}">${SKIP_R[skipOf(s).r]}</span>`:''}<span class="muted" style="font-size:12px">Séance ${i}/${n} · ${DOW[s.day]} ${shortDate(s.date)}</span></span>
        <span style="display:block;font-size:16.5px;font-weight:800;margin-top:4px">${xs==='done'?`<span style="color:${C.teal}">✓ </span>`:xs==='miss'?`<span style="color:${C.pink}">✗ </span>`:''}${esc(s.title)}</span></span>
      ${sessHex(s, xs, 54)}</div>
    ${(()=>{ const a = isDone(s) && actOf(s.code), dur = a && a.dur ? a.dur : sessDur(s), km = a && a.km ? a.km : kmOf(s);
      return `<div class="grid3" style="margin-top:12px">${st(a&&a.dur?'Durée réelle':'Durée',`<span class="anton" style="font-size:20px">${fmtDur(dur).replace(' min','')}</span><span class="muted" style="font-size:11px">${dur>=3600?'':' min'}</span>`)}${st(a&&a.km?'Distance réelle':'Distance',`<span class="anton" style="font-size:20px">${fmtN(km)}</span><span class="muted" style="font-size:11px"> km</span>`)}`; })()}${st('Difficulté',bolts(diffOf(s)))}</div>
    ${(()=>{ const d = s.name.trim()!==s.title.trim() ? s.name : (s.note||''); return d?`<p class="clamp" style="margin-top:10px;font-size:13px;color:var(--body);font-weight:500">${esc(d)}</p>`:''; })()}
    <div class="row" style="gap:8px;margin-top:8px;flex-wrap:wrap">${tag}${f<1&&!frozen(s)?`<span class="badge" style="background:rgba(240,160,32,.16);color:${C.amber}">Allégée -${Math.round((1-f)*100)} %</span>`:''}${fb&&fb.mood?`<span class="badge" style="background:${C.surface2};color:${C.body}">Mood ${fb.mood}/5</span>`:''}</div>
  </button>`;
}

/* ---------------- Detail seance ---------------- */
const REASONS = {
  forme:[['allure','Allure trop rapide'],['motivation','Pas de motivation'],['fatigue','Fatigue'],['sommeil','Mauvais sommeil'],['maladie','Maladie'],['douleur','Douleur / blessure']],
  cond:[['chaleur','Forte chaleur'],['meteo','Météo difficile'],['terrain','Terrain inadapté'],['temps','Manque de temps'],['technique','Problème technique']],
};
const RLABEL = Object.fromEntries([...REASONS.forme, ...REASONS.cond]);
const EFFORT = {easy:'Trop facile', ok:'Adapté', hard:'Difficile à tenir'};
function Detail({code}){
  const s = ALL.find(x=>x.code===code); if (!s) return ""; const k=KIND[s.kind]; const steps=stepsOf(s); const f=flatSteps(steps,s.bloc,S.vc); const tot=f.reduce((a,x)=>a+x.sec,0)||1;
  const wu=f.filter(x=>x.k==='warmup').reduce((a,x)=>a+x.sec,0), cd=f.filter(x=>x.k==='cooldown').reduce((a,x)=>a+x.sec,0), core=tot-wu-cd;
  const mz = mainZone(s); const {f:fa, a} = adjFactor(s);
  const bands = [[wu,'Échauf.','EF'],[core,'Séance',mz],[cd,'Retour','RECUP']].filter(b=>b[0]>0);
  const lines=[]; for (const st of steps){
    if (st.rep){ lines.push(`<li><b>${st.rep} ×</b><span class="muted">${st.steps.map(x=>esc(x.n)+(paceLabel(x.z,s.bloc,S.vc)?' @ '+paceLabel(x.z,s.bloc,S.vc):'')).join(' / ')}</span></li>`); }
    else lines.push(`<li><span>${esc(st.n)}${st.t&&adjFactor(s).f<1&&!frozen(s)&&st.k==='active'?' ('+fmtDur(st.t)+')':''}</span><span class="muted">${st.z==='OPEN'?'libre':st.z==='EFD'?'FC &lt; 145':st.z==='EF'?'FC &lt; 145 · repère '+paceLabel(st.z,s.bloc,S.vc):paceLabel(st.z,s.bloc,S.vc)+' /km'}</span></li>`);
  }
  const fb = S.fb[code], act = actOf(code), real = isDone(s) && act && act.km;
  const planCells = [['KM',fmtN(kmOf(s))],['DURÉE',fmtDur(tot)],(mz==='EFD'||mz==='EF')?['FC MAX','145']:['MIN/KM',mz==='OPEN'?'libre':(paceLabel(mz,s.bloc,S.vc)||'-')]];
  const cells = real ? [['KM',fmtN(act.km)],['DURÉE',act.dur?fmtHMS(act.dur):'-'],act.dur?['MIN/KM',fmtPace(Math.round(act.dur/act.km))]:['FC MOY',act.hr||'-']] : planCells;
  return `<div class="pad">
    <div style="background:${k.c};color:${C.bg};border-radius:30px;padding:16px 18px 20px">
      <div class="row" style="justify-content:space-between"><button class="back hero-back" onclick="closeLayer()" aria-label="Retour">${ico('back')}</button>
        <span class="mono" style="font-size:11px">${PLAN[s.week-1].pre?'Pré-saison':'S'+wNo(PLAN[s.week-1])} · ${DOW[s.day]} ${shortDate(s.date)}</span></div>
      <div class="row" style="margin-top:14px;gap:8px">${isKey(s)?`<span class="badge" style="background:${C.bg};color:${k.c}">Séance clé</span>`:''}<span style="font-weight:800;font-size:13px">${k.l}</span></div>
      <div class="row" style="gap:12px;align-items:center;margin-top:6px"><div class="anton" style="flex:1;min-width:0;font-size:40px;line-height:1.02">${esc(s.title)}</div>
        <span style="display:flex;flex-direction:column;align-items:center;gap:3px">${sessHex(s, null, 66, true)}<span class="mono" style="font-size:9.5px">${SX_LABEL[sxState(s)]}</span></span></div>
      ${real?`<div class="mono" style="font-size:10px;margin-top:12px">Réalisé${act.hr?' · FC moy '+act.hr:''}</div>`:''}
      <div class="grid3" style="margin-top:${real?6:14}px">${cells.map(([x,y])=>`<div><div class="mono" style="font-size:9.5px;opacity:.75">${x}</div><div class="anton" style="font-size:${String(y).length>6?20:28}px">${y}</div></div>`).join('')}</div>
      ${real?`<div style="font-size:12.5px;margin-top:8px;opacity:.8">Prévu : ${planCells.map(c=>c[1]+(c[0]==='KM'?' km':c[0]==='MIN/KM'&&c[1]!=='libre'?' /km':'')).join(' · ')}</div>`:''}
      <div class="row" style="margin-top:10px;gap:8px"><span class="mono" style="font-size:9.5px;opacity:.75">Difficulté</span>${bolts(diffOf(s), C.bg)}</div>
    </div>
    ${fa<1&&!frozen(s)?`<div class="card" style="border:2px solid ${C.amber}"><div class="mono" style="color:${C.amber}">Séance allégée · -${Math.round((1-fa)*100)} %</div><p class="muted" style="font-size:12.5px;margin-top:4px">${esc(a.why)}. Prévu à l'origine : ${s.km} km.</p></div>`:''}
    <div class="card"><div class="mono muted">Instructions</div>
      <div style="display:flex;gap:4px;margin:12px 0">${bands.map(([sec,l,z])=>`<div class="band" style="flex:${sec};background:${ZCOLOR[z]}">${l}</div>`).join('')}</div>
      <ul class="steps">${lines.join('')}</ul>
      <p style="margin-top:12px;color:var(--body);font-size:13.5px">${esc(s.name)}</p>
      <p class="muted" style="margin-top:8px;font-size:11.5px">Allures pour VC ${fmtN(S.vc)} km/h${frozen(s)?'':', bloc '+s.bloc}. Durée estimée.</p></div>
    ${s.note?`<div class="card row" style="align-items:flex-start"><span class="kdot" style="background:${C.surface2};color:${C.text};font-family:Anton;font-size:18px">M</span><div><div style="font-weight:800">Le mot du plan</div><p style="color:var(--body);font-size:13.5px;margin-top:4px">${esc(s.note)}</p></div></div>`:''}
    ${fb||isDone(s) ? `<div style="background:${C.teal};color:${C.bg};border-radius:24px;padding:18px">
        <div class="row" style="justify-content:space-between"><div class="anton" style="font-size:24px">Sommet atteint</div><span class="mono">${fb?esc(EFFORT[fb.effort]):'RPE '+S.done[code]}</span></div>
        ${fb?`<div style="font-weight:700;margin-top:6px">${fb.mood?'Mood '+fb.mood+'/5 · '+MOOD[fb.mood-1]:''}${fb.reasons&&fb.reasons.length?' · '+fb.reasons.map(r=>esc(RLABEL[r])).join(', '):''}</div>`:''}
        ${act?`<div style="font-size:13px;margin-top:4px">${fmtN(act.km)} km${act.dur?' · '+fmtHMS(act.dur):''}${act.hr?' · FC moy '+act.hr:''}${act.zones?' · '+z12(act.zones)+' % en Z1-Z2':''}</div>`:''}
        ${fb&&fb.chrono?`<div style="font-size:13px;margin-top:4px">Chrono du test : ${fmtHMS(fb.chrono)}</div>`:''}
        ${fb&&fb.note?`<p style="font-size:13px;margin-top:6px">« ${esc(fb.note)} »</p>`:''}
        <div class="row" style="gap:8px;margin-top:12px"><button class="pill" style="background:rgba(10,14,20,.15);flex:1" onclick="startFlow('${code}')">Modifier mon retour</button><button class="pill" style="background:rgba(10,14,20,.15)" onclick="undo('${code}')">Annuler</button></div></div>`
    : `<button class="pill" style="background:${C.text};color:${C.bg};padding:17px;font-size:15px" onclick="startFlow('${code}')">Valider ma séance</button>`}
    ${!isDone(s) && !frozen(s) && !s.xs && weekEnd(PLAN[s.week-1]) >= todayIso() ? `<button class="pill" style="background:${C.surface};padding:14px" onclick="mvOpen('${code}')">${s.movedFrom?'Déplacée (prévue '+shortDate(s.movedFrom)+') · changer':'Déplacer la séance'}</button>` : ''}
    ${!isDone(s) && s.date <= addDays(todayIso(),7) ? (skipOf(s) ? `<button class="pill" style="background:${C.surface};padding:14px" onclick="skipUndo('${code}')">Non faite (${SKIP_R[skipOf(s).r].toLowerCase()}) · annuler</button>` : `<button class="pill" style="background:${C.surface};padding:14px" onclick="openLayer('skip',{code:'${code}'})">Je ne l'ai pas faite</button>`) : ''}
    ${s.xs ? `<button class="pill" style="background:${C.surface};color:${C.pink};padding:14px" onclick="xsDel('${code}')">Retirer cette sortie en plus</button>` : ''}
    ${ivDetailBlock(s)}
    ${ivCode() ? '' : `<button class="pill" style="background:${C.surface};padding:16px" onclick="exportOne('${code}')">Envoyer au Garmin (.fit)</button>`}
    ${frozen(s)||s.kind==='q'?'':`<button class="card row" style="text-align:left" onclick="V.routine='M1';V.mobOpen=true;V.mobG='run';tReset(true);go('ppg')"><span class="kdot" style="background:${C.teal}">${ico('reset',20)}</span><span style="flex:1"><span style="font-weight:800;display:block">Mobilité après course</span><span class="muted" style="font-size:12.5px">Jambes · 5 mouvements · 10 min</span></span>${ico('next',18)}</button>`}
  </div>`;
}
window.undo = code => { delete S.done[code]; delete S.fb[code]; S.acts.forEach(a=>{ if(a.code===code) delete a.code; }); save(); render(); toast('↺ Séance annulée'); };
const z12 = z => { const t=z.reduce((a,x)=>a+x,0); return t ? Math.round((z[0]+z[1])/t*100) : 0; };

/* ---------------- Validation en 3 temps ---------------- */
window.startFlow = code => { const old = S.fb[code];
  V.flow = {code, effort:old?old.effort:null, reasons:old?[...old.reasons]:[], mood:old?old.mood:null, note:old?old.note||'':'', chrono:old?old.chrono||null:null};
  const act = actOf(code); if (act) Object.assign(V.flow, {km:act.km, dur:act.dur, hr:act.hr, zones:act.zones, src:'lien', actRef:act.date+'|'+act.km});
  openLayer('complete'); };
function Complete(){
  if (!V.flow) return '';
  const s = ALL.find(x=>x.code===V.flow.code), fl=V.flow;
  const free = S.acts.filter(a => !a.code && Math.abs(daysTo(a.date) - daysTo(s.date)) <= 1);
  const opt = (onclick, title, sub, ic, col) => `<button class="card row" style="text-align:left" onclick="${onclick}"><span class="kdot" style="background:${col}">${ico(ic,20)}</span><span style="flex:1;min-width:0"><span style="font-weight:800;display:block">${title}</span><span class="muted" style="font-size:12.5px">${sub}</span></span>${ico('next',18)}</button>`;
  return `<div class="pad">${head('Compléter ma séance', esc(s.title)+' · '+shortDate(s.date))}
    ${fl.km?`<div class="card" style="border:2px solid ${C.teal}"><div class="mono" style="color:${C.teal}">Données liées</div><div style="font-weight:700;margin-top:4px">${fmtN(fl.km)} km${fl.dur?' · '+fmtHMS(fl.dur):''}${fl.hr?' · FC moy '+fl.hr:''}</div>
      <button class="pill" style="background:${C.teal};color:${C.bg};margin-top:10px;width:100%" onclick="openLayer('effort')">Continuer</button>
      <button class="pill" style="background:${C.surface2};margin-top:8px;width:100%" onclick="openLayer('manual')">Corriger distance, temps ou FC</button></div>`:''}
    ${free.map(a=>opt(`useAct('${a.date}',${a.km})`, `Utiliser l'activité du ${shortDate(a.date)}`, `${fmtN(a.km)} km${a.dur?' · '+fmtHMS(a.dur):''}${a.hr?' · FC '+a.hr:''} (déjà importée)`, 'activity', C.surface2)).join('')}
    ${opt(`V.fitTarget='${s.code}';$('#fitInput').click()`, 'Importer le .fit de ma sortie', 'Garmin Connect : Exporter le fichier original. Distance, durée, FC et temps par zone.', 'upload', C.orange)}
    ${opt(`openLayer('manual')`, 'Ajouter manuellement', 'Distance, durée et FC moyenne.', 'edit', C.surface2)}
    ${opt(`V.flow.km=null;openLayer('effort')`, 'Valider sans données', 'Seulement ton ressenti et ton mood.', 'check', C.surface2)}
  </div>`;
}
window.useAct = (date, km) => { const a = S.acts.find(x => x.date===date && x.km===km && !x.code); if(!a) return;
  Object.assign(V.flow, {km:a.km, dur:a.dur, hr:a.hr, zones:a.zones, src:'lien', actRef:date+'|'+km}); openLayer('effort'); };
function Manual(){
  if (!V.flow) return '';
  const fl = V.flow, s = ALL.find(x=>x.code===fl.code);
  return `<div class="pad">${head('Ajouter manuellement', esc(s.title))}
    <div class="card"><div class="field"><label for="mKm">Distance (km)</label><input id="mKm" inputmode="decimal" value="${fl.km?fmtN(fl.km):''}" placeholder="${fmtN(kmOf(s))}"></div>
      <div class="field"><label for="mDur">Durée (h:mm:ss ou min)</label><input id="mDur" value="${fl.dur?fmtHMS(fl.dur):''}" placeholder="${fmtHMS(sessDur(s))}"></div>
      <div class="field" style="border:0"><label for="mHr">FC moyenne (option)</label><input id="mHr" inputmode="numeric" value="${fl.hr||''}" placeholder="bpm"></div></div>
    <button class="pill" style="background:${C.text};color:${C.bg};padding:16px" onclick="saveManual()">Continuer</button></div>`;
}
const parseDur = v => { v=String(v||'').trim(); if(!v) return NaN; const p=v.split(':').map(Number); if (p.some(isNaN)) return NaN;
  return p.length===3 ? p[0]*3600+p[1]*60+p[2] : p.length===2 ? p[0]*60+p[1] : p[0]*60; };
window.saveManual = () => { const km=parseFloat($('#mKm').value.replace(',','.')), dur=parseDur($('#mDur').value), hr=parseInt($('#mHr').value,10);
  if (!(km>0 && km<100)) return toast('Distance invalide'); if (!(dur>0)) return toast('Durée invalide');
  const fl = V.flow, ed = !!fl.actRef, same = ed && Math.abs(fl.km-km)<0.005 && fl.dur===dur;
  /* v4.25 : correction d'une activite deja liee : on garde ses zones et son detail si distance et temps ne changent pas */
  Object.assign(fl, {km:Math.round(km*100)/100, dur, hr:hr>60&&hr<230?hr:null, src:ed?fl.src:'manuel', edited:ed, keepZ:same});
  if (!same) fl.zones = null; openLayer('effort'); };
function Effort(){
  if (!V.flow) return '';
  const fl = V.flow, s = ALL.find(x=>x.code===fl.code), k = KIND[s.kind];
  const tDist = testDist(s), tLab = tDist===5000 ? '5 km' : tDist ? tDist.toLocaleString('fr-FR')+' m' : '';
  return `<div class="pad">
    <div style="background:${k.c};color:${C.bg};border-radius:30px;padding:16px 18px 22px;text-align:center">
      <div class="row"><button class="back hero-back" onclick="closeLayer()" aria-label="Retour">${ico('back')}</button></div>
      <div class="anton" style="font-size:30px;line-height:1.05;margin-top:6px">${esc(s.title)}</div>
      <div style="margin-top:8px">${bolts(diffOf(s), C.bg)}</div>
      <div style="font-weight:800;font-size:18px;margin-top:14px">Comment as-tu trouvé l'effort sur cette séance ?</div>
      <div style="font-size:13px;opacity:.8;margin-top:4px">Ton ressenti ajuste tes prochaines séances.</div></div>
    <div style="display:flex;flex-direction:column;gap:8px">${Object.entries(EFFORT).map(([k2,l])=>`<button class="opt ${fl.effort===k2?'on':''}" onclick="V.flow.effort='${k2}';render()" aria-pressed="${fl.effort===k2}">${l}</button>`).join('')}</div>
    <div class="card"><div style="font-weight:800">Ton mood du moment</div><div class="muted" style="font-size:12.5px;margin-top:2px">Comment tu te sens, au-delà de la séance.</div>
      <div class="row" style="justify-content:space-between;margin-top:12px">${MOOD.map((m,i)=>`<button class="rpe ${fl.mood===i+1?'on':''}" style="${fl.mood===i+1?'background:'+[C.pink,C.orange,C.amber,C.teal,C.teal][i]:''}" onclick="V.flow.mood=${i+1};render()" aria-label="${m}" aria-pressed="${fl.mood===i+1}">${i+1}</button>`).join('')}</div>
      <div class="row muted" style="justify-content:space-between;font-size:11px;margin-top:6px"><span>${MOOD[0]}</span><span>${fl.mood?MOOD[fl.mood-1]:''}</span><span>${MOOD[4]}</span></div></div>
    ${tDist?`<div class="card"><div class="field" style="border:0"><label for="chrono" style="font-weight:800">Chrono du ${tLab} (m:ss)</label><input id="chrono" placeholder="${({5000:'23:45',1200:'4:48',3600:'15:54'})[tDist]||'m:ss'}" value="${fl.chrono?fmtHMS(fl.chrono):''}" onchange="V.flow.chrono=parseDur(this.value)||null"></div>
      <p class="muted" style="font-size:12px">${tDist===5000?'Il devient un chrono de référence : projection marathon et profil recalculés.':"Avec l'autre test VC, l'appli calcule ta vitesse critique et te propose de recaler toutes les allures."}</p></div>`:''}
    <button class="pill" style="background:${fl.effort&&fl.mood?C.text:C.surface2};color:${fl.effort&&fl.mood?C.bg:C.muted};padding:16px" onclick="effortNext()">${fl.effort==='hard'?'Suivant':'Valider ma séance'}</button></div>`;
}
function testDist(s){ if (s.kind!=='test') return null; const st = s.steps.find(x=>x.z==='OPEN' && x.d); return st ? st.d : null; }
/* Tests VC : deux efforts maximaux a allure constante (modele distance-temps, Jones et Vanhatalo 2017) */
function vcFromTests(){
  const ts = ALL.filter(s => /_vc[12]$/.test(s.code) && S.fb[s.code] && S.fb[s.code].chrono).map(s => ({d:testDist(s), t:S.fb[s.code].chrono})).sort((a,b)=>a.d-b.d);
  if (ts.length < 2 || ts[1].t <= ts[0].t || ts[1].d <= ts[0].d) return null;
  const vc = (ts[1].d-ts[0].d)/(ts[1].t-ts[0].t)*3.6;
  return vc > 6 && vc < 25 ? {vc:Math.round(vc*10)/10, raw:vc, a:ts[0], b:ts[1]} : null;
}
window.effortNext = () => { const fl=V.flow; const c=$('#chrono'); if (c) fl.chrono = parseDur(c.value) || null;
  if (!fl.effort) return toast('Choisis ton ressenti'); if (!fl.mood) return toast('Indique ton mood');
  if (fl.effort==='hard') openLayer('why'); else commitFlow(); };
function Why(){
  if (!V.flow) return '';
  const fl = V.flow;
  const chips = list => `<div class="row" style="flex-wrap:wrap;gap:8px">${list.map(([k,l])=>`<button class="chipsel ${fl.reasons.includes(k)?'on':''}" aria-pressed="${fl.reasons.includes(k)}" onclick="togR('${k}')">${l}</button>`).join('')}</div>`;
  return `<div class="pad">${head('Pourquoi était-ce si difficile ?', 'Ton retour décide de l’ajustement du plan.')}
    <div style="font-weight:800">Ton état de forme</div>${chips(REASONS.forme)}
    <div style="font-weight:800;margin-top:6px">Les conditions du run</div>${chips(REASONS.cond)}
    <label for="fbNote" style="font-weight:800;margin-top:6px">Note personnelle (optionnelle)</label>
    <textarea id="fbNote" rows="3" placeholder="Note personnelle" oninput="V.flow.note=this.value">${esc(fl.note)}</textarea>
    <button class="pill" style="background:${fl.reasons.length?C.text:C.surface2};color:${fl.reasons.length?C.bg:C.muted};padding:16px" onclick="${fl.reasons.length?'commitFlow()':"toast('Choisis au moins une raison')"}">Suivant</button></div>`;
}
window.togR = k => { const r=V.flow.reasons; const i=r.indexOf(k); if(i<0) r.push(k); else r.splice(i,1); const n=$('#fbNote'); if(n) V.flow.note=n.value; render(); };
window.commitFlow = () => {
  const fl = V.flow, s = ALL.find(x=>x.code===fl.code);
  if (fl.effort !== 'hard') fl.reasons = [];
  S.fb[s.code] = {effort:fl.effort, reasons:fl.reasons, mood:fl.mood, note:fl.note||'', chrono:fl.chrono||null, date:todayIso()};
  S.done[s.code] = {easy:2, ok:3, hard:4}[fl.effort];
  S.acts.forEach(a => { if (a.code===s.code) delete a.code; });
  if (fl.km){
    let a = fl.actRef ? S.acts.find(x => x.date+'|'+x.km === fl.actRef) : null;
    if (!a && fl.src==='fit') a = S.acts.find(x => x.fitKey && x.fitKey===fl.fitKey);
    if (!a){ a = {date:fl.date||s.date, km:fl.km, dur:fl.dur||null, hr:fl.hr||null, zones:fl.zones||null, src:fl.src}; S.acts.push(a); }
    else if (fl.edited){ Object.assign(a, {km:fl.km, dur:fl.dur||null, hr:fl.hr||null, fix:true}); if (!fl.keepZ){ a.zones = null; a.det = null; } }
    a.code = s.code;
    if (s.xs && fl.edited){ const x = (S.xs||[]).find(q => q.id===s.xs); if (x){ x.km = fl.km; if (fl.dur) x.min = Math.max(5, Math.round(fl.dur/60)); applyWeekPrefs(); } }
  }
  if (fl.chrono && testDist(s)===5000){ S.perfs = S.perfs.filter(p=>p.id!=='t_'+s.code); S.perfs.push({id:'t_'+s.code, date:s.date, km:5, sec:fl.chrono, l:'5 km', src:'test du plan'}); }
  V.verdict = adapt(s);
  /* v4.11.0 : footing ou sortie longue en endurance, mais moins de 50 % du temps sous SV1 (150 bpm) */
  if (fl.zones && (s.kind==='foot'||s.kind==='sl') && ['EF','EFD'].includes(mainZone(s))){ const t = fl.zones.reduce((a,x)=>a+x,0), p = t ? Math.round((fl.zones[0]+fl.zones[1])/t*100) : null;
    if (p !== null && p < 50) V.verdict = {...V.verdict, ef:{p, hr:fl.hr}, m:(V.verdict.m||'')+' Ton ressenti est bon, mais ta FC dit que c\'était trop intense.'}; }
  if (/_vc[12]$/.test(s.code)){ const r = vcFromTests(); if (r){ V.verdict.vc = r; V.verdict.t = 'TESTS VC TERMINÉS'; V.verdict.c = C.teal; } }
  try { jalCheck(); } catch(e){}
  save(); openLayer('verdict'); ivResync();
};
const PHYS = ['fatigue','sommeil','maladie','douleur'], EXT = ['chaleur','meteo','terrain','temps','technique'];
function adapt(s){
  const fb = S.fb[s.code], from = addDays(s.date >= todayIso() ? s.date : todayIso(), 1);
  const recent = Object.entries(S.fb).map(([c,x])=>({c,x,d:(ALL.find(y=>y.code===c)||{}).date||x.date})).sort((a,b)=>a.d.localeCompare(b.d)).slice(-3);
  const hasAdj = () => S.adj.some(a => !a.off && a.to >= from);
  let v;
  if (fb.effort === 'hard'){
    const r = fb.reasons;
    if (r.includes('maladie') || r.includes('douleur')){
      addAdj(from, 7, .7, r.includes('maladie') ? 'Séance difficile : maladie' : 'Séance difficile : douleur');
      v = {t:'UN PEU TROP DUR !', c:C.pink, m:"Tes 7 prochains jours passent à 70 % du volume. Si la douleur persiste au-delà de quelques jours, fais-la examiner avant de reprendre l'intensité."};
    } else if (r.some(x => PHYS.includes(x))){
      addAdj(from, 7, .85, 'Séance difficile : '+r.filter(x=>PHYS.includes(x)).map(x=>RLABEL[x].toLowerCase()).join(', '));
      v = {t:'UN PEU TROP DUR !', c:C.pink, m:'On simplifie : tes 7 prochains jours sont allégés de 15 %.'};
    } else if (r.includes('allure')){
      v = {t:'ALLURE À REVOIR', c:C.amber, m:"Le plan ne change pas : la difficulté vient de l'allure. Reste dans la fourchette affichée, surtout en endurance."};
    } else if (r.some(x => EXT.includes(x))){
      v = {t:'CONDITIONS DIFFICILES', c:C.amber, m:'Facteur extérieur : le plan ne change pas.'};
    } else {
      v = {t:'SÉANCE DIFFICILE', c:C.amber, m:"C'est noté. Si ça se répète, le plan s'allègera."};
    }
    const hard = recent.filter(e => e.x.effort==='hard' && !(e.x.reasons||[]).every(x=>EXT.includes(x)||x==='allure')).length;
    if (hard >= 2 && !hasAdj()){ addAdj(from, 7, .85, '2 séances difficiles sur les 3 dernières'); v.m += ' 2 séances difficiles sur les 3 dernières : 7 jours allégés de 15 %.'; }
  } else if (fb.effort === 'easy'){
    const keys = recent.filter(e => { const ss=ALL.find(y=>y.code===e.c); return ss && isKey(ss); });
    const twice = keys.length >= 2 && keys.slice(-2).every(e => e.x.effort==='easy');
    v = twice ? {t:'TROP FACILE ?', c:C.teal, m:"2 séances clés de suite jugées trop faciles : ta VC a peut-être progressé. Refais un test (Plus › Zones › Calcul VC) plutôt que d'accélérer au feeling."}
              : {t:'TROP FACILE ?', c:C.teal, m:"C'est noté. Le plan ne monte pas tout seul : si ça se répète sur les séances clés, on refait un test."};
  } else {
    v = {t:'CHARGE ADAPTÉE', c:C.teal, m:'On garde le cap.'};
  }
  const lowMood = recent.filter(e => e.x.mood && e.x.mood <= 2).length;
  if (lowMood >= 2 && !hasAdj()){ addAdj(from, 5, .85, 'Mood bas sur 2 des 3 dernières séances'); v.m += ' Mood bas sur 2 des 3 dernières séances : 5 jours allégés de 15 %.'; }
  return v;
}
function Verdict(){
  const v = V.verdict || {t:'',m:'',c:C.teal};
  return `<div style="min-height:100%;display:flex;flex-direction:column;justify-content:flex-end;padding:24px 18px calc(30px + var(--safe-b));gap:14px;background:${v.c};color:${C.bg}">
    <svg viewBox="0 0 120 110" width="160" style="align-self:center;margin-bottom:auto;margin-top:40px" aria-hidden="true">${[[30,80],[60,80],[45,54],[75,54],[60,28]].map(([x,y],i)=>`<polygon points="${ptsStr(hexPts(x,y,15))}" fill="${C.bg}" fill-opacity="${i===4?1:.55}"/>`).join('')}</svg>
    <div class="mono">Charge</div><div class="anton" style="font-size:44px;line-height:1">${esc(v.t)}</div>
    <p style="font-size:15px;font-weight:700">${esc(v.m)}</p>
    ${v.ef?`<div style="background:${C.bg};color:${C.text};border-radius:22px;padding:16px"><div class="mono" style="color:${C.amber}">Intensité trop haute pour un footing</div>
      <p style="font-size:14px;margin-top:6px">Seulement <b>${v.ef.p} %</b> du temps sous 150 bpm (SV1)${v.ef.hr?`, FC moyenne ${v.ef.hr}`:''}. Une sortie d'endurance se court sous 145 bpm : la prochaine fois, ralentis dès que la montre dépasse 145, même si l'allure te semble lente, et marche dans les côtes si besoin.</p></div>`:''}
    ${v.vc?`<div style="background:${C.bg};color:${C.text};border-radius:22px;padding:16px"><div class="mono" style="color:${C.teal}">Vitesse critique calculée</div>
      <div class="row" style="align-items:baseline;gap:8px;margin-top:4px"><span class="anton" style="font-size:44px">${fmtN(v.vc.vc)}</span><span>km/h</span><span class="muted" style="font-size:13px">actuelle ${fmtN(S.vc)}</span></div>
      <p class="muted" style="font-size:12px;margin-top:4px">(${v.vc.b.d} - ${v.vc.a.d} m) / (${fmtHMS(v.vc.b.t)} - ${fmtHMS(v.vc.a.t)}) = ${fmtN(v.vc.raw*10/36)} m/s. Toutes les allures du plan seront recalculées.</p>
      <button class="pill" style="background:${C.teal};color:${C.bg};width:100%;margin-top:12px" onclick="V.flow=null;setVC(${v.vc.vc},'tests VC 1 200 m + 3 600 m');closeAll()">Appliquer à tout le plan</button></div>`:''}
    <button class="pill" style="background:${C.bg};color:${C.text};padding:17px;margin-top:10px" onclick="V.flow=null;closeAll();toast('✓ Séance validée')">${v.vc?'Plus tard':'Terminer'}</button></div>`;
}

/* ---------------- Export Garmin ---------------- */
function download(blob, name){ const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download=name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(a.href),4000); }
function loadScript(src){ return new Promise((ok,ko)=>{ const s=document.createElement('script'); s.src=src; s.onload=ok; s.onerror=ko; document.head.appendChild(s); }); }
const ensureZip = () => window.JSZip ? Promise.resolve() : loadScript('./vendor/jszip.min.js');
const fitOf = s => encodeWorkoutFit(s.code, stepsOf(s), s.bloc, S.vc);
const HOWTO = `IMPORT GARMIN (USB) :
1. Brancher la montre en USB (fermer Garmin Express)
2. Copier les .fit dans GARMIN/NEWFILES/ (creer le dossier si besoin)
3. Ejecter, debrancher, attendre le redemarrage
4. Sur la montre : Course > Entrainement > Seances
Importer par lots de 4-5 fichiers.`;
const stepTxt = (x,b) => x.n+(x.z==='EFD'?' (FC < 145, sans cible d\'allure)':paceLabel(x.z,b,S.vc)?' @ '+paceLabel(x.z,b,S.vc)+'/km':'');
const readmeLine = s => `  ${s.code}.fit : ${s.title} (${kmOf(s)} km, ~${fmtDur(sessDur(s))})${adjFactor(s).f<1&&!frozen(s)?' [ALLEGEE]':''}\n${stepsOf(s).map(x=>'      - '+(x.rep?x.rep+' x [ '+x.steps.map(y=>stepTxt(y,s.bloc)).join(' / ')+' ]':stepTxt(x,s.bloc))).join('\n')}`;
window.exportOne = s => { const x=ALL.find(y=>y.code===s); download(new Blob([fitOf(x)],{type:'application/octet-stream'}), x.code+'.fit'); toast('✓ '+x.code+'.fit téléchargé'); };
window.exportWeek = async n => { try{ await ensureZip(); const w=PLAN.find(x=>x.num===n); if(!w.sessions.length) return toast('Semaine sans séance'); const z=new JSZip();
  w.sessions.forEach(s=>z.file(s.code+'.fit', fitOf(s)));
  z.file('README.txt', `Semaine ${wNo(w)} - ${w.title}\nAllures calculees pour VC ${S.vc} km/h\n\n${w.sessions.map(readmeLine).join('\n')}\n\n${HOWTO}\n`);
  download(await z.generateAsync({type:'blob'}), `MeRun_S${wNo(w).padStart(2,'0')}_garmin.zip`); toast(`✓ Semaine ${wNo(w)} exportée`); }catch(e){ console.error(e); toast('Erreur export'); } };
window.exportAll = async () => { try{ await ensureZip(); const z=new JSZip();
  OFF.forEach(w=>{ const f=z.folder('S'+wNo(w).padStart(2,'0')); w.sessions.forEach(s=>f.file(s.code+'.fit', fitOf(s))); });
  z.file('README.txt', `MeRun-MeTrail - Plan Marathon de Paris (${OFF_START.split('-').reverse().join('/')} - 04/04/2027)\n${OFF.reduce((a,w)=>a+w.sessions.length,0)} seances, allures pour VC ${S.vc} km/h\n\n${OFF.map(w=>`S${wNo(w).padStart(2,'0')} - ${w.title} (${w.km} km)\n${w.sessions.map(readmeLine).join('\n')}`).join('\n\n')}\n\n${HOWTO}\n`);
  download(await z.generateAsync({type:'blob'}), 'MeRun_plan_complet_garmin.zip'); toast('✓ Plan complet exporté'); }catch(e){ console.error(e); toast('Erreur export'); } };
/* ---------------- PPG ---------------- */
/* P1 et P2 : onglet PPG du classeur v4 (contenu, series, repetitions). C : routine "haut du corps" de la v2.8.
   Les durees d'effort / de recuperation sont indicatives (le classeur donne des series x repetitions). */
const ROUT = {
  /* v4.19 : PPG express apres les EF (22/11/2026) : 10 min, elastique + espalier ; compte comme une PPG de la semaine */
  P0:{n:'PPG express',sub:'Après une EF · ~10 min · élastique + espalier',ex:[
    ["Mollets lents à l'espalier, talons dans le vide",3,'12',45,20,"Avant du pied sur la barre basse. Monte en 1 s, descends en 3 s sous la barre. Sur une jambe quand c'est facile."],
    ['Marche latérale, élastique au-dessus des genoux',2,'12 pas / côté',40,20,'Demi-squat, pieds parallèles, genoux vers l\'extérieur. Le buste ne balance pas.'],
    ['Pont fessier sur une jambe',2,'10 / jambe',50,20,'Pousse dans le talon, bassin horizontal, 1 s en haut.'],
    ["Relevés de genoux suspendu à l'espalier",2,'8-10',35,30,'Sans balancer : monte les genoux lentement, redescends en contrôlant.'],
    ['Planche latérale',2,'30 s / côté',60,20,'Corps aligné, hanche haute.']]},
  P1:{n:'PPG 1 · Force',sub:'Lundi · 35-40 min',ex:[
    ['Échauffement : vélo ou corde + montées de genoux, talons-fesses',1,'5 min',300,0,'Ne jamais attaquer à froid.'],
    ['Squat (barre, haltères ou poids du corps lesté)',3,'8-10',30,90,'Cuisses parallèles. Les 2 dernières reps doivent être dures.'],
    ['Fente bulgare (pied arrière surélevé)',3,'8 / jambe',60,75,'Corrige les déséquilibres droite/gauche.'],
    ['Soulevé de terre jambes tendues (roumain)',3,'8-10',40,90,'Chaîne postérieure. Dos plat, mouvement lent.'],
    ['Mollets excentriques sur une marche (1 jambe)',3,'12 / jambe',60,45,"Descente lente en 3 s. Prévention tendon d'Achille."],
    ['Pont fessier une jambe',3,'12 / jambe',50,45,'Réveille les fessiers.'],
    ['Gainage : planche ventrale, latérale D et G',3,'45 s chaque',135,45,'Enchaîner les 3 positions. Bassin stable.']]},
  P2:{n:'PPG 2 · Stabilité',sub:'Samedi · 20-25 min',ex:[
    ['Planche ventrale dynamique (bras tendus / coudes)',3,'45 s',45,30,''],
    ['Planche latérale avec élévation de jambe',3,'30 s / côté',60,30,'Cible le moyen fessier.'],
    ['Équilibre unipodal yeux fermés',3,'45 s / jambe',90,20,'Sur coussin si trop facile.'],
    ['Montées sur une marche, lentes et contrôlées',2,'12 / jambe',60,45,'Sans élan, sans charge.'],
    ['Mollets excentriques (rappel léger)',2,'12 / jambe',50,30,''],
    ['Mobilité hanches : fentes en rotation, ouverture',1,'5 min',300,0,''],
    ['Étirements doux chaîne postérieure',1,'5 min',300,0,'Sans forcer, en respirant.']]},
  C:{n:'C · Haut du corps',sub:'Matériel · ~30 min',ex:[
    ["Dips à l'espalier",3,'max',45,75,'Descente contrôlée.'],['Pompes pieds surélevés',3,'10-15',45,60,'Corps gainé.'],
    ['Développé épaules élastique',3,'12-15',40,60,''],["Tractions à l'espalier",3,'max',45,90,'Pieds sur un barreau ou élastique si besoin.'],
    ['Tirage horizontal élastique',3,'12-15',40,60,'Serrer les omoplates.'],['Curl biceps élastique',2,'12-15',40,45,''],
    ['Roulette à abdos',3,'8-12',40,60,'Dos plat, jamais creuser les lombaires.'],['Relevé de jambes suspendu',3,'10-12',40,60,'Sans balancer.']]},
  /* Mobilite (v4.3) : routines MeRun inspirees de mouvements classiques d'etirement et de mobilite.
     Format : [nom, series (2 = un cote puis l'autre), libelle, duree s, transition s, consignes, zones, type, par cote] */
  M1:{mob:true,n:'Après course',sub:'Jambes · après chaque sortie · ~10 min',ex:[
    ['Mollet au mur',2,'1 min / côté',60,5,"Mains au mur, jambe arrière tendue et talon au sol. Avance le bassin, pointe du pied vers le mur.",'Mollets','passif',1],
    ['Fessier en « 4 » contre le mur',2,'1 min / côté',60,5,"Allongé, un pied à plat contre le mur, cheville de l'autre jambe posée sur ce genou. Rapproche le bassin du mur, pousse doucement le genou.",'Fessiers, hanches','passif',1],
    ['Fente genou au sol',2,'1 min / côté',60,5,"Genou arrière sur un coussin, fesses serrées. Avance le bassin sans creuser le dos : l'étirement est devant la hanche.",'Psoas, quadriceps','passif',1],
    ['Ischios assis, une jambe pliée',2,'1 min / côté',60,5,"Une jambe tendue, plante de l'autre pied contre la cuisse. Dos long, penche-toi vers le pied tendu.",'Ischio-jambiers, mollets','passif',1],
    ['Écart assis',1,'2 min',120,0,"Jambes écartées sans douleur, dos long. Avance les mains au sol à chaque expiration.",'Adducteurs, ischios','passif',0]]},
  M2:{mob:true,n:'Hanches & dos',sub:'Soir ou jour de repos · ~10 min',ex:[
    ['Squat profond actif',1,'1 min',60,0,"Squat le plus bas possible, buste droit, talons au sol. Bascule un genou vers le sol, puis l'autre.",'Hanches, chevilles','actif',0],
    ['Papillon',1,'1 min',60,0,"Assis, plantes des pieds l'une contre l'autre, dos droit. Laisse les genoux descendre, les coudes accompagnent.",'Adducteurs','passif',0],
    ['Fessier assis jambe croisée',2,'1 min / côté',60,5,"Une jambe croisée par-dessus l'autre, pied à plat. Ramène le genou vers l'épaule opposée, buste tourné vers lui.",'Fessiers','passif',1],
    ['Pigeon',2,'1 min / côté',60,5,"Jambe avant pliée devant toi, jambe arrière tendue. Descends le buste vers l'avant sans forcer.",'Fessiers, hanches','passif',1],
    ['Chat-vache',1,'1 min',60,0,"À quatre pattes : enroule le dos en expirant, creuse-le en inspirant. Lentement.",'Dos','actif',0],
    ["Cobra puis posture de l'enfant",1,'1 min',60,0,"Ventre au sol, relève le buste sur les mains, puis recule les fesses vers les talons, bras tendus devant.",'Abdos, dos, dorsaux','actif',0],
    ['Torsion allongée',2,'1 min / côté',60,5,"Sur le côté, hanche et genou du dessus pliés à 90°, genou tenu au sol. Ouvre l'autre bras de l'autre côté et laisse le dos tourner.",'Dos, pectoraux','passif',1]]},
  M3:{mob:true,n:'Haut du corps',sub:'Après une journée assis · ~10 min',ex:[
    ['Triceps derrière la tête',2,'1 min / côté',60,5,"Main dans le dos, le plus bas possible. L'autre main tire doucement le coude vers l'arrière, abdos serrés.",'Triceps, épaules','passif',1],
    ['Pectoraux au mur',2,'1 min / côté',60,5,"Avant-bras au mur à hauteur d'épaule, pied du même côté un pas en avant. Tourne le buste à l'opposé.",'Pectoraux','passif',1],
    ["Arrière de l'épaule",2,'1 min / côté',60,5,"Bras tendu devant toi, ramène-le contre la poitrine avec l'autre main, épaule basse.",'Épaules','passif',1],
    ['Trapèzes',2,'1 min / côté',60,5,"Assis, un bras tiré vers le sol. Penche la tête du côté opposé, regard légèrement vers le bas.",'Cou, trapèzes','passif',1],
    ['Prière (dorsaux)',1,'1 min',60,0,"À genoux, bras tendus devant, paumes au sol, fesses vers les talons. Glisse les mains d'un côté puis de l'autre.",'Dorsaux, épaules','passif',0],
    ['Auto-enlacement',1,'1 min',60,0,"Croise les bras et attrape tes épaules, coudes vers l'avant. Respire dans le haut du dos.",'Haut du dos','passif',0]]},
  M4:{mob:true,n:'Réveil avant course',sub:'Avant une séance · ~6 min · que du dynamique',ex:[
    ['Cheville en fente',2,'30 s / côté',30,5,"Genou arrière au sol, pied avant à plat. Avance le genou au-dessus des orteils puis reviens, talon collé au sol.",'Chevilles','actif',1],
    ['V debout actif',1,'1 min',60,0,"Jambes écartées et tendues : touche une cheville avec les deux mains, puis l'autre, en rythme.",'Ischios, adducteurs','actif',0],
    ['Squat vers debout',1,'1 min',60,0,"Doigts sous les orteils, descends en squat, puis tends les jambes en gardant les doigts sous les pieds.",'Ischios, hanches','actif',0],
    ['Fente bras levés',2,'30 s / côté',30,5,"Grande fente, genou arrière au sol, bras tendus au-dessus de la tête. Serre les fessiers et avance le bassin.",'Psoas, flancs','actif',1],
    ['Table inversée',1,'45 s',45,0,"Assis, mains derrière toi. Monte le bassin en serrant les fessiers, redescends lentement.",'Épaules, fessiers','actif',0],
    ['Ouverture thoracique',2,'30 s / côté',30,5,"À quatre pattes, une main derrière la tête. Ouvre le coude vers le plafond en suivant du regard, puis referme.",'Dos, épaules','actif',1]]},
  M5:{mob:true,n:'Avant de dormir',sub:'Chaque soir · ~8 min · lent, au sol, sans forcer',ex:[
    ['Chat-vache',1,'1 min',60,0,"À quatre pattes, très lentement : enroule le dos en expirant, creuse-le en inspirant. Calque le mouvement sur la respiration.",'Dos','actif',0],
    ['Papillon',1,'1 min 15',75,0,"Assis ou allongé sur le dos, plantes des pieds l'une contre l'autre. Laisse les genoux descendre sans pousser.",'Adducteurs','passif',0],
    ['Fessier en « 4 » contre le mur',2,'45 s / côté',45,5,"Allongé, un pied à plat contre le mur, cheville de l'autre jambe posée sur ce genou. Rapproche doucement le bassin du mur.",'Fessiers, hanches','passif',1],
    ['Ischios assis, une jambe pliée',2,'40 s / côté',40,5,"Une jambe tendue, plante de l'autre pied contre la cuisse. Dos long, penche-toi sans tirer.",'Ischio-jambiers, mollets','passif',1],
    ['Torsion allongée',2,'45 s / côté',45,5,"Sur le côté, hanche et genou du dessus pliés à 90°, genou tenu au sol. Ouvre l'autre bras et laisse le dos tourner en expirant.",'Dos, pectoraux','passif',1],
    ['Prière (dorsaux)',1,'1 min 15',75,0,"À genoux, bras tendus devant, front posé, fesses vers les talons. Respiration lente, expiration plus longue que l'inspiration.",'Dorsaux, épaules','passif',0]]},
  /* v4.11 : routines inspirees de l'enregistrement GOWOD du coureur (04/11/2026) : meme enchainement et memes durees,
     consignes reecrites pour MeRun (aucun texte ni video GOWOD repris). */
  M6:{mob:true,n:'Récupération course',sub:'Après une sortie · ~8 min · sans matériel',ex:[
    ['Quadriceps au mur',2,'1 min / côté',60,5,"Genou au sol près du mur, dessus du pied posé contre le mur derrière toi. Buste droit, fesses serrées : l'étirement est devant la cuisse.",'Quadriceps','passif',1],
    ['Ischios jambes tendues',1,'1 min',60,0,"Assis, jambes serrées et tendues. Laisse le dos s'arrondir et attrape tes pieds ou tes chevilles, sans tirer.",'Ischio-jambiers, dos','passif',0],
    ['Papillon',1,'1 min',60,0,"Assis, plantes des pieds l'une contre l'autre, dos droit. Laisse les genoux descendre vers le sol.",'Adducteurs','passif',0],
    ['Ouverture de hanche en fente',2,'1 min / côté',60,5,"Grande fente, main opposée au sol. Ouvre lentement le genou avant vers l'extérieur puis reviens, sans à-coups.",'Hanches','actif',1],
    ['Pigeon',2,'1 min / côté',60,5,"Jambe avant pliée devant toi, jambe arrière tendue. Penche le buste vers l'avant et respire.",'Fessiers','passif',1]]},
  M7:{mob:true,n:'Essentiels rouleau',sub:'Prévention · ~8 min · rouleau de massage',ex:[
    ['Quadriceps et flanc au mur',2,'1 min / côté',60,5,"Genou au sol contre le mur, fesses vers le talon, main derrière la tête. Penche-toi doucement du côté opposé, abdos serrés.",'Quadriceps, obliques, dorsaux','actif',1],
    ['Arc-en-ciel assis au mur',1,'1 min',60,0,"Dos contre le mur, jambes écartées. Passe un bras au-dessus de la tête en te penchant d'un côté, puis de l'autre, en rythme.",'Bras, épaules, flancs','actif',0],
    ['Rouleau bas du dos',1,'1 min',60,0,"Rouleau sous les lombaires, pieds au sol. Roule lentement d'avant en arrière, appui modéré : tu dois pouvoir rester détendu.",'Lombaires','massage',0],
    ['Fente du chevalier',2,'1 min / côté',60,5,"Grande fente, genou arrière au sol, buste droit. Rentre le nombril, serre les fessiers et descends le bassin.",'Psoas, avant de la cuisse','passif',1],
    ['Ischios jambes tendues',1,'2 min',120,0,"Assis, jambes serrées et tendues, dos relâché. Attrape tes pieds et respire lentement.",'Ischio-jambiers, dos','passif',0]]},
  /* v4.21 : version sans materiel de "Course a pied Essentials" (enregistrement GOWOD du 26/11/2026), consignes reecrites */
  M16:{mob:true,n:'Essentiels 8 min · A',sub:'Prévention · ~8 min · sans matériel',ex:[
    ['Moulin jambes écartées',1,'1 min',60,0,"Debout, pieds très écartés, bras ouverts. Va toucher un pied avec la main opposée, jambes tendues, puis remonte et change de côté. Lent et contrôlé.",'Ischios, dos, haut du dos','actif',0],
    ['Quadriceps et flanc au mur',2,'1 min / côté',60,5,"Genou au sol contre le mur, fesses vers le talon, main derrière la tête. Penche-toi doucement du côté opposé, abdos serrés.",'Quadriceps, obliques, dorsaux','actif',1],
    ['Arc-en-ciel assis au mur',1,'1 min',60,0,"Dos contre le mur, jambes écartées. Passe un bras au-dessus de la tête en te penchant d'un côté, puis de l'autre, en rythme.",'Bras, épaules, flancs','actif',0],
    ['Fente du chevalier',2,'1 min / côté',60,5,"Grande fente, genou arrière au sol, buste droit. Rentre le nombril, serre les fessiers et descends le bassin.",'Psoas, avant de la cuisse','passif',1],
    ['Ischios jambes tendues',1,'2 min',120,0,"Assis, jambes serrées et tendues, dos relâché. Attrape tes pieds et respire lentement.",'Ischio-jambiers, dos','passif',0]]},
  /* v4.21.1 : variantes 8 / 15 / 22 min de "Course a pied Essentials" sans materiel (enregistrement GOWOD du 30/11/2026),
     memes enchainements et durees, consignes reecrites */
  M17:{mob:true,n:'Essentiels 8 min · B',sub:'Prévention · ~8 min · sans matériel',ex:[
    ['Squat profond actif',1,'1 min',60,0,"Pieds largement écartés, descends en squat profond, coudes à l'intérieur des genoux. Pousse doucement les genoux vers l'extérieur et remonte un peu, puis redescends.",'Hanches, adducteurs','actif',0],
    ['Cheville au mur',2,'1 min / côté',60,5,"Mains au mur, un pied devant, talon collé au sol. Avance le genou vers le mur sans décoller le talon, puis reviens. Lent.",'Cheville, mollet','actif',1],
    ['Charnière au mur',1,'1 min',60,0,"Mains à plat contre le mur, bras tendus. Recule le bassin et descends le buste en gardant le dos plat, puis remonte. Va-et-vient lent.",'Épaules, dorsaux, ischios','actif',0],
    ['Quadriceps au mur',2,'1 min / côté',60,5,"Genou au sol contre le mur, pied le long du mur. Rapproche doucement les fesses du talon puis relâche, abdos serrés.",'Quadriceps, psoas','actif',1],
    ['Ouverture pectoraux au sol',1,'1 min',60,0,"À plat ventre, un bras tendu sur le côté. Roule doucement sur ce bras en ouvrant la poitrine, puis change de côté.",'Pectoraux, avant de l\'épaule','actif',0],
    ['Respiration allongé',1,'1 min',60,0,"Sur le dos, genoux pliés, pieds au sol. Inspire par le nez en gonflant le ventre, expire longuement par la bouche.",'Relâchement','passif',0]]},
  M18:{mob:true,n:'Essentiels 15 min',sub:'Prévention · ~15 min · sans matériel',ex:[
    ['V debout actif',1,'1 min',60,0,"Pieds très écartés, jambes tendues. Descends les mains vers le sol au centre, puis vers un pied, puis l'autre.",'Adducteurs, ischios','actif',0],
    ['Quadriceps au mur',2,'1 min / côté',60,5,"Genou au sol contre le mur, fesses vers le talon. Tiens la position, buste droit, abdos serrés.",'Quadriceps','passif',1],
    ['Haut du dos bras croisés',2,'1 min / côté',60,5,"À genoux, croise les bras devant toi, coudes l'un sur l'autre, mains jointes si possible. Monte les coudes et arrondis le haut du dos.",'Haut du dos, arrière des épaules','passif',1],
    ["Cobra puis posture de l'enfant",1,'1 min',60,0,"Ventre au sol, relève le buste sur les mains, hanches au sol, puis recule les fesses vers les talons, bras tendus. Lentement.",'Abdos, dos, dorsaux','actif',0],
    ['Torsion allongée alternée',1,'1 min',60,0,"Sur le dos, bras en croix, une jambe tendue. Ramène l'autre genou plié de l'autre côté, puis change, en rythme lent.",'Fessiers, bas du dos','actif',0],
    ['Fente puis ischios',2,'1 min / côté',60,5,"Alterne lentement : fente genou au sol, buste droit, puis recule le bassin en tendant la jambe avant.",'Psoas, ischios','actif',1],
    ['Ischios assis, une jambe pliée',2,'1 min / côté',60,5,"Une jambe tendue, plante de l'autre pied contre la cuisse. Dos relâché, attrape le pied de la jambe tendue.",'Ischio-jambiers, mollets','passif',1],
    ['Grenouille active',1,'1 min',60,0,"À quatre pattes, genoux très écartés, avant-bras au sol. Recule lentement les fesses puis reviens.",'Adducteurs, hanches','actif',0],
    ['Chat-vache',1,'1 min',60,0,"À quatre pattes, creuse le dos en levant la tête, puis arrondis-le en rentrant le menton. Suis ta respiration.",'Dos','actif',0],
    ['Rotations de hanche 90/90',2,'1 min / côté',60,5,"Assis, jambe avant et jambe arrière pliées à 90°. Bascule lentement les deux genoux d'un côté à l'autre, buste droit.",'Hanches','actif',1]]},
  M19:{mob:true,n:'Essentiels 21 min',sub:'Prévention · ~21 min · sans matériel',ex:[
    ['Étirement du tibia',2,'1 min / côté',60,5,"Debout, mains au mur. Pose le dessus d'un pied au sol derrière toi et plie légèrement le genou avant pour étirer le devant de la jambe.",'Tibia, cheville','passif',1],
    ['Pectoraux au mur',2,'1 min / côté',60,5,"Bras tendu à plat contre le mur, à hauteur d'épaule. Tourne doucement le corps du côté opposé.",'Pectoraux, bras','passif',1],
    ['Mollet au mur',2,'1 min / côté',60,5,"Mains au mur, jambe arrière tendue, talon au sol. Avance le bassin vers le mur.",'Mollets','passif',1],
    ['Quadriceps et flanc au mur',2,'1 min / côté',60,5,"Genou au sol contre le mur, main derrière la tête. Penche-toi doucement du côté opposé, abdos serrés.",'Quadriceps, obliques, dorsaux','actif',1],
    ['Mobilité des omoplates',1,'1 min',60,0,"À quatre pattes, bras tendus. Rapproche puis écarte les omoplates sans plier les coudes, lentement.",'Haut du dos','actif',0],
    ['Cobra actif',1,'1 min',60,0,"Ventre au sol, mains sous les épaules. Relève le buste en gardant les hanches au sol, puis redescends.",'Abdos, dos','actif',0],
    ['Prière bras croisés',2,'1 min / côté',60,5,"À genoux, fesses vers les talons. Passe un bras sous l'autre, tendu au sol, et laisse l'épaule descendre.",'Arrière de l\'épaule','passif',1],
    ['Fente du chevalier',2,'1 min / côté',60,5,"Grande fente, genou arrière au sol, buste droit. Rentre le nombril, serre les fessiers et descends le bassin.",'Psoas, avant de la cuisse','passif',1],
    ['Mollets en chien tête en bas',1,'1 min',60,0,"Chien tête en bas, bassin haut. Plie un genou puis l'autre en poussant le talon opposé vers le sol.",'Mollets, ischios','actif',0],
    ['Papillon',1,'1 min',60,0,"Assis, plantes des pieds l'une contre l'autre, dos droit. Laisse les genoux descendre.",'Adducteurs','passif',0],
    ['Écart assis',1,'2 min',120,0,"Assis, jambes écartées et tendues. Penche le buste vers l'avant, dos relâché.",'Adducteurs, ischios','passif',0],
    ['Ischios jambes tendues',1,'1 min',60,0,"Assis, jambes serrées et tendues, dos relâché. Attrape tes pieds et respire lentement.",'Ischio-jambiers, dos','passif',0],
    ['Respiration allongé',1,'1 min',60,0,"Sur le dos, genoux pliés. Inspire par le nez en gonflant le ventre, expire longuement.",'Relâchement','passif',0]]},
  /* v4.22 : routines des enregistrements GOWOD du 30/11/2026 (Recuperation course 3 / 8 / 12 min, Flows classiques),
     memes enchainements et durees, consignes reecrites */
  M20:{mob:true,n:"Récup express rouleau",sub:"Après une sortie · ~3 min · rouleau de massage",ex:[["Rouleau mollets", 2, "30 s / côté", 30, 5, "Assis, rouleau sous le mollet, l'autre jambe croisée dessus pour appuyer. Roule lentement de la cheville au genou.", "Mollets", "massage", 1], ["Rouleau quadriceps", 2, "30 s / côté", 30, 5, "À plat ventre sur les avant-bras, rouleau sous la cuisse. Roule lentement du genou à la hanche.", "Quadriceps", "massage", 1], ["Écart assis", 1, "30 s", 30, 0, "Assis, jambes écartées et tendues. Penche le buste vers l'avant, dos relâché.", "Adducteurs, ischios", "passif", 0]]},
  M21:{mob:true,n:"Récup rouleau",sub:"Après une sortie · ~8 min · rouleau de massage",ex:[["Rouleau fessiers", 2, "1 min / côté", 60, 5, "Assis sur le rouleau, cheville posée sur le genou opposé. Penche-toi du côté de la jambe croisée et roule doucement.", "Fessiers", "massage", 1], ["Rouleau tibias", 2, "1 min / côté", 60, 5, "À quatre pattes, rouleau sous l'avant du tibia. Roule lentement de la cheville au genou, appui modéré.", "Tibias", "massage", 1], ["Rouleau ischios", 2, "1 min / côté", 60, 5, "Assis, rouleau sous l'arrière de la cuisse, mains au sol. Roule du genou aux fesses, l'autre jambe pliée.", "Ischio-jambiers", "massage", 1], ["Ischios jambes tendues", 1, "1 min", 60, 0, "Assis, jambes serrées et tendues, dos relâché. Attrape tes pieds et respire lentement.", "Ischio-jambiers, dos", "passif", 0], ["Écart assis", 1, "1 min", 60, 0, "Assis, jambes écartées et tendues. Penche le buste vers l'avant, dos relâché.", "Adducteurs, ischios", "passif", 0]]},
  M22:{mob:true,n:"Récup sans matériel",sub:"Après une sortie · ~11 min · sans matériel",ex:[["Mollet au mur", 2, "1 min / côté", 60, 5, "Mains au mur, jambe arrière tendue, talon au sol. Avance le bassin vers le mur.", "Mollets", "passif", 1], ["Torsion allongée alternée", 1, "1 min", 60, 0, "Sur le dos, bras en croix, une jambe tendue. Ramène l'autre genou plié de l'autre côté, puis change, lentement.", "Fessiers, dos, pectoraux", "actif", 0], ["Ischios à genoux", 2, "1 min / côté", 60, 5, "Un genou au sol, jambe avant tendue, pointe du pied vers toi. Recule le bassin et penche le buste vers le pied, dos plat.", "Ischio-jambiers", "passif", 1], ["Ouverture de hanche en torsion", 2, "1 min / côté", 60, 5, "Fente basse, genou arrière au sol. Tourne le buste vers la jambe avant et attrape le pied arrière si possible.", "Avant de la cuisse, hanche", "passif", 1], ["Chat-vache", 1, "1 min", 60, 0, "À quatre pattes, creuse le dos en levant la tête, puis arrondis-le en rentrant le menton. Suis ta respiration.", "Dos", "actif", 0], ["Piriforme allongé", 2, "1 min / côté", 60, 5, "Sur le dos, cheville posée sur le genou opposé. Attrape la cuisse du dessous et ramène-la vers toi.", "Fessiers", "passif", 1], ["Prière sans les bras", 1, "1 min", 60, 0, "À genoux, fesses vers les talons, front au sol, bras le long du corps, paumes vers le haut. Relâche les épaules.", "Dos, épaules", "passif", 0]]},
  M23:{mob:true,n:"Bas du dos",sub:"Bien-être · ~8 min · rouleau de massage",ex:[["Fessier en « 4 » contre le mur", 2, "1 min / côté", 60, 5, "Allongé, pieds au mur, cheville posée sur le genou opposé. Rapproche-toi du mur pour accentuer.", "Fessiers, hanches", "passif", 1], ["Rouleau bas du dos", 2, "1 min / côté", 60, 5, "Rouleau sous les lombaires, pieds au sol. Roule lentement, appui modéré, en te penchant un peu d'un côté puis de l'autre.", "Lombaires", "massage", 1], ["Torsion assise", 2, "1 min / côté", 60, 5, "Assis, une jambe tendue, l'autre pied croisé par-dessus. Tourne le buste vers le genou plié, coude contre le genou.", "Fessiers, dos", "passif", 1], ["Chien tête en bas vers cobra", 1, "1 min", 60, 0, "Passe lentement du chien tête en bas au cobra (hanches basses, buste relevé), puis reviens.", "Arrière des jambes, épaules, abdos", "actif", 0], ["Ischios jambes tendues", 1, "1 min", 60, 0, "Assis, jambes serrées et tendues, dos relâché. Attrape tes pieds et respire lentement.", "Ischio-jambiers, dos", "passif", 0]]},
  M24:{mob:true,n:"Jambes et bas du dos",sub:"Bien-être · ~14 min · rouleau de massage",ex:[["Squat vers debout", 1, "1 min", 60, 0, "Debout, attrape tes orteils jambes pliées, descends en squat puis tends les jambes sans lâcher les pieds.", "Ischios, hanches", "actif", 0], ["Flexion avant debout", 1, "1 min", 60, 0, "Debout, pieds largeur de hanches, laisse le buste pendre vers le sol, genoux légèrement fléchis, nuque relâchée.", "Ischios, dos", "passif", 0], ["Charnière au mur", 1, "1 min", 60, 0, "Mains à plat contre le mur, bras tendus. Recule le bassin et descends le buste en gardant le dos plat.", "Épaules, dorsaux, ischios", "passif", 0], ["Rouleau mollets", 2, "1 min / côté", 60, 5, "Assis, rouleau sous le mollet, l'autre jambe croisée dessus pour appuyer. Roule lentement de la cheville au genou.", "Mollets", "massage", 1], ["Rouleau adducteurs", 2, "1 min / côté", 60, 5, "À plat ventre, une jambe pliée sur le côté, rouleau sous l'intérieur de la cuisse. Roule lentement.", "Adducteurs", "massage", 1], ["Ischios à genoux", 2, "1 min / côté", 60, 5, "Un genou au sol, jambe avant tendue, pointe du pied vers toi. Recule le bassin et penche le buste vers le pied, dos plat.", "Ischio-jambiers", "passif", 1], ["Scorpion sur le dos", 1, "1 min", 60, 0, "Sur le dos, bras en croix. Ramène un pied vers la main opposée en tournant le bassin, puis change de côté.", "Bas du dos, hanches", "actif", 0], ["Fente du chevalier", 2, "1 min / côté", 60, 5, "Grande fente, genou arrière au sol, buste droit. Rentre le nombril, serre les fessiers et descends le bassin.", "Psoas, avant de la cuisse", "passif", 1], ["Ouverture de hanche en torsion", 2, "1 min / côté", 60, 5, "Fente basse, genou arrière au sol. Tourne le buste vers la jambe avant et attrape le pied arrière si possible.", "Avant de la cuisse, hanche", "passif", 1]]},
  M25:{mob:true,n:"Bas du dos long",sub:"Bien-être · ~18 min · rouleau de massage",ex:[["Squat profond tenu", 1, "2 min", 120, 0, "Descends en squat profond, talons au sol, coudes à l'intérieur des genoux. Reste détendu et respire.", "Hanches, chevilles", "passif", 0], ["Chandelle au mur", 1, "2 min", 120, 0, "Allongé, fesses près du mur, jambes tendues contre le mur. Bras relâchés, respire lentement.", "Bas du dos, jambes", "passif", 0], ["Prière sur rouleau", 1, "1 min", 60, 0, "À genoux, fesses vers les talons, mains posées sur le rouleau devant toi. Pousse doucement le rouleau vers l'avant.", "Dorsaux, épaules", "passif", 0], ["Rouleau haut du dos", 1, "1 min", 60, 0, "Rouleau au milieu du dos, doigts croisés derrière la nuque. Laisse le dos s'étendre par-dessus le rouleau, puis reviens.", "Haut du dos", "massage", 0], ["Écart assis", 1, "2 min", 120, 0, "Assis, jambes écartées et tendues. Penche le buste vers l'avant, dos relâché.", "Adducteurs, ischios", "passif", 0], ["Piriforme allongé", 2, "1 min / côté", 60, 5, "Sur le dos, cheville posée sur le genou opposé. Attrape la cuisse du dessous et ramène-la vers toi.", "Fessiers", "passif", 1], ["Scorpion", 1, "1 min", 60, 0, "À plat ventre, bras en croix. Monte un pied vers la main opposée en tournant le bassin, puis change de côté.", "Bas du dos, avant des hanches", "actif", 0], ["Ischios assis, une jambe pliée", 2, "2 min / côté", 120, 5, "Une jambe tendue, plante de l'autre pied contre la cuisse. Dos relâché, attrape le pied de la jambe tendue.", "Ischio-jambiers, mollets", "passif", 1], ["Fente puis ischios", 2, "1 min / côté", 60, 5, "Alterne lentement : fente genou au sol, buste droit, puis recule le bassin en tendant la jambe avant.", "Psoas, ischios", "actif", 1], ["Grenouille active", 1, "1 min", 60, 0, "À quatre pattes, genoux très écartés, avant-bras au sol. Recule lentement les fesses puis reviens.", "Adducteurs, hanches", "actif", 0]]},
  M26:{mob:true,n:"Rotation",sub:"Haut du corps et hanches · ~7 min · sans matériel",ex:[["Livre à genoux", 2, "1 min / côté", 60, 5, "Un genou au sol, l'autre jambe en avant, mains jointes devant toi. Ouvre un bras vers l'arrière comme une page de livre, en suivant la main du regard.", "Haut du dos, thorax", "actif", 1], ["Rotations de hanche 90/90", 1, "1 min", 60, 0, "Assis, jambe avant et jambe arrière pliées à 90°. Bascule lentement les deux genoux d'un côté à l'autre, buste droit.", "Hanches", "actif", 0], ["Ouverture pectoraux au sol", 2, "1 min / côté", 60, 5, "À plat ventre, un bras tendu sur le côté. Roule doucement sur ce bras en ouvrant la poitrine.", "Pectoraux, bras", "passif", 1], ["Fil de l'aiguille", 1, "1 min", 60, 0, "À quatre pattes, passe un bras sous l'autre en tournant le haut du dos, puis ouvre-le vers le plafond. Alterne lentement.", "Haut du dos, épaules", "actif", 0], ["Grenouille en rotation", 1, "1 min", 60, 0, "À quatre pattes, genoux écartés. Recule les fesses puis tourne le buste en levant un bras, alterne les côtés.", "Adducteurs, haut du dos", "actif", 0]]},
  M27:{mob:true,n:"Voyage · A",sub:"Après un trajet · ~8 min · sans matériel",ex:[["Charnière au mur", 1, "1 min", 60, 0, "Mains à plat contre le mur, bras tendus. Recule le bassin et descends le buste en gardant le dos plat.", "Épaules, dorsaux, ischios", "passif", 0], ["Quadriceps au mur", 2, "1 min / côté", 60, 5, "Genou au sol contre le mur, pied le long du mur. Rapproche les fesses du talon, buste droit, abdos serrés.", "Quadriceps", "passif", 1], ["Fente bras levés", 2, "1 min / côté", 60, 5, "Fente avant, genou arrière au sol. Monte les bras au-dessus de la tête et penche-toi légèrement du côté opposé.", "Psoas, flancs", "actif", 1], ["Ischios jambes tendues", 1, "1 min", 60, 0, "Assis, jambes serrées et tendues, dos relâché. Attrape tes pieds et respire lentement.", "Ischio-jambiers, dos", "passif", 0], ["Écart assis actif", 1, "1 min", 60, 0, "Assis, jambes écartées. Penche-toi vers un pied puis vers l'autre en rythme lent, bras tendus.", "Adducteurs, flancs", "actif", 0], ["Rotations de hanche 90/90", 1, "1 min", 60, 0, "Assis, jambe avant et jambe arrière pliées à 90°. Bascule lentement les deux genoux d'un côté à l'autre, buste droit.", "Hanches", "actif", 0]]},
  M28:{mob:true,n:"Bureau rouleau",sub:"Après une journée assis · ~8 min · rouleau de massage",ex:[["V debout actif", 1, "1 min", 60, 0, "Pieds très écartés, jambes tendues. Descends les mains vers le sol au centre, puis vers un pied, puis l'autre.", "Adducteurs, ischios", "actif", 0], ["Prière sur rouleau", 1, "2 min", 120, 0, "À genoux, fesses vers les talons, mains posées sur le rouleau devant toi. Pousse doucement le rouleau vers l'avant.", "Dorsaux, épaules", "passif", 0], ["Rouleau bas du dos", 1, "1 min", 60, 0, "Rouleau sous les lombaires, pieds au sol. Roule lentement, appui modéré, en te penchant un peu d'un côté puis de l'autre.", "Lombaires", "massage", 0], ["Fente puis ischios", 2, "1 min / côté", 60, 5, "Alterne lentement : fente genou au sol, buste droit, puis recule le bassin en tendant la jambe avant.", "Psoas, ischios", "actif", 1], ["Torsion assise", 2, "1 min / côté", 60, 5, "Assis, une jambe tendue, l'autre pied croisé par-dessus. Tourne le buste vers le genou plié, coude contre le genou.", "Fessiers, dos", "passif", 1]]},
  M29:{mob:true,n:"Réveil",sub:"Le matin · ~8 min · sans matériel",ex:[["Ischios assis, une jambe pliée", 2, "1 min / côté", 60, 5, "Une jambe tendue, plante de l'autre pied contre la cuisse. Dos relâché, attrape le pied de la jambe tendue.", "Ischio-jambiers, mollets", "passif", 1], ["Fil de l'aiguille", 1, "1 min", 60, 0, "À quatre pattes, passe un bras sous l'autre en tournant le haut du dos, puis ouvre-le vers le plafond. Alterne lentement.", "Haut du dos, épaules", "actif", 0], ["Grenouille", 1, "1 min", 60, 0, "À quatre pattes, genoux très écartés, avant-bras au sol. Recule les fesses et tiens la position.", "Adducteurs, hanches", "passif", 0], ["Triceps derrière la tête", 2, "1 min / côté", 60, 5, "Main dans le dos, le plus bas possible. L'autre main tire doucement le coude vers l'arrière, abdos serrés.", "Triceps, épaules", "passif", 1], ["Torsion allongée alternée", 1, "1 min", 60, 0, "Sur le dos, bras en croix, une jambe tendue. Ramène l'autre genou plié de l'autre côté, puis change, lentement.", "Fessiers, dos, pectoraux", "actif", 0], ["Charnière au mur", 1, "1 min", 60, 0, "Mains à plat contre le mur, bras tendus. Recule le bassin et descends le buste en gardant le dos plat.", "Épaules, dorsaux, ischios", "actif", 0]]},
  M30:{mob:true,n:"Sommeil 8 min · A",sub:"Au lit · ~8 min · sans matériel",ex:[["Fente du chevalier", 2, "1 min / côté", 60, 5, "Grande fente, genou arrière au sol, buste droit. Rentre le nombril, serre les fessiers et descends le bassin.", "Psoas, avant de la cuisse", "passif", 1], ["Grenouille", 1, "1 min", 60, 0, "À quatre pattes, genoux très écartés, avant-bras au sol. Recule les fesses et tiens la position.", "Adducteurs, hanches", "passif", 0], ["Prière (dorsaux)", 1, "1 min", 60, 0, "À genoux, bras tendus devant, paumes au sol. Pousse les mains vers l'avant et les fesses vers les talons.", "Dorsaux, épaules", "actif", 0], ["La tortue", 1, "1 min", 60, 0, "Assis, plantes des pieds l'une contre l'autre loin devant toi. Passe les mains sous les jambes et enroule le dos.", "Dos, nuque", "passif", 0], ["Écart assis", 1, "1 min", 60, 0, "Assis, jambes écartées et tendues. Penche le buste vers l'avant, dos relâché.", "Adducteurs, ischios", "passif", 0], ["Ischios jambes tendues", 1, "2 min", 120, 0, "Assis, jambes serrées et tendues, dos relâché. Attrape tes pieds et respire lentement.", "Ischio-jambiers, dos", "passif", 0]]},
  /* v4.23 : Flow personnalise chaine post 8/15/22 min (30/11/2026) et variantes Reveil, Bureau, Sommeil, Voyage, Essentiels 15 min rouleau (26/11/2026) */
  M31:{mob:true,n:"Flow chaîne post 8 min",sub:"Jour de repos · ~8 min · sans matériel",ex:[["V debout actif", 1, "1 min", 60, 0, "Pieds très écartés, jambes tendues. Descends les mains vers le sol au centre, puis vers un pied, puis l'autre.", "Adducteurs, ischios", "actif", 0], ["Flanc assis jambes écartées", 2, "1 min / côté", 60, 5, "Assis, jambes écartées. Passe un bras au-dessus de la tête et penche-toi vers la jambe opposée. Tiens et respire.", "Flancs, dorsaux", "passif", 1], ["Adducteurs fil de l'aiguille", 2, "1 min / côté", 60, 5, "À genoux, une jambe tendue sur le côté. Passe un bras sous l'autre en tournant le haut du dos, puis ouvre-le vers le plafond.", "Adducteurs, haut du dos", "actif", 1], ["Ballerine", 2, "1 min / côté", 60, 5, "Fente basse, genou arrière au sol, pied avant tourné vers l'extérieur. Pousse doucement le genou avant vers l'extérieur et reviens.", "Adducteurs, hanches", "actif", 1], ["Chien tête en bas, jambe levée", 1, "1 min", 60, 0, "Chien tête en bas, lève une jambe tendue derrière toi puis repose-la, en alternant. Bassin stable.", "Ischios, mollets, épaules", "actif", 0]]},
  M32:{mob:true,n:"Flow chaîne post 16 min",sub:"Jour de repos · ~16 min · rouleau de massage",ex:[["Pectoraux au mur", 2, "1 min / côté", 60, 5, "Bras tendu à plat contre le mur, un peu au-dessus de l'épaule. Tourne doucement le corps du côté opposé.", "Pectoraux, bras", "passif", 1], ["Rouleau bas du dos", 2, "1 min / côté", 60, 5, "Rouleau sous les lombaires, pieds au sol. Roule lentement en te penchant un peu d'un côté puis de l'autre.", "Lombaires", "massage", 1], ["Chat-vache", 1, "1 min", 60, 0, "À quatre pattes, creuse le dos en levant la tête, puis arrondis-le en rentrant le menton. Suis ta respiration.", "Dos", "actif", 0], ["Ischios jambes tendues", 1, "2 min", 120, 0, "Assis, jambes serrées et tendues, dos relâché. Attrape tes pieds et respire lentement.", "Ischio-jambiers, dos", "passif", 0], ["Ouverture pectoraux au sol", 2, "1 min / côté", 60, 5, "À plat ventre, un bras tendu sur le côté. Roule doucement sur ce bras en ouvrant la poitrine.", "Pectoraux, bras", "passif", 1], ["Pigeon", 2, "1 min / côté", 60, 5, "Jambe avant pliée devant toi, jambe arrière tendue. Penche le buste vers l'avant et respire.", "Fessiers", "passif", 1], ["Haut du dos bras croisés", 2, "1 min / côté", 60, 5, "À genoux, croise les bras devant toi, coudes l'un sur l'autre. Monte les coudes et arrondis le haut du dos.", "Haut du dos, arrière des épaules", "passif", 1], ["Fente bras levés", 2, "1 min / côté", 60, 5, "Fente avant, genou arrière au sol. Monte les bras au-dessus de la tête et penche-toi légèrement du côté opposé.", "Psoas, flancs", "passif", 1]]},
  M33:{mob:true,n:"Flow chaîne post 23 min",sub:"Jour de repos · ~23 min · rouleau de massage",ex:[["Bras tendu au mur", 2, "1 min / côté", 60, 5, "Bras tendu en arrière, main à plat au mur. Avance et tourne lentement le buste, puis reviens.", "Bras, coude, pectoraux", "actif", 1], ["Cercles de bras au mur", 2, "1 min / côté", 60, 5, "Un genou au sol, épaule près du mur, main au mur. Fais glisser la main en grands cercles lents.", "Épaules, pectoraux", "actif", 1], ["Rouleau fessiers", 2, "1 min / côté", 60, 5, "Assis sur le rouleau, cheville posée sur le genou opposé. Penche-toi du côté de la jambe croisée et roule doucement.", "Fessiers", "massage", 1], ["Cobra actif", 1, "1 min", 60, 0, "Ventre au sol, mains sous les épaules. Relève le buste en gardant les hanches au sol, puis redescends.", "Abdos, dos", "actif", 0], ["Torsion assise", 2, "1 min / côté", 60, 5, "Assis, une jambe tendue, l'autre pied croisé par-dessus. Tourne le buste vers le genou plié, coude contre le genou.", "Fessiers, dos", "passif", 1], ["Ischios à genoux", 2, "1 min / côté", 60, 5, "Un genou au sol, jambe avant tendue, pointe du pied vers toi. Recule le bassin et penche le buste vers le pied, dos plat.", "Ischio-jambiers", "passif", 1], ["Rotation interne d'épaule", 2, "1 min / côté", 60, 5, "Allongé sur le côté, bras du dessous plié à 90° devant toi. Avec l'autre main, pousse doucement l'avant-bras vers le sol, résiste 5 s, relâche.", "Épaule", "actif", 1], ["Table inversée", 1, "1 min", 60, 0, "Assis, mains derrière toi, pieds au sol. Monte le bassin pour aligner épaules, hanches et genoux, puis redescends.", "Épaules, avant du corps", "actif", 0], ["Ischios assis, une jambe pliée", 2, "1 min / côté", 60, 5, "Une jambe tendue, plante de l'autre pied contre la cuisse. Dos relâché, attrape le pied de la jambe tendue.", "Ischio-jambiers, mollets", "passif", 1], ["Grenouille", 1, "1 min", 60, 0, "À quatre pattes, genoux très écartés, avant-bras au sol. Recule les fesses et tiens la position.", "Adducteurs, hanches", "passif", 0], ["Fente du chevalier", 2, "1 min / côté", 60, 5, "Grande fente, genou arrière au sol, buste droit. Rentre le nombril, serre les fessiers et descends le bassin.", "Psoas, avant de la cuisse", "passif", 1], ["Ouverture de hanche en torsion", 2, "1 min / côté", 60, 5, "Fente basse, genou arrière au sol. Tourne le buste vers la jambe avant et attrape le pied arrière si possible.", "Avant de la cuisse, hanche", "passif", 1], ["Écart assis actif", 1, "1 min", 60, 0, "Assis, jambes écartées. Penche-toi vers un pied puis vers l'autre en rythme lent, bras tendus.", "Adducteurs, flancs", "actif", 0]]},
  M34:{mob:true,n:"Réveil rouleau",sub:"Le matin · ~8 min · rouleau de massage",ex:[["Rouleau haut du dos", 1, "1 min", 60, 0, "Rouleau au milieu du dos, doigts croisés derrière la nuque. Laisse le dos s'étendre par-dessus le rouleau, puis reviens.", "Haut du dos", "massage", 0], ["Axe de hanche", 2, "1 min / côté", 60, 5, "À genoux, une jambe tendue sur le côté. Recule le bassin vers le talon puis reviens, dos plat.", "Hanches, adducteurs", "actif", 1], ["Livre allongé", 2, "1 min / côté", 60, 5, "Allongé sur le côté, genoux pliés, bras tendus devant. Ouvre le bras du dessus vers l'arrière comme une page, en suivant la main du regard.", "Haut du dos, pectoraux", "actif", 1], ["Ouverture de hanche en fente", 2, "1 min / côté", 60, 5, "Fente basse, mains au sol à l'intérieur du pied avant. Laisse le genou avant s'ouvrir vers l'extérieur, puis reviens.", "Hanches, adducteurs", "actif", 1], ["Charnière au mur", 1, "1 min", 60, 0, "Mains à plat contre le mur, bras tendus. Recule le bassin et descends le buste en gardant le dos plat.", "Épaules, dorsaux, ischios", "actif", 0]]},
  M35:{mob:true,n:"Bureau 8 min",sub:"Après une journée assis · ~8 min · sans matériel",ex:[["L'oiseau", 1, "1 min", 60, 0, "À genoux, mains jointes dans le dos. Rapproche les omoplates et monte doucement les bras derrière toi, puis relâche.", "Épaules, haut du dos", "actif", 0], ["Flexion avant debout", 1, "1 min", 60, 0, "Debout, pieds largeur de hanches, laisse le buste pendre vers le sol, genoux légèrement fléchis, nuque relâchée.", "Ischios, dos", "passif", 0], ["Charnière au mur", 1, "1 min", 60, 0, "Mains à plat contre le mur, bras tendus. Recule le bassin et descends le buste en gardant le dos plat.", "Épaules, dorsaux, ischios", "passif", 0], ["Trapèzes", 2, "1 min / côté", 60, 5, "Assis ou à genoux, une main tire l'autre poignet dans le dos. Penche la tête du côté opposé, regard vers le bas.", "Cou, trapèzes", "passif", 1], ["Triceps derrière la tête", 2, "1 min / côté", 60, 5, "Main dans le dos, le plus bas possible. L'autre main tire doucement le coude vers l'arrière, abdos serrés.", "Triceps, épaules", "passif", 1], ["Cobra puis posture de l'enfant", 1, "1 min", 60, 0, "Ventre au sol, relève le buste sur les mains, hanches au sol, puis recule les fesses vers les talons, bras tendus.", "Abdos, dos, dorsaux", "actif", 0]]},
  M36:{mob:true,n:"Sommeil 8 min · B",sub:"Au lit · ~8 min · sans matériel",ex:[["Flexion avant debout", 1, "1 min", 60, 0, "Debout, pieds largeur de hanches, laisse le buste pendre vers le sol, genoux légèrement fléchis, nuque relâchée.", "Ischios, dos", "passif", 0], ["Écart debout", 1, "1 min", 60, 0, "Pieds très écartés, jambes tendues. Penche le buste vers l'avant et laisse les mains descendre vers le sol.", "Adducteurs, ischios", "passif", 0], ["Fente puis ischios", 2, "1 min / côté", 60, 5, "Alterne lentement : fente genou au sol, buste droit, puis recule le bassin en tendant la jambe avant.", "Psoas, ischios", "actif", 1], ["Pigeon", 2, "1 min / côté", 60, 5, "Jambe avant pliée devant toi, jambe arrière tendue. Penche le buste vers l'avant et respire.", "Fessiers", "passif", 1], ["Prière sans les bras", 1, "2 min", 120, 0, "À genoux, fesses vers les talons, front au sol, bras le long du corps, paumes vers le haut. Relâche les épaules.", "Dos, épaules", "passif", 0]]},
  M37:{mob:true,n:"Voyage · B",sub:"Après un trajet · ~8 min · sans matériel",ex:[["Trapèzes", 2, "1 min / côté", 60, 5, "Assis ou à genoux, une main tire l'autre poignet dans le dos. Penche la tête du côté opposé, regard vers le bas.", "Cou, trapèzes", "passif", 1], ["Ischios à genoux", 2, "1 min / côté", 60, 5, "Un genou au sol, jambe avant tendue, pointe du pied vers toi. Recule le bassin et penche le buste vers le pied, dos plat.", "Ischio-jambiers", "passif", 1], ["Fente du chevalier", 2, "1 min / côté", 60, 5, "Grande fente, genou arrière au sol, buste droit. Rentre le nombril, serre les fessiers et descends le bassin.", "Psoas, avant de la cuisse", "passif", 1], ["Torsion assise", 2, "1 min / côté", 60, 5, "Assis, une jambe tendue, l'autre pied croisé par-dessus. Tourne le buste vers le genou plié, coude contre le genou.", "Fessiers, dos", "passif", 1]]},
  M38:{mob:true,n:"Essentiels rouleau 14 min",sub:"Prévention · ~14 min · rouleau de massage",ex:[["Relevés de pointes au mur", 1, "1 min", 60, 0, "Dos et fesses contre le mur, talons à 30 cm du mur. Relève les pointes de pied le plus haut possible, puis repose.", "Tibias, chevilles", "actif", 0], ["Quadriceps au mur", 2, "1 min / côté", 60, 5, "Genou au sol contre le mur, pied le long du mur. Rapproche les fesses du talon, buste droit, abdos serrés.", "Quadriceps", "passif", 1], ["Rouleau ischios", 2, "1 min / côté", 60, 5, "Assis, rouleau sous l'arrière de la cuisse, mains au sol. Roule du genou aux fesses.", "Ischio-jambiers", "massage", 1], ["Fente puis ischios", 2, "1 min / côté", 60, 5, "Alterne lentement : fente genou au sol, buste droit, puis recule le bassin en tendant la jambe avant.", "Psoas, ischios", "actif", 1], ["Avant-bras au sol", 1, "1 min", 60, 0, "À genoux, paumes à plat au sol, doigts tournés vers toi, bras tendus. Recule doucement les épaules.", "Avant-bras", "passif", 0], ["Torsion allongée alternée", 1, "1 min", 60, 0, "Sur le dos, bras en croix, une jambe tendue. Ramène l'autre genou plié de l'autre côté, puis change, lentement.", "Fessiers, dos, pectoraux", "actif", 0], ["Ischios assis, une jambe pliée", 2, "1 min / côté", 60, 5, "Une jambe tendue, plante de l'autre pied contre la cuisse. Dos relâché, attrape le pied de la jambe tendue.", "Ischio-jambiers, mollets", "passif", 1], ["Écart assis actif", 1, "1 min", 60, 0, "Assis, jambes écartées. Penche-toi vers un pied puis vers l'autre en rythme lent, bras tendus.", "Adducteurs, flancs", "actif", 0], ["Mollets en chien tête en bas", 1, "1 min", 60, 0, "Chien tête en bas, bassin haut. Plie un genou puis l'autre en poussant le talon opposé vers le sol.", "Mollets, ischios", "actif", 0], ["Rotations internes 90/90", 1, "1 min", 60, 0, "Assis, jambes pliées à 90°. Bascule un genou vers l'intérieur jusqu'au sol, puis reviens, en alternant.", "Hanches", "actif", 0]]},
  M8:{mob:true,n:'Flow hanches',sub:'Jour de repos · ~8 min · sans matériel',ex:[
    ['Rotation de hanche à genoux',2,'1 min / côté',60,5,"À quatre pattes, une jambe tendue sur le côté, talon au sol. Fais tourner lentement la jambe tendue dans l'axe de la hanche.",'Hanches, adducteurs','actif',1],
    ['Fente puis ischios',2,'1 min / côté',60,5,"Alterne lentement : fente, buste droit, puis recule le bassin en tendant la jambe avant, buste penché vers le pied.",'Psoas, ischios','actif',1],
    ['Chien tête en bas, jambe levée',1,'1 min',60,0,"Mains et pieds au sol, bassin haut, talons vers le sol. Lève une jambe dans le prolongement du buste, puis l'autre.",'Ischios, mollets, épaules','actif',0],
    ['Cobra actif',1,'1 min',60,0,"Allongé sur le ventre, mains sous les épaules. Redresse le buste en poussant sur les mains, puis redescends, en douceur.",'Abdos, bas du dos','actif',0],
    ['Torsion allongée alternée',1,'1 min',60,0,"Sur le dos, ramène un genou plié de l'autre côté jusqu'au sol, bras opposé étendu. Change de côté lentement.",'Fessiers, dos, pectoraux','actif',0],
    ['Papillon',1,'1 min',60,0,"Assis, plantes des pieds l'une contre l'autre, dos droit. Laisse les genoux descendre.",'Adducteurs','passif',0]]},
  M9:{mob:true,n:'Flow dos',sub:'Le soir · ~9 min · sans matériel',ex:[
    ['Écart assis',1,'2 min',120,0,"Jambes écartées sans douleur, dos arrondi. Avance les mains au sol le plus loin possible, en respirant.",'Adducteurs, ischios','passif',0],
    ['Chien tête en bas vers cobra',1,'1 min',60,0,"Passe lentement du chien tête en bas (bassin haut, jambes tendues) au cobra (bassin au sol, buste relevé), puis reviens.",'Ischios, épaules, abdos','actif',0],
    ['Torsion assise',2,'1 min / côté',60,5,"Assis, un pied posé à l'extérieur de la cuisse opposée. Le bras opposé passe devant le genou et aide la torsion, dos long.",'Fessiers, dos','passif',1],
    ['Mobilité des omoplates',1,'1 min',60,0,"À quatre pattes, bras tendus. Laisse le thorax descendre entre les épaules, puis repousse le sol pour remonter.",'Haut du dos, épaules','actif',0],
    ['Chat-vache',1,'1 min',60,0,"À quatre pattes, enroule le dos en expirant, creuse-le en inspirant. Lentement.",'Dos','actif',0],
    ['De 0 à 90',2,'1 min / côté',60,5,"Assis, une jambe tendue devant. Soulève-la et ramène la cuisse à 90° en pliant le genou, pose le pied, puis redresse le buste.",'Hanches','actif',1]]},
  M10:{mob:true,n:'Bureau',sub:'Après une journée assis · ~7 min · sans matériel',ex:[
    ['Torsion allongée alternée',1,'1 min',60,0,"Sur le dos, ramène un genou plié de l'autre côté jusqu'au sol, bras opposé étendu. Change de côté lentement.",'Fessiers, dos, pectoraux','actif',0],
    ['Écart assis',1,'1 min',60,0,"Jambes écartées sans douleur, dos arrondi, mains vers l'avant.",'Adducteurs, ischios','passif',0],
    ['Ouverture en T',2,'1 min / côté',60,5,"Fente avant, genou vers l'extérieur. Pose le coude au sol à l'intérieur du pied, puis ouvre le bras vers le plafond en suivant du regard.",'Hanches, haut du dos','actif',1],
    ['Prière (dorsaux)',1,'1 min',60,0,"À genoux, fesses sur les talons, bras tendus, paumes au sol, tête dans l'axe.",'Dos, bras','passif',0],
    ['Ischios jambes tendues',1,'2 min',120,0,"Assis, jambes serrées et tendues, dos relâché. Attrape tes pieds et respire lentement.",'Ischio-jambiers, dos','passif',0]]},
  M11:{mob:true,n:'Activation course',sub:'Avant une séance · ~6 min · dynamique',ex:[
    ['Squat profond actif',1,'1 min',60,0,"Squat bas, buste droit, abdos serrés. Bascule un genou vers le sol en pivotant sur le pied, puis l'autre.",'Hanches, cuisses','actif',0],
    ['V debout actif',1,'1 min',60,0,"Debout, jambes tendues et écartées : touche une pointe de pied avec les deux mains, puis l'autre, en rythme.",'Ischios, adducteurs','actif',0],
    ['Squat cosaque',1,'1 min',60,0,"Jambes très écartées : descends sur une jambe, talon au sol, l'autre jambe tendue. Passe lentement d'un côté à l'autre.",'Intérieur des cuisses','actif',0],
    ['Ouverture de hanche debout',1,'1 min',60,0,"Debout, abdos serrés : monte le genou à 90°, ouvre-le vers l'extérieur, repose le pied. Alterne les côtés.",'Hanches','actif',0],
    ['Ischios dynamiques',1,'1 min',60,0,"Debout, monte le genou à 90° puis tends la jambe au maximum, contrôlé. Change de jambe à chaque répétition.",'Ischio-jambiers','actif',0],
    ['Mollets sur une jambe',1,'1 min',60,0,"Mains contre un mur : monte sur la pointe des pieds, lève un pied, puis redescends lentement le talon de la jambe d'appui. Alterne.",'Mollets','actif',0]]},
  /* v4.12 : routines inspirees du 2e enregistrement GOWOD (04/11/2026, protocoles Sommeil et Flow personnalise) :
     memes enchainements, durees reelles, consignes reecrites. */
  M12:{mob:true,n:'Sommeil express',sub:'Au lit · ~7 min · sans matériel',ex:[
    ['Trapèzes',2,'1 min / côté',60,5,"Assis, un bras tiré vers le sol. Penche la tête du côté opposé et tourne légèrement le regard vers le bas.",'Cou, trapèzes','passif',1],
    ['Torsion allongée jambe tendue',2,'1 min / côté',60,5,"Sur le dos, une jambe tendue. Ramène l'autre genou plié à 90° de l'autre côté et tiens-le au sol avec la main. Bras opposé posé au sol, relâché.",'Fessiers, dos, pectoraux','passif',1],
    ['Ischios assis, une jambe pliée',2,'1 min / côté',60,5,"Une jambe tendue, plante de l'autre pied contre l'intérieur de la cuisse. Laisse le dos s'enrouler et attrape le pied de la jambe tendue.",'Ischio-jambiers, mollets, lombaires','passif',1],
    ['Prière (dorsaux)',1,'1 min',60,0,"À genoux, fesses vers les talons, bras tendus devant, front posé. Expire longuement.",'Dorsaux, épaules','passif',0]]},
  M13:{mob:true,n:'Sommeil rouleau',sub:'Le soir · ~14 min · rouleau de massage',ex:[
    ['Rouleau bas du dos',1,'1 min',60,0,"Rouleau sous les lombaires, pieds au sol. Roule lentement, appui modéré : tu dois rester détendu.",'Lombaires','massage',0],
    ['Fente du chevalier',2,'1 min / côté',60,5,"Grande fente, genou arrière au sol, buste droit. Rentre le nombril, serre les fessiers et descends le bassin.",'Psoas, quadriceps','passif',1],
    ['Avant-bras au sol',1,'1 min',60,0,"À genoux, paumes à plat au sol, doigts tournés vers toi, bras tendus. Recule doucement les épaules derrière les poignets.",'Avant-bras','passif',0],
    ['Triceps derrière la tête',2,'1 min / côté',60,5,"Main dans le dos, le plus bas possible. L'autre main tire doucement le coude vers l'arrière, abdos serrés.",'Triceps, épaules','passif',1],
    ['Mains accrochées dans le dos',2,'1 min / côté',60,5,"Buste droit, une main passe par-dessus l'épaule, l'autre par le bas du dos. Accroche les doigts (ou une serviette) et respire lentement.",'Épaules, triceps','passif',1],
    ['Ischios assis, une jambe pliée',2,'1 min / côté',60,5,"Une jambe tendue, plante de l'autre pied contre la cuisse. Dos relâché, attrape le pied de la jambe tendue.",'Ischio-jambiers, mollets','passif',1],
    ['Pigeon',2,'1 min / côté',60,5,"Jambe avant pliée devant toi, jambe arrière tendue. Penche le buste vers l'avant et respire.",'Fessiers','passif',1],
    ['Torsion allongée jambe tendue',2,'1 min / côté',60,5,"Sur le dos, une jambe tendue, l'autre genou plié ramené de l'autre côté et tenu au sol. Bras opposé relâché.",'Fessiers, dos, pectoraux','passif',1]]},
  M14:{mob:true,n:'Chaîne postérieure',sub:'Jour de repos · ~6 min · élastique',ex:[
    ['Écart debout',1,'1 min',60,0,"Pieds très écartés, jambes tendues. Penche le buste vers l'avant et descends les coudes vers le sol si tu peux.",'Adducteurs, ischios','passif',0],
    ['Charnière au mur',1,'1 min',60,0,"Mains à plat contre le mur, genoux légèrement fléchis. Recule le bassin et laisse le thorax descendre vers le sol, dos naturel.",'Épaules, dorsaux, ischios','passif',0],
    ['Squat au mur avec élastique',1,'1 min',60,0,"Allongé, pieds à plat contre le mur, fesses près du mur, élastique autour des genoux. Pousse les genoux vers l'extérieur et relâche, bras le long du corps.",'Hanches, adducteurs','actif',0],
    ['Fente du chevalier',2,'1 min / côté',60,5,"Grande fente, genou arrière au sol, buste droit. Rentre le nombril, serre les fessiers et descends le bassin.",'Psoas, quadriceps','passif',1],
    ['Prière (dorsaux)',1,'1 min',60,0,"À genoux, bras tendus devant, paumes au sol, fesses vers les talons.",'Dorsaux, épaules','passif',0]]},
  M15:{mob:true,n:'Flow complet rouleau',sub:'Jour de repos · ~14 min · rouleau de massage',ex:[
    ['Squat cosaque tenu',2,'1 min / côté',60,5,"Jambes très écartées, descends sur une jambe, talon au sol. L'autre jambe reste tendue, pointe du pied vers le haut. Tiens la position.",'Adducteurs, chevilles','passif',1],
    ['Rouleau haut du dos',1,'1 min',60,0,"Rouleau au milieu du dos, doigts croisés derrière la nuque, coudes vers l'avant. Laisse le dos s'étendre lentement par-dessus le rouleau, puis reviens.",'Haut du dos','massage',0],
    ['Ouverture en T',2,'1 min / côté',60,5,"Fente avant, genou vers l'extérieur. Main au sol à l'intérieur du pied, puis ouvre l'autre bras vers le plafond en suivant du regard.",'Hanches, haut du dos','actif',1],
    ['Fente puis ischios',2,'1 min / côté',60,5,"Alterne lentement : fente buste droit, puis recule le bassin en tendant la jambe avant, buste penché vers le pied.",'Psoas, ischios','actif',1],
    ['Mollets en chien tête en bas',1,'1 min',60,0,"Chien tête en bas, bras tendus, bassin haut. Plie un genou puis l'autre en poussant le talon opposé vers le sol.",'Mollets, ischios','actif',0],
    ['La tortue',1,'1 min',60,0,"Assis, plantes des pieds l'une contre l'autre, assez loin devant toi. Passe les mains sous les jambes et enroule tout le dos et la tête.",'Dos, nuque','passif',0],
    ['Grenouille active',1,'1 min',60,0,"À quatre pattes, genoux très écartés, avant-bras au sol. Recule lentement les fesses vers l'arrière puis reviens.",'Adducteurs, hanches','actif',0],
    ["Cobra puis posture de l'enfant",1,'1 min',60,0,"Ventre au sol, relève le buste sur les mains en gardant les hanches au sol, puis recule les fesses vers les talons, bras tendus devant. Lentement.",'Abdos, dos, dorsaux','actif',0],
    ["Arrière de l'épaule",2,'1 min / côté',60,5,"Bras tendu devant toi, ramène-le contre la poitrine avec l'autre main, épaule basse, abdos serrés.",'Épaules','passif',1],
    ['Prière (dorsaux)',1,'1 min',60,0,"À genoux, bras tendus devant, paumes au sol. Pousse activement les mains vers l'avant et les fesses vers les talons.",'Dorsaux, épaules','actif',0]]},
};
/* v4.12 : groupes de routines (une routine peut etre dans plusieurs groupes). */
const MOB_GROUPS = [
  {k:'run',n:'Course à pied',sub:'Avant, après, prévention',col:'orange',sec:[['Avant une séance',['M11','M4']],['Après une sortie',['M6','M1','M22','M20','M21']],['Essentiels sans matériel',['M16','M17','M18','M19']],['Prévention avec matériel',['M7','M38','M14']]]},
  {k:'sleep',n:'Sommeil & soir',sub:'Lent, au sol, pour bien dormir',col:'teal',sec:[['',['M5','M12','M30','M36','M13','M9']]]},
  {k:'daily',n:'Flows du quotidien',sub:'Réveil, voyage, rotation, bas du dos',col:'teal',sec:[['Journée',['M29','M34','M26','M27','M37']],['Bas du dos',['M23','M24','M25']]]},
  {k:'flow',n:'Hanches & dos',sub:'Jour de repos',col:'teal',sec:[['Chaîne postérieure',['M31','M14','M32','M33','M15']],['Hanches',['M2','M8']]]},
  {k:'desk',n:'Bureau & haut du corps',sub:'Après une journée assis',col:'teal',sec:[['',['M10','M35','M28','M3']]]},
  {k:'gear',n:'Avec matériel',sub:'Rouleau de massage ou élastique',col:'teal',sec:[['Rouleau',['M7','M38','M20','M21','M23','M24','M25','M28','M34','M32','M33','M13','M15']],['Élastique',['M14']]]},
];
const mobGroup = k => MOB_GROUPS.find(g=>g.k===k);
const groupKeys = g => g.sec.flatMap(s=>s[1]);
const routMin = r => Math.round(ROUT[r].ex.reduce((a,e)=>a+e[1]*e[3]+(e[1]-1)*e[4],0)/60);
/* Bibliotheque : tous les mouvements des routines MeRun, sans doublon (consigne de la 1re routine qui l'utilise). */
function mobLib(){ const m=new Map();
  Object.entries(ROUT).forEach(([r,R])=>{ if(!R.mob) return; R.ex.forEach((e,i)=>{ const x=m.get(e[0]); if(x){ if(!x.used.includes(r)) x.used.push(r); } else m.set(e[0],{n:e[0],r,i,e,used:[r]}); }); });
  return [...m.values()].sort((a,b)=>a.n.localeCompare(b.n,'fr')); }
const LIB_ZONES = ['Mollets','Ischios','Quadriceps','Hanches','Fessiers','Adducteurs','Psoas','Dos','Lombaires','Épaules','Cou'];
const zoneHit = (z,txt) => { const t=txt.toLowerCase(); return z==='Ischios' ? /ischio/.test(t) : z==='Dos' ? /dos|dorsaux/.test(t) : z==='Cou' ? /cou|trapèze|nuque/.test(t) : t.includes(z.toLowerCase()); };
/* v4.5 : demo de chaque mouvement (pages video de kines : Physitrack, The Prehab Guys, Rehab Hero ;
   recherche YouTube quand aucune page n'a ete trouvee) + videos perso stockees en local (IndexedDB, jamais envoyees). */
const PT='https://us.physitrack.com/home-exercise-video/', YT='https://www.youtube.com/results?search_query=';
const MOB_LINK = {
  'Mollet au mur':[PT+'calf-stretch-%2528gastrocnemius%2529','Physitrack'],
  'Fessier en « 4 » contre le mur':[PT+'piriformis-stretch-against-wall','Physitrack'],
  'Fente genou au sol':['https://au.physitrack.com/home-exercise-video/hip-flexor-stretch','Physitrack'],
  'Ischios assis, une jambe pliée':[PT+'seated-hurdler-stretch','Physitrack'],
  'Écart assis':['https://ca.physitrack.com/home-exercise-video/pancake-splits','Physitrack'],
  'Squat profond actif':[PT+'squat---deep-squat-with-bodyweight','Physitrack'],
  'Papillon':['https://www.rehabhero.ca/exercise/butterfly-stretch','Rehab Hero'],
  'Fessier assis jambe croisée':['https://library.theprehabguys.com/vimeo-video/seated-piriformis-stretch/','Prehab Guys'],
  'Pigeon':[PT+'sleeping-pigeon-pose','Physitrack'],
  'Chat-vache':['https://ca.physitrack.com/home-exercise-video/cat-camel-pose','Physitrack'],
  "Cobra puis posture de l'enfant":['https://nz.physitrack.com/home-exercise-video/cobra-stretch','Physitrack'],
  'Torsion allongée':[PT+'thoracic-rotation-in-side-lying','Physitrack'],
  'Triceps derrière la tête':['https://library.theprehabguys.com/vimeo-video/triceps-stretch-overhead/','Prehab Guys'],
  'Pectoraux au mur':[PT+'pectoralis-stretching','Physitrack'],
  "Arrière de l'épaule":[PT+'posterior-deltoid-stretch','Physitrack'],
  'Trapèzes':[PT+'upper-trapezius-stretch-in-sitting','Physitrack'],
  'Prière (dorsaux)':[PT+'prayer-stretch','Physitrack'],
  'Auto-enlacement':[YT+'self+hug+upper+back+stretch','YouTube (recherche)'],
  'Cheville en fente':['https://ca.physitrack.com/home-exercise-video/ankle-dorsiflexion-rom-in-half-kneeling','Physitrack'],
  'V debout actif':[YT+'standing+wide+leg+straddle+stretch','YouTube (recherche)'],
  'Squat vers debout':[PT+'squat-to-hamstring-stretch','Physitrack'],
  'Fente bras levés':[PT+'psoas-stretch','Physitrack'],
  'Table inversée':[PT+'reverse-plank-bridge','Physitrack'],
  'Ouverture thoracique':[PT+'thoracic-rotation---kneeling','Physitrack'],
  'Quadriceps au mur':[YT+'couch+stretch+quadriceps+wall','YouTube (recherche)'],
  'Ischios jambes tendues':[PT+'seated-hurdler-stretch','Physitrack'],
  'Ouverture de hanche en fente':[YT+'lunge+hip+opener+knee+out+stretch','YouTube (recherche)'],
  'Quadriceps et flanc au mur':[YT+'kneeling+quad+stretch+side+bend+wall','YouTube (recherche)'],
  'Arc-en-ciel assis au mur':[YT+'seated+side+bend+stretch+wall+straddle','YouTube (recherche)'],
  'Rouleau bas du dos':[YT+'foam+roller+lower+back','YouTube (recherche)'],
  'Fente du chevalier':['https://au.physitrack.com/home-exercise-video/half-kneeling-hip-flexor-stretch','Physitrack'],
  'Rotation de hanche à genoux':[YT+'kneeling+adductor+rock+leg+rotation+mobility','YouTube (recherche)'],
  'Fente puis ischios':[YT+'lunge+to+hamstring+stretch+dynamic','YouTube (recherche)'],
  'Chien tête en bas, jambe levée':[YT+'three+legged+downward+dog','YouTube (recherche)'],
  'Cobra actif':['https://nz.physitrack.com/home-exercise-video/cobra-stretch','Physitrack'],
  'Torsion allongée alternée':[YT+'supine+spinal+twist+alternating+windshield+wiper','YouTube (recherche)'],
  'Chien tête en bas vers cobra':[YT+'downward+dog+to+cobra','YouTube (recherche)'],
  'Torsion assise':[YT+'seated+spinal+twist+stretch','YouTube (recherche)'],
  'Mobilité des omoplates':[YT+'quadruped+scapular+push+up','YouTube (recherche)'],
  'De 0 à 90':[YT+'90+90+hip+mobility+leg+lift','YouTube (recherche)'],
  'Ouverture en T':[YT+'lunge+elbow+to+instep+thoracic+rotation','YouTube (recherche)'],
  'Squat cosaque':[YT+'cossack+squat','YouTube (recherche)'],
  'Ouverture de hanche debout':[YT+'standing+hip+opener+knee+circle','YouTube (recherche)'],
  'Ischios dynamiques':[YT+'dynamic+hamstring+kick+standing','YouTube (recherche)'],
  'Mollets sur une jambe':[YT+'single+leg+calf+raise+eccentric+wall','YouTube (recherche)'],
  'Torsion allongée jambe tendue':[YT+'supine+spinal+twist+stretch+knee+held','YouTube (recherche)'],
  'Avant-bras au sol':[YT+'kneeling+wrist+flexor+stretch+fingers+pointing+back','YouTube (recherche)'],
  'Mains accrochées dans le dos':[YT+'shoulder+stretch+hands+clasped+behind+back+cow+face','YouTube (recherche)'],
  'Écart debout':[YT+'wide+leg+standing+forward+bend','YouTube (recherche)'],
  'Charnière au mur':[YT+'wall+hip+hinge+shoulder+stretch','YouTube (recherche)'],
  'Squat au mur avec élastique':[YT+'supine+wall+squat+stretch+band+knees','YouTube (recherche)'],
  'Squat cosaque tenu':[YT+'cossack+squat+hold+stretch','YouTube (recherche)'],
  'Rouleau haut du dos':[YT+'foam+roller+thoracic+extension','YouTube (recherche)'],
  'Mollets en chien tête en bas':[YT+'downward+dog+calf+stretch+pedaling','YouTube (recherche)'],
  'La tortue':[YT+'seated+turtle+stretch+back','YouTube (recherche)'],
  'Cheville au mur':[YT+'knee+to+wall+ankle+mobility','YouTube (recherche)'],
  'Ouverture pectoraux au sol':[YT+'prone+chest+opener+stretch','YouTube (recherche)'],
  'Respiration allongé':[YT+'diaphragmatic+breathing+lying','YouTube (recherche)'],
  'Haut du dos bras croisés':[YT+'kneeling+eagle+arms+upper+back+stretch','YouTube (recherche)'],
  'Rotations de hanche 90/90':[YT+'90+90+hip+switch','YouTube (recherche)'],
  'Étirement du tibia':[YT+'standing+shin+stretch','YouTube (recherche)'],
  'Prière bras croisés':[YT+'thread+the+needle+child+pose','YouTube (recherche)'],
  "Rouleau mollets":[YT+'foam+roll+calves','YouTube (recherche)'],
  "Rouleau quadriceps":[YT+'foam+roll+quads','YouTube (recherche)'],
  "Rouleau fessiers":[YT+'foam+roll+glutes','YouTube (recherche)'],
  "Rouleau tibias":[YT+'foam+roll+tibialis+anterior','YouTube (recherche)'],
  "Rouleau ischios":[YT+'foam+roll+hamstrings','YouTube (recherche)'],
  "Rouleau adducteurs":[YT+'foam+roll+adductors','YouTube (recherche)'],
  "Ischios à genoux":[YT+'kneeling+hamstring+stretch','YouTube (recherche)'],
  "Ouverture de hanche en torsion":[YT+'twisted+lunge+quad+stretch','YouTube (recherche)'],
  "Piriforme allongé":[YT+'supine+piriformis+stretch','YouTube (recherche)'],
  "Prière sans les bras":[YT+'child+pose+arms+back','YouTube (recherche)'],
  "Flexion avant debout":[YT+'standing+forward+fold','YouTube (recherche)'],
  "Scorpion sur le dos":[YT+'supine+scorpion+stretch','YouTube (recherche)'],
  "Squat profond tenu":[YT+'deep+squat+hold','YouTube (recherche)'],
  "Chandelle au mur":[YT+'legs+up+the+wall','YouTube (recherche)'],
  "Prière sur rouleau":[YT+'child+pose+foam+roller+lat+stretch','YouTube (recherche)'],
  "Scorpion":[YT+'prone+scorpion+stretch','YouTube (recherche)'],
  "Grenouille":[YT+'frog+stretch','YouTube (recherche)'],
  "Livre à genoux":[YT+'half+kneeling+open+book','YouTube (recherche)'],
  "Fil de l'aiguille":[YT+'thread+the+needle+stretch','YouTube (recherche)'],
  "Grenouille en rotation":[YT+'frog+stretch+rotation','YouTube (recherche)'],
  "Écart assis actif":[YT+'seated+straddle+side+bend','YouTube (recherche)'],
  "Flanc assis jambes écartées":[YT+'seated+straddle+side+bend+stretch','YouTube (recherche)'],
  "Adducteurs fil de l'aiguille":[YT+'adductor+thread+the+needle','YouTube (recherche)'],
  "Ballerine":[YT+'half+kneeling+adductor+rock','YouTube (recherche)'],
  "Bras tendu au mur":[YT+'wall+bicep+stretch','YouTube (recherche)'],
  "Cercles de bras au mur":[YT+'wall+arm+circles+shoulder','YouTube (recherche)'],
  "Rotation interne d'épaule":[YT+'sleeper+stretch+shoulder','YouTube (recherche)'],
  "Axe de hanche":[YT+'kneeling+adductor+rock+back','YouTube (recherche)'],
  "Livre allongé":[YT+'side+lying+open+book','YouTube (recherche)'],
  "L'oiseau":[YT+'kneeling+hands+behind+back+shoulder+stretch','YouTube (recherche)'],
  "Relevés de pointes au mur":[YT+'wall+toe+raises+tibialis','YouTube (recherche)'],
  "Rotations internes 90/90":[YT+'90+90+hip+internal+rotation','YouTube (recherche)'],
  'Moulin jambes écartées':[YT+'standing+windmill+toe+touch+stretch','YouTube (recherche)'],
  'Grenouille active':[YT+'active+frog+stretch+rocking','YouTube (recherche)'],
};
/* Videos perso : base IndexedDB "merun_media", magasin "vids", cle = nom du mouvement. */
const VID = { db:null, has:new Set(), url:{} };
function vidDB(){ return VID.db || (VID.db = new Promise((ok,ko)=>{ try{ const r=indexedDB.open('merun_media',1);
  r.onupgradeneeded=()=>r.result.createObjectStore('vids'); r.onsuccess=()=>ok(r.result); r.onerror=()=>ko(r.error); }catch(e){ ko(e); } })); }
async function vidTx(mode, fn){ const db=await vidDB(); return new Promise((ok,ko)=>{ const tx=db.transaction('vids',mode), st=tx.objectStore('vids'); const r=fn(st);
  tx.oncomplete=()=>ok(r&&r.result); tx.onerror=()=>ko(tx.error); tx.onabort=()=>ko(tx.error); }); }
async function vidInit(){ try{ const keys = await vidTx('readonly', st=>st.getAllKeys()); VID.has = new Set(keys||[]); if (V.tab==='ppg') render(); }catch(e){ console.warn('IndexedDB indisponible', e); } }
const exName = (r,i) => ROUT[r].ex[i][0];
window.vidAdd = (r,i) => { const inp=document.createElement('input'); inp.type='file'; inp.accept='video/*'; inp.style.display='none'; document.body.appendChild(inp);
  inp.onchange = async () => { const f=inp.files[0]; inp.remove(); if (!f) return; const k=exName(r,i);
    try{ await vidTx('readwrite', st=>st.put(f,k)); VID.has.add(k); if (VID.url[k]){ URL.revokeObjectURL(VID.url[k]); delete VID.url[k]; }
      try{ navigator.storage && navigator.storage.persist && navigator.storage.persist(); }catch(e){}
      toast(`✓ Vidéo enregistrée sur ce téléphone (${(f.size/1048576).toFixed(1).replace(".",",")} Mo)`); render();
    }catch(e){ console.warn(e); toast(e && e.name==='QuotaExceededError' ? 'Plus de place : vidéo trop lourde' : 'Impossible d\'enregistrer la vidéo'); } };
  inp.click(); };
window.vidOpen = async (r,i) => { const k=exName(r,i);
  try{ if (!VID.url[k]){ const blob = await vidTx('readonly', st=>st.get(k)); if (!blob) { VID.has.delete(k); render(); return toast('Vidéo introuvable'); } VID.url[k]=URL.createObjectURL(blob); }
    openLayer('myvid',{r,i}); }catch(e){ console.warn(e); toast('Lecture impossible'); } };
window.vidDel = async (r,i) => { const k=exName(r,i);
  try{ await vidTx('readwrite', st=>st.delete(k)); VID.has.delete(k); if (VID.url[k]){ URL.revokeObjectURL(VID.url[k]); delete VID.url[k]; } closeLayer(); toast('Vidéo supprimée'); }catch(e){ toast('Suppression impossible'); } };
function MyVid(l){ const e=ROUT[l.r].ex[l.i], k=e[0];
  return `<div class="pad">${head(esc(k),'Ta vidéo · stockée sur ce téléphone uniquement')}
    <video src="${VID.url[k]||''}" controls playsinline loop style="width:100%;max-height:62vh;border-radius:20px;background:#000"></video>
    <div style="font-size:13px;color:var(--body)">${esc(e[5])}</div>
    <div class="row" style="gap:8px"><button class="pill" style="flex:1;background:${C.surface2}" onclick="closeLayer();vidAdd('${l.r}',${l.i})">Remplacer</button>
      <button class="pill" style="flex:1;background:${C.surface2};color:${C.pink}" onclick="vidDel('${l.r}',${l.i})">Supprimer</button></div>
    <p class="muted" style="font-size:11.5px">La vidéo n'est jamais envoyée en ligne. Elle disparaît si tu effaces les données du site dans le navigateur, et elle n'existe pas sur tes autres appareils.</p></div>`; }
function mobBtns(i,r=V.routine){ const e=ROUT[r].ex[i], L=MOB_LINK[e[0]], mine=VID.has.has(e[0]);
  return `<div class="row" style="gap:6px;margin-top:10px;flex-wrap:wrap">
    ${L?`<a class="pill" href="${L[0]}" target="_blank" rel="noopener" style="background:var(--surface-2);font-size:12px;padding:7px 12px;text-decoration:none;color:inherit">${ico('play',13)} Voir le mouvement <span class="muted" style="font-size:10.5px">· ${L[1]}</span></a>`:''}
    <button class="pill" style="background:${mine?C.teal:'var(--surface-2)'};color:${mine?C.bg:'inherit'};font-size:12px;padding:7px 12px" onclick="${mine?'vidOpen':'vidAdd'}('${r}',${i})">${mine?ico('play',13)+' Ma vidéo':'+ Ajouter ma vidéo'}</button></div>`; }
const T = { run:false, ex:0, set:1, phase:'ready', remain:0, h:null };
const curEx = () => ROUT[V.routine].ex;
const isMob = () => !!ROUT[V.routine].mob;
function PPG(){
  const ex = curEx(), mob = isMob();
  const list = Object.entries(ROUT).filter(([k,r]) => !!r.mob === mob);
  const tot = ex.reduce((a,e)=>a+e[1]*e[3]+(e[1]-1)*e[4],0);
  const segBar = `<div class="seg teal">${[['renfo','Renfo'],['mob','Mobilité']].map(([k,l])=>`<button class="${(k==='mob')===mob?'on':''}" onclick="${k==='mob'?'mobHome()':(mob?"setRoutine('P1')":"setRoutine(V.routine)")}">${l}</button>`).join('')}</div>`;
  if (mob && !V.mobOpen) return `<div class="pad">${segBar}${V.mobG && mobGroup(V.mobG) ? mobGroupView(mobGroup(V.mobG)) : mobHomeView()}</div>`;
  const g = mob && mobGroup(V.mobG);
  return `<div class="pad">
    ${segBar}
    ${mob?`<button class="row muted" style="gap:6px;font-size:13px;font-weight:700;padding:2px 0" onclick="mobBack()">${ico('back',16)} ${g?esc(g.n):'Mobilité'}</button>`:''}
    <div><div class="anton h1">${mob?esc(ROUT[V.routine].n):'Renfo'}</div><div class="muted" style="font-size:12.5px;margin-top:5px">${ROUT[V.routine].sub}${mob?'':" · durées d'effort indicatives"}</div></div>
    ${mob ? '' : `<div class="seg" style="flex-wrap:wrap">${list.map(([k,r])=>`<button class="${V.routine===k?'on':''}" onclick="setRoutine('${k}')">${r.n}</button>`).join('')}</div>`}
    <div class="ring" id="ring"><div><div class="mono muted" id="tPhase"></div><div class="anton" style="font-size:66px;line-height:1" id="tTime"></div>
      <div style="font-size:13px;max-width:170px;margin:4px auto 0" id="tEx"></div><div class="mono muted" style="margin-top:6px" id="tSet"></div></div></div>
    <div class="ctl"><button onclick="tReset()" aria-label="Réinitialiser">${ico('reset')}</button><button class="main" id="tPlay" onclick="tToggle()" aria-label="Lecture / pause"></button><button onclick="tSkip()" aria-label="Passer">${ico('skip')}</button></div>
    <div class="bar" style="background:var(--surface-2)"><i id="tProg" style="background:var(--teal);width:0"></i></div>
    ${mob?`<p class="muted" style="font-size:12.5px">${ex.length} mouvements · ${Math.round(tot/60)} min · ${ex.some(e=>e[7]==='passif')?'tenir sans à-coups, respiration lente':'mouvements contrôlés, sans forcer'}</p>`:''}
    <div style="display:flex;flex-direction:column;gap:8px">${ex.map((e,i)=>`<div class="ex" id="ex${i}"><div class="anton" style="font-size:22px;color:var(--${mob?'teal':'orange'});width:22px">${i+1}</div>
      <div style="flex:1"><div style="font-weight:700;font-size:14.5px">${esc(e[0])}</div><div class="muted" style="font-size:12.5px;margin-top:3px">${mob?esc(e[2]):e[1]+' × '+esc(e[2])+(e[4]?' · récup '+e[4]+' s':'')}</div>${e[5]?`<div style="font-size:12.5px;color:var(--body);margin-top:4px">${esc(e[5])}</div>`:''}
      ${mob?`<div class="row" style="gap:6px;margin-top:8px;flex-wrap:wrap"><span class="badge" style="background:${e[7]==='actif'?'rgba(255,107,53,.16)':'rgba(0,212,184,.14)'};color:${e[7]==='actif'?C.orange:C.teal}">${({actif:'Actif',passif:'Passif',massage:'Massage'})[e[7]]||'Passif'}</span>${e[6].split(', ').map(z=>`<span class="badge" style="background:var(--surface-2);color:var(--body)">${esc(z)}</span>`).join('')}</div>${mobBtns(i)}`:''}</div></div>`).join('')}</div>
    <p class="muted" style="font-size:12px">${mob?`${(S.mobDone||[]).length} séance(s) de mobilité enregistrée(s). Étirements passifs après la course ou le soir ; avant une séance, seulement la routine dynamique.`:S.ppgDone.length+' séance(s) de PPG enregistrée(s).'}</p>
  </div>`;
}
window.setRoutine = k => { V.routine=k; if (ROUT[k].mob){ V.mobOpen=true; const g=mobGroup(V.mobG); if (!g || !groupKeys(g).includes(k)) V.mobG=(MOB_GROUPS.find(x=>groupKeys(x).includes(k))||{}).k||null; } tReset(true); render(); window.scrollTo&&window.scrollTo(0,0); };
/* v4.12 : navigation Mobilite = groupes > routines > minuterie, plus la bibliotheque des mouvements. */
window.mobHome = () => { if (!ROUT[V.routine].mob) V.routine='M1'; V.mobOpen=false; V.mobG=null; tReset(true); render(); };
window.mobGo = k => { V.mobG=k; V.mobOpen=false; tReset(true); render(); };
window.mobBack = () => { V.mobOpen=false; tReset(true); render(); };
const routCard = k => { const r=ROUT[k], mat=/rouleau|élastique/.test(r.sub);
  return `<button class="card" style="text-align:left;padding:12px 14px;display:flex;align-items:center;gap:12px" onclick="setRoutine('${k}')">
    <span class="anton" style="font-size:24px;color:var(--teal);min-width:44px;text-align:center;line-height:1">${routMin(k)}<span style="font-size:11px;display:block;font-family:inherit;font-weight:700">min</span></span>
    <span style="flex:1;min-width:0"><span style="font-weight:800;font-size:14.5px;display:block">${esc(r.n)}</span><span class="muted" style="font-size:12px">${esc(r.sub.split(' · ')[0])} · ${r.ex.length} mouvements${mat?' · <span style="color:var(--orange)">'+esc(r.sub.split(' · ').slice(-1)[0])+'</span>':''}</span></span>${ico('next',18)}</button>`; };

/* v4.13 : programme du soir (focus chaine posterieure, choix du coureur le 05/11/2026).
   Une routine par soir, du lundi au dimanche ; uniquement des routines lentes et passives. */
const NIGHT = ['M14','M5','M12','M9','M14','M13','M15'];
const NIGHT_D = ['Lundi','Mardi','Mercredi','Jeudi','Vendredi','Samedi','Dimanche'];
const isoOf = d => d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const nightIdx = d => (d.getDay()+6)%7;
const mobOn = iso => (S.mobDone||[]).some(x=>x.startsWith(iso+'|'));
function nightStats(){ const t=new Date(); let streak=0, w=0;
  for (let i=0;i<60;i++){ const d=new Date(t); d.setDate(t.getDate()-i); const ok=mobOn(isoOf(d)); if (i<7&&ok) w++; if (ok) streak++; else if (i>0) break; }
  return {streak, w}; }
function nightCard(home){ const t=new Date(), i=nightIdx(t), k=NIGHT[i], done=mobOn(isoOf(t)), st=nightStats();
  return `<button class="card row" style="text-align:left;${done?'':'border:2px solid '+C.teal}" onclick="V.mobG='sleep';setRoutine('${k}');${home?"go('ppg')":''}">
    <span class="kdot" style="background:${done?C.surface2:C.teal}">${done?ico('check',20):ico('reset',20)}</span>
    <span style="flex:1;min-width:0"><span class="mono" style="color:${C.teal};display:block">Routine du soir · ${NIGHT_D[i]}</span>
    <span style="font-weight:700;display:block">${esc(ROUT[k].n)} · ${routMin(k)} min${done?' · faite ✓':''}</span>
    <span class="muted" style="font-size:12.5px">${st.w}/7 soirs cette semaine${st.streak>1?' · série de '+st.streak+' jours':''}</span></span>${ico('next')}</button>`; }
function nightWeek(){ const t=new Date(), ti=nightIdx(t), mon=new Date(t); mon.setDate(t.getDate()-ti);
  return `<div class="card" style="padding:14px 16px"><div class="row" style="justify-content:space-between"><span style="font-weight:800;font-size:16px;color:var(--teal)">Programme du soir</span><span class="muted" style="font-size:12px">focus chaîne postérieure</span></div>
    <div style="display:flex;flex-direction:column;gap:4px;margin-top:10px">${NIGHT.map((k,i)=>{ const d=new Date(mon); d.setDate(mon.getDate()+i); const iso=isoOf(d), ok=mobOn(iso), cur=i===ti;
      return `<button class="row" style="gap:10px;padding:7px 8px;border-radius:12px;text-align:left;${cur?'background:var(--surface-2)':''}" onclick="V.mobG='sleep';setRoutine('${k}')">
        <span style="width:20px;color:${ok?C.teal:C.muted}">${ok?'✓':i<ti?'·':'◇'}</span><span style="width:78px;font-size:12.5px;${cur?'font-weight:800':''}" class="${cur?'':'muted'}">${NIGHT_D[i]}</span>
        <span style="flex:1;font-size:13px;font-weight:${cur?800:600}">${esc(ROUT[k].n)}</span><span class="muted" style="font-size:12px">${routMin(k)} min</span></button>`; }).join('')}</div>
    <p class="muted" style="font-size:11.5px;margin:8px 0 0">Matériel : élastique le lundi et le vendredi, rouleau le week-end. Toute routine de mobilité faite le jour compte.</p></div>`; }
/* v4.19 : PPG de la semaine = nombre de jours de la semaine avec une PPG terminee (n'importe laquelle, express comprise) */
const ppgWeekDone = w => [...new Set(S.ppgDone.filter(d => d >= w.start && d <= weekEnd(w)))].length;
function expressCard(){ const t = todayIso(), w = curWeek(); if (!w || w.pre || S.ppgDone.includes(t)) return '';
  const ef = ALL.find(s => s.date === t && isDone(s) && ['EF','EFD'].includes(mainZone(s))); if (!ef) return '';
  const n = Math.min(w.ppg.length, ppgWeekDone(w));
  return `<button class="card row" style="text-align:left;border:2px solid ${C.pink}" onclick="V.routine='P0';tReset(true);go('ppg')">
    <span class="kdot" style="background:${C.pink}">${ico('zap',20)}</span>
    <span style="flex:1;min-width:0"><span class="mono" style="color:${C.pink};display:block">Après ton EF</span>
    <span style="font-weight:700;display:block">PPG express · 10 min</span><span class="muted" style="font-size:12.5px">PPG ${n}/${w.ppg.length} cette semaine · élastique + espalier</span></span>${ico('next')}</button>`; }
function mobHomeView(){
  const n = mobLib().length, nr = Object.values(ROUT).filter(r=>r.mob).length;
  return `<div><div class="anton h1">Mobilité</div><div class="muted" style="font-size:12.5px;margin-top:5px">${nr} routines · ${n} mouvements · choisis un groupe</div></div>
    ${nightWeek()}
    <div style="display:flex;flex-direction:column;gap:8px">${MOB_GROUPS.map(g=>{ const ks=[...new Set(groupKeys(g))];
      return `<button class="card" style="text-align:left;padding:14px 16px;display:flex;align-items:center;gap:12px;${g.k==='run'?'border:1px solid rgba(255,107,53,.45)':''}" onclick="mobGo('${g.k}')">
        <span style="flex:1;min-width:0"><span style="font-weight:800;font-size:16px;display:block;color:var(--${g.col})">${esc(g.n)}</span><span class="muted" style="font-size:12.5px">${esc(g.sub)} · ${ks.length} routines</span></span>${ico('next',18)}</button>`; }).join('')}
      <button class="card" style="text-align:left;padding:14px 16px;display:flex;align-items:center;gap:12px;background:var(--surface-2)" onclick="openLayer('lib')">
        <span style="flex:1"><span style="font-weight:800;font-size:16px;display:block">Bibliothèque des mouvements</span><span class="muted" style="font-size:12.5px">Les ${n} mouvements, recherche et filtre par zone</span></span>${ico('next',18)}</button></div>
    <p class="muted" style="font-size:12px">${(S.mobDone||[]).length} séance(s) de mobilité enregistrée(s). Étirements passifs après la course ou le soir ; avant une séance, seulement une routine dynamique.</p>`; }
function mobGroupView(g){
  return `<button class="row muted" style="gap:6px;font-size:13px;font-weight:700;padding:2px 0" onclick="mobHome()">${ico('back',16)} Tous les groupes</button>
    <div><div class="anton h1" style="color:var(--${g.col})">${esc(g.n)}</div><div class="muted" style="font-size:12.5px;margin-top:5px">${esc(g.sub)}</div></div>
    ${g.sec.map(([lab,ks])=>`${lab?`<div class="mono muted" style="font-size:11px;letter-spacing:.08em;text-transform:uppercase;margin-top:4px">${esc(lab)}</div>`:''}<div style="display:flex;flex-direction:column;gap:8px">${ks.map(routCard).join('')}</div>`).join('')}`; }
function Lib(){
  const L = mobLib(), q=(V.libQ||'').toLowerCase(), z=V.libZ||'';
  return `<div class="pad">${head('Bibliothèque', L.length+' mouvements des routines MeRun')}
    <input id="libQ" type="search" placeholder="Rechercher un mouvement" value="${esc(V.libQ||'')}" oninput="libFilter(this.value)" style="width:100%;padding:12px 14px;border-radius:14px;border:0;background:var(--surface);color:inherit;font:inherit">
    <div class="row" style="gap:6px;flex-wrap:wrap">${['',...LIB_ZONES].map(x=>`<button class="badge libz" data-z="${esc(x)}" style="padding:6px 10px;font-size:12px;background:${x===z?C.teal:'var(--surface-2)'};color:${x===z?C.bg:'var(--body)'}" onclick="libZone('${x}')">${x||'Toutes'}</button>`).join('')}</div>
    <div id="libList" style="display:flex;flex-direction:column;gap:8px">${L.map(m=>{ const e=m.e, op=V.libOpen===m.n, show=libMatch(m,q,z);
      return `<div class="ex libit" data-n="${esc(m.n.toLowerCase())}" data-z="${esc(e[6].toLowerCase())}" style="${show?'':'display:none'}"><div style="flex:1;min-width:0">
        <button style="text-align:left;width:100%;display:flex;gap:10px;align-items:center" onclick="libToggle(${JSON.stringify(m.n).replace(/"/g,'&quot;')})">
          <span style="flex:1"><span style="font-weight:700;font-size:14.5px;display:block">${esc(m.n)}</span><span class="muted" style="font-size:12px">${esc(e[6])} · ${({actif:'Actif',passif:'Passif',massage:'Massage'})[e[7]]||'Passif'}</span></span>${ico(op?'close':'next',16)}</button>
        ${op?`<div style="font-size:12.5px;color:var(--body);margin-top:8px">${esc(e[5])}</div>${mobBtns(m.i,m.r)}
          <div class="muted" style="font-size:11.5px;margin-top:10px">Dans ${m.used.length>1?'les routines':'la routine'} :</div>
          <div class="row" style="gap:6px;flex-wrap:wrap;margin-top:6px">${m.used.map(r=>`<button class="badge" style="padding:6px 10px;font-size:12px;background:rgba(0,212,184,.14);color:${C.teal}" onclick="libRoutine('${r}')">${esc(ROUT[r].n)} · ${routMin(r)} min</button>`).join('')}</div>`:''}
      </div></div>`; }).join('')}</div>
    <p class="muted" id="libNone" style="font-size:12.5px;${L.some(m=>libMatch(m,q,z))?'display:none':''}">Aucun mouvement ne correspond.</p></div>`; }
const libMatch = (m,q,z) => (!q || m.n.toLowerCase().includes(q) || m.e[6].toLowerCase().includes(q)) && (!z || zoneHit(z,m.e[6]+' '+m.n));
window.libFilter = v => { V.libQ=v; const q=v.toLowerCase(), z=V.libZ||'', L=mobLib(); let any=false;
  document.querySelectorAll('.libit').forEach((el,i)=>{ const ok=libMatch(L[i],q,z); el.style.display=ok?'':'none'; any=any||ok; });
  const nn=$('#libNone'); if (nn) nn.style.display=any?'none':''; };
window.libZone = z => { V.libZ = V.libZ===z ? '' : z; render(); };
window.libToggle = n => { V.libOpen = V.libOpen===n ? null : n; render(); };
window.libRoutine = r => { V.libOpen=null; V.tab='ppg'; setRoutine(r); closeLayer(); };
function ppgPaint(){
  const ex=curEx(), e=ex[T.ex]; if(!$('#ring')) return;
  const total = e ? (T.phase==='rest'?e[4]:e[3]) : 1, prog = total ? 1 - T.remain/total : 0;
  const col = T.phase==='rest' ? C.teal : isMob() ? C.teal : C.orange;
  $('#ring').style.background = `conic-gradient(${col} ${prog*360}deg, var(--surface-2) 0)`;
  const mb = isMob();
  $('#tPhase').textContent = (mb ? {ready:'Prêt',work:'Tiens',rest:'Change de côté',end:'Terminé'} : {ready:'Prêt',work:'Effort',rest:'Récup',end:'Terminé'})[T.phase];
  $('#tTime').textContent = T.phase==='ready' ? fmtClock(e[3]) : fmtClock(T.remain);
  $('#tEx').textContent = e ? e[0] : '';
  $('#tSet').textContent = !e ? '' : mb ? (e[8] ? `Côté ${T.set}/2` : '') : `Série ${T.set}/${e[1]}`;
  $('#tPlay').innerHTML = ico(T.run?'pause':'play',28); $('#tPlay').style.background = T.run ? C.text : C.orange;
  const doneSets = ex.slice(0,T.ex).reduce((a,x)=>a+x[1],0)+(T.set-1), allSets = ex.reduce((a,x)=>a+x[1],0);
  $('#tProg').style.width = (T.phase==='end'?100:doneSets/allSets*100)+'%';
  ex.forEach((_,i)=>{ const el=$('#ex'+i); el.classList.toggle('cur',i===T.ex&&T.phase!=='end'); el.classList.toggle('past',i<T.ex||T.phase==='end'); });
}
const fmtClock = s => Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0');
let actx=null; function beep(f=880,d=.15){ if(!S.beeps) return; try{ actx=actx||new (window.AudioContext||window.webkitAudioContext)(); const o=actx.createOscillator(), g=actx.createGain(); o.frequency.value=f; o.connect(g); g.connect(actx.destination); g.gain.setValueAtTime(.25,actx.currentTime); o.start(); o.stop(actx.currentTime+d);}catch(e){} }
function tNext(){
  const ex=curEx(), e=ex[T.ex];
  if (T.phase==='work' && e[4] && !(T.set===e[1] && T.ex===ex.length-1)){ T.phase='rest'; T.remain=e[4]; beep(660); return; }
  if (T.set < e[1]){ T.set++; } else if (T.ex < ex.length-1){ T.ex++; T.set=1; } else { T.phase='end'; T.run=false; clearInterval(T.h); beep(660,.12); setTimeout(()=>beep(1100,.3),220);
    const t=todayIso(); if (isMob()){ S.mobDone = S.mobDone||[]; S.mobDone.push(t+'|'+V.routine); save(); toast('✓ Mobilité terminée'); return; }
    if(!S.ppgDone.includes(t)) S.ppgDone.push(t); save(); toast('✓ PPG terminée, bravo'); return; }
  T.phase='work'; T.remain=curEx()[T.ex][3]; beep(880);
}
window.tToggle = () => { if (T.phase==='end') tReset(true); T.run=!T.run; if (T.run){ if (T.phase==='ready'){ T.phase='work'; T.remain=curEx()[T.ex][3]; beep(880); }
  clearInterval(T.h); T.h=setInterval(()=>{ T.remain--; if (T.remain<=0) tNext(); ppgPaint(); },1000); } else clearInterval(T.h); ppgPaint(); };
window.tSkip = () => { if (T.phase==='ready'){ T.phase='work'; T.remain=curEx()[T.ex][3]; } tNext(); ppgPaint(); };
window.tReset = (silent) => { clearInterval(T.h); Object.assign(T,{run:false,ex:0,set:1,phase:'ready',remain:0}); if(silent!==true) ppgPaint(); };
/* ---------------- Objectif ---------------- */
const RACE_DATE = '2027-04-04', PLAN_START = PLAN[0].start;   /* chronos comptes depuis le 5 oct. (pre-saison incluse) */
const head = (t,sub='') => `<div class="row"><button class="back" onclick="closeLayer()" aria-label="Retour">${ico('back')}</button><div style="min-width:0"><div class="anton" style="font-size:28px;line-height:1.05">${t}</div>${sub?`<div class="muted" style="font-size:12px;margin-top:3px">${sub}</div>`:''}</div></div>`;
function regularity(){ const t=todayIso(); const passed=ALL.filter(s=>s.date<t && s.date>=OFF_START); const done=passed.filter(isDone).length;
  return {done, passed:passed.length, pct: passed.length ? Math.round(done/passed.length*100) : null}; }
function volumeAvg(n=4){ const t=todayIso(); const ws = OFF.filter(w => weekEnd(w) < t).slice(-n);
  if (!ws.length) return {avg:null, n:0}; return {avg: ws.reduce((a,w)=>a+realWeek(w).km,0)/ws.length, n:ws.length}; }
/* Temps actuel = meilleure projection Riegel parmi les chronos realises depuis le debut du plan */
function curProj(){ const c = S.perfs.filter(p => p.date >= PLAN_START).map(p => ({...p, proj:riegel(p.sec,p.km)})).sort((a,b)=>a.proj-b.proj)[0]; return c || null; }
function Goal(){
  const g=S.goal, w=curWeek(), reg=regularity(), vol=volumeAvg(), cp=curProj();
  const span = (d8(RACE_DATE)-d8(OFF_START))/864e5, prog = Math.max(0, Math.min(1, (d8(todayIso())-d8(OFF_START))/864e5/span));
  const blocNow = BLOC[w.bloc];
  const stat = (l,v) => `<div><div class="muted" style="font-size:11px">${l}</div><div class="anton" style="font-size:22px">${v}</div></div>`;
  return `<div class="pad">
    <div><div class="anton h1">Mon objectif</div><div class="muted" style="font-size:12.5px;margin-top:5px">${esc(g.name)} · J-${Math.max(0,daysTo(RACE_DATE))}</div></div>
    <div style="position:relative;height:34px;margin:4px 6px 0"><div style="position:absolute;left:0;right:0;top:9px;height:3px;background:${C.surface2};border-radius:2px"></div>
      <div style="position:absolute;left:0;width:${prog*100}%;top:9px;height:3px;background:${C.teal};border-radius:2px"></div>
      <div style="position:absolute;left:calc(${prog*100}% - 7px);top:3px;width:14px;height:14px;border-radius:50%;background:${C.pink};border:3px solid ${C.text}"></div>
      ${prog>.2?`<div class="muted" style="position:absolute;left:0;top:20px;font-size:11px">${shortDate(OFF_START)}</div>`:''}<div style="position:absolute;left:clamp(0px, calc(${prog*100}% - 34px), calc(100% - 68px));top:20px;font-size:11px;width:68px;text-align:center">Aujourd'hui</div>${prog<.8?'<div class="muted" style="position:absolute;right:0;top:20px;font-size:11px">4 avr.</div>':''}</div>
    <div class="goalcard">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px 12px;flex-wrap:wrap">
        <div class="row" style="gap:12px;align-items:center;min-width:0">
          <div style="background:${C.text};color:${C.bg};border-radius:14px;padding:6px 10px;text-align:center;flex:none"><div class="anton" style="font-size:24px;line-height:1">4</div><div class="mono" style="font-size:9px;letter-spacing:.08em">avr.</div></div>
          <div><div class="anton" style="font-size:36px;line-height:1">MARATHON</div><div class="muted" style="font-size:12px;margin-top:3px">${esc(g.name)}</div></div></div>
        <span class="badge" style="background:${C.bg};color:${C.teal};flex:none">● En préparation</span></div>
      <svg viewBox="0 0 412 250" style="display:block;width:100%;height:auto;aspect-ratio:412/250;margin:8px 0 4px" role="img" aria-label="Piste de préparation : une case par semaine">${hexTrailSVG({x:12,y:8,w:388,h:234},{w:412,h:250},'gc')}</svg>
      <div style="background:rgba(10,14,20,.82);border-radius:18px;padding:12px 14px">
        <div class="grid3">${stat('Distance','42,2 km')}${stat('Temps cible',fmtHM(g.target))}${stat('Semaine',w.pre?'Pré':wNo(w)+'/'+NW)}</div>
        <div class="grid3" style="margin-top:6px">${stat('Régularité',reg.pct==null?'-':reg.pct+' %')}${stat('Volume moy.',vol.avg==null?'-':fmtN(vol.avg)+' km')}${stat('Parcouru',Math.round(doneKm())+' km')}</div>
        <button class="pill" style="background:${C.text};color:${C.bg};width:100%;margin-top:12px;padding:12px" onclick="openLayer('params')">Paramètres d'entraînement</button></div>
    </div>

    <div class="card"><div style="font-weight:800">Objectif de temps</div>
      <div class="row" style="justify-content:space-between;align-items:flex-end;margin-top:12px">
        <div><div class="muted" style="font-size:11px">Départ</div><div class="anton" style="font-size:22px">${fmtHM(g.startSec)}</div></div>
        <div style="text-align:center"><div class="mono muted" style="font-size:10px">Temps actuel</div><div class="anton" style="font-size:44px;line-height:1;color:${cp?C.teal:C.muted}">${cp?fmtHM(cp.proj)+`<span style="font-size:22px">${String(Math.round(cp.proj)%60).padStart(2,'0')}</span>`:'?'}</div>
          ${cp?(() => { const d = Math.round(cp.proj - g.target); return `<span class="badge" style="background:${d<=0?C.teal:C.surface2};color:${d<=0?C.bg:C.text}">${d<=0?'Objectif atteint':'Encore '+(d<60?d+' s':Math.floor(d/60)+' min '+String(d%60).padStart(2,'0'))}</span>`; })():''}</div>
        <div style="text-align:right"><div class="muted" style="font-size:11px">Cible</div><div class="anton" style="font-size:22px">${fmtHM(g.target)}</div></div></div>
      <div class="muted" style="font-size:11px;display:flex;justify-content:space-between;margin-top:6px"><span>ton dernier marathon</span><span>projection actuelle</span><span>ton objectif</span></div>
      <p class="muted" style="font-size:12px;margin-top:12px">${cp?`Projection Riegel depuis ton ${esc(cp.l)} en ${fmtHMS(cp.sec)} (${shortDate(cp.date)}).`:"Aucun chrono depuis le début du plan. Valide ton test 5 km avec ton chrono pour obtenir ta projection."} Départ : ton marathon du 26 avr. 2026.</p>
      <button class="pill" style="background:${C.surface2};width:100%;margin-top:12px;padding:12px" onclick="openLayer('perfs')">Mes chronos de référence</button></div>

    <div class="card"><div style="font-weight:800">Régularité</div><div class="muted" style="font-size:12.5px;margin-top:2px">C'est la constance qui paie. Chaque séance construit la suivante.</div>
      <div class="row" style="gap:10px;margin-top:10px"><div class="anton" style="font-size:36px">${reg.pct==null?'-':reg.pct+' %'}</div><span class="badge" style="background:${C.surface2};color:${C.text}">${reg.done} séance${reg.done>1?'s':''} sur ${reg.passed}</span></div>
      ${regGrid()}
      <div class="row muted" style="gap:14px;font-size:11px;margin-top:8px"><span class="row" style="gap:5px"><i class="lg" style="background:${C.teal}"></i>Effectuées</span><span class="row" style="gap:5px"><i class="lg" style="background:rgba(255,77,148,.55)"></i>Manquées</span><span class="row" style="gap:5px"><i class="lg" style="background:${C.surface2}"></i>À venir</span></div></div>

    <div class="card"><div style="font-weight:800">Volume</div><div class="muted" style="font-size:12.5px;margin-top:2px">Ton endurance se construit semaine après semaine : réalisé contre planifié.</div>
      <div class="row" style="gap:6px;margin-top:10px;align-items:baseline"><div class="anton" style="font-size:36px">${vol.avg==null?'-':fmtN(vol.avg)}</div><span class="muted" style="font-size:12px">km/sem. (${vol.n} dernière${vol.n>1?'s':''} semaine${vol.n>1?'s':''})</span></div>
      ${volChart()}
      <div class="row muted" style="gap:14px;font-size:11px;margin-top:8px"><span class="row" style="gap:5px"><i class="lg" style="background:${C.orange}"></i>Réalisé</span><span class="row" style="gap:5px"><i class="lg" style="background:${C.muted}"></i>Planifié</span></div></div>

    <button class="card" style="text-align:left" onclick="V.cyc='${w.bloc}';openLayer('cycles')"><div class="row" style="justify-content:space-between"><div style="font-weight:800">Cycles</div>${ico('next',18)}</div>
      <div class="muted" style="font-size:12.5px;margin-top:2px">Quatre blocs ciblés pour développer tes qualités une par une.</div>
      ${cycArc(w.bloc, 300)}<div class="mono muted" style="text-align:center">Cycle en cours</div><div class="anton" style="font-size:24px;text-align:center;color:${blocNow.c}">${blocNow.n}</div></button>

    <div class="card"><div style="font-weight:800">Étapes</div>
      ${[['10 km','29 nov.',47*60,10,'S08_Dim_race'],['Semi de Paris','7 mars',106*60,21.0975,'S22_Dim_race']].map(([l,d,tg,km,code])=>{ const b=S.perfs.filter(p=>Math.abs(p.km-km)<.01).sort((a,c)=>a.sec-c.sec)[0];
        return `<div class="field"><div><div style="font-weight:700">${l} · ${d}</div><div class="muted" style="font-size:12px">${b?'Meilleur mesuré '+fmtHMS(b.sec)+' ('+shortDate(b.date)+' '+d8(b.date).getFullYear()+')':'Pas encore de chrono'}</div></div>
        <div style="text-align:right"><div class="mono muted" style="font-size:10px">Cible</div><div class="anton" style="font-size:22px">${fmtHMS(tg)}</div></div></div>`; }).join('')}
      <p class="muted" style="font-size:11.5px;margin-top:8px">Cibles du classeur v5 (pronostics).</p></div>
  </div>`;
}
function regGrid(){
  const t=todayIso(), cw=curWeek().num, cs=13, gap=2, rows=4, W=NW*(cs+gap);
  let cells='';
  OFF.forEach((w,i)=>{ for (let r=0;r<rows;r++){ const s=w.sessions[r]; const x=i*(cs+gap), y=(rows-1-r)*(cs+gap);
    const fill = !s ? 'transparent' : isDone(s) ? C.teal : s.date < t ? 'rgba(255,77,148,.55)' : C.surface2;
    cells += `<rect x="${x}" y="${y}" width="${cs}" height="${cs}" rx="2" fill="${fill}"${s?'':` stroke="${C.surface2}" stroke-dasharray="2 2"`}/>`; }
    if (w.num===cw) cells += `<rect x="${i*(cs+gap)-1}" y="-1" width="${cs+2}" height="${rows*(cs+gap)}" rx="3" fill="none" stroke="${C.text}" stroke-width="1.2"/>`; });
  const lbl = OFF.filter((w,i)=>i%4===0).map(w=>`<text x="${(w.num-PRE-1)*(cs+gap)+cs/2}" y="${rows*(cs+gap)+12}" text-anchor="middle" fill="${C.muted}" style="font:600 9px Inter">S${w.num-PRE}</text>`).join('');
  return `<svg viewBox="-2 -2 ${W+4} ${rows*(cs+gap)+18}" style="width:100%;margin-top:12px" role="img" aria-label="Grille de régularité par semaine">${cells}${lbl}</svg>`;
}
function volChart(){
  const W=340, H=150, pl=26, pb=18, cw=curWeek().num, max=Math.max(70, ...OFF.map(w=>Math.max(w.km, realWeek(w).km)));
  const x = i => pl + i*(W-pl-6)/(NW-1), y = v => H-pb - v/max*(H-pb-8);
  const plan = OFF.map((w,i)=>`${x(i).toFixed(1)},${y(w.km).toFixed(1)}`).join(' ');
  const done = OFF.filter(w=>w.num<=cw).map((w,i)=>[x(i), y(realWeek(w).km)]);
  const grid = [20,40,60].filter(v=>v<max).map(v=>`<line x1="${pl}" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="${C.surface2}"/><text x="${pl-4}" y="${y(v)+3}" text-anchor="end" fill="${C.muted}" style="font:600 9px Inter">${v}</text>`).join('');
  const xl = [1,6,12,18,23].map(n=>`<text x="${x(n-1)}" y="${H-4}" text-anchor="middle" fill="${C.muted}" style="font:600 9px Inter">S${n}</text>`).join('');
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;margin-top:10px" role="img" aria-label="Volume hebdomadaire réalisé et planifié">${grid}${xl}
    <polyline points="${plan}" fill="none" stroke="${C.muted}" stroke-width="1.6" stroke-dasharray="4 3"/>
    ${done.length>1?`<polyline points="${done.map(p=>p.map(v=>v.toFixed(1)).join(',')).join(' ')}" fill="none" stroke="${C.orange}" stroke-width="2.4" stroke-linejoin="round"/>`:''}
    ${done.map(p=>`<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="3.4" fill="${C.orange}"/>`).join('')}</svg>`;
}
/* Arc des 4 blocs, proportionnel au nombre de semaines */
/* v4.18.1 : chaque bloc de l'arc est tactile et ouvre le cycle correspondant */
window.cycPick = k => { V.cyc = k; V.openW = null; if (V.layers.some(l => l.k === 'cycles')) render(); else openLayer('cycles'); };
function cycArc(sel, width=300){
  const keys = Object.keys(BLOC), n = keys.map(k=>OFF.filter(w=>w.bloc===k).length), tot = n.reduce((a,b)=>a+b,0);
  const cur = curWeek().bloc, ci = keys.indexOf(cur), cx=150, cy=140, R=118, r=78, gapA=.035;
  const pt = (rad, a) => [cx + rad*Math.cos(a), cy - rad*Math.sin(a)];
  let a0 = Math.PI, out = '';
  keys.forEach((k,i) => { const span = Math.PI*n[i]/tot; const a1 = a0 - gapA/2, a2 = a0 - span + gapA/2;
    const [x1,y1]=pt(R,a1),[x2,y2]=pt(R,a2),[x3,y3]=pt(r,a2),[x4,y4]=pt(r,a1);
    const col = BLOC[k].c, st = i<ci ? `fill="${col}" fill-opacity=".5"` : i===ci ? `fill="${col}"` : `fill="none" stroke="${col}" stroke-width="2"`;
    const [lx,ly] = pt((R+r)/2, a0 - span/2);
    out += `<g style="cursor:pointer" role="button" tabindex="0" aria-label="Cycle ${k} : ${esc(BLOC[k].n)}" onclick="event.stopPropagation();cycPick('${k}')"><path d="M${x1.toFixed(1)} ${y1.toFixed(1)} A${R} ${R} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)} L${x3.toFixed(1)} ${y3.toFixed(1)} A${r} ${r} 0 0 0 ${x4.toFixed(1)} ${y4.toFixed(1)}Z" ${st}${k===sel?` stroke="${C.text}" stroke-width="3"`:''}/>
      <text x="${lx.toFixed(1)}" y="${(ly+6).toFixed(1)}" text-anchor="middle" style="font:400 18px Anton;pointer-events:none" fill="${i<=ci?C.bg:col}">${k}</text></g>`;
    a0 -= span; });
  return `<svg viewBox="0 0 300 150" style="width:100%;max-width:${width}px;display:block;margin:10px auto 0" role="img" aria-label="Cycles : bloc ${cur} en cours">${out}</svg>`;
}
function Cycles(){
  const keys = Object.keys(BLOC), k = V.cyc || curWeek().bloc, i = keys.indexOf(k), b = BLOC[k];
  const ws = OFF.filter(w=>w.bloc===k), ss = ws.flatMap(w=>w.sessions);
  const dKm = ws.reduce((a,w)=>a+realWeek(w).km,0), pKm = ws.reduce((a,w)=>a+w.km,0);
  return `<div class="pad">${head('Cycles')}
    <div class="card"><div class="row" style="justify-content:space-between">
      <button class="back" style="background:${C.surface2}" onclick="V.cyc='${keys[Math.max(0,i-1)]}';render()" aria-label="Cycle précédent" ${i===0?'disabled style="opacity:.3"':''}>${ico('back')}</button>
      <div style="font-weight:800">Cycle ${i+1} <span class="muted">sur ${keys.length}</span></div>
      <button class="back" style="background:${C.surface2}" onclick="V.cyc='${keys[Math.min(keys.length-1,i+1)]}';render()" aria-label="Cycle suivant" ${i===keys.length-1?'disabled style="opacity:.3"':''}>${ico('next')}</button></div>
      ${cycArc(k)}
      <div class="anton" style="font-size:30px;margin-top:6px;color:${b.c}">${b.n}</div>
      <div class="muted" style="font-size:12px">Semaines ${wNo(ws[0])} à ${wNo(ws[ws.length-1])} · ${shortDate(ws[0].start)} → ${shortDate(weekEnd(ws[ws.length-1]))}</div>
      <p style="color:var(--body);font-size:13.5px;margin-top:8px">${b.d}</p>
      <div class="grid2" style="margin-top:12px;background:${C.bg};border-radius:16px;padding:12px">
        <div><div class="mono muted" style="font-size:10px">Régularité</div><div><span class="anton" style="font-size:24px">${ss.filter(isDone).length}</span><span class="muted"> /${ss.length} séances</span></div></div>
        <div><div class="mono muted" style="font-size:10px">Distance</div><div><span class="anton" style="font-size:24px">${fmtN(dKm)}</span><span class="muted"> /${fmtN(pKm)} km</span></div></div></div></div>
    ${ws.map(w=>{ const open = V.openW===w.num; return `<div class="card" style="padding:0">
      <button class="row" style="width:100%;justify-content:space-between;padding:16px" onclick="V.openW=${open?'null':w.num};render()" aria-expanded="${open}">
        <span style="text-align:left"><span style="font-weight:800;display:block">Semaine ${wNo(w)}</span><span class="muted" style="font-size:12px">${esc(String(w.title).replace(/^Semaine\s*\d+\s*:\s*/i,''))} · ${fmtN(w.km)} km</span></span>${ico(open?'back':'next',18)}</button>
      ${open?`<div style="padding:0 16px 14px;display:flex;flex-direction:column;gap:2px">${w.num > curWeek().num + 1 && w.sessions.length ? `<p class="muted" style="font-size:12px;margin:0 0 6px">Provisoire : le détail s'ouvre la semaine d'avant.</p>`+w.sessions.map(s=>`<div class="field" style="width:100%"><span style="font-weight:700">${s.kind==='foot'?'Footing':KIND[s.kind].l}${isKey(s)?' · clé':''}</span><span class="muted" style="font-size:12px">${DOW[s.day]} ${shortDate(s.date)}</span></div>`).join('') : w.sessions.length?w.sessions.map(s=>`<button class="field" style="width:100%;text-align:left" onclick="openS('${s.code}')">
        <span style="min-width:0"><span style="font-weight:700;display:block">${isDone(s)?'✓ ':''}${esc(s.title)}</span><span class="muted" style="font-size:12px">${DOW[s.day]} ${shortDate(s.date)} · ${fmtDur(sessDur(s))} · ${fmtN(kmOf(s))} km</span></span>${bolts(diffOf(s))}</button>`).join(''):'<p class="muted">Repos.</p>'}</div>`:''}</div>`; }).join('')}
  </div>`;
}
function Params(){
  const g = S.goal;
  return `<div class="pad">${head("Paramètres d'entraînement")}
    <div class="card">
      <div class="field"><label for="gName">Nom de l'objectif</label><input id="gName" style="width:170px" value="${esc(g.name)}"></div>
      <div class="field"><label for="gTarget">Temps cible (h:mm)</label><input id="gTarget" value="${fmtHM(g.target).replace('h',':')}"></div>
      <div class="field"><label for="gStart">Temps de départ (h:mm:ss)</label><input id="gStart" value="${fmtHMS(g.startSec)}"></div>
      <div class="field"><span>Date de l'objectif</span><span class="muted">04.04.27 (fixée par le plan)</span></div>
      <div class="field" style="border:0"><span>Séances par semaine</span><span class="muted">4 (fixé par le plan)</span></div></div>
    <p class="muted" style="font-size:12px">Le temps cible sert aux projections et au profil. Les allures des séances restent celles du plan (VC ${fmtN(S.vc)} km/h). Le plan prévoit 3h30 si le semi le valide.</p>
    <button class="pill" style="background:${C.text};color:${C.bg};padding:16px" onclick="saveParams()">Enregistrer</button></div>`;
}
window.saveParams = () => { const t=parseDur($('#gTarget').value.replace('h',':')+':00'), st=parseDur($('#gStart').value);
  if (!(t>2*3600 && t<6*3600)) return toast('Temps cible invalide'); if (!(st>2*3600 && st<7*3600)) return toast('Temps de départ invalide');
  S.goal = {...S.goal, name:$('#gName').value.trim()||'Marathon de Paris', target:t, startSec:st}; save(); closeLayer(); toast('✓ Objectif enregistré'); };
function Perfs(){
  const list = [...S.perfs].sort((a,b)=>b.date.localeCompare(a.date));
  return `<div class="pad">${head('Mes chronos', 'Base des projections et du profil')}
    ${list.map(p=>`<div class="card row"><div style="flex:1;min-width:0"><div style="font-weight:800">${esc(p.l)} · ${fmtHMS(p.sec)}</div>
      <div class="muted" style="font-size:12px">${shortDate(p.date)} ${d8(p.date).getFullYear()} · ${esc(p.src)} · marathon projeté ${fmtHM(riegel(p.sec,p.km))}</div></div>
      <button class="back" style="background:${C.surface2}" onclick="delPerf('${p.id}')" aria-label="Supprimer ce chrono">${ico('close',18)}</button></div>`).join('')}
    <div class="card"><div style="font-weight:800">Ajouter un chrono</div>
      <div class="field"><label for="pDate">Date</label><input id="pDate" type="date" style="width:150px" value="${todayIso()}"></div>
      <div class="field"><label for="pKm">Distance</label><select id="pKm"><option value="5">5 km</option><option value="10">10 km</option><option value="21.0975">Semi</option><option value="42.195">Marathon</option></select></div>
      <div class="field"><label for="pT">Temps (h:mm:ss ou m:ss)</label><input id="pT" placeholder="23:45"></div>
      <div class="field" style="border:0"><label for="pSrc">Contexte</label><select id="pSrc"><option>course</option><option>test</option><option>segment d'entraînement</option></select></div>
      <button class="pill" style="background:${C.teal};color:${C.bg};width:100%;margin-top:10px" onclick="addPerf()">Ajouter</button></div>
    <p class="muted" style="font-size:11.5px">Projection : formule de Riegel, exposant 1,06 (Riegel, American Scientist, 1981). Elle suppose une préparation adaptée à la distance visée : sur marathon, elle est souvent optimiste quand le volume manque.</p></div>`;
}
window.addPerf = () => { const km=+$('#pKm').value, t=$('#pT').value.split(':').length===2 ? parseDur('0:'+$('#pT').value) : parseDur($('#pT').value), d=$('#pDate').value;
  if (!(t>0) || !d) return toast('Date ou temps invalide');
  S.perfs.push({id:'u'+Date.now(), date:d, km, sec:t, l:({5:'5 km',10:'10 km',21.0975:'Semi',42.195:'Marathon'})[km], src:$('#pSrc').value}); save(); render(); toast('✓ Chrono ajouté'); };
window.delPerf = id => { if (!confirm('Supprimer ce chrono ?')) return; S.perfs = S.perfs.filter(p=>p.id!==id); save(); render(); };

/* ---------------- Profil ---------------- */
const ARCH = {
  endurance:['LE RAPIDE À ALLONGER','Priorité : les sorties longues.'],
  vitesse:['LE DIESEL','Priorité : les séances de VMA et de seuil.'],
  volume:['LE MOTEUR SOUS-EXPLOITÉ','Priorité : tenir le volume planifié, en endurance facile.'],
  regularite:["L'INTERMITTENT",'Priorité : ne plus sauter de séance, même raccourcie.'],
  polarisation:['LE TOUJOURS PRESSÉ','Priorité : des footings vraiment lents, sous 150 bpm.'],
  fraicheur:['LE RÉSERVOIR À SEC',"Priorité : récupérer. Le plan s'allège si ça dure."],
};
function profile(){
  const t = todayIso(), T = S.goal.target, age = d => (d8(t)-d8(d))/864e5, ax = [];
  const best = f => [...S.perfs, ...histPerfs()].filter(f).map(p=>({...p, proj:riegel(p.sec,p.km)})).sort((a,b)=>a.proj-b.proj)[0];
  for (const [id,label,f,txt] of [['endurance','Endurance',p=>p.km>=15,'chrono de 15 km ou plus'],['vitesse','Vitesse',p=>p.km<=10,'chrono de 10 km ou moins']]){
    const b = best(f);
    if (!b){ ax.push({id,label,score:null,raw:'Aucun '+txt,formula:'-',src:'Ajoute un chrono (Objectif › Mes chronos)',w:0}); continue; }
    const fresh = age(b.date) <= 365;
    ax.push({id,label,score:Math.min(100,Math.round(T/b.proj*100)),raw:`${b.l} ${fmtHMS(b.sec)}`,formula:`${fmtHM(T)} cible / ${fmtHM(b.proj)} projeté (Riegel)`,
      src:`${b.src}, ${shortDate(b.date)} ${d8(b.date).getFullYear()}${fresh?'':' : plus de 12 mois, poids réduit'}`,w:fresh?1:.5});
  }
  const ws = OFF.filter(w => weekEnd(w) < t && w.km > 0).slice(-4);
  if (ws.length >= 2){ const r = ws.reduce((a,w)=>a+realWeek(w).km,0), p = ws.reduce((a,w)=>a+w.sessions.reduce((x,s)=>x+kmOf(s),0),0);
    ax.push({id:'volume',label:'Volume',score:Math.min(100,Math.round(r/p*100)),raw:`${fmtN(r/ws.length)} km/sem.`,formula:`${fmtN(r)} km réalisés / ${fmtN(p)} km planifiés (${ws.length} sem.)`,src:'tes données MeRun',w:1}); }
  else if (histCovers(84)){ const avg = TOTAL_KM/NW, km = allRuns().filter(a=>age(a.date)<=84 && age(a.date)>0).reduce((s,a)=>s+a.km,0)/12;
    ax.push({id:'volume',label:'Volume',score:Math.min(100,Math.round(km/avg*100)),raw:`${fmtN(km)} km/sem.`,formula:`${fmtN(km)} km/sem. sur 12 semaines / ${fmtN(avg)} km de moyenne du plan`,src:'tes 12 dernières semaines (historique importé)',w:1}); }
  else { const avg = TOTAL_KM/NW;
    ax.push({id:'volume',label:'Volume',score:Math.min(100,Math.round(BASE.kmWeek/avg*100)),raw:`${BASE.kmWeek} km/sem.`,formula:`${BASE.kmWeek} km / ${fmtN(avg)} km de moyenne du plan`,src:BASE.src+' (pas encore 2 semaines terminées)',w:.5}); }
  const reg = regularity();
  if (reg.passed >= 4) ax.push({id:'regularite',label:'Régularité',score:reg.pct,raw:`${reg.done}/${reg.passed} séances`,formula:'séances validées / séances passées du plan',src:'tes données MeRun',w:1});
  else if (histCovers(182)){ const nW = Math.min(52, Math.floor((d8(t)-d8(histS().from))/864e5/7)), wk = new Set(allRuns().filter(a=>age(a.date)<=nW*7 && age(a.date)>0).map(a=>Math.floor(age(a.date)/7)));
    ax.push({id:'regularite',label:'Régularité',score:Math.round(wk.size/nW*100),raw:`${wk.size}/${nW} sem. actives`,formula:'semaines avec au moins une sortie / semaines',src:`historique importé, ${nW} dernières semaines`,w:1}); }
  else ax.push({id:'regularite',label:'Régularité',score:Math.round(BASE.wAct/BASE.wTot*100),raw:`${BASE.wAct}/${BASE.wTot} sem. actives`,formula:'semaines avec course / semaines',src:BASE.src,w:.5});
  let zs = allRuns().filter(a => a.zones && age(a.date) <= 28), zt = zs.reduce((a,x)=>a+x.zones.reduce((p,q)=>p+q,0),0), zd = 28;
  if (zt < 3600){ const z90 = allRuns().filter(a => a.zones && age(a.date) <= 90), t90 = z90.reduce((a,x)=>a+x.zones.reduce((p,q)=>p+q,0),0); if (t90 >= 3*3600){ zs = z90; zt = t90; zd = 90; } }
  if (zt >= 3600){ const z = zs.reduce((a,x)=>a+x.zones[0]+x.zones[1],0)/zt*100;
    ax.push({id:'polarisation',label:'Polarisation',score:Math.min(100,Math.round(z/80*100)),raw:`${Math.round(z)} % en Z1-Z2`,formula:`${Math.round(z)} % / 80 % visés`,src:`FC de tes sorties, ${zd} derniers jours (${fmtHM(zt)})`,w:1}); }
  else ax.push({id:'polarisation',label:'Polarisation',score:Math.round(BASE.z12/80*100),raw:`${BASE.z12} % en Z1-Z2`,formula:`${BASE.z12} % / 80 % visés`,src:BASE.src+' (importe des .fit pour l’actualiser)',w:.5});
  const ms = Object.values(S.fb).filter(f => f.mood && age(f.date) <= 7);
  if (ms.length){ const m = ms.reduce((a,f)=>a+f.mood,0)/ms.length;
    ax.push({id:'fraicheur',label:'Fraîcheur',score:Math.round((m-1)/4*100),raw:`mood ${fmtN(m)}/5`,formula:`(mood moyen - 1) / 4, sur ${ms.length} séance${ms.length>1?'s':''}`,src:'tes retours des 7 derniers jours',w:1}); }
  else ax.push({id:'fraicheur',label:'Fraîcheur',score:null,raw:'Pas de mood récent',formula:'(mood moyen - 1) / 4',src:'Valide une séance pour remplir cet axe',w:0});
  const conf = Math.round(ax.reduce((a,x)=>a+x.w,0)/ax.length*100);
  const scored = ax.filter(x=>x.score!=null);
  const strong = scored.reduce((a,x)=>x.score>a.score?x:a, scored[0]), weak = scored.reduce((a,x)=>x.score<a.score?x:a, scored[0]);
  return {ax, conf, strong, weak};
}
const scCol = s => s==null ? C.muted : s>=80 ? C.teal : s>=50 ? C.amber : C.orange;
function radar(ax){
  const cx=150, cy=150, R=100, n=ax.length, ang = i => (-90 + 360/n*i)*Math.PI/180, pt = (i,v) => [cx+R*v*Math.cos(ang(i)), cy+R*v*Math.sin(ang(i))];
  const ring = v => ax.map((_,i)=>pt(i,v).map(x=>x.toFixed(1)).join(',')).join(' ');
  const poly = ax.map((a,i)=>pt(i,(a.score||0)/100).map(x=>x.toFixed(1)).join(',')).join(' ');
  return `<svg viewBox="-40 -6 380 316" style="width:100%;max-width:360px;display:block;margin:0 auto" role="img" aria-label="Radar : ${ax.map(a=>a.label+' '+(a.score??'non mesuré')).join(', ')}">
    <polygon points="${poly}" fill="${C.teal}" fill-opacity=".2"/>
    ${[[1,.55,1.4],[2/3,.4,1.1],[1/3,.4,1.1]].map(([v,o,w])=>`<polygon points="${ring(v)}" fill="none" stroke="${C.muted}" stroke-opacity="${o}" stroke-width="${w}"/>`).join('')}
    ${ax.map((a,i)=>{ const [x,y]=pt(i,1); return `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${C.muted}" stroke-opacity=".4" stroke-width="1.1"${a.score==null?' stroke-dasharray="4 4"':''}/>`; }).join('')}
    <polygon points="${poly}" fill="none" stroke="${C.teal}" stroke-width="2.2" stroke-linejoin="round"/>
    ${ax.map((a,i)=>{ if(a.score==null) return ''; const [x,y]=pt(i,a.score/100); return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="5" fill="${scCol(a.score)}"/>`; }).join('')}
    ${ax.map((a,i)=>{ const [x,y]=pt(i,1.2); const anc = Math.abs(x-cx)<5?'middle':x>cx?'start':'end'; return `<text x="${x.toFixed(1)}" y="${(y+4).toFixed(1)}" text-anchor="${anc}" fill="${a.score==null?C.muted:C.body}" style="font:600 12.5px Inter">${a.label}${a.score==null?' ?':''}</text>`; }).join('')}
  </svg>`;
}
function Profil(){
  const P = profile(), sel = P.ax.find(a=>a.id===V.ax) || P.weak || P.ax[0], arch = ARCH[P.weak.id];
  return `<div class="pad">
    <div><div class="anton h1">Profil</div><div class="muted" style="font-size:12.5px;margin-top:5px">${esc(S.name)} · 6 axes calculés pour un marathon en ${fmtHM(S.goal.target)}</div></div>
    <div class="card"><div class="mono muted">Ton profil marathon</div>
      <div class="anton" style="font-size:34px;line-height:1.02;margin-top:8px">${arch[0]}</div>
      <p style="color:var(--body);font-size:13.5px;margin-top:8px">Au-dessus : ${P.strong.label.toLowerCase()} (${P.strong.score}). En dessous : ${P.weak.label.toLowerCase()} (${P.weak.score}). ${arch[1]}</p>
      <div class="grid2" style="margin-top:12px"><div><div class="mono muted" style="font-size:10px">Point fort</div><div class="anton" style="font-size:22px;color:${C.teal}">${P.strong.label.toUpperCase()}</div></div>
        <div><div class="mono muted" style="font-size:10px">En retrait</div><div class="anton" style="font-size:22px;color:${C.orange}">${P.weak.label.toUpperCase()}</div></div></div></div>
    <div class="card"><div class="row" style="justify-content:space-between"><div class="mono muted">Confiance du profil</div><div class="anton" style="font-size:24px">${P.conf} %</div></div>
      <div class="bar" style="background:${C.surface2};margin-top:8px"><i style="width:${P.conf}%;background:${C.teal}"></i></div>
      <p class="muted" style="font-size:12px;margin-top:8px">Part des axes mesurés avec des données récentes. Un axe repris de l'export Strava ou d'un chrono de plus de 12 mois compte pour moitié.</p></div>
    <div class="card" style="padding:14px 6px 6px">${radar(P.ax)}</div>
    <div class="grid2">${P.ax.map(a=>`<button class="axc ${a.id===sel.id?'on':''}" style="${a.id===sel.id?'border-color:'+scCol(a.score):''}" onclick="V.ax='${a.id}';render()" aria-pressed="${a.id===sel.id}">
      <i style="display:block;width:22px;height:3px;border-radius:2px;background:${scCol(a.score)}"></i><span style="font-weight:700;font-size:13px;color:var(--body);margin-top:6px;display:block">${a.label}</span>
      <span class="anton" style="font-size:32px;line-height:1.1">${a.score==null?'--':a.score}</span><span class="muted" style="font-size:11px"> /100</span>
      <span class="muted" style="display:block;font-size:11.5px">${esc(a.raw)}</span>${a.w<1&&a.w>0?`<span class="badge" style="background:${C.surface2};color:${C.muted};margin-top:6px">référence</span>`:''}</button>`).join('')}</div>
    <div class="card" style="border:1.5px solid ${scCol(sel.score)}"><div class="row" style="justify-content:space-between"><div class="anton" style="font-size:22px">${sel.label}</div>
      <span class="mono" style="color:${scCol(sel.score)}">${sel.score==null?'Non mesuré':sel.score>=80?'Au niveau':sel.score>=50?'À travailler':'Priorité'}</span></div>
      <p style="font-size:13px;color:var(--body);margin-top:8px">Calcul : ${esc(sel.formula)}</p><p class="muted" style="font-size:12px;margin-top:4px">Source : ${esc(sel.src)}</p></div>
    <button class="card row" style="text-align:left" onclick="histOpen()"><span class="kdot" style="background:${C.surface2};color:${C.text}">${ico('activity',20)}</span><span style="flex:1;min-width:0"><span style="font-weight:800;display:block">Mon historique</span><span class="muted" style="font-size:12.5px">${histS().acts.length?histS().acts.length+' sorties importées · contrôle mois par mois':'Importer mes sorties depuis Intervals.icu pour un profil complet'}</span></span>${ico('next',18)}</button>
    <button class="pill" style="background:${C.teal};color:${C.bg};padding:16px" onclick="openLayer('share',{week:curWeek().num})">${ico('share',18)} Partager ma semaine</button>
    <p class="muted" style="font-size:11px;text-align:center">Méthodes et sources : Plus › Méthodes</p>
  </div>`;
}

/* Piste "L'ascension" : une case hexagonale par semaine du plan, de S1 (en bas a gauche) a S26 (en haut).
   Couleur = ce qui a ete couru : faite (>= 50 % du volume prevu), partielle, manquee, repos, en cours, a venir. */
const HX_MOVES = ['R','R','R','R','R','UL','L','L','L','L','L','UR','R','R','R','R','UL','L','L','L','L','L'];   /* 23 semaines officielles */
const HX_W = Math.sqrt(3), HX_D = {R:[HX_W,0], L:[-HX_W,0], UR:[HX_W/2,-1.5], UL:[-HX_W/2,-1.5]};
function weekState(w){
  const t = todayIso();
  if (w.num === curWeek().num && t >= w.start) return 'cur';
  if (weekEnd(w) >= t) return 'fut';
  if (!w.km) return 'rest';
  const r = realWeek(w).km / w.km;
  return r >= .5 ? 'done' : r > 0 ? 'part' : 'miss';
}
const HX_COL = {done:[C.teal,C.teal,C.bg], part:['rgba(0,212,184,.32)',C.teal,C.text], miss:['rgba(255,77,148,.2)','rgba(255,77,148,.75)',C.pink],
  rest:['#1f2733','#2a3342',C.muted], cur:[C.orange,C.orange,C.bg], fut:['#121821','#2a3342','#7d8696']};
const HX_LABEL = {done:'faite', part:'partielle', miss:'manquée', rest:'repos', cur:'en cours', fut:'à venir'};
function hexLayout(area){
  let p = [0,0]; const pts = [[0,0]]; for (const m of HX_MOVES){ p = [p[0]+HX_D[m][0], p[1]+HX_D[m][1]]; pts.push(p); }
  const race = {}; ALL.filter(s=>s.kind==='race').forEach(s=>{ race[s.week] = s.km>40 ? '42K' : s.km>20 ? 'SEMI' : '10K'; });
  const cs = OFF.map((w,i)=>({w, x:pts[i][0], y:pts[i][1], st:weekState(w), tag:race[w.num]||null}));
  const xs = cs.map(c=>c.x), ys = cs.map(c=>c.y), x0 = Math.min(...xs)-HX_W/2, x1 = Math.max(...xs)+HX_W/2, y0 = Math.min(...ys)-1, y1 = Math.max(...ys)+1;
  const s = Math.min(area.w/(x1-x0), area.h/(y1-y0)), ox = area.x+(area.w-(x1-x0)*s)/2-x0*s, oy = area.y+(area.h-(y1-y0)*s)/2-y0*s;
  return {cs: cs.map(c=>({...c, px:ox+c.x*s, py:oy+c.y*s})), s, ox, oy};
}
const hexPts = (cx,cy,r) => [0,1,2,3,4,5].map(k=>{ const a = Math.PI/180*(60*k-90); return [cx+r*Math.cos(a), cy+r*Math.sin(a)]; });
const ptsStr = a => a.map(q=>q[0].toFixed(1)+','+q[1].toFixed(1)).join(' ');
function hexLattice(L, box, each){
  const s = L.s, r0 = Math.floor(-L.oy/(1.5*s))-1, r1 = Math.ceil((box.h-L.oy)/(1.5*s))+1;
  for (let r=r0; r<=r1; r++){ const y = L.oy+r*1.5*s, off = (((r%2)+2)%2) ? HX_W/2 : 0;
    const c0 = Math.floor(-L.ox/(HX_W*s))-1, c1 = Math.ceil((box.w-L.ox)/(HX_W*s))+1;
    for (let c=c0; c<=c1; c++) each(L.ox+(c*HX_W+off)*s, y); }
}
window.openWeek = n => { V.week = n; go('plan'); window.scrollTo && window.scrollTo(0,0); };

/* v4.20 : declarer une ou plusieurs seances non faites. Maladie ou douleur : 7 jours a 70 % a partir de demain
   (meme regle que le retour "difficile : maladie"). Les seances futures declarees sont retirees de la montre. */
window.skipPick = (k,v) => { V.sk[k] = v; render(); };
window.skipSave = () => { const c = V.sk, t = todayIso(), base = ALL.find(x => x.code === c.code); if (!base || !c.r) return toast('Choisis une raison');
  const w = PLAN[base.week-1], list = c.all ? w.sessions.filter(x => !isDone(x) && !skipOf(x) && (x.date <= t || c.r === 'maladie' || c.r === 'douleur')) : [base];
  S.skip = S.skip || {}; list.forEach(x => { S.skip[x.code] = {r:c.r, at:t}; });
  let msg = list.length > 1 ? `✓ ${list.length} séances marquées non faites` : '✓ Séance marquée non faite';
  if ((c.r === 'maladie' || c.r === 'douleur') && !S.adj.some(a => !a.off && a.why.startsWith('Déclaré') && a.to >= addDays(t,1))){
    addAdj(addDays(t,1), 7, .7, c.r === 'maladie' ? 'Déclaré : malade' : 'Déclaré : douleur'); msg += ' · 7 jours à 70 %'; }
  applyWeekPrefs(); save(); closeLayer(); toast(msg);
  if (ivCode()){ const fut = list.filter(x => x.date >= t); if (fut.length){ const st = ivState(), ids = []; st.skip = st.skip || {};
    fut.forEach(x => { st.skip[x.code] = true; if (st.sent[x.code]){ ids.push(st.sent[x.code].id); delete st.sent[x.code]; } }); save();
    if (ids.length) ivRun('del', async () => { await ivCall('delete', {ids}); save(); }).then(() => ivSyncNow()); else ivSyncNow(); } else ivSyncNow(); } };
window.skipUndo = code => { if (S.skip) delete S.skip[code]; if (ivCode()){ const st = ivState(); if (st.skip) delete st.skip[code]; } save(); render(); toast('Séance remise au plan'); };
function Skip(l){
  const s = ALL.find(x => x.code === l.code); if (!s) return '';
  if (!V.sk || V.sk.code !== s.code) V.sk = {code:s.code, r:null, all:false};
  const c = V.sk, w = PLAN[s.week-1], t = todayIso(), others = w.sessions.filter(x => x.code !== s.code && !isDone(x) && !skipOf(x));
  const chip = (on, lab, js) => `<button class="pill" style="padding:10px 14px;font-size:13.5px;background:${on?C.teal:C.surface2};color:${on?C.bg:'inherit'}" onclick="${js}">${lab}</button>`;
  const ill = c.r === 'maladie' || c.r === 'douleur';
  return `<div class="pad">${head('Séance non faite', esc(s.title)+' · '+DOW[s.day]+' '+shortDate(s.date))}
    <div class="card"><div class="mono muted">Pourquoi ?</div><div class="row" style="gap:8px;flex-wrap:wrap;margin-top:10px">${Object.entries(SKIP_R).map(([k,v]) => chip(c.r===k, v, `skipPick('r','${k}')`)).join('')}</div></div>
    ${others.length ? `<div class="card"><div class="row" style="justify-content:space-between;gap:10px"><span style="font-size:13.5px"><b>Toute la semaine</b><span class="muted" style="display:block;font-size:12px">${ill?'Aussi les séances restantes : ':'Aussi les séances passées non faites : '}${others.filter(x => ill || x.date <= t).map(x => esc(x.title)).join(', ') || 'aucune'}</span></span>${chip(c.all, c.all?'Oui':'Non', `skipPick('all',${!c.all})`)}</div></div>` : ''}
    ${ill ? `<p style="font-size:12.5px;color:${C.amber}">Tes 7 prochains jours passeront à 70 % du volume, à partir de demain. Reprends en EF seulement, après 24 h sans fièvre. Je ne suis pas médecin : consulte si ça dure.</p>` : ''}
    <button class="pill" style="background:${C.orange};color:${C.bg};padding:16px" onclick="skipSave()">Valider</button>
    <p class="muted" style="font-size:11.5px">La séance n'est pas comptée comme faite, mais elle ne te sera plus demandée. Tu peux annuler depuis son détail.</p></div>`;
}
function hexTrailSVG(area, box, id='hx'){
  const L = hexLayout(area), s = L.s;
  let out = `<defs><filter id="${id}g" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="${(s*.28).toFixed(1)}" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>`;
  hexLattice(L, box, (x,y)=>{ out += `<polygon points="${ptsStr(hexPts(x,y,s*.92))}" fill="none" stroke="#9aa3b2" stroke-opacity=".08"/>`; });
  for (const c of L.cs){ const [f,st,tc] = HX_COL[c.st], glow = c.st==='done'||c.st==='cur';
    /* v4.19.1 : chaque dalle est tactile et ouvre la semaine dans Seances */
    out += `<g style="cursor:pointer" role="button" tabindex="0" aria-label="Semaine ${wNo(c.w)}${c.tag?' · '+c.tag:''}" onclick="event.stopPropagation();openWeek(${c.w.num})"><g${glow?` filter="url(#${id}g)"`:''}${c.st==='cur'?' class="hxcur"':''}><polygon points="${ptsStr(hexPts(c.px,c.py,s*.88))}" fill="${f}" stroke="${c.tag?C.amber:st}" stroke-width="${c.tag?3:1.5}"/></g>`;
    out += `<text x="${c.px.toFixed(1)}" y="${(c.py+s*.2).toFixed(1)}" text-anchor="middle" fill="${c.tag&&c.st==='fut'?C.amber:tc}" style="font:400 ${(s*(c.tag?.48:.56)).toFixed(1)}px Anton;pointer-events:none">${c.tag||wNo(c.w)}</text></g>`; }
  return out;
}
function drawHexTrail(g, area, box){
  const L = hexLayout(area), s = L.s, poly = (pts) => { g.beginPath(); pts.forEach(([x,y],i)=> i?g.lineTo(x,y):g.moveTo(x,y)); g.closePath(); };
  g.lineWidth = 2; g.strokeStyle = 'rgba(154,163,178,.08)'; hexLattice(L, box, (x,y)=>{ poly(hexPts(x,y,s*.92)); g.stroke(); });
  for (const c of L.cs){ const [f,st,tc] = HX_COL[c.st], glow = c.st==='done'||c.st==='cur';
    g.save(); if (glow){ g.shadowColor = f; g.shadowBlur = s*.7; } poly(hexPts(c.px,c.py,s*.88)); g.fillStyle = f; g.fill(); g.restore();
    poly(hexPts(c.px,c.py,s*.88)); g.lineWidth = c.tag ? 6 : 3; g.strokeStyle = c.tag ? C.amber : st; g.stroke();
    g.fillStyle = c.tag&&c.st==='fut' ? C.amber : tc; g.font = '400 '+Math.round(s*(c.tag?.48:.56))+'px Anton'; g.textAlign = 'center'; g.fillText(String(c.tag||wNo(c.w)), c.px, c.py+s*.2); }
  g.textAlign = 'left';
}
/* ---------------- Visuel "Ma semaine" (1080 x 1920) ---------------- */
function weekShareData(n){
  const w = PLAN.find(x=>x.num===n), r = realWeek(w), done = w.sessions.filter(isDone).length;
  const zs = S.acts.filter(a=>a.zones && inWeek(a.date,w)); const zt = zs.reduce((a,x)=>a+x.zones.reduce((p,q)=>p+q,0),0);
  const moods = w.sessions.map(s=>S.fb[s.code]&&S.fb[s.code].mood).filter(Boolean);
  return {w, km:r.km, dur:r.dur, done, tot:w.sessions.length, z12: zt ? Math.round(zs.reduce((a,x)=>a+x.zones[0]+x.zones[1],0)/zt*100) : null,
    mood: moods.length ? moods.reduce((a,x)=>a+x,0)/moods.length : null};
}
async function drawShare(n){
  const img = $('#shareImg'); if (!img) return;
  try{ await Promise.all(['150px Anton','600 40px Inter','600 30px "JetBrains Mono"'].map(f=>document.fonts.load(f))); }catch(e){}
  const d = weekShareData(n), cv = document.createElement('canvas'); cv.width=1080; cv.height=1920; const g = cv.getContext('2d'), k = 1080/412;
  g.fillStyle = C.bg; g.fillRect(0,0,1080,1920);
  drawHexTrail(g, {x:60,y:210,w:960,h:840}, {w:1080,h:1100});
  g.fillStyle = C.text; g.font = '400 64px Anton'; g.fillText("L'ASCENSION", 64, 110);
  g.font = '600 30px "JetBrains Mono"'; g.fillStyle = C.muted; g.fillText('MERUN·METRAIL', 64, 158);
  let y = 1290;
  g.fillStyle = C.teal; g.fillRect(64, y-190, 70, 10);
  g.fillStyle = C.text; g.font = '400 150px Anton'; const big = d.w.pre ? 'PRÉ-SAISON' : 'SEMAINE '+wNo(d.w); g.fillText(big, 64, y);
  const sw = g.measureText(big).width; g.fillStyle = C.muted; g.font = '400 80px Anton'; if (!d.w.pre) g.fillText(' / '+NW, 64+sw, y);
  g.font = '600 32px "JetBrains Mono"'; g.fillStyle = C.teal; g.fillText(`${S.goal.name.toUpperCase()} · J-${Math.max(0,daysTo(RACE_DATE))}`, 64, y+64);
  g.fillStyle = C.muted; g.font = '600 26px "JetBrains Mono"'; g.fillText(`PRÉPA : ${Math.round(doneKm())} / ${Math.round(TOTAL_KM)} KM PARCOURUS`, 64, y+108);
  const cells = [['DISTANCE', fmtN(d.km), 'km'], ['SÉANCES', d.done+'/'+d.tot, ''], ['DURÉE', d.dur?fmtHM(d.dur):'0h00', ''],
    d.z12!=null ? ['EN Z1-Z2', d.z12+'', '%'] : ['MOOD', d.mood?fmtN(d.mood):'-', '/5']];
  cells.forEach(([l,v,u],i)=>{ const x = 64 + (i%2)*490, yy = y + 170 + Math.floor(i/2)*180;
    g.fillStyle = '#2a3342'; g.fillRect(x, yy, 440, 3);
    g.fillStyle = C.muted; g.font = '600 26px "JetBrains Mono"'; g.fillText(l, x, yy+50);
    g.fillStyle = C.text; g.font = '400 92px Anton'; g.fillText(v, x, yy+150); const vw = g.measureText(v).width;
    if (u){ g.fillStyle = C.muted; g.font = '600 34px Inter'; g.fillText(' '+u, x+vw, yy+150); } });
  g.fillStyle = C.muted; g.font = '600 26px Inter'; g.fillText(d.w.title.slice(0,52), 64, 1860);
  cv.toBlob(b => { V.shareBlob = b; if (img.src) URL.revokeObjectURL(img.src); img.src = URL.createObjectURL(b); }, 'image/png');
}
function Share({week}){
  queueMicrotask(()=>drawShare(week));
  return `<div class="pad">${head('Ma semaine', 'Story 9:16 · semaine '+week)}
    <img id="shareImg" alt="Visuel de la semaine ${week}" style="width:100%;max-width:340px;aspect-ratio:9/16;margin:0 auto;display:block;border-radius:18px;background:${C.surface}">
    <div class="row" style="gap:8px"><button class="pill" style="flex:1;background:${C.teal};color:${C.bg}" onclick="shareNow(${week})">${ico('share',16)} Partager</button>
      <button class="pill" style="flex:1;background:${C.surface}" onclick="V.shareBlob&&download(V.shareBlob,'MeRun_semaine_${week}.png')">Télécharger</button></div></div>`;
}
window.shareNow = async n => { const b = V.shareBlob; if (!b) return;
  const f = new File([b], `MeRun_semaine_${n}.png`, {type:'image/png'});
  try{ if (navigator.canShare && navigator.canShare({files:[f]})) await navigator.share({files:[f], title:'Ma semaine'}); else { download(b, f.name); toast('Partage non disponible : image téléchargée'); } }
  catch(e){ if (e.name !== 'AbortError') toast('Partage impossible'); } };

/* ---------------- Activites (ex-Suivi) ---------------- */
function Acts(){
  const d = ALL.filter(isDone);
  const acts = [
    ...d.map(s=>{ const a=actOf(s.code), fb=S.fb[s.code]; return {date:s.date,big:fmtN(a?a.km:kmOf(s))+' km',t:s.title,m:[fb?EFFORT[fb.effort]:'RPE '+S.done[s.code], fb&&fb.mood?'mood '+fb.mood+'/5':'', a&&a.hr?'FC moy '+a.hr:'', a&&a.zones?z12(a.zones)+' % Z1-Z2':''].filter(Boolean).join(' · '),c:KIND[s.kind].c,code:s.code}; }),
    ...S.acts.filter(a=>!a.code).map(a=>({date:a.date,big:fmtN(a.km)+' km',t:a.src==='intervals'?(a.name||'Sortie')+' · Intervals.icu':'Activité importée (.fit)',m:[a.dur?fmtDur(a.dur):'',a.hr?'FC moy '+a.hr:'',a.zones?z12(a.zones)+' % Z1-Z2':''].filter(Boolean).join(' · '),c:C.surface2})),
    ...S.races.map(r=>({date:r.date,big:r.time,t:r.name,m:`${r.dist} km${r.dplus?' · '+r.dplus+' m D+':''}${r.hr?' · FC moy '+r.hr:''}`,c:C.orange})),
  ].sort((a,b)=>b.date.localeCompare(a.date));
  const stat = (l,v,bg,fg=C.bg) => `<div style="background:${bg};color:${fg};border-radius:22px;padding:14px 16px"><div class="mono" style="font-size:10px;opacity:.8">${l}</div><div class="anton" style="font-size:34px">${v}</div></div>`;
  return `<div class="pad">${head('Activités')}
    <div class="grid2">${stat('Séances',d.length+'/'+ALL.length,C.teal)}${stat('Km',Math.round(doneKm()),C.orange)}${stat('Semaine',curWeek().pre?'Pré':'S'+wNo(curWeek()).padStart(2,'0'),C.surface,C.text)}${stat('PPG',S.ppgDone.length,C.pink)}</div>
    <button class="pill" style="background:${C.surface};padding:12px" onclick="V.fitTarget=null;$('#fitInput').click()">+ Importer des .fit</button>
    ${acts.length? acts.map(a=>`<div class="sess" ${a.code?`role="button" tabindex="0" onclick="openS('${a.code}')"`:''}><span class="dot" style="background:${a.c};width:10px;height:46px;border-radius:5px"></span>
      <span style="flex:1;min-width:0"><span class="muted" style="font-size:12px;display:block">${shortDate(a.date)} ${d8(a.date).getFullYear()}</span><span style="font-weight:700;display:block">${esc(a.t)}</span><span class="muted" style="font-size:12px">${esc(a.m)}</span></span>
      <span class="anton" style="font-size:20px">${esc(a.big)}</span></div>`).join('') : '<p class="muted">Aucune activité pour l\'instant.</p>'}
  </div>`;
}
function Methods(){
  const it = (t, d, src) => `<div class="card"><div style="font-weight:800">${t}</div><p style="color:var(--body);font-size:13px;margin-top:6px">${d}</p><p class="muted" style="font-size:11.5px;margin-top:6px">${src}</p></div>`;
  return `<div class="pad">${head('Méthodes', 'Comment MeRun calcule')}
    ${it('Projection de temps (Riegel)','T2 = T1 × (D2 / D1)^1,06. Sert au temps actuel, à Endurance et à Vitesse.','Riegel P.S., « Athletic Records and Human Endurance », American Scientist, 1981, 69(3), p. 285-290.')}
    ${it('Vitesse critique et allures','Allures du plan mises à l’échelle de ta VC. Calcul VC : pente de la droite distance-temps sur deux efforts maximaux.','Jones A.M. et Vanhatalo A., « The ‘Critical Power’ Concept », Sports Medicine, 2017, 47, p. 65-78.')}
    ${it('Polarisation (axe du profil)','Part du temps passé en Z1-Z2 (sous 150 bpm, SV1 du test CHU), rapportée à 80 % visés.','Seiler S. et Kjerland G.Ø., « Quantifying training intensity distribution in elite endurance athletes », Scand. J. Med. Sci. Sports, 2006, 16(1), p. 49-56. Zones : test d’effort CHU (SV1 150, SV2 170).')}
    ${it('Plan adaptatif','Maladie ou douleur : 7 jours à 70 %. Fatigue ou sommeil : 7 jours à 85 %. 2 séances difficiles sur 3 : 7 jours à 85 %. Mood ≤ 2 sur 2 des 3 dernières séances : 5 jours à 85 %. Allure, motivation ou conditions : plan inchangé. Trop facile 2 fois sur des séances clés : conseil de refaire un test, jamais de hausse automatique. Tests et courses jamais modifiés.','Règles MeRun : choix de conception prudents, ce ne sont pas des normes scientifiques. Chaque allègement est annulable.')}
    ${it('Difficulté (éclairs)','1 = endurance, 2 = lignes droites, 3 = allure marathon, 4 = seuil, semi, 10 km, 5 = VMA, tests et courses. Sortie longue de 1 h 45 ou plus : +1.','Règle MeRun, indicative.')}
    ${it('Mobilité','Routines MeRun inspirées de mouvements classiques. Passif (tenu 1 min) après la course ou le soir ; avant une séance, uniquement la routine dynamique. Les étirements n’ont pas montré d’effet protecteur contre les blessures, contrairement au renforcement : la mobilité sert au confort et à l’amplitude, pas à la prévention.','Lauersen J.B. et al., Br. J. Sports Med., 2014, 48(11), p. 871-877. Kay A.D. et Blazevich A.J., Med. Sci. Sports Exerc., 2012, 44(1), p. 154-164.')}
    ${it('Export Garmin','Fichiers workout .fit (file_id, workout, workout_step), cibles d’allure en m/s.','Garmin FIT SDK, Protocol & Profile : developer.garmin.com/fit/protocol')}
  </div>`;
}

/* ---------------- Plus ---------------- */
function Plus(){
  const tile=(k,t,bg,fg=C.bg)=>`<button class="tile" style="background:${bg};color:${fg}" onclick="openLayer('${k}')"><span class="anton" style="font-size:22px">${t}</span>${ico('arrow')}</button>`;
  return `<div class="pad">
    <div class="card row"><img src="./icons/icon-192.png" alt="" width="60" height="60" style="border-radius:18px"><div><div class="anton" style="font-size:26px">${esc(S.name)}</div>
      <div class="muted" style="font-size:12.5px">VC ${fmtN(S.vc)} km/h · FC max ${S.fcmax}</div></div></div>
    <div class="grid2">${tile('acts','Activités',C.orange)}${tile('zones','Zones FC & allure',C.teal)}${tile('methods','Méthodes',C.surface2,C.text)}${tile('reglages','Réglages',C.surface,C.text)}</div>
    <button class="card row" style="text-align:left;border:2px solid ${ivCode()?(ivWarnings().length?C.amber:C.teal):C.surface2}" onclick="openLayer('montre')"><span class="kdot" style="background:${C.teal}">${ico('activity',20)}</span><span style="flex:1;min-width:0"><span style="font-weight:800;display:block">Montre · Intervals.icu</span><span class="muted" style="font-size:12.5px">${ivCode()?(ivWarnings().length?'Réglages Intervals.icu à corriger':'Envoi des séances et retour des sorties'):'Envoyer les séances sur la Garmin sans fichier'}</span></span>${ico('next',18)}</button>
    <p class="muted" style="font-size:11px;text-align:center">MeRun-MeTrail ${APP_VERSION}</p>
  </div>`;
}

/* v4.15 : dalles des seances de la semaine en cours (accueil), meme langage visuel que les semaines */
const SX_LABEL = {done:'validée', part:'à valider', miss:'manquée', cur:"aujourd'hui", fut:'à venir'};
const sxShort = s => s.xs ? 'EF+' : ({foot:'EF',q:'Q',sl:'SL',race:'🏁',test:'Test'})[s.kind] || '·';
function sxState(s){ const t = todayIso();
  if (isDone(s)) return 'done';
  if (s.date <= t && S.acts.some(a => !a.code && a.date === s.date)) return 'part';
  if (s.date < t) return 'miss';
  return s.date === t ? 'cur' : 'fut'; }
function weekTiles(w){
  const ss = w.sessions; if (!ss.length) return '';
  const st = ss.map(sxState), n = ss.length, ok = st.filter(x=>x==='done').length, todo = st.filter(x=>x==='part').length;
  const r = 27, dx = 62, W = n*dx, H = 84;
  const hx = ss.map((s,i) => { const [f,stc,tc] = HX_COL[st[i]], cx = dx/2 + i*dx, cy = 34, glow = st[i]==='done'||st[i]==='cur';
    return `<g style="cursor:pointer" onclick="openS('${s.code}')" role="button" aria-label="${esc(s.title)}, ${DOW[s.day]} : ${SX_LABEL[st[i]]}">
      <polygon points="${ptsStr(hexPts(cx,cy,r))}" fill="${f}" stroke="${s.kind==='race'||s.kind==='test'?C.amber:stc}" stroke-width="${s.kind==='race'||s.kind==='test'?3:1.5}"${glow?` filter="url(#wtg)"`:''}/>
      <text x="${cx}" y="${cy+7}" text-anchor="middle" fill="${tc}" style="font:400 ${st[i]==='done'?22:19}px Anton">${st[i]==='done'?'✓':sxShort(s)}</text>
      <text x="${cx}" y="${H-4}" text-anchor="middle" fill="${st[i]==='cur'?C.orange:C.muted}" style="font:600 11.5px Inter">${s.day}</text></g>`; }).join('');
  return `<div class="card" style="padding:14px 14px 10px">
    <div class="row" style="justify-content:space-between"><span style="font-weight:800">Séances validées</span><span class="anton" style="font-size:24px;color:${ok===n?C.teal:C.text}">${ok}<span class="muted" style="font-size:16px">/${n}</span></span></div>
    <div class="muted" style="font-size:12px">${wLab(w)}${todo?` · <span style="color:${C.teal}">${todo} sortie${todo>1?'s':''} reçue${todo>1?'s':''} à valider</span>`:''}</div>
    <svg viewBox="0 0 ${W} ${H}" style="width:100%;max-width:${W*1.15}px;display:block;margin:10px auto 0;overflow:visible">
      <defs><filter id="wtg" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>${hx}</svg>
    <div class="row muted" style="gap:10px;font-size:11px;flex-wrap:wrap;justify-content:center;margin-top:6px">${[...new Set(st)].map(k=>`<span class="row" style="gap:5px"><i class="lg" style="background:${HX_COL[k][0]};box-shadow:inset 0 0 0 1.5px ${HX_COL[k][1]}"></i>${SX_LABEL[k]}</span>`).join('')}</div></div>`;
}

/* v4.15.2 : hexagone d'etat sur chaque carte de seance et dans le detail */
const sxIco = s => s.kind==='q'?'zap':s.kind==='sl'?'activity':s.kind==='foot'?'arrow':'target';
const sxNext = s => { const t = todayIso(), w = PLAN[s.week-1]; if (!w || s.date < t || isDone(s)) return false;
  const nx = w.sessions.filter(x => x.date >= t && !isDone(x)).sort((a,b)=>a.date.localeCompare(b.date))[0]; return !!nx && nx.code === s.code; };
function sessHex(s, xs, size, hero){ xs = xs || sxState(s); let [f,stc,tc] = HX_COL[xs]; const key = isKey(s), r = 46, c = 50;
  let ic = xs==='fut' ? (key ? C.amber : KIND[s.kind].c) : tc;
  if (hero){ ic = xs==='fut' ? C.text : xs==='miss' ? C.pink : xs==='part' ? C.teal : f; stc = xs==='fut' ? '#7d8696' : ic; f = C.bg; }
  return `<span style="position:relative;flex:none;width:${size}px;height:${size}px;display:inline-grid;place-items:center" aria-label="${SX_LABEL[xs]}">
    <svg viewBox="0 0 100 100" width="${size}" height="${size}" style="position:absolute;inset:0;overflow:visible"><polygon points="${ptsStr(hexPts(c,c,r))}" fill="${f}" stroke="${key?C.amber:stc}" stroke-width="${key?6:3}"${!hero&&(xs==='done'||xs==='cur')?` style="filter:drop-shadow(0 0 6px ${f})"`:''}/></svg>
    <span style="position:relative;color:${ic};display:grid">${ico(sxIco(s), Math.round(size*.4))}</span></span>`; }
/* Defis : objectifs derives du plan lui-meme (km et PPG planifies), pas de cibles arbitraires */
function challenges(){
  /* v4.6.1 : uniquement le plan officiel (pre-saison exclue). Si le mois en cours compte moins de 3 seances officielles
     (mois de demarrage ou de fin), le defi porte sur le mois suivant. */
  const MN=['Janvier','Février','Mars','Avril','Mai','Juin','Juillet','Août','Septembre','Octobre','Novembre','Décembre'];
  const offS = ALL.filter(s=>s.week>PRE), offP = PLAN.filter(x=>!x.pre).flatMap(x=>x.ppg), w=curWeek();
  let m=todayIso().slice(0,7);
  if (offS.filter(s=>s.date.startsWith(m)).length < 3){ const d=d8(m+'-01'); d.setMonth(d.getMonth()+1); m=iso(d).slice(0,7); }
  const mName=MN[+m.slice(5,7)-1];
  const inM = offS.filter(s=>s.date.startsWith(m));
  const blocS = offS.filter(s=>s.bloc===w.bloc), ppgM = offP.filter(p=>p.date.startsWith(m));
  const list = [];
  if (inM.length) list.push({id:'km-'+m,t:`${mName} : ${Math.round(inM.reduce((a,s)=>a+s.km,0))} km`,d:'Courir tout le volume planifié du mois.',v:inM.filter(isDone).reduce((a,s)=>a+s.km,0),goal:inM.reduce((a,s)=>a+s.km,0),u:'km',end:inM[inM.length-1].date,c:C.pink});
  if (blocS.length) list.push({id:'zero-'+w.bloc,t:`Zéro trou, bloc ${w.bloc}`,d:`Valider toutes les séances du bloc ${BLOC[w.bloc].n}.`,v:blocS.filter(isDone).length,goal:blocS.length,u:'séances',end:blocS[blocS.length-1].date,c:C.orange});
  if (ppgM.length) list.push({id:'ppg-'+m,t:`PPG 2×/sem, ${mName.toLowerCase()}`,d:'Tenir les deux PPG hebdomadaires du plan.',v:S.ppgDone.filter(x=>x.startsWith(m)).length,goal:ppgM.length,u:'PPG',end:ppgM[ppgM.length-1].date,c:C.teal});
  return list;
}
const LAYER = {
  detail: Detail, complete: Complete, manual: Manual, effort: Effort, why: Why, verdict: Verdict,
  defis(){ const cs=challenges(); const badges=[['10K','10 km','S08_Dim_race',C.teal],['21K','Semi de Paris','S22_Dim_race',C.amber],['42K','Marathon de Paris','S26_Dim_race',C.pink]];
    return `<div class="pad">${head('Défis','Calculés à partir du plan')}
    ${cs.map(c=>{ const p=Math.min(100,Math.round(c.v/c.goal*100)); return `<div class="card" style="border-radius:24px"><div class="row"><div class="zc" style="width:52px;height:52px;background:${c.c}">${p}%</div>
      <div style="flex:1"><div class="anton" style="font-size:21px">${esc(c.t)}</div><div class="muted" style="font-size:12.5px">${esc(c.d)}</div></div></div>
      <div class="bar" style="background:var(--surface-2);margin-top:12px"><i style="width:${p}%;background:${c.c}"></i></div>
      <div class="row" style="justify-content:space-between;margin-top:10px;font-size:12.5px"><span class="muted">${fmtN(c.v)} / ${fmtN(c.goal)} ${c.u} · fin ${shortDate(c.end)}</span>
      <button class="pill" style="padding:8px 14px;font-size:12.5px;background:${S.joined[c.id]?C.surface:c.c};color:${S.joined[c.id]?C.text:C.bg}" onclick="S.joined['${c.id}']=!S.joined['${c.id}'];save();render()">${S.joined[c.id]?'Quitter':'Relever le défi'}</button></div></div>`; }).join('')}
    <div class="anton" style="font-size:22px;margin-top:6px">Sommets atteints</div>
    <div class="row" style="gap:14px;flex-wrap:wrap">${S.races.map(r=>`<div style="text-align:center;width:72px"><div class="zc" style="width:64px;height:64px;margin:0 auto;background:${C.orange}">${esc(r.name.split(',')[0].slice(0,4))}</div><div class="muted" style="font-size:11px;margin-top:4px">${esc(r.name.split(',')[0])}</div></div>`).join('')}
      ${badges.map(([m,l,code,c])=>`<div style="text-align:center;width:72px;opacity:${S.done[code]!=null?1:.35}"><div class="zc" style="width:64px;height:64px;margin:0 auto;background:${c}">${m}</div><div class="muted" style="font-size:11px;margin-top:4px">${l}</div></div>`).join('')}</div></div>`; },
  zones(){
    const ZD=[['Z1 · Endurance douce',.55,.64,'#4dabf7','Récup, décrassage'],['Z2 · Endurance fondamentale',.64,.80,'#2f9e44','Le gros du volume'],['Z3 · Endurance active',.80,.95,'#94d82d','Allure marathon, tempo bas'],
      ['Z4 · Seuil (SV2/VC)',.95,1,'#f0a020','Seuil, semi et 10 km'],['Z5 · Au-dessus VC',1,1.1,'#ff6b35','VMA longue 3-5 min'],['Z6 · Vitesse',1.1,1.25,'#ff3d8a','Fractionné court, lignes']];
    const pc = b => Math.round(b/S.fcmax*100);
    const FZ=[['Z1 · Récupération','< 135','< '+pc(135)+' %','#4dabf7','Footings de récup'],['Z2 · Endurance fond.','135-150',pc(135)+'-'+pc(150)+' %','#2f9e44','Footings, sorties longues'],['Z3 · Zone grise','151-163',pc(151)+'-'+pc(163)+' %','#94d82d','À éviter hors allure marathon'],
      ['Z4 · Seuil','164-172',pc(164)+'-'+pc(172)+' %','#f0a020','Seuil, allure semi'],['Z5 · VMA','> 172','> '+pc(172)+' %','#ff6b35','VMA, fractionné court']];
    const p = s => fmtPace(3600/s);
    const b = curWeek().bloc;
    return `<div class="pad">${head('Zones','VC '+fmtN(S.vc)+' km/h · FC max '+S.fcmax)}
      <div class="seg teal">${[['pace','Allure'],['fc','FC'],['calc','Calcul VC']].map(([k,l])=>`<button class="${V.zmode===k?'on':''}" onclick="V.zmode='${k}';render()">${l}</button>`).join('')}</div>
      ${V.zmode==='pace' ? `<div>${ZD.map(z=>`<div class="zl"><div class="zc" style="background:${z[3]}">${z[0].slice(0,2)}</div><div style="flex:1"><div style="font-weight:700">${z[0].slice(5)}</div><div class="muted" style="font-size:12px">${z[4]}</div></div>
          <div style="text-align:right"><span class="anton" style="font-size:19px">${p(S.vc*z[2])}-${p(S.vc*z[1])}</span><div class="muted" style="font-size:11px">min/km</div></div></div>`).join('')}</div>
        <div class="card"><div class="mono muted">Allures du plan · bloc ${b}</div>${['EF','AM','SEMI','10K','SEUIL','VMA','VMA400'].map(z=>`<div class="field" style="padding:9px 0"><span>${ZLABEL[z]}</span><span class="anton" style="font-size:18px">${paceLabel(z,b,S.vc)}</span></div>`).join('')}
        <p class="muted" style="font-size:11.5px;margin-top:8px">Zones : % de la VC. Allures du plan : onglet Allures & FC du classeur v4 (calées pour VC 12,5), mises à l'échelle de ta VC.</p></div>`
      : V.zmode==='fc' ? `<div>${FZ.map(z=>`<div class="zl"><div class="zc" style="background:${z[3]}">${z[0].slice(0,2)}</div><div style="flex:1"><div style="font-weight:700">${z[0].slice(5)}</div><div class="muted" style="font-size:12px">${z[4]} · ${z[2]} FCM</div></div>
          <div style="text-align:right"><span class="anton" style="font-size:19px">${z[1]}</span><div class="muted" style="font-size:11px">bpm</div></div></div>`).join('')}</div>
        <p class="muted" style="font-size:12px">Bornes issues du test d'effort du CHU (SV1 150-153, SV2 170). La FC max seule ne permet pas de recalculer SV1/SV2 : à recaler après un test.</p>`
      : `<div class="card"><p style="font-size:13.5px;color:var(--body)">Deux efforts maximaux de durées différentes (par ex. 1 200 m et 3 600 m, ou 3 et 12 min). VC = pente de la droite distance-temps.</p>
        <div class="field"><span>Test 1 : distance (m)</span><input id="d1" inputmode="numeric" placeholder="1200"></div><div class="field"><span>Test 1 : temps (m:ss)</span><input id="t1" placeholder="4:10"></div>
        <div class="field"><span>Test 2 : distance (m)</span><input id="d2" inputmode="numeric" placeholder="3600"></div><div class="field"><span>Test 2 : temps (m:ss)</span><input id="t2" placeholder="14:30"></div>
        <div class="field"><span>Ou VC connue (km/h)</span><input id="vcd" inputmode="decimal" placeholder="${fmtN(S.vc)}"></div>
        <button class="pill" style="background:${C.teal};color:${C.bg};width:100%;margin-top:14px" onclick="applyVC()">Appliquer et recalculer le plan</button>
        <p class="muted" style="font-size:11.5px;margin-top:10px">Méthode : modèle distance-temps de la vitesse critique (Jones & Vanhatalo, Sports Med 2017;47:65-78). Historique : ${S.vcHist.slice(-4).reverse().map(h=>`${h.date} ${fmtN(h.vc)} (${esc(h.src)})`).join(' · ')}</p></div>`}
    </div>`; },
  nut(){
    const NUT={repos:['Repos / PPG',2000,'≈ 150 g','Jour léger : dépense ~2350, déficit 350 (plancher 1900).'],footing:['Footing',2550,'≈ 155 g','Footing EF : dépense ~3050, déficit 500. Protéines à chaque repas.'],
      qualite:['Qualité',2800,'≈ 155 g','Séance qualité : dépense ~3300, déficit 500. Recharge glucides + protéines après.'],longue:['Sortie longue',3400,'≈ 155 g','Sortie longue : dépense ~3900, déficit 500. Jamais à jeun au-delà de 1 h 30.']};
    if (!V.nut){ const s=ALL.find(x=>x.date===todayIso()); V.nut = !s?'repos':s.kind==='sl'||s.kind==='race'?'longue':s.kind==='q'||s.kind==='test'?'qualite':'footing'; }
    const n=NUT[V.nut];
    return `<div class="pad">${head('Nutrition','Base de discussion, à valider avec un professionnel')}
      <div class="grid2">${Object.entries(NUT).map(([k,v])=>`<button class="card" style="text-align:left;border-radius:20px;${V.nut===k?'outline:2px solid var(--orange)':''}" onclick="V.nut='${k}';render()"><div style="font-weight:800">${v[0]}</div><div class="muted" style="font-size:12px">${v[1]} kcal</div></button>`).join('')}</div>
      <div class="grid2"><div style="background:${C.orange};color:${C.bg};border-radius:24px;padding:16px"><div class="mono" style="font-size:10px">kcal</div><div class="anton" style="font-size:48px">${n[1]}</div></div>
        <div style="background:${C.teal};color:${C.bg};border-radius:24px;padding:16px"><div class="mono" style="font-size:10px">Protéines</div><div class="anton" style="font-size:40px">${n[2]}</div></div></div>
      <div class="card"><p style="color:var(--body)">${n[3]}</p><p class="muted" style="font-size:11.5px;margin-top:8px">Valeurs reprises de la v2.8 (déficit modéré de 500 kcal, protéines ~155 g/jour).</p></div></div>`; },
  reglages(){
    const tg=(k,l)=>`<div class="field"><span>${l}</span><button class="tgl ${S[k]?'on':''}" aria-pressed="${!!S[k]}" onclick="S.${k}=!S.${k};save();render()"></button></div>`;
    return `<div class="pad">${head('Réglages')}
      <div class="card"><div class="field"><span>Prénom</span><input value="${esc(S.name)}" onchange="S.name=this.value;save()"></div>
        <div class="field"><span>VC (km/h)</span><input inputmode="decimal" value="${fmtN(S.vc)}" onchange="setVC(this.value,'saisie')"></div>
        <div class="field"><span>FC max</span><input inputmode="numeric" value="${S.fcmax}" onchange="S.fcmax=+this.value||S.fcmax;save();render()"></div>
        <div class="field"><span>Début du plan</span><span class="muted">lun. 5 oct. 2026</span></div><div class="field" style="border:0"><span>Marathon</span><span class="muted">dim. 4 avr. 2027</span></div></div>
      <div class="card">${tg('beeps','Bips PPG')}</div>
      <button class="pill" style="background:${C.text};color:${C.bg}" onclick="exportAll()">Secours sans Intervals.icu : exporter le plan (.fit)</button>
      <button class="pill" style="background:${C.surface}" onclick="backup()">Sauvegarder mes données (.json)</button>
      <button class="pill" style="background:${C.surface}" onclick="$('#restoreIn').click()">Restaurer une sauvegarde</button><input type="file" id="restoreIn" accept=".json" hidden onchange="restore(this)">
      <button class="pill" style="color:${C.pink}" onclick="if(confirm('Effacer séances validées, retours, allègements, PPG et activités importées ?')){S.done={};S.ppgDone=[];S.mobDone=[];S.acts=[];S.fb={};S.adj=[];S.wk={};applyWeekPrefs();if(S.iv){S.iv.sent={};S.iv.lastPull=null;}save();render();toast('↺ Progression réinitialisée')}">Réinitialiser la progression</button></div>`; },
};
window.setVC = (v, src) => { const x=parseFloat(String(v).replace(',','.')); if(!(x>6&&x<25)){ toast('VC invalide'); return false; }
  S.vc=Math.round(x*10)/10; S.vcHist=S.vcHist.filter(h=>h.date!==todayIso()); S.vcHist.push({date:todayIso(),vc:S.vc,src}); save(); render(); toast('✓ VC '+fmtN(S.vc)+' km/h, allures recalculées'); return true; };
window.applyVC = () => {
  const ps = s => { s=String(s||'').trim(); if(!s) return NaN; const [m,x]=s.split(':'); return x!=null ? +m*60 + +x : +m; };
  const d1=+$('#d1').value, d2=+$('#d2').value, t1=ps($('#t1').value), t2=ps($('#t2').value);
  if (d1&&d2&&t1&&t2){ if (d2<=d1||t2<=t1) return toast('Test 2 : plus long et plus loin'); return setVC((d2-d1)/(t2-t1)*3.6,'test terrain'); }
  if ($('#vcd').value) return setVC($('#vcd').value,'saisie');
  toast('Renseigne les deux tests ou une VC');
};
window.backup = () => download(new Blob([JSON.stringify(S,null,1)],{type:'application/json'}), `merun_sauvegarde_${todayIso()}.json`);
window.restore = async el => { try{ const o=JSON.parse(await el.files[0].text()); if(!o.done) throw 0; S={...S,...o}; save(); render(); toast('✓ Données restaurées'); }catch(e){ toast('Fichier invalide'); } el.value=''; };

/* ---------------- Intervals.icu (v4.6) ----------------
   Aller : seance MeRun -> Intervals.icu (texte du Workout Builder) -> Garmin Connect -> montre.
   Retour : montre -> Garmin Connect -> Intervals.icu -> MeRun (sorties + temps par zone FC).
   L'appli ne parle qu'a la Netlify Function /api/intervals ; la cle API reste sur Netlify.
   Le code d'acces MeRun est garde dans une cle localStorage separee (hors sauvegarde de l'etat).
   Syntaxe : forum Intervals.icu, "Workout Builder Syntax Quick Guide" (2026). */
const IV_KEY = 'merun_iv_code';
const ivCode = () => { try { return localStorage.getItem(IV_KEY) || ''; } catch(e){ return ''; } };
const ivSetCode = v => { try { v ? localStorage.setItem(IV_KEY, v) : localStorage.removeItem(IV_KEY); } catch(e){} };
const ivState = () => (S.iv = S.iv || {sent:{}, lastPull:null, lastPush:null, auto:true, athlete:null});

/* Duree et distance au format du Workout Builder : "m" = minutes, "mtr" = metres */
function ivDur(t){ t=Math.round(t); const h=Math.floor(t/3600), m=Math.floor(t%3600/60), s=t%60; return (h?h+'h':'')+(m?m+'m':'')+(s?s+'s':'') || '0s'; }
const ivDist = d => d%1000===0 ? (d/1000)+'km' : Math.round(d)+'mtr';
const IV_CUE = {warmup:'Echauffement', cooldown:'Retour au calme', rest:'Recup'};
function ivTarget(z, bloc){
  if (z==='OPEN') return '';
  if (z==='EFD') return `55-${Math.round(145/S.fcmax*100)}% HR`;           // FC < 145, % de la FC max reglee dans Intervals.icu
  const r = paceRange(z, bloc, S.vc); if (!r) return '';
  return r[0]===r[1] ? `${fmtPace(r[0])}/km Pace` : `${fmtPace(r[0])}/km-${fmtPace(r[1])}/km Pace`;
}
/* v4.10.1 : seances d'endurance (EF, recup, lignes droites) pilotees a la FC, plafond 145 bpm, en % de la FC max
   reglee dans Intervals.icu. Les lignes droites n'ont pas de cible (a la sensation) : une seule sorte de cible par
   seance, le melange FC + allure vers Garmin etant recent et incomplet (forum Intervals.icu, 07/2026).
   Les seances de qualite gardent des allures partout. */
const HR_ZONES = ['EF','EFD','RECUP','LIGNES','OPEN'];
const ivHrMode = s => flatSteps(stepsOf(s), s.bloc, S.vc).every(x => HR_ZONES.includes(x.z));
const ivHrCap = () => `55-${Math.floor(145/S.fcmax*100)}% HR`;
function ivLine(st, bloc, hr, inRep){
  const amount = st.t ? ivDur(st.t) : st.d ? ivDist(st.d) : null;
  const cue = (IV_CUE[st.k] || ZLABEL[st.z] || 'Effort').replace('10 km','dix km').replace(/\d/g,'').trim();
  if (!amount) return (st.n||cue).replace(/\b\d+x\b/gi,'');                 // etape libre sans duree : simple titre, pas d'etape
  const tg = hr ? (['EF','EFD','RECUP'].includes(st.z) && !inRep ? ivHrCap() : '') : ivTarget(st.z, bloc);   // recup entre lignes : sans cible (FC encore haute)
  return `- ${cue} ${amount} ${tg}`.trim();
}
function ivDescription(s){
  const out = [], hr = ivHrMode(s);
  for (const st of stepsOf(s)){
    if (st.rep){ out.push('', `${st.rep}x`, ...st.steps.map(x=>ivLine(x, s.bloc, hr, true)), ''); }
    else out.push(ivLine(st, s.bloc, hr));
  }
  return out.join('\n').replace(/\n{3,}/g,'\n\n').trim();
}
const ivName = s => ('MeRun · '+s.title).slice(0,80);
function ivHash(str){ let h=0; for (let i=0;i<str.length;i++) h=(h*31+str.charCodeAt(i))|0; return (h>>>0).toString(36); }
const ivPayload = s => { const description = ivDescription(s); return {external_id:'merun-'+s.code, name:ivName(s), date:s.date, description, h:ivHash(s.date+'|'+ivName(s)+'|'+description)}; };
/* Statut d'une seance : null (jamais envoyee), 'ok', 'stale' (plan modifie depuis l'envoi), 'err' (Garmin a refuse) */
function ivStatus(s){ const x = ivState().sent[s.code]; if (!x) return null; if (x.err) return 'err'; return x.h===ivPayload(s).h ? 'ok' : 'stale'; }

async function ivCall(action, payload={}){
  const code = ivCode(); if (!code) throw new Error("Code d'accès non renseigné (Plus > Montre)");
  let r; try { r = await fetch('/api/intervals', {method:'POST', headers:{'content-type':'application/json','x-merun-code':code}, body:JSON.stringify({action, ...payload})}); }
  catch(e){ throw new Error('Pas de réseau'); }
  let d = null; try { d = await r.json(); } catch(e){}
  if (!r.ok) throw new Error((d && d.error) || (r.status===404 ? 'Fonction /api/intervals absente : déployer avec Netlify CLI (voir Plus > Montre)' : 'Erreur '+r.status));
  return d;
}
V.ivBusy = false;
async function ivRun(label, fn){
  if (V.ivBusy) return; V.ivBusy = label; render();
  try { return await fn(); }
  catch(e){ console.warn(e); toast('Intervals.icu : '+e.message); }
  finally { V.ivBusy = false; render(); }
}

/* Envoi : seances non faites, d'aujourd'hui ou plus tard */
const ivSendable = s => s.date >= todayIso() && !isDone(s);
async function ivPush(list, silent){
  list = list.filter(ivSendable);
  if (!list.length){ if (!silent) toast('Rien à envoyer : séances passées ou déjà faites'); return 0; }
  const by = {}; const wk = list.map(s => { const p = ivPayload(s); by[p.external_id] = {s, h:p.h}; const {h, ...w} = p; return w; });
  const d = await ivCall('push', {workouts:wk});
  const st = ivState(); let errs = 0;
  for (const e of d.events || []){ const m = by[e.external_id]; if (!m) continue;
    const err = (e.push_errors||[]).length ? (e.push_errors[0].message || e.push_errors[0].error || 'envoi Garmin refusé') : null; if (err) errs++;
    st.sent[m.s.code] = {id:e.id, h:m.h, at:new Date().toISOString(), err}; }
  st.lastPush = new Date().toISOString(); save();
  if (!silent) toast(errs ? `${list.length-errs} envoyée(s), ${errs} refusée(s) par Garmin` : `✓ ${list.length} séance(s) envoyée(s) · synchro Garmin par Intervals.icu`);
  return list.length;
}
window.ivSendOne = code => ivRun('push', () => ivPush([ALL.find(s=>s.code===code)]));
window.ivSendWeek = num => ivRun('push', () => ivPush(PLAN.find(w=>w.num===num).sessions));
window.ivSyncNow = () => { ivState().lastAuto = 0; return ivAuto(true); };
window.ivSendNext = () => ivRun('push', () => { const t=todayIso(), lim=iso(new Date(Date.now()+7*864e5)); return ivPush(ALL.filter(s=>s.date>=t && s.date<=lim)); });
window.ivRemove = code => ivRun('del', async () => { const st = ivState(), x = st.sent[code]; st.skip = st.skip || {}; st.skip[code] = true;
  if (x){ await ivCall('delete', {ids:[x.id]}); delete st.sent[code]; } save(); toast('Séance retirée de la montre (plus d\'envoi automatique)'); });
window.ivRestore = code => { const st = ivState(); if (st.skip) delete st.skip[code]; save(); ivRun('push', () => ivPush([ALL.find(s=>s.code===code)])); };
/* v4.9.2 : envoi automatique des seances des 7 prochains jours (hors seances retirees a la main) */
const IV_AHEAD = 7;
const ivDue = () => { const lim = iso(new Date(Date.now()+IV_AHEAD*864e5)), sk = ivState().skip || {};
  return ALL.filter(s => ivSendable(s) && s.date <= lim && !sk[s.code] && (!ivState().sent[s.code] || ivStatus(s)==='stale')); };

/* Retour : sorties course a pied, dedoublonnees avec les .fit deja importes */
async function ivPull(silent){
  const st = ivState(), t = todayIso();
  let from = st.lastPull ? iso(new Date(Math.max(d8(st.lastPull).getTime()-3*864e5, Date.now()-30*864e5))) : iso(new Date(Date.now()-14*864e5));
  /* v4.17 : relit les sorties des 14 derniers jours qui n'ont pas encore leur detail (bilan) */
  const need = S.acts.filter(a => a.iv && !a.det && a.date >= iso(new Date(Date.now()-14*864e5))).map(a => a.date).sort()[0];
  if (need && need < from) from = need;
  let d; try { d = await ivCall('activities', {oldest:from, newest:t}); }
  catch(e){ st.detDiag = {at:new Date().toISOString(), err:e.message}; save(); throw e; }
  let n = 0, upd = 0;
  for (const a of d.acts || []){
    if (!a.date || !(a.km>0)) continue;
    const dup = S.acts.find(x => x.iv===a.id || (x.date===a.date && Math.abs(x.km-a.km)<0.05));
    if (dup){ if (!dup.iv) dup.iv = a.id; if (dup.fix) continue; /* v4.25 : corrigee a la main, on ne l'ecrase pas */ if (!dup.zones && a.zones){ dup.zones = a.zones; upd++; } if (!dup.hr && a.hr){ dup.hr = a.hr; upd++; } if (a.det && !dup.det){ dup.det = a.det; upd++; } continue; }
    S.acts.push({date:a.date, km:a.km, dur:a.dur, hr:a.hr, zones:a.zones, det:a.det||null, iv:a.id, src:'intervals', name:a.name||null}); n++;
  }
  const ra = d.acts || []; st.detDiag = {at:new Date().toISOString(), n:ra.length, det:ra.filter(a=>a.det).length, sk:(ra.find(a=>a.sk)||{}).sk||null};
  st.lastPull = t; try { autoReprise(); autoGap(); jalCheck(); } catch(e){ console.warn('reprise', e); } save();
  const waiting = pending().filter(s => S.acts.some(a => !a.code && Math.abs(daysTo(a.date)-daysTo(s.date))<=1)).length;
  if (!silent || n) toast(n ? `✓ ${n} sortie(s) récupérée(s)${waiting?' · valide ta séance avec ton ressenti':''}` : upd ? '✓ Détails des sorties complétés' : 'Aucune nouvelle sortie');
  return n;
}
window.ivPullNow = () => ivRun('pull', () => ivPull(false));

/* Synchro automatique a l'ouverture (toutes les 3 h au plus) : recupere les sorties
   et renvoie les seances deja envoyees dont le plan a ete ajuste (allegement, etc.) */
async function ivAuto(force){
  const st = ivState(); if (!ivCode() || (!st.auto && !force) || V.ivBusy || !navigator.onLine) return;
  /* v4.14.1 : les sorties sont relues a chaque ouverture (10 min mini entre deux lectures) ;
     l'envoi des seances vers la montre reste limite a une fois toutes les 3 h. */
  const now = Date.now(), pullOk = force || !st.lastAutoPull || now - st.lastAutoPull > 10*60e3, pushOk = force || !st.lastAuto || now - st.lastAuto > 3*3600e3;
  if (!pullOk && !pushOk) return;
  st.lastAutoPull = now; if (pushOk) st.lastAuto = now; save();
  try {
    if (!st.checked || Date.now() - Date.parse(st.checked) > 864e5){ try { const d = await ivCall('ping'); st.run = d.run || null; st.checked = new Date().toISOString(); save(); } catch(e){} }
    await ivPull(true);
    setTimeout(() => { try { histAuto(); } catch(e){} }, 3000);
    if (!pushOk){ render(); return; }
    const sk = st.skip || {}, stale = ALL.filter(s => ivSendable(s) && ivStatus(s)==='stale' && !sk[s.code]);
    const due = ivDue().filter(s => !stale.includes(s)), todo = [...stale, ...due];
    if (todo.length){ await ivPush(todo, true); toast(`✓ Montre à jour : ${due.length?due.length+' nouvelle(s)':''}${due.length&&stale.length?', ':''}${stale.length?stale.length+' ajustée(s)':''}`); }
    else if (force) toast('✓ Montre déjà à jour');
    render();
  } catch(e){ console.warn('synchro auto', e); }
}
/* Apres un retour de seance ou l'annulation d'un allegement : renvoie tout de suite les seances deja envoyees que le plan a modifiees */
function ivResync(){
  if (!ivCode() || !ivState().auto) return;
  const stale = ALL.filter(s => ivSendable(s) && ivStatus(s)==='stale'); if (!stale.length) return;
  setTimeout(() => ivPush(stale, true).then(() => { toast(`✓ Montre mise à jour : ${stale.length} séance(s) ajustée(s)`); render(); }).catch(e => console.warn('resync', e)), 400);
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState==='visible') ivAuto(); });

window.ivSaveCode = async () => { const v = ($('#ivCode')||{}).value||''; ivSetCode(v.trim());
  if (!v.trim()) { render(); return toast('Code effacé'); }
  await ivRun('ping', ivCheck); };
/* Verifie la connexion et les reglages course d'Intervals.icu (allure seuil, FC max) */
async function ivCheck(){ const d = await ivCall('ping'), st = ivState();
  st.athlete = d.athlete || 'OK'; st.run = d.run || null; st.checked = new Date().toISOString(); save();
  const w = ivWarnings(); toast(w.length ? '⚠ Connecté, mais '+w.length+' réglage(s) à corriger' : '✓ Connecté, réglages Intervals.icu OK'); }
window.ivCheckNow = () => ivRun('ping', ivCheck);
const VC_PACE = () => Math.round(3600/S.vc);   // allure seuil MeRun = VC (s/km)
function ivWarnings(){ const r = ivState().run; if (!r) return [];
  const w = [];
  if (!r.thresholdPace) w.push(`<b>Allure seuil absente</b> (Settings > Course à pied > Threshold pace) : sans elle, Intervals.icu retire les allures des séances envoyées à Garmin. Mets <b>${fmtPace(VC_PACE())} /km</b> (ta VC de ${fmtN(S.vc)} km/h), puis appuie sur « Tout renvoyer ».`);
  if (r.maxHr && r.maxHr !== S.fcmax) w.push(`<b>FC max différente</b> : ${r.maxHr} dans Intervals.icu, ${S.fcmax} dans MeRun. Les séances en dénivelé visent un % de FC max : mets la même valeur des deux côtés.`);
  return w; }
window.ivResendAll = () => ivRun('push', async () => { const n = await ivPush(ALL.filter(s => ivSendable(s) && ivState().sent[s.code]), true);
  toast(n ? `✓ ${n} séance(s) supprimée(s) puis recréée(s) : lance une synchro Garmin Connect` : 'Aucune séance à venir déjà envoyée'); });

/* Ecran Plus > Montre */
function Montre(){
  const st = ivState(), on = !!ivCode(), b = V.ivBusy;
  const nSent = Object.keys(st.sent).length, stale = ALL.filter(s=>ivSendable(s)&&ivStatus(s)==='stale').length;
  const btn = (fn, label, bg, fg=C.text, dis) => `<button class="pill" style="background:${bg};color:${fg};padding:14px;width:100%${dis?';opacity:.45':''}" ${dis?'disabled':''} onclick="${fn}">${label}</button>`;
  const step = (n, t) => `<li style="margin:6px 0">${t}</li>`;
  return `<div class="pad">${head('Montre', 'Garmin via Intervals.icu')}
    <div class="card" style="border:2px solid ${on&&st.athlete?C.teal:C.surface2}">
      <div class="mono" style="color:${on&&st.athlete?C.teal:C.muted}">${on&&st.athlete?'Connecté · '+esc(String(st.athlete)):on?'Code saisi, connexion non vérifiée':'Non connecté'}</div>
      <div class="field" style="margin-top:8px"><span>Code d'accès MeRun</span><input id="ivCode" type="password" autocomplete="off" placeholder="MERUN_CODE" value="${esc(ivCode())}" style="max-width:150px"></div>
      ${btn('ivSaveCode()', b==='ping'?'Test en cours…':'Enregistrer et tester', C.teal, C.bg, !!b)}
      <p class="muted" style="font-size:11.5px;margin-top:8px">Ce code protège l'accès à ta clé Intervals.icu, qui reste sur Netlify. Il est gardé sur ce téléphone uniquement.</p></div>
    ${on && ivWarnings().length ? `<div class="card" style="border:2px solid ${C.amber}"><div class="mono" style="color:${C.amber}">Réglages Intervals.icu à corriger</div>
      ${ivWarnings().map(t=>`<p style="font-size:13px;color:var(--body);margin-top:8px">${t}</p>`).join('')}
      <div style="display:flex;flex-direction:column;gap:8px;margin-top:12px">${btn('ivCheckNow()', b==='ping'?'Vérification…':'Revérifier', C.surface2, C.text, !!b)}</div></div>` : ''}
    ${on ? `<div class="card"><div class="mono muted">Synchronisation</div>
      <div class="muted" style="font-size:12.5px;margin:6px 0 12px">${nSent} séance(s) envoyée(s)${st.lastPush?' · dernier envoi '+shortDate(st.lastPush.slice(0,10)):''}${st.lastPull?' · sorties lues le '+shortDate(st.lastPull):''}${stale?` · <b style="color:${C.amber}">${stale} à renvoyer (plan ajusté)</b>`:''}</div>
      <div style="display:flex;flex-direction:column;gap:8px">
        ${btn('ivSyncNow()', b?'Synchronisation…':'Synchroniser maintenant', C.orange, C.bg, !!b)}
        ${btn('ivPullNow()', b==='pull'?'Lecture…':'Récupérer mes sorties', C.surface2, C.text, !!b)}
        ${btn("histOpen()", 'Mon historique', C.surface2, C.text, !!b)}
        ${nSent ? btn('ivResendAll()', b==='push'?'Envoi…':'Tout renvoyer (supprime et recrée)', C.surface2, C.text, !!b) : ''}</div>
      <div class="field" style="margin-top:10px"><span>Synchro auto à l'ouverture</span><button class="tgl ${st.auto?'on':''}" aria-pressed="${!!st.auto}" onclick="ivState().auto=!ivState().auto;save();render()"></button></div>
      <p class="muted" style="font-size:11.5px">Auto, à l'ouverture de l'appli (toutes les 3 h au plus) : récupère tes sorties, envoie les séances des 7 prochains jours et renvoie celles que le plan a ajustées. « Retirer » sur une séance arrête son envoi. Les séances ne sont jamais validées automatiquement : c'est toi qui valides, avec ton ressenti et ton mood.</p></div>` : ''}
    <div class="card"><div class="mono muted">Mise en place (une fois)</div>
      <ol style="font-size:13px;color:var(--body);padding-left:18px;margin-top:8px">
        ${step(1,'Compte gratuit sur intervals.icu, puis relier Garmin Connect dans les réglages.')}
        ${step(2,'Cocher « Upload planned workouts » et « Download activities » pour Garmin.')}
        ${step(3,'Course à pied : régler l\'allure seuil (Threshold pace) à '+fmtPace(Math.round(3600/S.vc))+' /km, sinon les allures n\'arrivent pas sur la montre.')}
        ${step(3,'Régler dans Intervals.icu la même FC max que dans MeRun (Réglages, '+S.fcmax+') : les séances en dénivelé visent un % de FC max.')}
        ${step(4,'Settings > Developer Settings : générer la clé API et noter l\'athlete ID (i123456).')}
        ${step(5,'Netlify > Site configuration > Environment variables : INTERVALS_API_KEY, INTERVALS_ATHLETE_ID, MERUN_CODE.')}
        ${step(6,'Déployer avec Netlify CLI (le glisser-déposer ne publie pas la fonction), puis saisir MERUN_CODE ci-dessus.')}</ol>
      <p class="muted" style="font-size:11.5px">Ne colle jamais la clé API dans une conversation. Seules les sorties enregistrées sur un appareil Garmin remontent (celles importées de Strava arrivent vides par l'API).</p></div>
  </div>`;
}
/* Bloc "montre" dans le detail d'une seance */
function ivDetailBlock(s){
  if (!ivCode() || !ivSendable(s)) return '';
  const stt = ivStatus(s), x = ivState().sent[s.code], b = V.ivBusy, skip = (ivState().skip||{})[s.code];
  const send = iso(new Date(d8(s.date).getTime() - IV_AHEAD*864e5));
  const msg = skip ? 'Retirée de la montre à ta demande'
    : stt==='ok' ? `Sur la montre (envoyée le ${shortDate(x.at.slice(0,10))}) · mise à jour automatique si le plan change`
    : stt==='stale' ? 'Plan ajusté : renvoi automatique à la prochaine synchro'
    : stt==='err' ? 'Garmin a refusé : '+esc(x.err)
    : send > todayIso() ? `Envoi automatique à partir du ${shortDate(send)} (7 jours avant)` : 'Envoi automatique à la prochaine synchro';
  const col = skip ? C.muted : stt==='ok' ? C.teal : stt==='err' ? C.pink : stt ? C.amber : C.muted;
  return `<div class="card row" style="gap:10px;align-items:center"><span class="kdot" style="background:${C.surface2};color:${col}">${ico('activity',18)}</span>
    <span style="flex:1;min-width:0;font-size:13px"><span class="mono" style="color:${col};display:block;font-size:10px">Montre</span>${msg}</span>
    ${skip ? `<button class="pill" style="flex:none;padding:8px 12px;font-size:12px;background:${C.surface2}" ${b?'disabled':''} onclick="ivRestore('${s.code}')">Remettre</button>`
      : stt==='err' ? `<button class="pill" style="flex:none;padding:8px 12px;font-size:12px;background:${C.surface2}" ${b?'disabled':''} onclick="ivSendOne('${s.code}')">Réessayer</button>`
      : stt ? `<button class="pill" style="flex:none;padding:8px 12px;font-size:12px;background:${C.surface2}" ${b?'disabled':''} onclick="ivRemove('${s.code}')">Retirer</button>` : ''}</div>`;
}

/* ---------------- Ma semaine (v4.7) ----------------
   Choix hebdomadaires du coureur, appliques au plan de base :
     sorties : -1 (retire un footing), plan, +1 (ajoute un footing EF)
     intensite : moins (semaine a 85 %, via S.adj), normal, plus (+1 repetition sur la seance de qualite,
                 a defaut +10 % sur la sortie longue ; jamais les deux)
   Garde-fous (regles MeRun) :
     - volume de la semaine <= max(volume prevu, 110 % du volume de la semaine precedente)
     - sortie ajoutee : EF de 25 a 40 min, jamais la veille d'une seance cle, sur un jour libre a venir
     - semaines de course ou de test : ni sortie en plus, ni intensite en plus
     - seances deja faites ou passees jamais modifiees
   Les decisions (quelle seance renforcee, retiree, jour ajoute) sont figees a l'enregistrement dans S.wk,
   pour qu'une seance renforcee reste renforcee une fois faite. */
const WDAYS = ['Lun','Mar','Mer','Jeu','Ven','Sam','Dim'];
const BASE_W = PLAN.map(w => ({sessions: w.sessions.slice()}));
const r1 = x => Math.round(x*10)/10;
const sumKm = ss => ss.reduce((a,s)=>a+s.km, 0);
const baseKmOf = w => r1(sumKm(BASE_W[w.num-1].sessions));
/* v4.18 : allure EF reelle = mediane des sorties EF validees des 5 dernieres semaines restees a >= 70 % sous 150 bpm
   (3 sorties minimum). Sert a estimer les km prevus a partir de la semaine en cours : le plan est ecrit en duree. */
let EF_REAL = null;
function efRealCalc(){
  const lim = iso(new Date(Date.now()-35*864e5)), base = new Map(BASE_W.flatMap(w => w.sessions).map(x => [x.code, x])), ps = [];
  for (const a of S.acts){ if (!a.code || !a.km || a.km < 2 || !a.dur || a.date < lim) continue;
    const ss = base.get(a.code), ef = a.code.startsWith('X_') || (ss && ['EF','EFD'].includes(mainZone(ss)));
    const u = a.det && a.det.u150 != null ? a.det.u150 : null;
    if (ef && u != null && u >= 70) ps.push(a.dur / a.km); }
  if (ps.length < 3) return null;
  ps.sort((x,y) => x-y); const m = ps.length >> 1, p = ps.length % 2 ? ps[m] : (ps[m-1]+ps[m])/2;
  return {p: Math.min(480, Math.max(330, Math.round(p))), n: ps.length};
}
function estKm(s){
  if (!EF_REAL || s.kind === 'race' || !s.steps) return null;
  let km = 0;
  for (const g of flatSteps(s.steps, s.bloc, S.vc)){
    if (g.d){ km += g.d/1000; continue; }
    if (!g.sec) continue; if (g.z === 'OPEN') return null;
    let pc = ['EF','EFD'].includes(g.z) ? EF_REAL.p : g.z === 'RECUP' ? EF_REAL.p + 30 : null;
    if (!pc){ const r = paceRange(g.z, s.bloc, S.vc); if (!r) return null; pc = (r[0]+r[1])/2; }
    km += g.sec / pc; }
  return Math.round(km*2)/2;
}
const efKmPerMin = bloc => { if (EF_REAL) return 60/EF_REAL.p; const r = paceRange('EF', bloc, S.vc); return 60/((r[0]+r[1])/2); };
const padW = n => String(n).padStart(2,'0');
const wkEditable = s => s.date >= todayIso() && !isDone(s);
const wkOpen = w => !w.pre && weekEnd(w) >= todayIso();

/* Seance renforcee : +1 repetition sur le bloc principal, ou sortie longue +10 % */
function wkPlusOf(s){
  if (s.kind === 'q'){
    const i = s.steps.findIndex(x => x.rep && x.steps.some(y => y.k==='active' && !['EF','EFD','RECUP','OPEN'].includes(y.z)));
    if (i < 0) return null;
    const steps = s.steps.map((x,j) => j===i ? {...x, rep:x.rep+1} : x);
    const d0 = flatSteps(s.steps, s.bloc, S.vc).reduce((a,x)=>a+x.sec,0), d1 = flatSteps(steps, s.bloc, S.vc).reduce((a,x)=>a+x.sec,0);
    const n = s.steps[i].rep, re = new RegExp('^'+n+' ×'), bump = t => re.test(t) ? t.replace(re, (n+1)+' ×') : t+' · +1 rép.';
    return {...s, steps, km:r1(s.km*d1/d0), title:bump(s.title), name:bump(s.name)+' (+1 répétition)', mod:'plus'};
  }
  if (s.kind === 'sl'){
    let done = false;
    const steps = s.steps.map(x => { if (done || x.rep || x.k!=='active' || !x.t) return x; done = true; return {...x, t:Math.round(x.t*1.1/60)*60}; });
    if (!done) return null;
    return {...s, steps, km:r1(s.km*1.1), title:s.title+' · +10 %', name:s.name+' (+10 %)', mod:'plus'};
  }
  return null;
}
function wkExtra(w, day, min){
  return {code:`S${padW(w.num)}_${day}_ajout`, week:w.num, bloc:w.bloc, date:addDays(w.start, WDAYS.indexOf(day)), day, kind:'foot',
    name:`EF ${min} min (sortie ajoutée)`, title:`EF ${min} min`, km:r1(min*efKmPerMin(w.bloc)),
    note:'Sortie ajoutée à ta demande : vraiment facile, FC sous 145.', steps:[{n:`EF ${min} min`,k:'active',z:'EF',t:min*60}], extra:true};
}
/* Construit la semaine a partir des decisions enregistrees (aucune dependance a la date du jour) */
function wkBuild(w, p){
  let ss = BASE_W[w.num-1].sessions.slice();
  if (p && p.plus){ ss = ss.map(s => s.code===p.plus ? (wkPlusOf(s) || s) : s); }
  if (p && p.drop){ ss = ss.filter(s => s.code !== p.drop); }
  if (p && p.add){ ss.push(wkExtra(w, p.add.day, p.add.min)); }
  return ss.sort((a,b) => a.date.localeCompare(b.date));
}
/* Previsualise un choix {d,i} : decide quoi modifier et explique ce qui est refuse */
function wkPreview(w, c){
  const i0 = w.num-1, base = BASE_W[i0].sessions, prevKm = i0>0 ? PLAN[i0-1].km : 0, bKm = baseKmOf(w);
  const cap = Math.max(bKm, prevKm*1.10), hasRace = base.some(s => frozen(s));
  const prevBase = i0>0 ? r1(sumKm(BASE_W[i0-1].sessions)) : 0;
  const dec = {d:c.d, i:c.i}, why = {};
  const jump = prevKm && bKm > prevKm*1.10, jumpTxt = jump ? `Le plan monte déjà de ${Math.round((bKm/prevKm-1)*100)} % par rapport à la semaine précédente : rien de plus cette semaine.` : '';
  let ss = base.slice();
  if (c.i === 1){
    if (hasRace) why.i = 'Semaine de course ou de test : pas d\'intensité en plus.';
    else {
      const q = ss.find(s => s.kind==='q' && wkEditable(s) && wkPlusOf(s)), sl = ss.find(s => s.kind==='sl' && wkEditable(s) && wkPlusOf(s));
      const t = q || sl;
      if (!t) why.i = 'Aucune séance de qualité ou sortie longue à venir cette semaine.';
      else { const m = wkPlusOf(t); if (sumKm(ss) - t.km + m.km > cap + 0.05) why.i = jump ? jumpTxt : `Refusé : la semaine dépasserait ${fmtN(r1(cap))} km (+10 % sur la semaine précédente).`;
        else { dec.plus = t.code; ss = ss.map(s => s.code===t.code ? m : s); } }
    }
  }
  if (c.d === -1){
    const foots = ss.filter(s => s.kind==='foot' && wkEditable(s));
    if (!foots.length) why.d = 'Aucun footing à venir à retirer cette semaine.';
    else {
      const nextKey = s => { const n = ss.find(x => x.date === addDays(s.date,1)); return n && isKey(n); };
      const t = foots.find(nextKey) || foots[foots.length-1];
      dec.drop = t.code; ss = ss.filter(s => s.code !== t.code);
    }
  }
  if (c.d === 1){
    if (hasRace) why.d = 'Semaine de course ou de test : pas de sortie en plus.';
    else {
      const t = todayIso(), used = new Set(ss.map(s => s.day));
      const all = BASE_W[i0].sessions, nxt = PLAN[i0+1] ? BASE_W[i0+1].sessions : [];
      const keyOn = date => [...all, ...nxt].some(s => s.date===date && isKey(s));
      const day = ['Jeu','Lun','Sam','Mar','Mer','Ven'].find(d => { const dt = addDays(w.start, WDAYS.indexOf(d)); return !used.has(d) && dt >= t && !keyOn(addDays(dt,1)); });
      const room = cap - sumKm(ss), kpm = efKmPerMin(w.bloc), min = Math.min(40, Math.floor(room/kpm/5)*5);
      if (!day) why.d = 'Pas de jour libre à venir qui ne soit pas la veille d\'une séance clé.';
      else if (min < 25) why.d = jump ? jumpTxt : `Pas assez de marge sous ${fmtN(r1(cap))} km (+10 % sur la semaine précédente) pour un footing de 25 min.`;
      else { dec.add = {day, min}; ss.push(wkExtra(w, day, min)); ss.sort((a,b)=>a.date.localeCompare(b.date)); }
    }
  }
  return {dec, why, ss, km:r1(sumKm(ss)), bKm, prevKm:r1(prevKm), cap:r1(cap), recup: prevBase && bKm < prevBase*0.85};
}
/* Applique toutes les semaines dans l'ordre (le plafond depend de la semaine precedente) */
function applyWeekPrefs(){
  S.wk = S.wk || {};
  /* v4.18 : km prevus recales sur l'allure EF reelle, de la semaine en cours a la fin du plan */
  EF_REAL = efRealCalc(); const t0 = todayIso();
  BASE_W.forEach((bw, i) => { const w = PLAN[i]; if (w.pre || weekEnd(w) < t0) return;
    bw.sessions = bw.sessions.map(x => { const k0 = x.km0 ?? x.km, k = estKm({...x, km:k0}); return {...x, km0:k0, km: k ?? k0}; }); });
  const mv = S.mv || {};
  PLAN.forEach((w,i) => { w.sessions = w.pre ? BASE_W[i].sessions.slice() : wkBuild(w, S.wk[w.num]);
    /* v4.10 : seances deplacees a la main (S.mv : code -> nouvelle date, dans la meme semaine) */
    w.sessions = w.sessions.map(s => mv[s.code] && mv[s.code] !== s.date ? {...s, date:mv[s.code], day:WDAYS[(d8(mv[s.code]).getDay()+6)%7], movedFrom:s.date} : s).sort((a,b)=>a.date.localeCompare(b.date));
    xsApply(w);
    w.km = r1(sumKm(w.sessions)); });
  ALL.length = 0; ALL.push(...PLAN.flatMap(w => w.sessions));
  TOTAL_KM = OFF.reduce((a,w)=>a+w.km, 0); calcMiles();
}
const wkSummary = w => { const p = (S.wk||{})[w.num]; if (!p) return '';
  return [p.d===1&&p.add?'+1 sortie':p.d===-1&&p.drop?'-1 sortie':'', p.i===1&&p.plus?'intensité +':p.i===-1?'semaine allégée':''].filter(Boolean).join(' · '); };

window.wkOpenSet = num => { const p = (S.wk||{})[num] || {}; V.wkc = {d:p.d||0, i:p.i||0}; openLayer('wkset', {week:num}); };
window.wkPick = (k, v) => { V.wkc[k] = v; render(); };
window.wkSave = num => {
  const w = PLAN.find(x => x.num===num);
  /* la previsualisation part du plan de base de la semaine et du volume deja resolu de la semaine precedente */
  const pv = wkPreview(w, V.wkc), dec = pv.dec, before = new Set(w.sessions.map(s=>s.code));
  S.wk = S.wk || {}; delete S.wk[num];
  if (dec.d || dec.i) S.wk[num] = {...dec, at:new Date().toISOString()};
  S.adj = S.adj.filter(a => a.id !== 'wk-'+num);
  if (dec.i === -1){ const from = todayIso() > w.start ? todayIso() : w.start; S.adj.push({id:'wk-'+num, from, to:weekEnd(w), f:0.85, why:'Ton choix : semaine plus légère'}); }
  applyWeekPrefs(); save(); if (V.layers.length) closeLayer(); else render();
  const gone = [...before].filter(c => !ALL.some(s => s.code===c));
  toast('✓ Semaine '+wNo(w)+' ajustée · '+fmtN(w.km)+' km');
  wkSyncWatch(w, gone);
};
/* Montre : retire les seances supprimees deja envoyees ; si la semaine etait deja sur la montre, renvoie tout */
function wkSyncWatch(w, gone){
  if (!ivCode()) return;
  const st = ivState(), ids = gone.map(c => st.sent[c] && st.sent[c].id).filter(Boolean);
  const wasSent = w.sessions.some(s => st.sent[s.code]) || ids.length;
  ivRun('push', async () => {
    if (ids.length){ await ivCall('delete', {ids}); gone.forEach(c => delete st.sent[c]); save(); }
    if (wasSent){ const n = await ivPush(w.sessions, true); if (n) toast(`✓ Montre mise à jour : semaine ${wNo(w)}`); }
  });
}

function WkSet(l){
  const w = PLAN.find(x => x.num===l.week); if (!w || !V.wkc) return '';
  const pv = wkPreview(w, V.wkc);
  const seg = (k, opts) => `<div class="seg teal">${opts.map(([v,lab])=>`<button class="${V.wkc[k]===v?'on':''}" onclick="wkPick('${k}',${v})">${lab}</button>`).join('')}</div>`;
  const nb = BASE_W[w.num-1].sessions.length;
  const delta = pv.prevKm ? Math.round((pv.km/pv.prevKm-1)*100) : null;
  const tag = s => s.extra ? `<span class="badge" style="background:rgba(0,212,184,.16);color:${C.teal}">ajoutée</span>` : s.mod==='plus' ? `<span class="badge" style="background:rgba(255,107,53,.16);color:${C.orange}">renforcée</span>` : '';
  const dropped = BASE_W[w.num-1].sessions.find(s => s.code===pv.dec.drop);
  const warn = (t) => `<p style="font-size:12.5px;color:${C.amber};margin-top:8px">${t}</p>`;
  return `<div class="pad">${head('Ma semaine', wLab(w)+' · '+shortDate(w.start)+' → '+shortDate(weekEnd(w)))}
    <div class="card"><div class="mono muted">Sorties</div><div style="margin-top:10px">${seg('d', [[-1,'−1'],[0,'Plan ('+nb+')'],[1,'+1']])}</div>
      ${pv.why.d ? warn(pv.why.d) : V.wkc.d===1 ? `<p class="muted" style="font-size:12.5px;margin-top:8px">Footing EF facile, jamais la veille d'une séance clé.</p>` : V.wkc.d===-1&&dropped ? `<p class="muted" style="font-size:12.5px;margin-top:8px">Retire : ${esc(dropped.title)} (${DOW[dropped.day]}).</p>` : ''}</div>
    <div class="card"><div class="mono muted">Intensité</div><div style="margin-top:10px">${seg('i', [[-1,'Moins'],[0,'Normal'],[1,'Plus']])}</div>
      ${pv.why.i ? warn(pv.why.i) : V.wkc.i===1 ? `<p class="muted" style="font-size:12.5px;margin-top:8px">Une seule séance renforcée : +1 répétition sur la qualité, ou +10 % sur la sortie longue. Les footings ne bougent pas.</p>` : V.wkc.i===-1 ? `<p class="muted" style="font-size:12.5px;margin-top:8px">Durées et répétitions à 85 %, tests et courses inchangés. Annulable depuis le bandeau du plan.</p>` : ''}</div>
    ${pv.recup && (V.wkc.d===1||V.wkc.i===1) ? `<div class="card" style="border:2px solid ${C.amber}"><div style="font-size:13px">Semaine de récupération prévue (${fmtN(pv.bKm)} km contre ${fmtN(r1(sumKm(BASE_W[w.num-2].sessions)))} la semaine d'avant) : en ajouter va contre le plan. À faire seulement si tu es vraiment frais.</div></div>` : ''}
    <div class="card"><div class="row" style="justify-content:space-between"><div class="mono muted">Résultat</div><div class="anton" style="font-size:24px">${fmtN(pv.km)} km</div></div>
      <div class="muted" style="font-size:12px;margin-top:2px">Prévu ${fmtN(pv.bKm)} km · semaine précédente ${fmtN(pv.prevKm)} km${delta!==null?` · ${delta>=0?'+':''}${delta} %`:''} · plafond ${fmtN(pv.cap)} km</div>
      <div style="display:flex;flex-direction:column;gap:6px;margin-top:10px">${pv.ss.map(s=>`<div class="row" style="justify-content:space-between;gap:8px;font-size:13.5px"><span style="min-width:0"><b>${DOW[s.day]}</b> ${esc(s.title)} ${tag(s)}</span><span class="muted" style="flex:none">${fmtN(s.km)} km</span></div>`).join('')}
        ${dropped?`<div class="row" style="justify-content:space-between;font-size:13.5px;opacity:.5"><s><b>${DOW[dropped.day]}</b> ${esc(dropped.title)}</s><span>retirée</span></div>`:''}</div></div>
    <button class="pill" style="background:${C.orange};color:${C.bg};padding:16px" onclick="wkSave(${w.num})">Enregistrer${ivCode()?' et mettre la montre à jour':''}</button>
    <p class="muted" style="font-size:11.5px">Règles MeRun : la semaine ne dépasse jamais son volume prévu ou +10 % sur la semaine précédente (le plus grand des deux). Une hausse de plus de 30 % en deux semaines a été associée à davantage de blessures chez des coureurs débutants (Nielsen et al., JOSPT 2014). Tes retours de séance peuvent toujours alléger la semaine ensuite.</p>
  </div>`;
}

/* ---------------- Deplacer une seance (v4.10) ----------------
   Dans la meme semaine, vers aujourd'hui ou plus tard. Si le jour choisi est occupe, la seance qui l'occupe
   glisse au prochain jour libre de la semaine (refuse s'il n'y en a pas, ou si elle est faite, test ou course). */
function mvPlan(code, to){
  const s = ALL.find(x => x.code===code), w = PLAN[s.week-1];
  const occ = d => w.sessions.find(x => x.date===d && x.code!==code);
  const res = {moves:{[code]:to}, why:null, bumped:null};
  const o = occ(to);
  if (o){
    if (isDone(o) || frozen(o)) { res.why = `${DOW[o.day]} est déjà pris par « ${o.title} » (${isDone(o)?'faite':'test ou course'}).`; return res; }
    let d;
    /* le jour libere par la seance deplacee devient libre */
    d = addDays(to, 1); while (d <= weekEnd(w) && w.sessions.some(x => x.date===d && x.code!==code && x.code!==o.code)) d = addDays(d, 1);
    if (d > weekEnd(w)) { res.why = `Pas de jour libre après ${DOW[o.day]} pour décaler « ${o.title} » dans cette semaine.`; return res; }
    res.moves[o.code] = d; res.bumped = {o, d};
  }
  return res;
}
window.mvOpen = code => { V.mvTo = null; openLayer('move', {code}); };
window.mvPick = d => { V.mvTo = d; render(); };
window.mvSave = code => {
  const plan = mvPlan(code, V.mvTo); if (plan.why) return toast(plan.why);
  S.mv = S.mv || {}; const st = ivCode() ? ivState() : null, ids = [];
  for (const [c, d] of Object.entries(plan.moves)){
    const cur = ALL.find(x => x.code===c), base = cur.movedFrom || cur.date;
    if (d === base) delete S.mv[c]; else S.mv[c] = d;
    if (st && st.sent[c]) { ids.push(st.sent[c].id); delete st.sent[c]; }
  }
  applyWeekPrefs(); save(); if (V.layers.length) closeLayer(); else render();
  toast('✓ Séance déplacée'+(plan.bumped?` · « ${plan.bumped.o.title} » passe au ${DOW[WDAYS[(d8(plan.bumped.d).getDay()+6)%7]]} ${shortDate(plan.bumped.d)}`:''));
  if (st) ivRun('push', async () => { if (ids.length) await ivCall('delete', {ids}); save(); }).then(() => ivSyncNow());
};
window.mvReset = code => { const s = ALL.find(x => x.code===code); if (!s || !s.movedFrom) return; V.mvTo = s.movedFrom; mvSave(code); };
function Move(l){
  const s = ALL.find(x => x.code===l.code); if (!s) return '';
  const w = PLAN[s.week-1], t = todayIso(), from = t > w.start ? t : w.start, days = [];
  for (let d = from; d <= weekEnd(w); d = addDays(d, 1)) days.push(d);
  const plan = V.mvTo ? mvPlan(s.code, V.mvTo) : null;
  const dl = d => DOW[WDAYS[(d8(d).getDay()+6)%7]]+' '+shortDate(d);
  return `<div class="pad">${head('Déplacer', esc(s.title)+' · prévue '+dl(s.date))}
    <div class="card"><div class="mono muted">Nouveau jour (même semaine)</div>
      <div style="display:flex;flex-direction:column;gap:6px;margin-top:10px">${days.map(d => { const o = w.sessions.find(x => x.date===d), me = o && o.code===s.code, on = V.mvTo===d;
        return `<button class="row" style="justify-content:space-between;padding:12px 14px;border-radius:16px;background:${on?C.teal:'var(--surface-2)'};color:${on?C.bg:'inherit'};${me?'opacity:.45':''}" ${me?'disabled':''} onclick="mvPick('${d}')"><b>${dl(d)}${d===t?' · aujourd\'hui':''}</b><span style="font-size:12.5px;${on?'':'color:var(--muted)'}">${me?'jour actuel':o?esc(o.title):'libre'}</span></button>`; }).join('')}</div></div>
    ${plan ? plan.why ? `<div class="card" style="border:2px solid ${C.amber}"><p style="font-size:13px">${esc(plan.why)}</p></div>`
      : `<div class="card"><p style="font-size:13px;color:var(--body)">« ${esc(s.title)} » passe au <b>${dl(V.mvTo).replace(/\.$/,'')}</b>.${plan.bumped?` « ${esc(plan.bumped.o.title)} » glisse au <b>${dl(plan.bumped.d).replace(/\.$/,'')}</b>.`:''}${ivCode()?' La montre sera mise à jour.':''}</p></div>
        <button class="pill" style="background:${C.orange};color:${C.bg};padding:16px" onclick="mvSave('${s.code}')">Déplacer</button>` : ''}
    ${s.movedFrom ? `<button class="pill" style="background:${C.surface2};padding:13px" onclick="mvReset('${s.code}')">Remettre au jour prévu (${dl(s.movedFrom)})</button>` : ''}
    <p class="muted" style="font-size:11.5px">Évite d'enchaîner deux séances dures : une séance clé la veille d'une autre séance clé fatigue plus que prévu.</p></div>`;
}

/* ---------------- Sortie en plus (v4.14) ----------------
   Le coureur ajoute librement une sortie EF (ex. avec des amis) : jour, duree, montre ou non, et
   eventuellement a la place du footing prevu ce jour-la. Pas de refus : seulement des alertes
   (plafond de volume MeRun, veille de seance cle, semaine de course). Stockage : S.xs = [{id,date,min,rep,lab}].
   Une sortie hors plan deja recuperee de la montre peut aussi etre rattachee ("compter comme sortie en plus"). */
const xsId = () => Date.now().toString(36)+Math.random().toString(36).slice(2,6);
const xsWeek = date => PLAN.find(w => date >= w.start && date <= weekEnd(w));
const xsMin = m => m >= 60 ? Math.floor(m/60)+' h'+(m%60?' '+String(m%60).padStart(2,'0'):'') : m+' min';
function xsSession(x){ const w = xsWeek(x.date); if (!w) return null; const day = WDAYS[(d8(x.date).getDay()+6)%7];
  return {code:'X_'+x.id, week:w.num, bloc:w.bloc, date:x.date, day, kind:'foot', name:`EF ${xsMin(x.min)}${x.lab?' · '+x.lab:''} (sortie en plus)`,
    title:`EF ${xsMin(x.min)}${x.lab?' · '+x.lab:''}`, km:x.km ? r1(x.km) : r1(x.min*efKmPerMin(w.bloc)),
    note:'Sortie ajoutée par toi. En groupe, l\'allure monte vite : reste sous 145 bpm, quitte à laisser filer les autres ou à proposer un rythme où tout le monde parle.',
    steps:[{n:`EF ${x.min} min`,k:'active',z:'EF',t:x.min*60}], extra:true, xs:x.id}; }
function xsApply(w){ const xs = (S.xs||[]).filter(x => x.date >= w.start && x.date <= weekEnd(w)); if (!xs.length) return;
  const rep = new Set(xs.map(x => x.rep).filter(Boolean));
  w.sessions = w.sessions.filter(s => !rep.has(s.code) || isDone(s)).concat(xs.map(xsSession).filter(Boolean)).sort((a,b)=>a.date.localeCompare(b.date)); }
/* Previsualisation : volume, plafond et alertes */
function xsCheck(w, date, min, rep, realKm){
  const i0 = w.num-1, prevKm = i0>0 ? PLAN[i0-1].km : 0, cap = Math.max(baseKmOf(w), prevKm*1.10), kpm = efKmPerMin(w.bloc);
  const km = realKm > 0 ? r1(realKm) : r1(min*kpm), repS = rep && w.sessions.find(s => s.code===rep);
  const after = r1(sumKm(w.sessions) - (repS ? repS.km : 0) + km), warn = [];
  if (after > cap + 0.05){ const room = cap - (sumKm(w.sessions) - (repS ? repS.km : 0)), mx = Math.floor(room/kpm/5)*5;
    warn.push(`La semaine passe à ${fmtN(after)} km${prevKm?` (${after>=prevKm?'+':''}${Math.round((after/prevKm-1)*100)} % sur le prévu de la semaine précédente)`:''}, au-dessus du plafond MeRun de ${fmtN(r1(cap))} km. Ponctuellement, ça passe si c'est vraiment facile${mx>=20?` ; pour rester dans le cadre : ${mx} min max`:''}.`); }
  const next = ALL.find(s => s.date === addDays(date, 1) && isKey(s));
  if (next) warn.push(`Demain : ${next.title}. Une sortie en plus la veille d'une séance clé la rend plus dure : très facile ou plus courte.`);
  const prev = ALL.find(s => s.date === addDays(date, -1) && isKey(s));
  if (prev) warn.push(`Hier : ${prev.title}. Lendemain de séance clé : footing de récupération, pas plus.`);
  if (w.sessions.some(s => frozen(s))) warn.push('Semaine de test ou de course : garde de la fraîcheur.');
  const same = w.sessions.filter(s => s.date===date && s.code!==rep && !s.xs);
  if (same.length && !repS) warn.push(`Tu as déjà « ${same[0].title} » ce jour-là : ça fera deux sorties dans la journée.`);
  return {km, after, cap:r1(cap), warn};
}
window.xsOpen = num => { const w = PLAN.find(x => x.num===num), t = todayIso();
  V.xs = {date: t >= w.start && t <= weekEnd(w) ? t : w.start, min:60, rep:null, watch:true, lab:'entre potes'}; openLayer('xsadd', {week:num}); };
window.xsPick = (k, v) => { V.xs[k] = v; if (k==='date'){ V.xs.rep = null; if (v > todayIso()) V.xs.done = false; } render(); };
/* v4.24 : sortie deja courue, on saisit le temps et la distance reels */
/* 1:40 = 1 h 40 (une sortie de moins de 10 min n'a pas de sens) ; 45:30 = 45 min 30 ; 1h40 ; 100 = 100 min */
const xsDur = v => { v = String(v||'').trim().toLowerCase().replace(/\s/g,''); if (!v) return NaN;
  const h = v.match(/^(\d+)h(\d{0,2})$/); if (h) return +h[1]*3600 + (+h[2]||0)*60;
  const p = v.split(':').map(Number); if (p.some(isNaN)) return NaN;
  return p.length===3 ? p[0]*3600+p[1]*60+p[2] : p.length===2 ? (p[0] < 10 ? p[0]*3600+p[1]*60 : p[0]*60+p[1]) : p[0]*60; };
window.xsReal = () => { const c = V.xs, dv = ($('#xsDur')||{}).value, kv = ($('#xsKm')||{}).value, hv = ($('#xsHr')||{}).value;
  if (dv != null) c.durTxt = dv; if (kv != null) c.kmTxt = kv; if (hv != null) c.hrTxt = hv;
  const dur = xsDur(c.durTxt), km = parseFloat(String(c.kmTxt||'').replace(',','.')), hr = parseInt(c.hrTxt,10);
  c.dur = dur > 0 ? dur : null; c.km = km > 0 && km < 100 ? Math.round(km*100)/100 : null; c.hr = hr > 60 && hr < 230 ? hr : null;
  if (c.dur) c.min = Math.max(5, Math.round(c.dur/60)); };
window.xsSave = num => {
  const w = PLAN.find(x => x.num===num), c = V.xs, id = xsId();
  if (c.done){ xsReal(); if (!c.dur) return toast('Durée invalide (ex. 1:40 ou 100)'); if (!c.km) return toast('Distance invalide'); }
  S.xs = S.xs || []; S.xs.push({id, date:c.date, min:c.min, rep:c.rep||null, lab:(c.lab||'').trim().slice(0,30), ...(c.done ? {km:c.km} : {})});
  const st = ivCode() ? ivState() : null, code = 'X_'+id, ids = [];
  if (st){ if (!c.watch || c.done || c.date < todayIso()){ st.skip = st.skip || {}; st.skip[code] = true; }
    if (c.rep && st.sent[c.rep]){ ids.push(st.sent[c.rep].id); delete st.sent[c.rep]; } }
  if (c.done){ applyWeekPrefs(); save();
    /* on enchaine directement sur le ressenti (comme une seance validee), avec les donnees saisies */
    V.flow = {code, effort:null, reasons:[], mood:null, note:'', chrono:null, km:c.km, dur:c.dur, hr:c.hr, zones:null, src:'manuel', date:c.date};
    V.layers[V.layers.length-1] = {k:'effort'}; render(); toast('✓ Sortie ajoutée · '+fmtN(w.km)+' km cette semaine · donne ton ressenti');
    if (st && ids.length) ivRun('push', async () => { await ivCall('delete', {ids}); save(); });
    return; }
  applyWeekPrefs(); save(); closeLayer(); toast('✓ Sortie ajoutée · '+fmtN(w.km)+' km cette semaine');
  if (st) ivRun('push', async () => { if (ids.length) await ivCall('delete', {ids}); save(); }).then(() => { if (c.watch && c.date >= todayIso()) ivSyncNow(); });
};
window.xsDel = code => { const s = ALL.find(x => x.code===code); if (!s || !s.xs) return;
  S.xs = (S.xs||[]).filter(x => x.id !== s.xs); delete S.done[code]; delete S.fb[code]; S.acts.forEach(a => { if (a.code===code) delete a.code; });
  const st = ivCode() ? ivState() : null, x = st && st.sent[code];
  applyWeekPrefs(); save(); closeLayer(); toast('Sortie retirée');
  if (x) ivRun('del', async () => { await ivCall('delete', {ids:[x.id]}); delete st.sent[code]; save(); }).then(() => ivSyncNow());
};
/* Rattache une sortie hors plan (deja faite) comme sortie en plus */
window.xsAttach = i => { const a = S.acts[i]; if (!a || a.code) return; const w = xsWeek(a.date); if (!w) return toast('Hors des dates du plan');
  const id = xsId(), min = Math.max(5, Math.round((a.dur || a.km/efKmPerMin(w.bloc)*60)/60));
  S.xs = S.xs || []; S.xs.push({id, date:a.date, min, rep:null, lab:'hors plan'});
  const code = 'X_'+id; a.code = code; S.done[code] = 3; if (ivCode()){ const st = ivState(); st.skip = st.skip || {}; st.skip[code] = true; }
  applyWeekPrefs(); save(); render(); toast('✓ Comptée comme sortie en plus · valide-la pour ajouter ton ressenti'); };
function XsAdd(l){
  const w = PLAN.find(x => x.num===l.week), c = V.xs; if (!w || !c) return '';
  const t = todayIso(), days = []; for (let d = w.start; d <= weekEnd(w); d = addDays(d, 1)) days.push(d);
  const dl = d => DOW[WDAYS[(d8(d).getDay()+6)%7]]+' '+shortDate(d);
  const foots = w.sessions.filter(s => s.date===c.date && s.kind==='foot' && !isDone(s) && !s.xs);
  const real = c.date <= t && c.done, ck = xsCheck(w, c.date, c.min, c.rep, real ? c.km : null), past = c.date < t;
  const chip = (on, lab, js) => `<button class="pill" style="padding:9px 13px;font-size:13px;background:${on?C.teal:C.surface2};color:${on?C.bg:'inherit'}" onclick="${js}">${lab}</button>`;
  return `<div class="pad">${head('Sortie en plus', wLab(w)+' · footing EF libre')}
    <div class="card"><div class="mono muted">Jour</div>
      <div class="row" style="gap:6px;flex-wrap:wrap;margin-top:10px">${days.map(d => { const o = w.sessions.filter(s => s.date===d).length;
        return chip(c.date===d, `${DOW[WDAYS[(d8(d).getDay()+6)%7]]} ${d8(d).getDate()}${d===t?' · auj.':''}${o?' ·'+'•'.repeat(o):''}`, `xsPick('date','${d}')`); }).join('')}</div>
      <div class="muted" style="font-size:11.5px;margin-top:8px">• = séance déjà prévue ce jour-là${past?' · jour passé : pas d\'envoi sur la montre':''}</div></div>
    ${c.date <= t ? `<div class="card"><div class="mono muted">Déjà courue ?</div>
      <div class="row" style="gap:6px;margin-top:10px">${chip(!c.done, 'Pas encore', "xsPick('done',false)")}${chip(!!c.done, 'Oui, je saisis mes données', "xsPick('done',true)")}</div>
      ${c.done ? `<div class="field" style="margin-top:10px"><label for="xsDur">Temps (h:mm ou min)</label><input id="xsDur" inputmode="text" value="${esc(c.durTxt||'')}" placeholder="1:40:00" onchange="xsReal();setTimeout(render,0)"></div>
        <div class="field"><label for="xsKm">Distance (km)</label><input id="xsKm" inputmode="decimal" value="${esc(c.kmTxt||'')}" placeholder="14,2" onchange="xsReal();setTimeout(render,0)"></div>
        <div class="field" style="border:0"><label for="xsHr">FC moyenne (option)</label><input id="xsHr" inputmode="numeric" value="${esc(c.hrTxt||'')}" placeholder="bpm" onchange="xsReal()"></div>
        ${c.dur && c.km ? `<div class="muted" style="font-size:12px;margin-top:4px">${fmtHMS(c.dur)} · ${fmtN(c.km)} km · ${fmtPace(Math.round(c.dur/c.km))}/km</div>` : ''}` : ''}</div>` : ''}
    ${real ? '' : `<div class="card"><div class="mono muted">Durée</div>
      <div class="row" style="gap:6px;flex-wrap:wrap;margin-top:10px">${[30,45,60,75,90,105,120].map(m => chip(c.min===m, m+' min', `xsPick('min',${m})`)).join('')}</div>
      <div class="muted" style="font-size:12px;margin-top:8px">≈ ${fmtN(ck.km)} km à allure EF · FC sous 145</div></div>`}
    ${foots.length ? `<div class="card"><div class="mono muted">Footing prévu ce jour-là</div><div style="font-size:13px;margin:6px 0 10px;color:var(--body)">${esc(foots[0].title)} (${fmtN(foots[0].km)} km)</div>
      <div class="row" style="gap:6px">${chip(!c.rep, 'Je fais les deux', "xsPick('rep',null)")}${chip(c.rep===foots[0].code, 'Elle le remplace', `xsPick('rep','${foots[0].code}')`)}</div></div>` : ''}
    <div class="card"><div class="mono muted">Nom (facultatif)</div>
      <input value="${esc(c.lab||'')}" maxlength="30" oninput="V.xs.lab=this.value" placeholder="entre potes" style="width:100%;margin-top:8px;padding:11px 13px;border-radius:12px;border:0;background:var(--surface-2);color:inherit;font:inherit"></div>
    ${ivCode() && !past && !real ? `<div class="card row" style="justify-content:space-between"><span style="font-size:13.5px"><b>Sur la montre</b><span class="muted" style="display:block;font-size:12px">Séance EF avec alerte FC 145</span></span>${chip(c.watch, c.watch?'Oui':'Non', `xsPick('watch',${!c.watch})`)}</div>` : ''}
    <div class="card"><div class="row" style="justify-content:space-between"><div class="mono muted">Semaine</div><div class="anton" style="font-size:24px">${fmtN(ck.after)} km</div></div>
      <div class="muted" style="font-size:12px;margin-top:2px">Avant : ${fmtN(w.km)} km · plafond MeRun ${fmtN(ck.cap)} km</div>
      ${ck.warn.map(x => `<p style="font-size:12.5px;color:${C.amber};margin-top:8px">${esc(x)}</p>`).join('') || `<p class="muted" style="font-size:12.5px;margin-top:8px;color:${C.teal}">Dans le cadre du plan.</p>`}</div>
    <button class="pill" style="background:${C.orange};color:${C.bg};padding:16px" onclick="xsSave(${w.num})">${real ? 'Ajouter et donner mon ressenti' : 'Ajouter la sortie'}</button>
    <p class="muted" style="font-size:11.5px">Pas de refus ici : c'est ta décision. Le plafond MeRun (volume prévu ou +10 % sur la semaine précédente) sert de repère ; les hausses brutales de volume sont associées à plus de blessures (Nielsen et al., JOSPT 2014).</p></div>`;
}

/* ---------------- Historique Intervals.icu (v4.9) ----------------
   Import mois par mois (une requete par mois : limite Netlify de 60 s par appel) des sorties course a pied,
   avec zones FC (bornes CHU) et meilleurs segments 5 / 10 / 21,1 / 42,2 km calcules sur les flux.
   Stocke a part dans S.hist : n'entre ni dans le plan, ni dans la piste, ni dans les defis. Sert au profil. */
const HD = {'5':[5,'5 km'], '10':[10,'10 km'], '21':[21.0975,'Semi'], '42':[42.195,'Marathon']};
const histCovers = days => { const h = (S.hist||{}); return !!(h.from && h.acts && h.acts.length && (d8(todayIso())-d8(h.from))/864e5 >= days); };
const histS = () => (S.hist = S.hist || {from:null, at:null, acts:[], months:{}, excl:{}});
const monthsFrom = from => { const out=[]; const d=d8(from.slice(0,7)+'-01'), end=todayIso().slice(0,7);
  while (iso(d).slice(0,7) <= end){ out.push(iso(d).slice(0,7)); d.setMonth(d.getMonth()+1); } return out; };
const lastDay = m => { const d=d8(m+'-01'); d.setMonth(d.getMonth()+1); d.setDate(0); return iso(d); };
/* Toutes les sorties connues, sans doublon (historique + sorties recuperees ou importees en .fit) */
function allRuns(){
  const out = [...histS().acts], seen = new Set(out.map(a=>a.id));
  /* v4.9.6 : une sortie lue par Intervals.icu (id i...) et la meme venue de l'export Garmin (id g...) ont des
     identifiants differents : on compare aussi jour, distance et duree (sinon les sorties recentes comptaient double) */
  for (const a of S.acts){ if (a.iv && seen.has(a.iv)) continue;
    if (out.some(x => histDup(x, {...a, id:a.iv||null}))) continue; out.push(a); }
  return out.sort((a,b)=>a.date.localeCompare(b.date));
}
/* Meilleurs segments detectes (hors segments ecartes par le coureur, et hors segments qui doublonnent
   un chrono officiel deja saisi : meme jour, meme distance a 10 % pres) */
const histSrc = a => a.src==='garmin-export' ? 'export Garmin' : 'Intervals.icu';
function histPerfs(){
  const h = histS(), out = [];
  for (const a of h.acts) if (a.best) for (const [k,sec] of Object.entries(a.best)){ const key=a.id+'|'+k; if (h.excl[key] || !HD[k]) continue;
    if (S.perfs.some(p => p.date===a.date && Math.abs(p.km-HD[k][0]) <= HD[k][0]*0.1)) continue;
    out.push({id:key, date:a.date, km:HD[k][0], sec, l:HD[k][1], src:`meilleur ${HD[k][1]} dans « ${a.name||'sortie'} » (${histSrc(a)}, GPS)`, hist:true}); }
  return out;
}
/* Fusion sans doublon : meme identifiant, ou meme jour, meme distance (60 m) et meme duree (1 min) */
const histDup = (x, a) => x.id===a.id || (x.date===a.date && Math.abs(x.km-a.km) < 0.06 && (!x.dur || !a.dur || Math.abs(x.dur-a.dur) <= 60));
function histMerge(list){ const h = histS(); let n = 0;
  for (const a of list){ if (!a || !a.date || !(a.km>0)) continue; if (h.acts.some(x => histDup(x, a))) continue; h.acts.push(a); n++; }
  h.acts.sort((a,b)=>a.date.localeCompare(b.date)); return n; }
function histRecount(m){ const h = histS(), xs = h.acts.filter(a => a.date.slice(0,7)===m), old = h.months[m] || {};
  h.months[m] = {n:xs.length, km:Math.round(xs.reduce((a,x)=>a+x.km,0)*10)/10, stubs:old.stubs||0, others:old.others||0}; }
window.histFile = () => { const inp = document.createElement('input'); inp.type='file'; inp.accept='.json,application/json'; inp.style.display='none'; document.body.appendChild(inp);
  inp.onchange = async () => { const f = inp.files[0]; inp.remove(); if (!f) return;
    try { const d = JSON.parse(await f.text()); if (d.format !== 'merun-hist-1' || !Array.isArray(d.acts)) return toast('Fichier non reconnu (historique MeRun attendu)');
      const h = histS(), n = histMerge(d.acts);
      for (const m of new Set([...Object.keys(d.months||{}), ...d.acts.map(a=>a.date.slice(0,7))])) histRecount(m);
      for (const [k,v] of Object.entries(d.excl||{})) if (v) h.excl[k] = true;
      let y = 0; if (d.years && typeof d.years === 'object'){ h.years = {...(h.years||{}), ...d.years}; y = Object.keys(d.years).length; }
      let p = 0; for (const x of d.perfs||[]) if (!S.perfs.some(q => q.date===x.date && Math.abs(q.km-x.km) < 0.2)){ S.perfs.push({id:'f'+x.date+x.km, ...x}); p++; }
      h.from = (!h.from || (d.from && d.from < h.from)) ? (d.from || h.from) : h.from; h.at = new Date().toISOString(); save(); render();
      toast('✓ '+[d.acts.length?`${n} sortie(s) ajoutée(s)${d.acts.length-n?`, ${d.acts.length-n} déjà présente(s)`:''}`:'', y?`${y} année(s) d'archive`:'', p?`${p} chrono(s) de référence`:''].filter(Boolean).join(' · ') || '✓ Rien de nouveau');
    } catch(e){ console.warn(e); toast('Fichier illisible'); } };
  inp.click(); };
V.hist = null;
window.histImport = async (from, silent) => {
  if (V.hist) return; const h = histS(), ms = monthsFrom(from);
  V.hist = {i:0, n:ms.length}; if (!silent) render();
  try {
    for (const m of ms){
      const d = await ivCall('history', {oldest:m+'-01', newest:lastDay(m)});
      /* on remplace les sorties Intervals.icu du mois, on garde celles d'un fichier importe (export Garmin) */
      const fresh = d.acts || [];
      h.acts = h.acts.filter(a => a.date.slice(0,7) !== m || (a.src==='garmin-export' && !fresh.some(x => histDup(x, a))));
      histMerge(fresh); h.months[m] = {...(h.months[m]||{}), stubs:d.stubs||0, others:d.others||0}; histRecount(m);
      V.hist.i++; save(); if (!silent) render();
    }
    h.from = (!h.from || from < h.from) ? from : h.from; h.at = new Date().toISOString();
    h.acts.sort((a,b)=>a.date.localeCompare(b.date)); save();
    const strava = Object.values(h.months).reduce((a,x)=>a+x.stubs,0);
    if (!silent) toast(`✓ ${h.acts.length} sorties importées${strava?` · ${strava} ignorées (Strava)`:''}`);
  } catch(e){ console.warn(e); if (!silent) toast('Historique : '+e.message+' (import partiel conservé)'); save(); }
  finally { V.hist = null; render(); }
};
/* v4.28.4 : mise a jour sans tout reimporter : du dernier mois importe (relu, il etait peut-etre partiel) a aujourd'hui.
   Lancee aussi automatiquement a l'ouverture de l'historique si la derniere mise a jour date de plus d'un jour. */
const histLast = () => Object.keys(histS().months).sort().pop() || null;
window.histUpdate = silent => { const m = histLast(); if (!m || !ivCode() || V.hist) return; return histImport(m+'-01', silent); };
/* automatique : apres la synchro a l'ouverture, au plus une fois par jour, sans message */
const histAuto = () => { const h = histS(); if (ivCode() && histLast() && (!h.at || Date.now() - Date.parse(h.at) > 864e5)) return histUpdate(true); };
window.histOpen = () => { openLayer('hist'); const h = histS(); if (ivCode() && histLast() && (!h.at || Date.now() - Date.parse(h.at) > 864e5)) setTimeout(histUpdate, 300); };
window.histExcl = key => { const h=histS(); h.excl[key] = !h.excl[key]; if (!h.excl[key]) delete h.excl[key]; save(); render(); };
window.histClear = () => { if (!confirm('Effacer l\'historique importé ? (tes séances et sorties du plan ne sont pas touchées)')) return; S.hist = null; save(); render(); };

/* Tableau visuel par annee : barres proportionnelles aux km, archive (avant les sorties detaillees) en gris */
function histYearTable(years, arch){
  const rows = {};
  for (const [y,v] of Object.entries(arch)) rows[y] = {n:v.n, km:v.km, long:v.long, arch:true};
  for (const [y,v] of Object.entries(years)) rows[y] = {n:v.n, km:Math.round(v.km), long:v.long?v.long.km:0, arch:false};
  const ys = Object.keys(rows).sort(); if (!ys.length) return '';
  const max = Math.max(...ys.map(y=>rows[y].km)), best = ys.reduce((a,y)=>rows[y].km>rows[a].km?y:a, ys[0]);
  const cur = todayIso().slice(0,4);
  /* v4.28.5 : classement des annees par km ; l'annee en cours se compare a la meilleure et a celle juste devant */
  const rk = [...ys].sort((a,b) => rows[b].km - rows[a].km), rank = y => rk.indexOf(y)+1;
  const ord = n => n===1 ? '1re' : n+'e';
  let sum = '';
  if (rows[cur]){ const r = rank(cur), ahead = r > 1 ? rk[r-2] : null, gap = ahead ? rows[ahead].km - rows[cur].km + 1 : 0;
    sum = `<p style="font-size:13px;margin-top:10px;color:var(--body)"><b>${cur}</b> : ${rows[cur].km} km, <b>${ord(r)} année sur ${ys.length}</b>${ahead ? ` · encore ${gap} km pour passer devant ${ahead} (${rows[ahead].km} km)` : ' · ta meilleure année'}.</p>`; }
  const prev = String(+cur-1);
  if (rows[prev] && todayIso().slice(5) <= '01-31') sum += `<p style="font-size:13px;margin-top:6px;color:var(--body)"><b>Bilan ${prev}</b> : ${rows[prev].km} km en ${rows[prev].n} sorties, <b>${ord(rank(prev))} année sur ${ys.length}</b>${rank(prev)===1?' : ton record':''}.</p>`;
  return `<div class="card"><div class="mono muted">Par année</div>${sum}
    <table style="width:100%;border-collapse:collapse;margin-top:10px;font-size:13px;table-layout:fixed"><colgroup><col style="width:44px"><col><col style="width:54px"><col style="width:78px"></colgroup>
      <thead><tr class="muted" style="font-size:11px;text-align:left"><th style="padding:4px 0;font-weight:600">Année</th><th style="font-weight:600">Volume</th><th style="text-align:right;font-weight:600">Sorties</th><th style="text-align:right;font-weight:600">Plus longue</th></tr></thead>
      <tbody>${ys.map(y=>{ const r=rows[y], col = r.arch ? 'rgba(154,163,178,.45)' : y===cur ? C.orange : C.teal;
        return `<tr style="border-top:1px solid var(--surface-2);${r.arch?'color:var(--muted)':''}">
          <td style="padding:8px 8px 8px 0;font-weight:800;width:44px">${y}<div class="muted" style="font-size:10.5px;font-weight:600">${ord(rank(y))}</div></td>
          <td style="padding:8px 8px 8px 0"><div style="display:grid;grid-template-columns:1fr 66px;align-items:center;gap:6px"><div style="height:10px"><span style="display:block;height:10px;border-radius:5px;background:${col};width:${Math.max(2,Math.round(r.km/max*100))}%"></span></div><span style="white-space:nowrap;font-weight:700">${r.km} km${y===best?' ★':''}</span></div></td>
          <td style="text-align:right;padding:8px 0">${r.n}</td>
          <td style="text-align:right;padding:8px 0;white-space:nowrap">${fmtN(r.long)} km</td></tr>`; }).join('')}</tbody></table>
    <p class="muted" style="font-size:11.5px;margin-top:8px">${ys.some(y=>rows[y].arch)?'Gris : archive (totaux de l\'export Garmin), pour mémoire, hors profil. ':''}${ys.includes(cur)?cur+' en orange : année en cours. ':''}★ : ta plus grosse année. Sous chaque année : son rang en km.</p></div>`;
}
function Hist(){
  const h = histS(), on = !!ivCode(), busy = V.hist, months = Object.keys(h.months).sort();
  const tot = {n:h.acts.length, km:Math.round(h.acts.reduce((a,x)=>a+x.km,0)), strava:Object.values(h.months).reduce((a,x)=>a+x.stubs,0)};
  const btn = (fn, label, bg, fg=C.text, dis) => `<button class="pill" style="background:${bg};color:${fg};padding:13px;flex:1${dis?';opacity:.45':''}" ${dis?'disabled':''} onclick="${fn}">${label}</button>`;
  const mLab = m => MONTHS[+m.slice(5,7)-1]+' '+m.slice(0,4);
  /* meilleurs segments : 3 par distance */
  const segs = Object.keys(HD).map(k => ({k, list: h.acts.filter(a=>a.best&&a.best[k]).map(a=>({a, sec:a.best[k], key:a.id+'|'+k})).sort((x,y)=>x.sec-y.sec).slice(0,3)})).filter(x=>x.list.length);
  /* v4.9.9 : toutes les sorties connues (historique importe + sorties recuperees ensuite par Intervals.icu ou .fit) */
  const years = {}; for (const a of allRuns().filter(x => !h.from || x.date >= h.from)){ const y=a.date.slice(0,4); years[y]=years[y]||{n:0,km:0,long:null}; years[y].n++; years[y].km+=a.km; if(!years[y].long||a.km>years[y].long.km) years[y].long=a; }
  return `<div class="pad">${head('Mon historique', 'Sorties course à pied : export Garmin et Intervals.icu')}
    <div class="card"><div class="mono muted">Importer un fichier</div>
      <p class="muted" style="font-size:12px;margin-top:6px">Fichier d'historique MeRun (.json), par exemple préparé à partir de ton export Garmin. Les doublons sont ignorés.</p>
      <div class="row" style="margin-top:10px">${btn('histFile()','Choisir le fichier',C.surface2,C.text,!!busy)}</div></div>
    ${!on ? `<div class="card"><p style="font-size:13px;color:var(--body)">Pour lire aussi Intervals.icu, connecte-le (Plus > Montre).</p></div>` : `
    <div class="card"><div class="mono muted">Importer depuis</div>
      ${histLast() ? `<div class="row" style="margin-top:10px">${btn('histUpdate()',`Mettre à jour (depuis ${MONTHS[+histLast().slice(5,7)-1]} ${histLast().slice(0,4)})`,C.teal,C.bg,!!busy)}</div>` : ''}
      <div class="row" style="gap:8px;margin-top:10px">${btn("histImport('2024-01-01')",'Tout depuis janv. 2024',C.surface2,C.text,!!busy)}${btn("histImport('2025-01-01')",'Tout depuis janv. 2025',histLast()?C.surface2:C.teal,histLast()?C.text:C.bg,!!busy)}</div>
      ${busy?`<div class="bar" style="background:var(--surface-2);margin-top:12px"><i style="width:${Math.round(busy.i/busy.n*100)}%;background:${C.teal}"></i></div><div class="muted" style="font-size:12px;margin-top:6px">Mois ${busy.i}/${busy.n}…</div>`:''}
      <p class="muted" style="font-size:11.5px;margin-top:10px">Un mois par requête, environ une minute pour deux ans. Les sorties importées ne changent rien au plan : elles servent au profil.</p></div>`}
    ${tot.n ? `<div class="card"><div class="row" style="justify-content:space-between"><div class="mono muted">Contrôle</div><span class="muted" style="font-size:11.5px">${h.at?"mis à jour le "+shortDate(h.at.slice(0,10)):"import en cours"}</span></div>
      <div class="grid3" style="margin-top:10px">${[['Sorties',tot.n],['Km',tot.km],['Strava ignorées',tot.strava]].map(([l,v])=>`<div><div class="muted" style="font-size:11.5px">${l}</div><div class="anton" style="font-size:26px;${l.startsWith('Strava')&&v?'color:'+C.amber:''}">${v}</div></div>`).join('')}</div>
      ${tot.strava?`<p style="font-size:12.5px;color:${C.amber};margin-top:8px">Des sorties venues de Strava sont renvoyées vides par l'API d'Intervals.icu : MeRun ne peut pas les lire. Pour les récupérer, il faut qu'elles arrivent par Garmin ou par fichier .fit.</p>`:''}
      <div style="margin-top:12px;font-size:13px">${months.map(m=>{ const x=h.months[m]; return `<div class="row" style="justify-content:space-between;padding:5px 0;border-top:1px solid var(--surface-2)${x.n?'':';color:'+C.amber}"><span>${mLab(m)}</span><span>${x.n} sortie${x.n>1?'s':''} · ${fmtN(x.km)} km${x.stubs?` · <b style="color:${C.amber}">${x.stubs} Strava</b>`:''}</span></div>`; }).join('')}</div></div>
    ${histYearTable(years, h.years||{})}
    ${segs.length?`<div class="card"><div class="mono muted">Meilleurs segments détectés</div>
      <p class="muted" style="font-size:11.5px;margin-top:4px">Calculés sur le GPS, pauses comprises. Un segment d'entraînement n'est pas une course : écarte ceux qui te paraissent faux, ils sortent alors du profil.</p>
      ${segs.map(g=>`<div style="margin-top:10px"><div style="font-weight:800">${HD[g.k][1]}</div>${g.list.map(x=>{ const ex=!!h.excl[x.key]; return `<div class="row" style="justify-content:space-between;gap:8px;font-size:13px;margin-top:6px;${ex?'opacity:.45':''}"><span style="min-width:0"><b>${fmtHMS(x.sec)}</b> <span class="muted">(${fmtPace(Math.round(x.sec/HD[g.k][0]))}/km) · ${shortDate(x.a.date)} ${x.a.date.slice(0,4)} · ${esc(x.a.name||'')}${S.perfs.some(p=>p.date===x.a.date&&Math.abs(p.km-HD[g.k][0])<=HD[g.k][0]*0.1)?' · déjà dans tes chronos de référence':''}</span></span><button class="pill" style="flex:none;padding:6px 10px;font-size:11.5px;background:${ex?C.surface2:'rgba(0,212,184,.16)'};color:${ex?C.muted:C.teal}" onclick="histExcl('${x.key}')">${ex?'écarté':'✓ utilisé'}</button></div>`; }).join('')}</div>`).join('')}</div>`:''}
    <button class="pill" style="background:${C.surface};color:${C.pink};padding:12px" onclick="histClear()">Effacer l'historique importé</button>` : ''}
  </div>`;
}

/* ---------------- Mon bilan pour Claude (v4.9.3) ----------------
   Resume texte de la semaine affichee, a copier dans la conversation de coaching.
   Rien n'est envoye nulle part : le texte est seulement copie dans le presse-papiers. */

/* v4.17 : detail d'une sortie dans le bilan (tours au km, profil, derive, alertes), calcule par la fonction
   Intervals sur les flux seconde par seconde. Equivalent texte d'un .fit, sans le GPS. */
function detLines(a, s){
  const D = a && a.det; if (!D) return [];
  const P = x => x ? fmtPace(x) : '-', L = [], stable = !s || ['EF','EFD','RECUP','OPEN'].includes(mainZone(s));
  if (s) L.push(`  Consigne du plan : ${ivDescription(s).split('\n').map(x=>x.replace(/^- /,'').trim()).filter(Boolean).join(' / ')}`);
  L.push(`  FC : ${D.u145!=null?D.u145+' % du temps ≤ 145, ':''}${D.u150!=null?D.u150+' % ≤ 150, ':''}max ${D.hmax||'-'}${D.cad?' · cadence moy '+D.cad:''}`);
  if (D.laps && D.laps.length) L.push('  Tours : ' + D.laps.map((l,i) => `km${i+1}${l.m<950?' ('+l.m+' m)':''} ${P(l.p)} FC ${l.hr||'-'}/${l.hm||'-'}${l.up!=null?' D+'+l.up:''}${l.cad?' c'+l.cad:''}`).join(' | '));
  if (D.prof && D.prof.length) L.push(`  Profil par ${D.step} min (min FC/allure/alt) : ` + D.prof.map(p => `${p[0]}' ${p[1]||'-'}/${P(p[2])}${p[3]!=null?'/'+p[3]:''}`).join(' '));
  if (D.pauses && D.pauses.length) L.push('  Pauses : ' + D.pauses.map(p => `${p.min}' (${p.km} km) ${p.s} s`).join(', '));
  const dr = D.drift;
  if (dr && dr.short!=null) L.push(`  Dérive : non calculée (bloc continu de ${dr.short} min après l'échauffement, 20 min minimum)`);
  else if (dr){ const prog = dr.h1.p && dr.h2.p && dr.h2.p < dr.h1.p*0.95;
    L.push(`  Dérive Pa:Hr brute (${dr.from}' → ${dr.to}') : ${P(dr.h1.p)} FC ${dr.h1.hr} D+${dr.h1.up??'-'} → ${P(dr.h2.p)} FC ${dr.h2.hr} D+${dr.h2.up??'-'} = ${dr.pct>0?'+':''}${dr.pct} %${!stable?' (séance non stable : non conclusif)':prog?' (2e moitié plus rapide : progressif, non conclusif)':''} · sans correction de pente`); }
  /* v4.18.2 : pas d'alerte capteur sur une seance de qualite (FC haute en recuperation = normal) */
  if (D.lock >= 120 && stable) L.push(`  ⚠ FC calée sur la cadence pendant ${Math.round(D.lock/60)} min à allure lente : capteur poignet probablement faux sur ces passages`);
  return L;
}
function bilanText(w){
  const t = todayIso(), fmtD = d => DOW[WDAYS[(d8(d).getDay()+6)%7]]+' '+shortDate(d);
  const z12 = z => { const s = z.reduce((a,x)=>a+x,0); return s ? Math.round((z[0]+z[1])/s*100) : null; };
  const L = [];
  const r = realWeek(w), pKm = w.sessions.reduce((a,s)=>a+kmOf(s),0), done = w.sessions.filter(isDone).length;
  L.push(`MeRun · bilan ${wLab(w)} (${shortDate(w.start)} → ${shortDate(weekEnd(w))}) · bloc ${w.bloc} ${BLOC[w.bloc].n}`);
  L.push(`Séances ${done}/${w.sessions.length} · ${fmtN(r.km)} km réalisés sur ${fmtN(pKm)} prévus${r.dur?' · '+fmtHM(r.dur):''}`);
  const ws = wkSummary(w); if (ws) L.push(`Mes choix de la semaine : ${ws}`);
  const adj = S.adj.filter(a => !a.off && a.to >= w.start && a.from <= weekEnd(w));
  for (const a of adj) L.push(`Allègement -${Math.round((1-a.f)*100)} % du ${shortDate(a.from)} au ${shortDate(a.to)} : ${a.why}`);
  L.push('');
  let zt = 0, z12t = 0;
  for (const s of w.sessions){
    const fb = S.fb[s.code], a = actOf(s.code);
    let line = `- ${fmtD(s.date)} · ${s.title} (prévu ${fmtN(isDone(s)?s.km:kmOf(s))} km${isDone(s)?'':', '+fmtDur(sessDur(s))})`;
    if (isDone(s)){
      const bits = [];
      if (a){ bits.push(`${fmtN(a.km)} km`); if (a.dur) bits.push(fmtHMS(a.dur), fmtPace(Math.round(a.dur/a.km))+'/km'); if (a.hr) bits.push('FC moy '+a.hr);
        if (a.zones){ const p = z12(a.zones); if (p!=null) bits.push(p+' % sous 150 bpm'); const s2=a.zones.reduce((x,y)=>x+y,0); zt+=s2; z12t+=a.zones[0]+a.zones[1]; } }
      if (fb){ bits.push('ressenti '+(EFFORT[fb.effort]||'?')); if (fb.mood) bits.push(`mood ${fb.mood}/5 (${MOOD[fb.mood-1]})`);
        if (fb.reasons && fb.reasons.length) bits.push('raisons : '+fb.reasons.map(x=>RLABEL[x]||x).join(', ')); if (fb.chrono) bits.push('chrono '+fmtHMS(fb.chrono));
        if (fb.note) bits.push(`« ${fb.note} »`); }
      line += ' → faite : ' + (bits.join(', ') || 'sans données');
    } else if (skipOf(s)) line += ' → non faite (' + SKIP_R[skipOf(s).r].toLowerCase() + ')';
    else line += s.date < t ? ' → non faite' : ' → à venir';
    L.push(line);
    if (isDone(s) && a) L.push(...detLines(a, s));
  }
  const extra = S.acts.filter(a => !a.code && inWeek(a.date, w));
  if (extra.length){ L.push(''); L.push('Sorties hors plan :');
    for (const a of extra){ L.push(`- ${fmtD(a.date)} · ${a.name||'sortie'} : ${fmtN(a.km)} km${a.dur?', '+fmtHMS(a.dur):''}${a.hr?', FC moy '+a.hr:''}${a.zones&&z12(a.zones)!=null?', '+z12(a.zones)+' % sous 150 bpm':''}`); L.push(...detLines(a, null)); } }
  for (const a of extra) if (a.zones){ zt += a.zones.reduce((x,y)=>x+y,0); z12t += a.zones[0]+a.zones[1]; }
  L.push('');
  if (zt) L.push(`Temps sous 150 bpm (SV1) sur la semaine : ${Math.round(z12t/zt*100)} % (cible du plan : environ 80 %)`);
  const ppg = Math.min(w.ppg.length, ppgWeekDone(w)); if (w.ppg.length) L.push(`PPG : ${ppg}/${w.ppg.length}`);
  const mob = (S.mobDone||[]).filter(x => inWeek(x.slice(0,10), w)).length; if (mob) L.push(`Mobilité : ${mob} séance(s)`);
  const nd = w.sessions.filter(x => isDone(x) && actOf(x.code) && !actOf(x.code).det).length; if (nd) L.push(`Détail seconde par seconde absent pour ${nd} sortie(s) (sorties récupérées avant la v4.17 ou importées en .fit)${(()=>{ const g=ivCode()&&ivState().detDiag; return g?` · dernière lecture Intervals ${new Date(g.at).toLocaleString('fr-FR',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})} : ${g.err?'échec ('+g.err+')':g.det+'/'+g.n+' sortie(s) avec détail'+(g.sk?', flux : '+g.sk:'')}`:' · pas encore de lecture Intervals depuis la v4.17'; })()}`);
  L.push(EF_REAL ? `Allure EF réelle : ${fmtPace(EF_REAL.p)}/km (médiane de ${EF_REAL.n} sorties EF sur 5 semaines), utilisée pour les km prévus` : 'Allure EF réelle : pas assez de sorties EF détaillées (3 minimum), km prévus estimés sur la VC');
  L.push(`Réglages : VC ${fmtN(S.vc)} km/h · FC max ${S.fcmax} · objectif ${S.goal.name} en ${fmtHM(S.goal.target)} · appli ${APP_VERSION}`);
  /* v4.17.5 : la question se saisit dans un champ a part (le bilan est en lecture seule) */
  return L.join('\n');
}
window.bilanOpen = num => openLayer('bilan', {week:num});
window.bilanCopy = async () => { const ta = $('#bilanTxt'); if (!ta) return;
  const q = (V.bilanQ || '').trim(), full = ta.value.replace(/\s+$/,'') + '\n\nMa question : ' + (q || '');
  try { await navigator.clipboard.writeText(full); toast('✓ Bilan copié : colle-le dans ta conversation avec Claude'); }
  catch(e){ ta.value = full; ta.focus(); ta.select(); try { document.execCommand('copy'); toast('✓ Bilan copié'); } catch(_){ toast('Sélectionne le texte et copie-le'); } } };
function Bilan(l){
  const w = PLAN.find(x => x.num===l.week) || curWeek(), txt = bilanText(w);
  return `<div class="pad">${head('Mon bilan', wLab(w)+' · à coller dans ta conversation avec Claude')}
    <textarea id="bilanTxt" readonly style="width:100%;min-height:52vh;background:var(--surface);color:var(--text);border:0;border-radius:18px;padding:14px;font:13px/1.45 Inter,system-ui,sans-serif;resize:vertical">${esc(txt)}</textarea>
    <div class="card"><div class="mono muted">Ma question pour Claude</div>
      <textarea id="bilanQ" rows="3" placeholder="Ex. : comment as-tu trouvé ma VMA de mercredi ?" oninput="V.bilanQ=this.value" style="width:100%;margin-top:8px;background:var(--surface-2);color:var(--text);border:0;border-radius:12px;padding:11px 13px;font:14px/1.4 Inter,system-ui,sans-serif;resize:vertical">${esc(V.bilanQ||'')}</textarea></div>
    <button class="pill" style="background:${C.teal};color:${C.bg};padding:16px" onclick="bilanCopy()">Copier le bilan et ma question</button>
    <p class="muted" style="font-size:11.5px">Le texte n'est envoyé nulle part : il est seulement copié, avec ta question à la fin. Colle-le ensuite dans le projet « Entraînement » sur Claude.</p></div>`;
}
Object.assign(LAYER, {cycles:Cycles, params:Params, perfs:Perfs, share:Share, acts:Acts, methods:Methods, myvid:MyVid, montre:Montre, wkset:WkSet, hist:Hist, bilan:Bilan, move:Move, lib:Lib, xsadd:XsAdd, skip:Skip, checkin:Checkin, debrief:Debrief});
Object.assign(window,{openLayer,closeLayer,closeAll,render,go,parseDur,curWeek,download,toast});

/* ---------------- import .fit ----------------
   V.fitTarget = code de seance : le fichier complete la validation de cette seance.
   Sinon : import libre, rattachement automatique a la seance du jour si elle n'est pas faite. */
function zonesOf(recs){
  const z = [0,0,0,0,0];
  for (let i=1;i<recs.length;i++){ const dt = recs[i][0]-recs[i-1][0]; if (dt<=0 || dt>10) continue; const hr = recs[i][1];
    z[hr<135?0:hr<=150?1:hr<=163?2:hr<=172?3:4] += dt; }
  return z.some(Boolean) ? z : null;
}
function readAct(r){ const ss = r.session; if (!ss || !ss.start_time) return null;
  return {date:iso(ss.start_time), km:Math.round((ss.total_distance||0)/10)/100, dur:Math.round(ss.total_timer_time||ss.total_elapsed_time||0)||null, hr:ss.avg_heart_rate||null, zones:zonesOf(r.records)}; }
$('#fitInput').addEventListener('change', async e => {
  const files = [...e.target.files]; e.target.value = '';
  if (V.fitTarget && V.flow){
    V.fitTarget = null;
    try{ const a = readAct(parseFitFile(await files[0].arrayBuffer())); if (!a) return toast('Fichier .fit illisible');
      const dup = S.acts.find(x => x.date===a.date && Math.abs(x.km-a.km)<0.05);
      Object.assign(V.flow, {km:a.km, dur:a.dur, hr:a.hr, zones:a.zones, date:a.date, src:'fit', actRef: dup ? dup.date+'|'+dup.km : null});
      if (dup && !dup.zones && a.zones) dup.zones = a.zones;
      toast(`✓ ${fmtN(a.km)} km lus${a.zones?' · zones FC calculées':''}`); openLayer('effort');
    }catch(err){ console.warn(err); toast('Fichier .fit illisible'); }
    return;
  }
  let n=0, matched=0;
  for (const f of files){
    try{ const a = readAct(parseFitFile(await f.arrayBuffer())); if (!a) continue;
      if (S.acts.some(x=>x.date===a.date && Math.abs(x.km-a.km)<0.05)) continue;
      const p = ALL.find(s=>s.date===a.date && !isDone(s));
      if (p && a.km>1){ S.done[p.code]=3; a.code=p.code; matched++; }
      S.acts.push(a); n++;
    }catch(err){ console.warn(err); }
  }
  save(); render(); toast(n ? `✓ ${n} activité(s)${matched?` · ${matched} séance(s) cochée(s)`:''}` : 'Aucune nouvelle activité lisible');
});

/* ---------------- Coach (v4.28) ----------------
   1. Check-in avant la seance : forme, sommeil, temps disponible saisi librement.
      Propositions : seance prevue, version courte qui tient dans le temps dispo, version allegee (-25 %),
      echange avec le prochain footing de la semaine. Stockage : S.ci[code], S.ovr[code] = {steps, km, title?}.
   2. Le mot du coach (accueil) : message du jour tire des donnees (but de la seance, rappel de la
      derniere seance du meme type, relance apres une coupure, serie, PPG).
   3. Debrief automatique de la semaine (dimanche soir, ou lundi/mardi pour la semaine passee).
   4. Jalons (pas de badges) : records de distance et de duree, semaines a X km, semaines completes
      d'affilee, km cumules, derive sous 5 % sur 45 min. S.jal = {cle: {date, l}}. */
const ciOf = s => (S.ci||{})[s.code] || null;
const ovrOf = s => (S.ovr||{})[s.code] || null;
const stepsDur = (st, s) => flatSteps(st, s.bloc, S.vc).reduce((a,x)=>a+x.sec, 0);
/* Version qui tient dans `sec` secondes, a partir de la seance actuelle (allegements compris) */
function shortSteps(s, sec){
  const base = stepsOfBase(s), d0 = stepsDur(base, s); if (sec >= d0) return null;
  const act = base.filter(x => x.rep || x.k==='active');
  /* footing ou sortie longue d'un seul bloc : duree exacte */
  if (act.length === 1 && !act[0].rep && ['EF','EFD','RECUP'].includes(act[0].z)){
    const other = d0 - (act[0].t||0), t = Math.max(600, Math.round((sec - other)/60)*60);
    return {steps: base.map(x => x === act[0] ? {...x, t, n:x.n.replace(/\d+ h( \d{2})?|\d+ min/, tFmt(t))} : x)};
  }
  const shrink = st => st.map(x => x.k==='warmup' && x.t ? {...x, t:Math.min(x.t, 900)} : x.k==='cooldown' && x.t ? {...x, t:Math.min(x.t, 300)} : x);
  for (const pre of [st => st, shrink]) for (let f = 1; f >= 0.3; f -= 0.05){
    const st = scaleSteps(pre(base), f); if (stepsDur(st, s) <= sec) return {steps: st};
  }
  if (sec < 900) return null;
  return {steps: [{n:`EF ${tFmt(sec)}`, k:'active', z:'EF', t:Math.round(sec/60)*60}], title:`EF ${tFmt(sec)} (à la place)`};
}
function ovrMake(s, o){ if (!o) return null; const d0 = stepsDur(stepsOfBase(s), s) || 1;
  return {...o, km: Math.round(kmOfBase(s) * stepsDur(o.steps, s) / d0 * 10) / 10}; }
/* Le prochain footing de la semaine, non fait, pour un echange */
const swapCand = s => { const w = PLAN[s.week-1]; return w ? w.sessions.find(x => x.date > s.date && x.kind==='foot' && !isDone(x) && !skipOf(x) && !x.xs) : null; };

window.ciOpen = code => { const s = ALL.find(x => x.code===code); const c = ciOf(s) || {};
  V.ci = {code, forme:c.forme||null, sommeil:c.sommeil||null, dispo:c.dispo||'', pick:null}; openLayer('checkin'); };
window.ciPick = (k, v) => { const d = $('#ciDispo'); if (d) V.ci.dispo = d.value; V.ci[k] = v; if (k !== 'pick') V.ci.pick = null; render(); };
const baseTitle = s => { const o = (S.ovr||{})[s.code]; if (!o) return s.title; delete S.ovr[s.code]; const t = titleOf(s); S.ovr[s.code] = o; return t; };
function ciOptions(s){
  const c = V.ci, dur = stepsDur(stepsOfBase(s), s), min = parseInt(c.dispo, 10), sec = min > 0 ? min*60 : null, opts = [];
  const tired = (c.forme && c.forme <= 2) || c.sommeil === 'mal';
  if (!sec || sec >= dur) opts.push({k:'plan', t:'Séance prévue', d:`${esc(baseTitle(s))} · ${fmtDur(dur)}`, rec: !tired});
  if (sec && sec < dur){ const o = shortSteps(s, sec);
    if (o) opts.push({k:'short', t: o.title ? 'Footing à la place' : 'Version courte', d: o.title ? `Pas assez de temps pour la séance : ${o.title.replace(' (à la place)','')} sous 145` : `Tient dans tes ${min} min : ${fmtDur(stepsDur(o.steps, s))}`, rec: !tired || !isKey(s), o}); }
  if (tired){
    const o = {steps: scaleSteps(stepsOfBase(s), 0.75)}, ds = stepsDur(o.steps, s);
    if (!sec || ds <= sec) opts.push({k:'light', t:'Version allégée (-25 %)', d:`${fmtDur(ds)} · moins de répétitions ou plus court`, rec: true, o});
    const sw = isKey(s) && swapCand(s); if (sw) opts.push({k:'swap', t:`Échanger avec ${esc(sw.title)}`, d:`Footing aujourd'hui, ${esc(baseTitle(s))} le ${DOW[sw.day]} ${shortDate(sw.date)}`, rec: true, sw});
  }
  if (!opts.length) opts.push({k:'skip', t:'Pas de séance possible', d:'Moins de 15 min : garde ton énergie pour la prochaine.', rec:true});
  /* une seule recommandation : la premiere marquee */
  let seen = false; opts.forEach(o => { if (o.rec && !seen) seen = true; else o.rec = false; });
  return opts;
}
function Checkin(){
  const c = V.ci; if (!c) return ''; const s = ALL.find(x => x.code===c.code); if (!s) return '';
  const chip = (on, lab, js) => `<button class="pill" style="padding:9px 13px;font-size:13px;background:${on?C.teal:C.surface2};color:${on?C.bg:'inherit'}" onclick="${js}">${lab}</button>`;
  const ready = c.forme && c.sommeil, opts = ready ? ciOptions(s) : [];
  return `<div class="pad">${head('Check-in', esc(baseTitle(s))+' · '+DOW[s.day]+' '+shortDate(s.date))}
    <div class="card"><div class="mono muted">Comment tu te sens ?</div><div class="row" style="gap:6px;flex-wrap:wrap;margin-top:10px">${MOOD.map((m,i) => chip(c.forme===i+1, m, `ciPick('forme',${i+1})`)).join('')}</div></div>
    <div class="card"><div class="mono muted">Ta nuit</div><div class="row" style="gap:6px;margin-top:10px">${[['bien','Bien dormi'],['moyen','Moyen'],['mal','Mal dormi']].map(([k,l]) => chip(c.sommeil===k, l, `ciPick('sommeil','${k}')`)).join('')}</div></div>
    <div class="card"><div class="field" style="border:0"><label for="ciDispo">Temps dispo (min)</label><input id="ciDispo" inputmode="numeric" value="${esc(String(c.dispo||''))}" placeholder="${Math.round(stepsDur(stepsOfBase(s), s)/60)}" onchange="V.ci.dispo=this.value;V.ci.pick=null;setTimeout(render,0)"></div>
      <div class="muted" style="font-size:11.5px">Séance prévue : ${fmtDur(stepsDur(stepsOfBase(s), s))}. Laisse vide si tu as le temps.</div></div>
    ${ready ? `<div class="mono muted" style="margin:4px 4px 0">Ma proposition</div>${opts.map((o,i) => `<button class="card row" style="text-align:left;${(c.pick===i || (c.pick===null && o.rec))?`border:2px solid ${C.teal}`:''}" onclick="ciPick('pick',${i})">
        <span style="flex:1;min-width:0"><span style="font-weight:800;display:block">${o.t}${o.rec?` <span class="badge" style="background:rgba(0,212,184,.16);color:${C.teal}">conseillé</span>`:''}</span><span class="muted" style="font-size:12.5px">${o.d}</span></span></button>`).join('')}
      <button class="pill" style="background:${C.orange};color:${C.bg};padding:16px" onclick="ciSave()">C'est parti</button>
      ${(c.forme && c.forme <= 2) || c.sommeil==='mal' ? `<p class="muted" style="font-size:11.5px">Fatigué ou mal dormi : sur une séance clé, mieux vaut l'alléger ou l'échanger que la rater. Si tu es malade, déclare-la non faite.</p>` : ''}` : `<p class="muted" style="font-size:12px">Réponds aux deux questions pour voir ma proposition.</p>`}</div>`;
}
window.ciSave = () => {
  const c = V.ci, s = ALL.find(x => x.code===c.code); if (!s || !c.forme || !c.sommeil) return;
  const opts = ciOptions(s), i = c.pick !== null ? c.pick : Math.max(0, opts.findIndex(o => o.rec)), o = opts[i];
  S.ci = S.ci || {}; S.ovr = S.ovr || {};
  S.ci[s.code] = {date:todayIso(), forme:c.forme, sommeil:c.sommeil, dispo:parseInt(c.dispo,10)||null, choix:o.k};
  delete S.ovr[s.code];
  if (o.k === 'short' || o.k === 'light') S.ovr[s.code] = ovrMake(s, o.o);
  if (o.k === 'swap'){ S.mv = S.mv || {}; const d1 = s.date, d2 = o.sw.date; S.mv[s.code] = d2; S.mv[o.sw.code] = d1; }
  applyWeekPrefs(); save(); closeLayer();
  toast({plan:'✓ Séance prévue, bonne sortie', short:'✓ Version courte envoyée', light:'✓ Version allégée envoyée', swap:'✓ Séances échangées', skip:'OK, repos aujourd\'hui'}[o.k]);
  if (o.k === 'skip'){ V.sk = {code:s.code, r:'temps', all:false}; setTimeout(() => openLayer('skip',{code:s.code}), 300); return; }
  ivResync();
};
function checkinCard(){
  const t = todayIso(), s = ALL.find(x => x.date===t && !isDone(x) && !skipOf(x) && !frozen(x)); if (!s) return '';
  const c = ciOf(s);
  if (c && c.date === t) return `<button class="card row" style="text-align:left" onclick="ciOpen('${s.code}')"><span class="kdot" style="background:${C.teal}">${ico('check',20)}</span><span style="flex:1;min-width:0"><span class="mono" style="color:${C.teal};display:block">Check-in fait</span><span style="font-weight:700;display:block">${esc(s.title)}</span><span class="muted" style="font-size:12.5px">${{plan:'Séance prévue',short:'Version courte',light:'Version allégée',swap:'Échangée avec un footing',skip:'Pas de séance'}[c.choix]||''} · modifier</span></span>${ico('next')}</button>`;
  return `<button class="card row" style="text-align:left;border:2px solid ${C.teal}" onclick="ciOpen('${s.code}')"><span class="kdot" style="background:${C.teal}">${ico('activity',20)}</span><span style="flex:1;min-width:0"><span class="mono" style="color:${C.teal};display:block">Check-in du jour</span><span style="font-weight:700;display:block">${esc(s.title)}</span><span class="muted" style="font-size:12.5px">Forme, nuit, temps dispo : j'adapte la séance.</span></span>${ico('next')}</button>`;
}

/* ---- 2. Le mot du coach ---- */
const zCat = s => { if (s.kind==='sl') return 'SL'; const z = mainZone(s); return ['EF','EFD','RECUP','OPEN'].includes(z) ? (s.kind==='sl' ? 'SL' : 'EF') : z==='SEUIL' ? 'SEUIL' : /^VMA/.test(z) ? 'VMA' : z; };
function cueOf(s){
  const z = mainZone(s), p = paceLabel(z, s.bloc, S.vc), cat = zCat(s);
  if (cat === 'EF') return 'Plafond 145. Les 2 premiers km très tranquilles, et dans les côtes ralentis autant qu\'il faut.';
  if (cat === 'SL') { const b = flatSteps(stepsOf(s), s.bloc, S.vc).find(x => ['AM','SEMI'].includes(x.z));
    return b ? `Sous 145 sauf les blocs ${ZLABEL[b.z].toLowerCase()} (${paceLabel(b.z, s.bloc, S.vc)}/km). Pars lentement, ce sont eux qui comptent.` : 'Sous 145 du début à la fin. Montre chargée, de l\'eau si tu dépasses 1 h 15.'; }
  if (cat === 'SEUIL') return `Seuil à ${p}/km, FC jusqu'à 170 maxi. Si elle dépasse sur le dernier bloc, ralentis de 5 s/km plutôt que de forcer. 20 min d'échauffement complètes.`;
  if (cat === 'VMA') return `Fractions à ${p}/km, pas plus vite : la régularité compte plus que la vitesse. Récup en trottinant.`;
  return p ? `Allure cible ${p}/km.` : '';
}
/* Derniere seance faite du meme type, avec detail */
function lastSame(s){ const cat = zCat(s);
  return ALL.filter(x => x.code !== s.code && x.date < todayIso() && isDone(x) && zCat(x) === cat && actOf(x.code) && actOf(x.code).det).pop() || null; }
function memoryOf(s){ const x = lastSame(s); if (!x) return ''; const D = actOf(x.code).det, cat = zCat(s), when = `${DOW[x.day]} ${shortDate(x.date)}`;
  if (cat === 'EF' || cat === 'SL'){ if (D.u145 == null) return '';
    return D.u145 >= 75 ? `Ta dernière (${when}) : ${D.u145} % sous 145. Refais pareil.` : `Ta dernière (${when}) : seulement ${D.u145} % sous 145. Ralentis dès que l'alarme sonne, même si tu parles.`; }
  if (cat === 'SEUIL' || cat === 'VMA'){ if (!D.hmax) return '';
    return D.hmax > 172 ? `Ta dernière (${when}) : FC montée à ${D.hmax}. Pars un peu plus prudemment sur les premières.` : `Ta dernière (${when}) : FC maxi ${D.hmax}, bien contrôlée. Même plan.`; }
  return ''; }
function lastRunDate(){ const t = todayIso(); return [...S.acts.map(a => a.date), ...ALL.filter(isDone).map(x => x.date)].filter(d => d <= t).sort().pop() || null; }
function streak(){ let n = 0; const past = ALL.filter(x => x.date < todayIso() && x.week > PRE).reverse();
  for (const x of past){ if (isDone(x)) n++; else if (skipOf(x) && ['maladie','douleur'].includes(skipOf(x).r)) continue; else break; } return n; }
function coachLines(){
  const t = todayIso(), L = [], w = curWeek(), dow = (new Date().getDay()+6)%7;
  const s = ALL.find(x => x.date===t && !isDone(x) && !skipOf(x));
  const last = lastRunDate(), gap = last ? Math.round((d8(t) - d8(last))/864e5) : null;
  if (gap !== null && gap >= 3 && !isDone(ALL.find(x => x.date===t) || {code:''})) L.push(`${gap} jours sans courir. La régularité compte plus que tout : même 30 min aujourd'hui, ça compte. Le check-in te fait une version qui tient dans ton temps.`);
  if (s){ L.push(`Aujourd'hui, ${esc(s.title)}. ${cueOf(s)}`); const m = memoryOf(s); if (m) L.push(m); }
  else if (ALL.some(x => x.date===t && isDone(x))) L.push('Séance du jour faite. Le reste de la journée sert à récupérer : mange, dors, et ta routine du soir.');
  else { const n = nextSession(); L.push(`Pas de course aujourd'hui. Prochaine : ${esc(n.title)}, ${DOW[n.day]} ${shortDate(n.date)}`); }
  const k = streak(); if (k >= 3) L.push(`${k} séances d'affilée faites. C'est ça qui construit ton marathon.`);
  if (w && !w.pre && w.ppg.length && dow >= 3){ const p = ppgWeekDone(w); if (p < w.ppg.length) L.push(`PPG : ${p}/${w.ppg.length} cette semaine. 10 min express après ton prochain footing suffisent.`); }
  return L.slice(0, 3);
}
function coachCard(){ const L = coachLines(); if (!L.length) return '';
  return `<div class="card" style="border-left:4px solid ${C.orange}"><div class="mono" style="color:${C.orange}">Le mot du coach</div>
    ${L.map((x,i) => `<p style="font-size:${i?13:14}px;margin-top:${i?6:8}px;color:${i?'var(--body)':'inherit'};${i?'':'font-weight:600'}">${x}</p>`).join('')}</div>`; }

/* ---- 3. Debrief de la semaine ---- */
function wkSV1(w){ let zt = 0, z = 0; for (const a of S.acts) if (inWeek(a.date, w) && a.zones){ zt += a.zones.reduce((x,y)=>x+y,0); z += a.zones[0]+a.zones[1]; } return zt ? Math.round(z/zt*100) : null; }
function debriefOf(w){
  const ses = w.sessions, sick = ses.filter(s => skipOf(s) && ['maladie','douleur'].includes(skipOf(s).r));
  const cnt = ses.filter(s => !sick.includes(s)), done = cnt.filter(isDone), rate = cnt.length ? done.length/cnt.length : 1;
  const r = realWeek(w), pKm = ses.reduce((a,s)=>a+kmOf(s),0), sv1 = wkSV1(w), ppg = Math.min(w.ppg.length, ppgWeekDone(w));
  /* v4.28.1 : la regularite pese le plus : 0 seance faite = 2/10 au mieux */
  const ok = [], ko = []; let note = 2 + 8*rate;
  if (rate === 1 && cnt.length) ok.push(`Toutes les séances faites (${done.length}/${cnt.length}).`);
  else if (cnt.length) ko.push(`${done.length}/${cnt.length} séances faites${ses.some(s => skipOf(s) && skipOf(s).r==='temps') ? ', dont des « pas le temps » : utilise le check-in pour faire une version courte plutôt que rien' : ''}.`);
  if (sick.length) ko.push(`${sick.length} séance(s) non faite(s) pour maladie ou douleur : pas comptées dans la note.`);
  if (sv1 != null){ if (sv1 >= 78) ok.push(`${sv1} % du temps sous 150 (cible environ 80 %).`); else { ko.push(`${sv1} % du temps sous 150, pour environ 80 % visés : trop de temps au-dessus de 150, surtout sur les footings à surveiller.`); note -= Math.min(2, (80-sv1)/5); } }
  for (const s of done){ const a = actOf(s.code), D = a && a.det; if (!D) continue; const cat = zCat(s);
    if (cat === 'SEUIL' && D.hmax > 172){ ko.push(`${esc(s.title)} : FC montée à ${D.hmax}, au-dessus de ton seuil de 170.`); note -= 0.5; }
    if ((cat === 'EF') && D.drift && D.drift.pct != null && D.drift.pct < 5 && (D.drift.to - D.drift.from) >= 30) ok.push(`${esc(s.title)} : dérive de ${D.drift.pct > 0 ? '+' : ''}${fmtN(D.drift.pct)} %, endurance solide.`);
    if ((cat === 'EF' || cat === 'SL') && D.u145 != null && D.u145 < 50) ko.push(`${esc(s.title)} : seulement ${D.u145} % sous 145.`); }
  if (w.ppg.length){ if (ppg >= w.ppg.length) ok.push(`PPG ${ppg}/${w.ppg.length}.`); else { ko.push(`PPG ${ppg}/${w.ppg.length}.`); note -= 0.5*Math.min(2, w.ppg.length-ppg); } }
  const moods = done.map(s => S.fb[s.code] && S.fb[s.code].mood).filter(Boolean), low = moods.filter(m => m <= 2).length;
  if (low >= 2) ko.push(`Mood bas sur ${low} séances : surveille le sommeil et la charge pro.`);
  /* v4.28.2 : aucune seance faite = 0 ; semaine entierement malade ou blessee = pas de note */
  note = !cnt.length ? null : !done.length ? 0 : Math.max(1, Math.round(note*2)/2);
  const nw = PLAN[w.num], nKm = nw ? r1(nw.sessions.reduce((a,s)=>a+kmOf(s),0)) : 0, next = nw ? nw.sessions.map(s => ({t:s.title, d:`${DOW[s.day]} ${shortDate(s.date)}`, c:cueOf(s)})) : [];
  const jal = Object.entries(S.jal||{}).filter(([k,j]) => inWeek(j.date, w) && !j.sub).map(([k,j]) => j.l);
  return {note, ok, ko, next, km:r.km, pKm, rate, jal, nw, nKm};
}
window.dbOpen = num => { S.dbSeen = S.dbSeen || {}; S.dbSeen[num] = todayIso(); save(); openLayer('debrief', {week:num}); };
function Debrief(l){
  const w = PLAN.find(x => x.num===l.week); if (!w) return ''; const d = debriefOf(w), col = d.note == null ? C.muted : d.note >= 8 ? C.teal : d.note >= 6 ? C.amber : C.pink;
  const li = (a, c) => a.map(x => `<li style="margin-top:6px;font-size:13.5px;color:var(--body)"><span style="color:${c}">●</span> ${x}</li>`).join('');
  return `<div class="pad">${head('Debrief', wLab(w)+' · '+shortDate(w.start)+' → '+shortDate(weekEnd(w)))}
    <div class="card row" style="justify-content:space-between"><div><div class="mono muted">Note de la semaine</div><div class="muted" style="font-size:12px;margin-top:4px">${fmtN(r1(d.km))} km sur ${fmtN(r1(d.pKm))} prévus</div></div>${d.note == null ? `<div class="muted" style="font-size:13px;text-align:right;max-width:45%">Pas de note : semaine malade ou blessé</div>` : `<div class="anton" style="font-size:44px;color:${col}">${fmtN(d.note)}<span style="font-size:20px;color:${C.muted}">/10</span></div>`}</div>
    ${d.jal.length ? `<div class="card" style="border:2px solid ${C.amber}"><div class="mono" style="color:${C.amber}">Jalons</div><ul style="list-style:none;padding:0;margin:4px 0 0">${li(d.jal, C.amber)}</ul></div>` : ''}
    ${d.ok.length ? `<div class="card"><div class="mono" style="color:${C.teal}">Réussi</div><ul style="list-style:none;padding:0;margin:4px 0 0">${li(d.ok, C.teal)}</ul></div>` : ''}
    ${d.ko.length ? `<div class="card"><div class="mono" style="color:${C.pink}">À améliorer</div><ul style="list-style:none;padding:0;margin:4px 0 0">${li(d.ko, C.pink)}</ul></div>` : ''}
    ${d.next.length ? `<div class="card"><div class="mono muted">Semaine prochaine${d.nw ? ' · '+fmtN(d.nKm)+' km' : ''}</div>${d.next.map(x => `<div style="margin-top:10px"><div style="font-weight:700;font-size:13.5px">${x.d} · ${esc(x.t)}</div><div class="muted" style="font-size:12.5px;margin-top:2px">${x.c}</div></div>`).join('')}</div>` : ''}
    <p class="muted" style="font-size:11.5px">Debrief automatique, calculé par règles à partir de tes données. Pour une analyse fine, copie le bilan pour Claude.</p></div>`;
}
function debriefCard(){
  const now = new Date(), dow = (now.getDay()+6)%7, cw = curWeek(); if (!cw || cw.pre) return '';
  let w = null; if (dow === 6 && now.getHours() >= 16) w = cw; else if (dow <= 1) w = PLAN[cw.num-2];
  if (!w || w.pre || (S.dbSeen||{})[w.num]) return '';
  const d = debriefOf(w);
  return `<button class="card row" style="text-align:left;border:2px solid ${C.amber}" onclick="dbOpen(${w.num})"><span class="kdot" style="background:${C.amber}">${ico('check',20)}</span><span style="flex:1;min-width:0"><span class="mono" style="color:${C.amber};display:block">Debrief de la semaine ${wNo(w)}</span><span style="font-weight:700;display:block">${d.note == null ? 'Pas de note' : fmtN(d.note)+'/10'} · ${fmtN(r1(d.km))} km</span><span class="muted" style="font-size:12.5px">Réussi, à améliorer, et ta semaine prochaine.</span></span>${ico('next')}</button>`;
}

/* ---- 4. Jalons ---- */
function jalCheck(){
  S.jal = S.jal || {}; const first = !S.jalInit, add = (k, date, l) => { if (!S.jal[k]) S.jal[k] = {date, l, seen:first}; };
  const acts = S.acts.filter(a => a.date >= OFF_START && a.km > 0).sort((a,b) => a.date.localeCompare(b.date));
  let maxKm = 0, maxDur = 0, cum = 0;
  for (const a of acts){ cum += a.km;
    const top = (arr, ok) => arr.filter(ok).pop();
    const kk = [15,20,25,30,35].filter(k => a.km >= k && maxKm < k);
    kk.forEach((k,i) => { add('km'+k, a.date, `Première sortie de ${k} km (${fmtN(r1(a.km))} km)`); if (i < kk.length-1) { S.jal['km'+k].seen = true; S.jal['km'+k].sub = true; } });
    const mm = [90,120,150,180].filter(m => (a.dur||0) >= m*60 && maxDur < m*60);
    mm.forEach((m,i) => { add('dur'+m, a.date, `Première sortie de ${tFmt(m*60)}`); if (i < mm.length-1) { S.jal['dur'+m].seen = true; S.jal['dur'+m].sub = true; } });
    for (const c of [250,500,750,1000]) if (cum >= c && cum - a.km < c) add('cum'+c, a.date, `${c} km depuis le départ de la prépa`);
    maxKm = Math.max(maxKm, a.km); maxDur = Math.max(maxDur, a.dur||0);
    const D = a.det; if (D && D.drift && D.drift.pct != null && Math.abs(D.drift.pct) < 5 && (D.drift.to - D.drift.from) >= 45) add('drift45', a.date, `Dérive sous 5 % sur ${D.drift.to - D.drift.from} min continues`);
  }
  let run = 0;
  for (const w of OFF){ if (weekEnd(w) >= todayIso()) break; const r = realWeek(w).km;
    const wk = [40,50,60,70].filter(k => r >= k && !S.jal['wk'+k]); wk.forEach((k,i) => { add('wk'+k, weekEnd(w), `Première semaine à ${k} km (${fmtN(r1(r))} km)`); if (i < wk.length-1) { S.jal['wk'+k].seen = true; S.jal['wk'+k].sub = true; } });
    const cnt = w.sessions.filter(s => !(skipOf(s) && ['maladie','douleur'].includes(skipOf(s).r)));
    run = cnt.length && cnt.every(isDone) ? run + 1 : 0;
    for (const n of [2,4,8,12]) if (run === n) add('full'+n+'-'+w.num, weekEnd(w), `${n} semaines complètes d'affilée`);
  }
  if (first) S.jalInit = true;
}
function jalCard(){ const lim = addDays(todayIso(), -4), j = Object.entries(S.jal||{}).filter(([k,x]) => !x.seen && x.date >= lim).sort((a,b) => b[1].date.localeCompare(a[1].date))[0];
  if (!j) return '';
  return `<div class="card row" style="border:2px solid ${C.amber};justify-content:space-between;gap:10px"><div style="min-width:0"><div class="mono" style="color:${C.amber}">Jalon atteint · ${shortDate(j[1].date)}</div><div style="font-weight:700;margin-top:4px">${esc(j[1].l)}</div></div>
    <button class="pill" style="background:${C.surface2};padding:9px 13px;font-size:12.5px;flex:none" onclick="S.jal['${j[0]}'].seen=true;save();render()">OK</button></div>`; }

/* ---------------- Reprise automatique (v4.26) ----------------
   Le plan s'ajustait au ressenti, a la maladie et a la douleur, mais pas aux seances sautees
   faute de temps. Regle : au debut de chaque semaine, on compare les km reellement courus sur les
   14 jours precedents aux km prevus de ces 2 semaines.
     (v4.27 : la semaine qui vient de finir compte double)
     - moins de 30 % : semaine a 70 % (repetitions, durees et km ; echauffements intacts)
     - de 30 a 60 %  : semaine a 80 %
   Garde-fou supplementaire : si la semaine passee a ete courue (au moins 30 % du prevu), la semaine
   ne depasse pas 115 % de ses km reels (repere : hausses brutales de volume et blessures,
   Nielsen et al., JOSPT 2014). Facteur mini 60 %. Tests et courses jamais modifies.
   Une seule decision par semaine (id rp-N), annulable depuis l'accueil comme tout allegement. */
function autoReprise(){
  const w = curWeek(); if (!w || w.pre || w.num < 3) return;
  const id = 'rp-'+w.num, old = S.adj.find(a => a.id===id); if (old && old.off) return;
  const p1 = PLAN.find(x => x.num===w.num-1), p2 = PLAN.find(x => x.num===w.num-2); if (!p1 || !p2 || p1.pre || p2.pre) return;
  const plan2 = (p1.km||0) + (p2.km||0); if (!(plan2 > 0)) return;
  /* v4.27 : la semaine qui vient de finir compte double (moyenne ponderee, cf. Williams et al., BJSM 2017) */
  const r1 = realWeek(p1).km, r2 = realWeek(p2).km, ratio = (2*r1 + r2) / (2*(p1.km||0) + (p2.km||0));
  let f = ratio < 0.3 ? 0.7 : ratio < 0.6 ? 0.8 : 1;
  if (r1 >= 0.3*(p1.km||0) && w.km > 0) f = Math.min(f, 1.15*r1 / w.km);
  f = Math.max(0.6, Math.round(f*20)/20);
  /* v4.28 : recalcule apres chaque synchro (au demarrage, les sorties de la veille ne sont peut-etre pas encore arrivees) */
  if (f > 0.95){ if (old){ S.adj = S.adj.filter(a => a !== old); save(); ivResync(); } return; }
  const why = `Reprise : ${fmtN(Math.round(r1+r2))} km courus sur les 2 dernières semaines pour ${fmtN(Math.round(plan2))} prévus`;
  if (old){ if (old.f !== f || old.why !== why){ old.f = f; old.why = why; save(); ivResync(); } return; }
  const from = todayIso() > w.start ? todayIso() : w.start;
  S.adj.push({id, from, to:weekEnd(w), f, why});
  save(); setTimeout(() => { toast(`Semaine ajustée à ${Math.round(f*100)} % : reprise progressive`); ivResync(); }, 1200);
}

/* v4.27 : regle par seance. 8 jours ou plus sans courir : les 7 jours suivants sont allegees
   (80 %, ou 70 % au-dela de 14 jours), quel que soit le moment de la semaine. */
function autoGap(){
  const t = todayIso(), last = [...S.acts.map(a => a.date), ...ALL.filter(isDone).map(x => x.date)].filter(d => d <= t).sort().pop(); if (!last) return;
  /* un allegement "trou" devenu faux (sortie arrivee apres coup par la synchro) est retire */
  const stale = S.adj.filter(a => /^gap-/.test(a.id) && !a.off && a.id.slice(4) < last && a.from <= addDays(last, 7) && a.from > last);
  if (stale.length){ S.adj = S.adj.filter(a => !stale.includes(a)); save(); ivResync(); }
  const days = Math.round((d8(t) - d8(last)) / 864e5); if (days < 8) return;
  const id = 'gap-'+last; if (S.adj.some(a => a.id===id)) return;
  const f = days >= 14 ? 0.7 : 0.8;
  S.adj.push({id, from:t, to:addDays(t, 6), f, why:`Reprise : ${days} jours sans courir`});
  save(); setTimeout(() => { toast(`${days} jours sans courir : 7 jours à ${Math.round(f*100)} %`); ivResync(); }, 1400);
}

/* ---------------- demarrage ---------------- */
load();
applyWeekPrefs();
try { autoReprise(); autoGap(); jalCheck(); save(); } catch(e){ console.warn('reprise', e); }
history.replaceState({l:0}, '');
$('#nav').addEventListener('click', e => { const b=e.target.closest('button[data-tab]'); if (b) go(b.dataset.tab); });
const qp = new URLSearchParams(location.search).get('page'); if (TABS.some(t=>t[0]===qp)) V.tab = qp;
render();
vidInit();
setTimeout(ivAuto, 1500);
if ('serviceWorker' in navigator) window.addEventListener('load', () => {
  navigator.serviceWorker.register('./sw.js').catch(()=>{});
  let reloaded = false; const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !reloaded){ reloaded = true; location.reload(); } });
});

/* ---------------- Glisser entre les onglets (v4.8) ----------------
   Geste horizontal net sur l'ecran principal : gauche = onglet suivant, droite = onglet precedent.
   Ignore : couches ouvertes (detail, reglages...), champs de saisie, zones defilant horizontalement,
   departs a moins de 28 px des bords (geste "retour" d'Android), gestes lents ou trop verticaux. */
(() => {
  const scr = $('#screen'); let t0 = null;
  const blocked = el => { for (let e = el; e && e !== scr; e = e.parentElement){
      if (/^(INPUT|SELECT|TEXTAREA|VIDEO|CANVAS)$/.test(e.tagName) || e.dataset.noswipe != null) return true;
      if (e.scrollWidth > e.clientWidth + 2 && /(auto|scroll)/.test(getComputedStyle(e).overflowX)) return true; }
    return false; };
  scr.addEventListener('touchstart', e => {
    t0 = null; if (e.touches.length !== 1 || V.layers.length) return;
    const p = e.touches[0]; if (p.clientX < 28 || p.clientX > innerWidth - 28 || blocked(e.target)) return;
    t0 = {x:p.clientX, y:p.clientY, t:Date.now()};
  }, {passive:true});
  scr.addEventListener('touchend', e => {
    if (!t0) return; const p = e.changedTouches[0], dx = p.clientX - t0.x, dy = p.clientY - t0.y, dt = Date.now() - t0.t; t0 = null;
    if (Math.abs(dx) < 70 || Math.abs(dx) < 1.8*Math.abs(dy) || dt > 700) return;
    const i = TABS.findIndex(x => x[0]===V.tab), j = i + (dx < 0 ? 1 : -1);
    if (j < 0 || j >= TABS.length) return;
    go(TABS[j][0]);
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches){
      scr.animate([{transform:`translateX(${dx<0?40:-40}px)`, opacity:.4}, {transform:'none', opacity:1}], {duration:180, easing:'ease-out'});
    }
  }, {passive:true});
  scr.addEventListener('touchcancel', () => { t0 = null; }, {passive:true});
})();
