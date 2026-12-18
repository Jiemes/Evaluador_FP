export const annex = "https://drive.google.com/file/d/1OgHgTUiHVtsKw7_pP-cWSadxTTCpodZe/view?usp=drive_link";

export const rubric = [
  { id: "title", name: "Títulos", max: 5, text: "Título oficial afín de Profesorado, universitario o de nivel superior. Para título profesional o secundario oficial de ETP se requiere capacitación docente." },
  { id: "training", name: "Postitulación y formación continua", max: 1, text: "Postítulos o posgrados pertinentes y formación profesional continua con validez nacional en el marco de la ETP. Se asignan 0,50 puntos por certificación." },
  { id: "course", name: "Cursos", max: 1, text: "Cursos pertinentes de más de 30 módulos. Se asignan 0,25 puntos por certificación." },
  { id: "experience", name: "Experiencia laboral", max: 3, text: "Experiencia docente en el nivel y modalidad requeridos, o en nivel superior y CFP en cursos de nivel 3 en la misma área, y experiencia profesional en el área. Se asigna 1 punto cada 36 meses completos por ítem." }
];

// Cada convocatoria define los únicos valores que se pueden seleccionar, importar y computar.
export const coverageNames = {
  subject: "Materia · primera instancia", subject2: "Materia · segunda instancia",
  coord: "Coordinación de Trayectorias", instructor: "Instructor de FP",
  legacy: "Ficha anterior · elegí una convocatoria"
};
const subjectScale = {
  profExp: { points: 5, label: "Profesor universitario o de nivel superior con experiencia" },
  prof: { points: 4, label: "Profesor universitario o de nivel superior sin experiencia" },
  habExp: { points: 4, label: "Título habilitante con experiencia" },
  hab: { points: 3, label: "Título habilitante sin experiencia" },
};
export const titleScale = {
  ...subjectScale,
  student75: { points: 2, label: "Estudiante regular con el 75 % o más de las materias aprobadas" },
  student50: { points: 1, label: "Estudiante regular con más del 50 % y menos del 75 % de las materias aprobadas" }
};
export const coordScale = {
  socialBoth: { points: 5, label: "Trabajador social con capacitación docente y experiencia" },
  socialExp: { points: 4, label: "Trabajador social sin capacitación docente y con experiencia" },
  socialTraining: { points: 4, label: "Trabajador social con capacitación docente y sin experiencia acreditada" },
  teacherExp: { points: 3, label: "Docente con título habilitante y experiencia" },
  counselorExp: { points: 3, label: "Orientador social sin capacitación docente y con experiencia" },
  teacher: { points: 2, label: "Docente con título habilitante sin experiencia acreditada" },
  counselor: { points: 2, label: "Orientador social sin capacitación docente ni experiencia acreditada" }
};
const scales = { subject: subjectScale, subject2: titleScale, coord: coordScale };
export const usesScale = record => Object.hasOwn(scales, record.coverage);
export const titleCriteria = record => usesScale(record)
  ? ["pending", ...Object.keys(scales[record.coverage]), "missing"]
  : ["pending", "valid", "missing"];
export const selectedTitle = record => record.mode === "quick" ? record.quick.title : record.detailTitle;
export function titlePoints(record, key) {
  if (usesScale(record)) {
    const scale = scales[record.coverage];
    return Object.hasOwn(scale, key) ? scale[key].points : 0;
  }
  return key === "valid" ? 5 : 0;
}

export const types = {
  academic: { name: "Título o constancia de estudiante regular", group: "title" },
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

// La carga rápida registra subtotales ya comprobados por quien revisó el legajo.
export const quickValues = {
  title: ["pending", "valid", ...Object.keys(titleScale), ...Object.keys(coordScale), "missing"],
  training: [0, 0.5, 1],
  course: [0, 0.25, 0.5, 0.75, 1],
  experience: [0, 1, 2, 3]
};

function cleanQuick(input) {
  return Object.fromEntries(rubric.map(({ id }) => {
    const options = quickValues[id];
    return [id, options.includes(input?.[id]) ? input[id] : options[0]];
  }));
}

export function blankRecord(mode = "detail") {
  return {
    id: id(), ...Object.fromEntries(fields.map(field => [field, ""])),
    mode, identity: "pending", coverage: "subject", quick: cleanQuick(), detailTitle: "pending",
    docs: [], files: [], links: [], notes: "", teacherMonths: "", jobMonths: "",
    reviewed: false, sample: false, teacherSeal: null, jobSeal: null
  };
}

const wordKey = value => normalize(value).replace(/[^a-z0-9]+/g, " ").trim();
const superiorTitle = title => /\b(profesorado|titulo docente|tecnico superior|tecnicatura superior)\b/.test(title);

function isSecondaryTechnical(value) {
  const title = wordKey(value);
  if (superiorTitle(title)) return false;
  return /\b(titulo (?:oficial )?(?:de )?secundario|secundario tecnico|tecnico secundario)\b/.test(title)
    || /\beducacion secundaria tecnico profesional\b/.test(title)
    || (/\bnivel secundario\b/.test(title) && /\b(educacion tecnico profesional|e\s*t\s*p)\b/.test(title));
}

function needsTeachingForSecondary(doc) {
  return doc.type === "degree" && (isSecondaryTechnical(doc.label)
    || (!superiorTitle(wordKey(doc.label)) && isSecondaryTechnical(doc.source)));
}

export function isValid(doc) {
  const type = Object.hasOwn(types, doc.type) ? types[doc.type] : types.unknown;
  if (needsTeachingForSecondary(doc)) return false;
  return doc.state === "valid" && doc.verified === true && Boolean(doc.label?.trim()) && Boolean(type.group)
    && (!type.teaching || doc.teaching === true) && (!type.national || doc.national === true)
    && (doc.type !== "course" || count(doc.modules) > 30);
}

function reviewCertificates(docs) {
  const certificates = docs.map(doc => ({ ref: wordKey(doc.certificateRef), label: wordKey(doc.label) }));
  const namedWithRef = new Set(certificates.filter(doc => doc.ref).map(doc => doc.label));
  const uniqueRefs = new Set(certificates.filter(doc => doc.ref).map(doc => doc.ref));
  const unnamedRefs = new Set(certificates.filter(doc => !doc.ref && !namedWithRef.has(doc.label)).map(doc => doc.label));
  const sourcesByLabel = new Map();
  const missingRefs = new Set();
  for (const doc of docs) {
    if (!(doc.fileId || doc.source)) continue;
    const label = wordKey(doc.label);
    if (!sourcesByLabel.has(label)) sourcesByLabel.set(label, new Set());
    sourcesByLabel.get(label).add(JSON.stringify([doc.fileId || wordKey(doc.source), doc.page || null]));
    if (!wordKey(doc.certificateRef)) missingRefs.add(label);
  }
  return {
    count: uniqueRefs.size + unnamedRefs.size,
    ambiguous: [...missingRefs].some(label => sourcesByLabel.get(label).size > 1)
  };
}

export function score(record) {
  // La falta confirmada del DNI suspende la valoración sin eliminar antecedentes.
  if (record.identity === "missing") {
    return { title: 0, training: 0, course: 0, experience: 0, total: null, pending: 0,
      identityMissing: true, incompleteExperience: false, ambiguousCertificates: false };
  }
  if (record.mode === "quick") {
    const { title, training, course, experience } = cleanQuick(record.quick);
    const points = titlePoints(record, title);
    return {
      title: points, training, course, experience, pending: !points && title !== "missing" ? 1 : 0,
      incompleteExperience: false, ambiguousCertificates: false,
      total: points ? points + training + course + experience : null
    };
  }
  const active = record.docs.filter(isValid);
  const byGroup = cross => active.filter(doc => types[doc.type].group === cross);
  const training = reviewCertificates(byGroup("training"));
  const course = reviewCertificates(byGroup("course"));
  const teaching = experienceReview(record, "teacher", active);
  const working = experienceReview(record, "job", active);
  const teacher = teaching.confirmed ? Math.floor(teaching.seal.months / 36) : 0;
  const job = working.confirmed ? Math.floor(working.seal.months / 36) : 0;
  const proofs = byGroup("title");
  const supported = proofs.some(doc => doc.type === "academic");
  const detailPoints = titlePoints(record, record.detailTitle);
  const needsCriterion = usesScale(record) && (record.detailTitle === "missing"
    ? proofs.length > 0 : !detailPoints || !supported);
  const result = {
    title: usesScale(record) ? (supported ? detailPoints : 0) : (proofs.some(doc => doc.type !== "academic") ? 5 : 0),
    training: Math.min(2, training.count) * 0.5,
    course: Math.min(4, course.count) * 0.25,
    experience: Math.min(3, teacher + job)
  };
  const pending = record.docs.filter(doc => doc.state !== "excluded" && !isValid(doc)).length;
  const incompleteExperience = [teaching, working].some(review => review.pending);
  return {
    ...result, pending: pending + Number(needsCriterion), needsCriterion, incompleteExperience, ambiguousCertificates: training.ambiguous || course.ambiguous, teacher, job,
    total: result.title ? Object.values(result).reduce((sum, points) => sum + points, 0) : null
  };
}

export function courseKey(value) {
  return normalize(value).trim().replace(/\s+/g, " ");
}

export function experienceReview(record, type, active = record.docs.filter(isValid)) {
  const docs = active.filter(doc => doc.type === type);
  const saved = record[type + "Seal"];
  const value = String(record[type + "Months"] ?? "").trim();
  const evidence = docs.map(doc => [doc.id, doc.label, doc.source || "", doc.page || null, doc.fileId || "", doc.note || "", doc.certificateRef || ""])
    .sort(([a], [b]) => a.localeCompare(b));
  const canConfirm = docs.length > 0 && /^\d+$/.test(value) && Number(value) <= 12000;
  const seal = canConfirm ? { months: count(value), signature: JSON.stringify([courseKey(record.course), evidence]) } : null;
  const confirmed = Boolean(seal && saved?.months === seal.months && saved.signature === seal.signature);
  return { seal, confirmed, pending: !confirmed && (docs.length > 0 || count(value) > 0) };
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
  if (isSecondaryTechnical(label)) return "technical";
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
    const line = lines.find(candidate => candidate.length <= 220 && kind(candidate) !== "unknown");
    const context = normalize(page.text);
    const detected = isSecondaryTechnical(page.text) ? "technical" : kind(line || (pages.length === 1 ? filename : page.text));
    if (detected === "unknown") continue;
    const moduleValue = context.match(/\b(\d{1,4})\s*(?:\(\s*\d{1,4}\s*\)\s*)?modulos?\b/)?.[1] || "";
    const label = (line || filename || types[detected].name).slice(0, 180);
    candidates.push({
      id: id(), fileId, label, type: detected, state: "pending", modules: moduleValue,
      source: filename, page: page.number, note: "", verified: false, teaching: false, national: false
    });
  }
  return candidates;
}

export function cleanRecord(input) {
  if (!input || typeof input !== "object" || !Array.isArray(input.docs)) return null;
  const result = blankRecord();
  for (const field of fields) result[field] = text(input[field], 180);
  result.id = typeof input.id === "string" && /^[a-zA-Z0-9-]{8,80}$/.test(input.id) ? input.id : result.id;
  // Las fichas anteriores a la carga rápida conservan el cómputo por constancia.
  result.mode = input.mode === "quick" ? "quick" : "detail";
  result.identity = ["verified", "missing"].includes(input.identity) ? input.identity : "pending";
  // Abrir o sincronizar una ficha anterior nunca reinterpreta sus cinco puntos.
  result.coverage = Object.hasOwn(coverageNames, input.coverage) ? input.coverage : "legacy";
  result.detailTitle = usesScale(result) && titleCriteria(result).includes(input.detailTitle) ? input.detailTitle : "pending";
  result.quick = cleanQuick(input.quick);
  if (!titleCriteria(result).includes(result.quick.title)) result.quick.title = "pending";
  const validQuick = rubric.every(({ id }) => result.quick[id] === input.quick?.[id]);
  if (result.mode === "quick" && !validQuick) result.quick.title = "pending";
  result.notes = text(input.notes, 1500);
  result.teacherMonths = input.teacherMonths === "" || input.teacherMonths == null ? "" : String(count(input.teacherMonths));
  result.jobMonths = input.jobMonths === "" || input.jobMonths == null ? "" : String(count(input.jobMonths));
  result.sample = input.sample === true;
  for (const type of ["teacher", "job"]) {
    const seal = input[type + "Seal"];
    if (Number.isInteger(seal?.months) && typeof seal.signature === "string") {
      result[type + "Seal"] = { months: seal.months, signature: seal.signature };
    }
  }
  result.links = driveLinks(entries(input.links).slice(0, 500).map(link => typeof link === "string" ? link : link?.url).join("\n"));
  const docIds = new Set();
  result.docs = entries(input.docs).slice(0, 5000).filter(doc => doc && typeof doc === "object").map(doc => {
    const docId = typeof doc.id === "string" && /^[a-zA-Z0-9-]{8,80}$/.test(doc.id) && !docIds.has(doc.id) ? doc.id : id();
    docIds.add(docId);
    const legacyTechnical = needsTeachingForSecondary(doc);
    const mismatched = types[doc.type]?.group === "title" && (usesScale(result) !== (doc.type === "academic"));
    return {
      id: docId, fileId: text(doc.fileId, 100), label: text(doc.label, 180), certificateRef: text(doc.certificateRef, 180), source: text(doc.source, 200),
      type: legacyTechnical ? "technical" : (Object.hasOwn(types, doc.type) ? doc.type : "unknown"),
      state: (legacyTechnical || mismatched) && doc.state !== "excluded" ? "pending" : (Object.hasOwn(statusLabels, doc.state) ? doc.state : "pending"),
      modules: count(doc.modules) ? String(count(doc.modules)) : "",
      page: count(doc.page) || null, note: text(doc.note, 400),
      verified: !legacyTechnical && !mismatched && doc.verified === true, teaching: doc.teaching === true, national: doc.national === true
    };
  });
  result.files = entries(input.files).slice(0, 500).filter(file => file && typeof file === "object").map(file => ({
    id: text(file.id, 100), name: text(file.name, 200), state: text(file.state, 40),
    read: count(file.read), total: count(file.total), scans: count(file.scans), hint: text(file.hint, 260)
  }));
  const currentScore = score(result);
  result.reviewed = input.reviewed === true && currentScore.pending === 0 && !currentScore.incompleteExperience && !currentScore.ambiguousCertificates;
  return result;
}
