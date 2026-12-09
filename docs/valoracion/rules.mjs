export const annex = "https://drive.google.com/file/d/1OgHgTUiHVtsKw7_pP-cWSadxTTCpodZe/view?usp=drive_link";

export const rubric = [
  { id: "title", name: "Títulos", max: 5, text: "Título oficial afín de Profesorado, universitario o de nivel superior. Para título profesional o secundario oficial de ETP se requiere capacitación docente." },
  { id: "training", name: "Postitulación y formación continua", max: 1, text: "Postítulos o posgrados pertinentes y formación profesional continua con validez nacional en el marco de la ETP. Se asignan 0,50 puntos por certificación." },
  { id: "course", name: "Cursos", max: 1, text: "Cursos pertinentes de más de 30 módulos. Se asignan 0,25 puntos por certificación." },
  { id: "experience", name: "Experiencia laboral", max: 3, text: "Experiencia docente en el nivel y modalidad requeridos, o en nivel superior y CFP en cursos de nivel 3 en la misma área, y experiencia profesional en el área. Se asigna 1 punto cada 36 meses completos por ítem." }
];

export const types = {
  unknown: { name: "Sin clasificar", group: "" },
  degree: { name: "Profesorado, título universitario o de nivel superior", group: "title" },
  profession: { name: "Título profesional con capacitación docente", group: "title", teaching: true },
  technical: { name: "Secundario oficial de ETP con capacitación docente", group: "title", teaching: true },
  postgraduate: { name: "Postítulo o posgrado", group: "training" },
  ongoing: { name: "Formación profesional continua con validez nacional", group: "training", national: true },
  course: { name: "Curso pertinente (más de 30 módulos)", group: "course" },
  teacher: { name: "Experiencia docente", group: "experience" },
  job: { name: "Experiencia profesional", group: "experience" }
};

export const statusLabels = { pending: "Por revisar", valid: "Validado", excluded: "No se computa" };
export const fields = ["name", "dni", "school", "region", "district", "course", "hours", "date"];

export const normalize = value => String(value ?? "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
export const fmt = value => new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
export const id = () => globalThis.crypto.randomUUID();
const text = (value, max) => typeof value === "string" ? value.slice(0, max) : "";
const entries = input => Array.isArray(input) ? input : [];
const whole = value => typeof value === "string" && /^\d+$/.test(value.trim()) ? Number(value) : value;
export const count = value => {
  const number = whole(value);
  return Number.isSafeInteger(number) && number >= 0 && number <= 12000 ? number : 0;
};

export function blankRecord() {
  return {
    id: id(), ...Object.fromEntries(fields.map(field => [field, ""])),
    docs: [], files: [], links: [], notes: "", teacherMonths: "", jobMonths: "",
    reviewed: false, sample: false
  };
}

export function isValid(doc) {
  const type = Object.hasOwn(types, doc.type) ? types[doc.type] : types.unknown;
  return doc.state === "valid" && doc.verified === true && Boolean(doc.label?.trim()) && Boolean(type.group)
    && (!type.teaching || doc.teaching === true) && (!type.national || doc.national === true)
    && (doc.type !== "course" || count(doc.modules) > 30);
}

export function score(record) {
  const active = record.docs.filter(isValid);
  const byGroup = cross => active.filter(doc => types[doc.type].group === cross);
  const teacher = active.some(doc => doc.type === "teacher") ? Math.floor(count(record.teacherMonths) / 36) : 0;
  const job = active.some(doc => doc.type === "job") ? Math.floor(count(record.jobMonths) / 36) : 0;
  const result = {
    title: byGroup("title").length ? 5 : 0,
    training: Math.min(2, byGroup("training").length) * 0.5,
    course: Math.min(4, byGroup("course").length) * 0.25,
    experience: Math.min(3, teacher + job)
  };
  const pending = record.docs.filter(doc => doc.state !== "excluded" && !isValid(doc)).length;
  const incompleteExperience = [
    ["teacher", record.teacherMonths], ["job", record.jobMonths]
  ].some(([type, months]) => active.some(doc => doc.type === type) && String(months).trim() === "");
  return {
    ...result, pending, incompleteExperience, teacher, job,
    total: result.title ? Object.values(result).reduce((sum, points) => sum + points, 0) : null
  };
}

export function driveLinks(value) {
  const matches = String(value).replace(/&amp;/g, "&").match(/https:\/\/(?:drive|docs)\.google\.com\/[^\s<>"'\u201c\u201d]+/gi) ?? [];
  const links = new Map();
  for (const match of matches) {
    const url = parseDrive(match.replace(/[),.;\]]+$/, ""));
    if (url && !links.has(url.key)) links.set(url.key, url);
  }
  return [...links.values()];
}

function parseDrive(value) {
  try {
    const url = new URL(value);
    const drive = url.hostname === "drive.google.com";
    if (url.protocol !== "https:" || url.username || url.password || url.port || (!drive && url.hostname !== "docs.google.com")) return null;
    const folder = drive && /\/folders\//.test(url.pathname);
    const key = url.pathname.match(/\/(?:d|folders)\/([a-zA-Z0-9_-]+)(?:\/|$)/)?.[1]
      ?? (drive && /^\/(?:open|uc)$/.test(url.pathname) ? url.searchParams.get("id") : null);
    if (!key || !/^[a-zA-Z0-9_-]{10,150}$/.test(key)) return null;
    const resourceKey = url.searchParams.get("resourcekey");
    const section = url.pathname.match(/^\/(document|spreadsheets|presentation|forms)\//)?.[1];
    const base = folder ? "https://drive.google.com/drive/folders/"
      : section ? "https://docs.google.com/" + section + "/d/"
      : "https://drive.google.com/file/d/";
    const suffix = folder ? "" : section ? "/edit" : "/view";
    return {
      key, folder, url: base + key + suffix + (resourceKey ? "?resourcekey=" + encodeURIComponent(resourceKey) : "")
    };
  } catch {
    return null;
  }
}

function kind(label) {
  const normalized = normalize(label).replace(/[_-]/g, " ");
  if (/\b(postitulos?|posgrados?|postgrados?|maestria|doctorado|especializacion)\b/.test(normalized)) return "postgraduate";
  if (/formacion profesional continua/.test(normalized)) return "ongoing";
  if (/experiencia docente|servicios? docentes?|antiguedad docente/.test(normalized)) return "teacher";
  if (/experiencia (?:laboral|profesional)|constancia laboral|certificado de trabajo/.test(normalized)) return "job";
  if (/\b(titulo secundario|secundario tecnico|tecnico secundario)\b/.test(normalized)) return "technical";
  if (/\b(titulo profesional)\b/.test(normalized)) return "profession";
  if (/\b(titulo universitario|titulo de nivel superior|profesorado|titulo docente|titulo oficial|tecnicatura superior|licenciatura|ingenieria)\b/.test(normalized)) return "degree";
  if (/\b(cursos?|capacitacion|taller)\b/.test(normalized)) return "course";
  return "unknown";
}

export function fingerprint(value) {
  let valueHash = 2166136261;
  for (const code of value) valueHash = Math.imul(valueHash ^ code.codePointAt(0), 16777619);
  return (valueHash >>> 0).toString(36) + "-" + value.length;
}

export function suggest(pages, filename, fileId = "") {
  const candidates = [];
  for (const page of pages) {
    const lines = page.text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    let line = lines.find(candidate => candidate.length <= 220 && kind(candidate) !== "unknown");
    const context = normalize(page.text);
    const detected = kind(line || page.text) === "unknown" && pages.length === 1 ? kind(filename) : kind(line || page.text);
    if (detected === "unknown") continue;
    const moduleValue = context.match(/\b(\d{1,4})\s*(?:\(\s*\d{1,4}\s*\)\s*)?modulos?\b/)?.[1] || "";
    const label = (line || filename || types[detected].name).slice(0, 180);
    candidates.push({
      id: id(), fileId, label, type: detected, state: "pending", modules: moduleValue,
      source: filename, page: page.number, note: "", verified: false, teaching: false, national: false
    });
  }
  return candidates.filter((doc, index) => candidates.findIndex(other =>
    normalize(other.label) === normalize(doc.label) && other.type === doc.type && other.modules === doc.modules) === index);
}

export function cleanRecord(input) {
  if (!input || typeof input !== "object" || !Array.isArray(input.docs)) return null;
  const result = blankRecord();
  for (const field of fields) result[field] = text(input[field], 180);
  result.id = typeof input.id === "string" && /^[a-zA-Z0-9-]{8,80}$/.test(input.id) ? input.id : result.id;
  result.notes = text(input.notes, 1500);
  result.teacherMonths = input.teacherMonths === "" || input.teacherMonths == null ? "" : String(count(input.teacherMonths));
  result.jobMonths = input.jobMonths === "" || input.jobMonths == null ? "" : String(count(input.jobMonths));
  result.sample = input.sample === true;
  result.links = driveLinks(entries(input.links).slice(0, 500).map(link => typeof link === "string" ? link : link?.url).join("\n"));
  const docIds = new Set();
  result.docs = entries(input.docs).slice(0, 5000).filter(doc => doc && typeof doc === "object").map(doc => {
    const docId = typeof doc.id === "string" && /^[a-zA-Z0-9-]{8,80}$/.test(doc.id) && !docIds.has(doc.id) ? doc.id : id();
    docIds.add(docId);
    return {
      id: docId, fileId: text(doc.fileId, 100), label: text(doc.label, 180), source: text(doc.source, 200),
      type: Object.hasOwn(types, doc.type) ? doc.type : "unknown",
      state: Object.hasOwn(statusLabels, doc.state) ? doc.state : "pending",
      modules: count(doc.modules) ? String(count(doc.modules)) : "",
      page: count(doc.page) || null, note: text(doc.note, 400),
      verified: doc.verified === true, teaching: doc.teaching === true, national: doc.national === true
    };
  });
  result.files = entries(input.files).slice(0, 500).filter(file => file && typeof file === "object").map(file => ({
    id: text(file.id, 100), name: text(file.name, 200), state: text(file.state, 40),
    read: count(file.read), total: count(file.total), scans: count(file.scans), hint: text(file.hint, 260)
  }));
  const currentScore = score(result);
  result.reviewed = input.reviewed === true && currentScore.pending === 0 && !currentScore.incompleteExperience;
  return result;
}
