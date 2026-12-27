const WF_HEADERS = {
  Activities: ["id","title","date","startTime","endTime","category","description","reminderMinutes","status","createdAt","updatedAt"],
  Categories: ["id","name","color"],
  Settings: ["key","value"]
};

const WF_DEFAULT_CATEGORIES = [
  ["study","Études","#8b7cf6"],
  ["work","Travail","#3b82f6"],
  ["dev","Développement","#14b8a6"],
  ["personal","Personnel","#f59e0b"],
  ["rest","Repos","#ec4899"]
];

function doGet() {
  return ContentService.createTextOutput("API WeekFlow");
}

/** À exécuter depuis l'éditeur : le jeton s'affiche dans le journal. */
function createToken() {
  const t = Utilities.getUuid() + Utilities.getUuid();
  PropertiesService.getScriptProperties().setProperty("WF_TOKEN", t);
  console.log(t);
}

function doPost(e) {
  let out;
  try {
    const q = JSON.parse(e.postData.contents);
    const token = PropertiesService.getScriptProperties().getProperty("WF_TOKEN");
    if (!token || q.token !== token) throw new Error("Accès refusé.");
    const api = {getWeekData, saveActivity, deleteActivity, saveCategory, deleteCategory, getChapters, saveChapter, deleteChapter};
    if (!Object.prototype.hasOwnProperty.call(api, q.fn)) throw new Error("Action inconnue.");
    const cache = CacheService.getScriptCache();
    if (q.opId && cache.get(q.opId)) out = {result: {ok: true}};
    else {
      out = {result: api[q.fn](q.arg)};
      if (q.opId) cache.put(q.opId, "1", 21600);
    }
  } catch (err) {
    out = {error: err.message};
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function learningSheet_(ss) {
  let sh = ss.getSheetByName("Learning");
  if (!sh) {
    sh = ss.insertSheet("Learning");
    sh.appendRow(["id", "json"]);
  }
  return sh;
}

function getChapters() {
  return withLock_(ss => learningSheet_(ss).getDataRange().getValues().slice(1).map(r => JSON.parse(r[1])));
}

function saveChapter(c) {
  if (!c || !c.id || !String(c.subject || "").trim() || !String(c.name || "").trim() || !/^\d{4}-\d{2}-\d{2}$/.test(c.learnedOn)) throw new Error("Chapitre invalide.");
  const json = JSON.stringify(c);
  if (json.length > 5000) throw new Error("Chapitre trop long.");
  return withLock_(ss => {
    const sh = learningSheet_(ss);
    writeRow_(sh, findRow_(sh, c.id) || sh.getLastRow() + 1, [c.id, json]);
    return {ok: true};
  });
}

function deleteChapter(id) {
  return withLock_(ss => {
    const sh = learningSheet_(ss);
    const row = findRow_(sh, id);
    if (row) sh.deleteRow(row);
    return {ok: true};
  });
}

/** À exécuter une seule fois après avoir lié le script au Google Sheets. */
function setupWeekFlow() {
  const ss = getSpreadsheet_();

  Object.keys(WF_HEADERS).forEach(name => {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    const headers = WF_HEADERS[name];

    if (sh.getLastRow() === 0) {
      sh.getRange(1, 1, 1, headers.length).setValues([headers]);
    } else {
      const current = sh.getRange(1, 1, 1, headers.length).getValues()[0];
      if (headers.some((h, i) => current[i] !== h)) {
        throw new Error("La première ligne de la feuille " + name + " ne correspond pas au modèle WeekFlow.");
      }
    }
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, headers.length)
      .setFontWeight("bold").setBackground("#eeeaff");
  });

  const cats = ss.getSheetByName("Categories");
  if (cats.getLastRow() === 1) {
    cats.getRange(2, 1, WF_DEFAULT_CATEGORIES.length, 3).setValues(WF_DEFAULT_CATEGORIES);
  }

  const settings = ss.getSheetByName("Settings");
  if (settings.getLastRow() === 1) {
    settings.getRange(2, 1, 2, 2).setValues([
      ["weekStartsOn", "1"],
      ["theme", "system"]
    ]);
  }
  return "WeekFlow est initialisé. Les feuilles sont prêtes.";
}

function getWeekData(weekStartIso) {
  ensureSheets_();
  const start = parseIsoDate_(weekStartIso);
  const end = new Date(start);
  end.setDate(end.getDate() + 7);

  const ss = getSpreadsheet_();
  const activities = readObjects_(ss.getSheetByName("Activities"), WF_HEADERS.Activities)
    .filter(a => {
      const d = parseIsoDate_(String(a.date).slice(0, 10));
      return d >= start && d < end;
    })
    .sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));

  return {
    activities: activities,
    categories: readObjects_(ss.getSheetByName("Categories"), WF_HEADERS.Categories),
    timezone: Session.getScriptTimeZone()
  };
}

function withLock_(fn) {
  ensureSheets_();
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const out = fn(getSpreadsheet_());
    SpreadsheetApp.flush();
    return out;
  } finally {
    lock.releaseLock();
  }
}

function findRow_(sh, id) {
  const rows = sh.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) if (String(rows[i][0]) === String(id)) return i + 1;
  return 0;
}

/** Écrit en texte brut : pas de conversion en date/heure ni d'injection de formule. */
function writeRow_(sh, rowNumber, values) {
  const safe = values.map(v => typeof v === "string" && /^[=+\-@']/.test(v) ? "'" + v : v);
  sh.getRange(rowNumber, 1, 1, safe.length).setNumberFormat("@").setValues([safe]);
}

function saveActivity(data) {
  validateActivity_(data);
  return withLock_(ss => {
    const sh = ss.getSheetByName("Activities");
    const row = data.id ? findRow_(sh, data.id) : 0;
    if (data.id && !row) throw new Error("Activité introuvable.");
    const old = row ? readObjects_(sh, WF_HEADERS.Activities).find(a => String(a.id) === String(data.id)) : {};
    const categories = readObjects_(ss.getSheetByName("Categories"), WF_HEADERS.Categories);
    if (!categories.some(c => c.id === data.category)) throw new Error("Catégorie inconnue.");
    const now = new Date().toISOString();
    const record = {
      id: data.id || Utilities.getUuid(),
      title: String(data.title).trim().slice(0, 90),
      date: data.date,
      startTime: data.startTime,
      endTime: data.endTime,
      category: data.category,
      description: String(data.description || "").trim().slice(0, 2000),
      reminderMinutes: Number(data.reminderMinutes || 0),
      status: data.status || old.status || "planned",
      createdAt: old.createdAt || now,
      updatedAt: now
    };
    writeRow_(sh, row || sh.getLastRow() + 1, WF_HEADERS.Activities.map(h => record[h]));
    return {ok: true, activity: record};
  });
}

function deleteActivity(id) {
  return withLock_(ss => {
    const sh = ss.getSheetByName("Activities");
    const row = id ? findRow_(sh, id) : 0;
    if (!row) throw new Error("Activité introuvable.");
    sh.deleteRow(row);
    return {ok: true};
  });
}

function saveCategory(data) {
  const name = String(data && data.name || "").trim();
  if (!name || name.length > 30) throw new Error("Nom requis (30 caractères maximum).");
  if (!/^#[0-9a-fA-F]{6}$/.test(data.color)) throw new Error("Couleur invalide.");
  return withLock_(ss => {
    const sh = ss.getSheetByName("Categories");
    const row = data.id ? findRow_(sh, data.id) : 0;
    if (data.id && !row) throw new Error("Catégorie introuvable.");
    writeRow_(sh, row || sh.getLastRow() + 1, [data.id || Utilities.getUuid(), name, data.color]);
    return {ok: true};
  });
}

function deleteCategory(id) {
  return withLock_(ss => {
    const sh = ss.getSheetByName("Categories");
    const row = id ? findRow_(sh, id) : 0;
    if (!row) throw new Error("Catégorie introuvable.");
    if (sh.getLastRow() <= 2) throw new Error("Garde au moins une catégorie.");
    const used = readObjects_(ss.getSheetByName("Activities"), WF_HEADERS.Activities).some(a => a.category === id);
    if (used) throw new Error("Catégorie utilisée par des activités : change-les d'abord.");
    sh.deleteRow(row);
    return {ok: true};
  });
}

function ensureSheets_() {
  const ss = getSpreadsheet_();
  const missing = Object.keys(WF_HEADERS).some(name => !ss.getSheetByName(name));
  if (missing) setupWeekFlow();
  const initialized = getSpreadsheet_();
  Object.keys(WF_HEADERS).forEach(name => {
    if (!initialized.getSheetByName(name)) {
      throw new Error("Feuille manquante : " + name + ". Exécute setupWeekFlow() dans Apps Script.");
    }
  });
}

function getSpreadsheet_() {
  const props = PropertiesService.getScriptProperties();
  const existingId = props.getProperty("WF_SPREADSHEET_ID");
  if (existingId) {
    try {
      return SpreadsheetApp.openById(existingId);
    } catch (err) {
      props.deleteProperty("WF_SPREADSHEET_ID");
    }
  }
  const ss = SpreadsheetApp.create("WeekFlow Data");
  props.setProperty("WF_SPREADSHEET_ID", ss.getId());
  return ss;
}

function readObjects_(sheet, headers) {
  const range = sheet.getDataRange();
  const data = range.getValues();
  if (data.length < 2) return [];
  const shown = range.getDisplayValues();
  const tz = getSpreadsheet_().getSpreadsheetTimeZone();
  return data.map((row, r) => {
    const obj = {};
    headers.forEach((h, i) => {
      let v = row[i];
      if (v instanceof Date) {
        if (h === "date") v = Utilities.formatDate(v, tz, "yyyy-MM-dd");
        else if (h === "startTime" || h === "endTime") v = toTime_(shown[r][i]);
        else v = v.toISOString();
      }
      obj[h] = v == null ? "" : v;
    });
    return obj;
  }).slice(1).filter(o => o[headers[0]] !== "");
}

/** Anciennes cellules converties en heure par Sheets : on relit le texte affiché. */
function toTime_(text) {
  const m = String(text).match(/(\d{1,2})\s*[:h]\s*(\d{2})/);
  if (!m) return "";
  let h = Number(m[1]);
  if (/pm/i.test(text) && h < 12) h += 12;
  if (/am/i.test(text) && h === 12) h = 0;
  return String(h).padStart(2, "0") + ":" + m[2];
}

function validateActivity_(a) {
  if (!a || !String(a.title || "").trim()) throw new Error("Le titre est obligatoire.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a.date || "")) throw new Error("Date invalide.");
  if (![a.startTime, a.endTime].every(t => /^([01]\d|2[0-3]):[0-5]\d$/.test(t || ""))) {
    throw new Error("Heure invalide.");
  }
  const d = parseIsoDate_(a.date);
  if (d.getDate() !== Number(a.date.slice(8))) throw new Error("Date invalide.");
  if (a.status && !["planned", "done", "skipped"].includes(a.status)) throw new Error("Statut non autorisé.");
  if (a.endTime <= a.startTime) throw new Error("L'heure de fin doit être après l'heure de début.");
  if (Number(a.reminderMinutes || 0) < 0) throw new Error("Durée de rappel invalide.");
}

function parseIsoDate_(value) {
  const p = String(value).split("-").map(Number);
  return new Date(p[0], p[1] - 1, p[2]);
}
