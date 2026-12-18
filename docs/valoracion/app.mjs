import { coverageNames, selectedTitle, titleCriteria, titleScale, coordScale, usesScale, annex, blankRecord, cleanRecord, count, courseKey, driveLinks, experienceReview, fields, fingerprint, fmt, id, isValid, normalize, quickValues, rubric, score, statusLabels, suggest, types } from "./rules.mjs?v=20261218c";
import { informeTabulados } from "./tabulados.mjs?v=20261218c";
import { createHelp, help } from "./help.mjs?v=20261218c";
import { connectWorkspace, SharedConflict } from "./shared-workspace.mjs?v=20261218c";

const $ = selector => document.querySelector(selector);
const token = "valoracion-fp-anexo-viii-v1";
const labels = {
  name: "Apellido y nombre", dni: "DNI", school: "Establecimiento", region: "Región",
  district: "Distrito", course: "Espacio curricular, módulo o cargo", hours: "Horas reloj / módulos", date: "Fecha de evaluación"
};
const temp = new Map();
let records = [];
let currentId;
let modalSave;
let toastTimer;
let importBusy = false;
let restoreBusy = false;
let modalBusy = false;
let commission;
let member;
let syncBusy = false;
let syncTimer;
let syncMessage = "";
const sharedRows = new Map();
const conflicts = new Set();

function el(tag, content, attributes = {}) {
  const element = document.createElement(tag);
  if (content !== undefined && content !== null) element.textContent = content;
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  return element;
}

function captionWithHelp(label, key, wording, extraClass = "") {
  const caption = el("div", null, { class: "field-caption" + (extraClass ? " " + extraClass : "") });
  caption.append(label, createHelp(key, wording));
  return caption;
}

function fieldWithHelp(input, label, key, wording) {
  if (input.type === "checkbox") {
    label.prepend(input);
    return key ? captionWithHelp(label, key, wording, "check-caption") : label;
  }
  if (!key) {
    label.append(input);
    return label;
  }
  input.id = "input-" + id();
  label.htmlFor = input.id;
  const field = el("div", null, { class: "field-block" });
  field.append(captionWithHelp(label, key, wording), input);
  return field;
}

function installHelp() {
  for (const mount of document.querySelectorAll("[data-help-key]")) {
    mount.replaceWith(createHelp(mount.dataset.helpKey, mount.dataset.helpLabel));
  }
  for (const [id, scale] of [["#guide-scale", titleScale], ["#guide-coord-scale", coordScale]]) {
    $(id).replaceChildren(...Object.values(scale).map(({ label, points }) => {
      const row = el("tr");
      row.append(el("td", label), el("td", fmt(points)));
      return row;
    }));
  }
  $("#guide-items").replaceChildren(...rubric.filter(group => group.id !== "title").map(group => {
    const card = el("section", null, { class: "guide-example" });
    const [description, example] = help[group.id];
    const note = el("p", null, { class: "guide-example-note" });
    note.append(el("strong", "Ejemplo"), document.createTextNode(" · " + example));
    card.append(el("h3", group.name), el("p", description), note);
    return card;
  }));
}

function button(text, action, classes = "button ghost", details = {}) {
  return el("button", text, { type: "button", class: classes, "data-action": action, ...details });
}

function anchor(text, href) {
  return el("a", text, { href, target: "_blank", rel: "noopener noreferrer" });
}

const current = () => records.find(record => record.id === currentId);
const hasQuick = record => record.quick.title !== "pending" || record.quick.training || record.quick.course || record.quick.experience;
const hasDetail = record => record.docs.length || record.files.length || record.teacherMonths.trim() || record.jobMonths.trim();
const hasContent = record => record.sample || record.detailTitle !== "pending" || fields.some(field => record[field].trim())
  || record.notes.trim() || hasQuick(record) || hasDetail(record) || record.links.length;
const savedRecords = () => records.filter(hasContent);

function store() {
  if (member) {
    updateCommissionBar();
    clearTimeout(syncTimer);
    if (unsavedRecords().some(record => !conflicts.has(record.id))) syncTimer = setTimeout(saveShared, 900);
    return;
  }
  try {
    sessionStorage.setItem(token, JSON.stringify({ records, currentId }));
  } catch {
    toast("No se pudo guardar en la pestaña. Podés descargar un respaldo desde Aspirantes.");
  }
}

function toast(message) {
  const node = $("#toast");
  node.textContent = message;
  node.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { node.hidden = true; }, 4500);
}

function initial() {
  try {
    const session = JSON.parse(sessionStorage.getItem(token));
    if (Array.isArray(session?.records)) records = session.records.map(cleanRecord).filter(Boolean);
    currentId = session?.currentId;
  } catch {
    records = [];
  }
  if (!current()) {
    if (!records.length) records.push(blankRecord("quick"));
    currentId = records[0].id;
  }
}

function unsavedRecords() {
  return savedRecords().filter(record => sharedRows.get(record.id)?.signature !== JSON.stringify(record));
}

function updateCommissionBar() {
  $("#commission-label").textContent = member ? "Espacio de la comisión" : "Trabajo en esta pestaña";
  $("#storage-note").textContent = member
    ? "Tu ficha se guarda para el equipo. Podés dejar los originales en Drive."
    : "Sin iniciar sesión, trabajás solo en esta pestaña. Guardá un respaldo antes de cerrarla.";
  $("[data-action=demo]").hidden = Boolean(member);
  const pending = member ? unsavedRecords() : [];
  let status = "Ingresá para ver y editar los aspirantes del equipo.";
  if (member) {
    status = syncMessage || (syncBusy ? "Sincronizando…" : pending.length ? "Cambios pendientes de guardar." : "Evaluaciones guardadas y disponibles para el equipo.");
  }
  if ($("#commission-status").textContent !== status) $("#commission-status").textContent = status;
  for (const [action, visible, disabled] of [
    ["login", !member, false], ["save", Boolean(member), syncBusy || !pending.some(record => !conflicts.has(record.id))],
    ["refresh", Boolean(member), syncBusy], ["resolve", conflicts.size > 0, syncBusy],
    ["members", Boolean(member?.admin), false], ["logout", Boolean(member), syncBusy]
  ]) {
    const control = $(`[data-action=commission-${action}]`);
    control.hidden = !visible;
    control.disabled = disabled;
  }
}

function loadSharedRows(rows, { discardConflicts = false } = {}) {
  const pending = new Map(unsavedRecords().filter(record => !discardConflicts || !conflicts.has(record.id)).map(record => [record.id, record]));
  const blank = current() && !hasContent(current()) ? current() : null;
  const oldRows = new Map(sharedRows);
  sharedRows.clear();
  records = [];
  for (const row of rows) {
    const record = cleanRecord(row.evaluation);
    if (!record || record.id !== row.id) continue;
    const edited = pending.get(record.id);
    if (edited) {
      if (oldRows.has(record.id)) sharedRows.set(record.id, oldRows.get(record.id));
      pending.delete(record.id);
    } else {
      sharedRows.set(record.id, { revision: row.revision, signature: JSON.stringify(record) });
    }
    records.push(edited || record);
  }
  for (const [recordId, record] of pending) {
    if (oldRows.has(recordId)) sharedRows.set(recordId, oldRows.get(recordId));
    records.push(record);
  }
  if (blank) records.push(blank);
  keepCurrent();
  if (discardConflicts) conflicts.clear();
}

function keepCurrent() {
  if (current()) return;
  if (!records.length) records.push(blankRecord("quick"));
  currentId = records[0].id;
}

async function activateCommission() {
  const identity = await commission.open();
  if (!identity) return false;
  const rows = await commission.list();
  member = identity;
  records = [];
  currentId = undefined;
  loadSharedRows(rows);
  temp.clear();
  pdfInputs.clear();
  syncMessage = "";
  render();
  openPage(location.hash === "#ayuda" ? "ayuda" : "aspirantes");
  return true;
}

function leaveCommission() {
  member = undefined;
  records = [];
  currentId = undefined;
  clearTimeout(syncTimer);
  sharedRows.clear();
  conflicts.clear();
  syncMessage = "";
  temp.clear();
  pdfInputs.clear();
  $("#print-sheet").replaceChildren();
  $("#import-status").hidden = true;
  initial();
  render();
  page();
}

async function saveShared() {
  if (!member || syncBusy) return;
  clearTimeout(syncTimer);
  const pending = unsavedRecords().filter(record => !conflicts.has(record.id))
    .map(record => ({ recordId: record.id, signature: JSON.stringify(record) }));
  if (!pending.length) return;
  syncBusy = true;
  syncMessage = "";
  let saveFailed = false;
  updateCommissionBar();
  try {
    for (const { recordId, signature } of pending) {
      try {
        const row = await commission.save(JSON.parse(signature), sharedRows.get(recordId)?.revision);
        sharedRows.set(recordId, { revision: row.revision, signature });
      } catch (error) {
        if (!(error instanceof SharedConflict)) throw error;
        conflicts.add(recordId);
      }
    }
  } catch {
    saveFailed = true;
  } finally {
    syncBusy = false;
    syncMessage = conflicts.size
      ? "Una ficha cambió en otra sesión. Podés guardar un respaldo de tu copia o abrir la versión compartida."
      : saveFailed ? "No se pudo guardar. Tus cambios siguen abiertos en esta pestaña." : "";
    updateCommissionBar();
    if (!saveFailed && unsavedRecords().some(record => !conflicts.has(record.id))) syncTimer = setTimeout(saveShared, 200);
  }
}

async function refreshShared({ discardConflicts = false } = {}) {
  if (!member || syncBusy || importBusy || restoreBusy) return;
  if (unsavedRecords().length && !discardConflicts) {
    toast("Guardá los cambios de esta pestaña antes de actualizar la lista.");
    return;
  }
  syncBusy = true;
  updateCommissionBar();
  try {
    const identity = await commission.open();
    if (!identity) {
      if (unsavedRecords().length) throw new Error("Hay cambios pendientes y falta acceso.");
      await commission.signOut().catch(() => {});
      leaveCommission();
      toast("Tu sesión terminó o el acceso fue retirado.");
      return;
    }
    loadSharedRows(await commission.list(), { discardConflicts });
    member = identity;
    syncMessage = "";
    render();
  } catch {
    syncMessage = "No se pudo actualizar la lista compartida.";
  } finally {
    syncBusy = false;
    updateCommissionBar();
    if (member && unsavedRecords().some(record => !conflicts.has(record.id))) store();
  }
}

async function removeShared(items) {
  if (syncBusy) return "Esperá a que termine la sincronización.";
  if (items.some(item => conflicts.has(item.id))) return "Actualizá la ficha que cambió antes de borrarla.";
  const selection = items.filter(item => sharedRows.has(item.id)).map(item => ({
    id: item.id, revision: sharedRows.get(item.id).revision
  }));
  syncBusy = true;
  updateCommissionBar();
  try {
    await commission.remove(selection);
    for (const { id: removedId } of selection) sharedRows.delete(removedId);
  } catch (error) {
    return error instanceof SharedConflict
      ? "Alguien cambió la lista. Cerrá esta confirmación y actualizala antes de borrar."
      : "No se pudo borrar en el espacio de la comisión. Volvé a intentarlo.";
  } finally {
    syncBusy = false;
    updateCommissionBar();
  }
}

function loginCommission() {
  if (importBusy || restoreBusy) {
    toast("Esperá a que termine la importación antes de ingresar.");
    return;
  }
  if (commission && sessionStorage.getItem("evaluador-fp-activar-cuenta")) {
    passwordDialog();
    return;
  }
  modal("Ingresar a la comisión", "Ingresar", [
    labeled("email", "Correo autorizado", { type: "email", required: "", autocomplete: "username" }),
    labeled("password", "Contraseña", { type: "password", required: "", autocomplete: "current-password" })
  ], async data => {
    try {
      commission = await connectWorkspace();
      await commission.signIn(data.get("email").trim(), data.get("password"));
      if (!await activateCommission()) {
        await commission.signOut();
        return "Esta cuenta todavía no tiene acceso a la comisión.";
      }
    } catch {
      return "No se pudo ingresar. Revisá el correo y la contraseña o pedí un nuevo enlace a quien administra los accesos.";
    }
  });
}

async function logoutCommission() {
  if (syncBusy || importBusy || restoreBusy) return;
  if (unsavedRecords().length) {
    toast("Guardá los cambios o resolvé las fichas modificadas antes de cerrar sesión.");
    return;
  }
  try {
    await commission.signOut();
    leaveCommission();
  } catch {
    toast("No se pudo cerrar la sesión. Volvé a intentarlo.");
  }
}

function resolveShared() {
  if (!conflicts.size || syncBusy) return;
  modal("Abrir la versión compartida", "Abrir versión compartida", [
    el("p", "Esto reemplaza tus cambios pendientes en las fichas en conflicto. Si querés conservar tu copia, podés exportar un respaldo antes de continuar.")
  ], async () => {
    await refreshShared({ discardConflicts: true });
    if (conflicts.size) return "La versión actual todavía no pudo cargarse.";
  });
}

function passwordDialog() {
  modal("Creá tu contraseña", "Guardar e ingresar", [
    el("p", "Usá al menos 12 caracteres. La contraseña te permitirá volver a ingresar con tu correo."),
    labeled("password", "Contraseña nueva", { type: "password", required: "", minlength: 12, autocomplete: "new-password" })
  ], async data => {
    try {
      await commission.setPassword(data.get("password"));
      sessionStorage.removeItem("evaluador-fp-activar-cuenta");
      if (!await activateCommission()) return "La cuenta todavía no tiene acceso a la comisión.";
    } catch {
      return "No se pudo guardar la contraseña. Probá con otra contraseña de al menos 12 caracteres.";
    }
  });
}

async function commissionAccess() {
  const invitation = new URLSearchParams(location.hash.slice(1));
  const setup = invitation.get("activar");
  const invite = invitation.get("invitacion");
  if (setup || invite) history.replaceState(null, "", "#aspirantes");
  try {
    commission = await connectWorkspace();
    if (setup || invite) {
      await commission.accept(setup ? await commission.setup(setup) : invite);
      sessionStorage.setItem("evaluador-fp-activar-cuenta", "1");
      passwordDialog();
    } else if (sessionStorage.getItem("evaluador-fp-activar-cuenta") && await commission.open()) {
      passwordDialog();
    } else {
      await activateCommission();
    }
  } catch {
    if (setup || invite) toast("Este enlace de acceso venció o ya se usó. Pedí uno nuevo a quien administra los accesos.");
  }
}

async function manageMembers() {
  if (!member?.admin) return;
  let members;
  try {
    members = await commission.members();
  } catch {
    toast("No se pudieron consultar los accesos.");
    return;
  }
  const list = el("ul", null, { class: "commission-members" });
  for (const item of members) {
    const entry = el("li");
    entry.append(el("span", item.email + (item.email === member.email ? " · Administrador" : "")));
    if (item.email !== member.email) {
      const remove = button("Retirar acceso", "remove-member", "button danger compact");
      remove.addEventListener("click", () => {
        $("#modal").addEventListener("close", () => modal("¿Retirar acceso a la comisión?", "Retirar acceso", [
          el("p", "Se retirará el acceso a " + item.email + ". Sus fichas guardadas seguirán disponibles para el equipo.")
        ], async () => {
          try {
            await commission.revoke(item.user_id);
            toast("Acceso retirado.");
          } catch {
            return "No se pudo retirar el acceso.";
          }
        }, { destructive: true }), { once: true });
        $("#modal").close();
      });
      entry.append(remove);
    }
    list.append(entry);
  }
  const secret = labeled("link", "Enlace personal para copiar", { readonly: "" });
  secret.hidden = true;
  const copyHelp = el("p", null, { role: "status", hidden: "" });
  modal("Administrar accesos", "Generar invitación", [
    list, labeled("email", "Correo de la persona que querés autorizar", { type: "email", required: "" }),
    secret, copyHelp
  ], async data => {
    const email = data.get("email").trim().toLowerCase();
    if (email === member.email) return "Tu cuenta ya es la administradora de la comisión.";
    try {
      const token = await commission.invite(email);
      const url = new URL(location.href);
      url.hash = "invitacion=" + encodeURIComponent(token);
      secret.querySelector("input").value = url.href;
      secret.hidden = false;
      copyHelp.hidden = false;
      copyHelp.textContent = "Compartí este enlace de un solo uso por privado con " + email + ".";
      secret.querySelector("input").select();
      return true;
    } catch {
      return "No se pudo generar la invitación. Revisá el correo y volvé a intentar.";
    }
  });
}

function openPage(tab) {
  window.location.hash = tab;
  page();
}

function page() {
  const hash = window.location.hash.slice(1);
  const area = ["aspirantes", "ayuda"].includes(hash) ? hash : "evaluacion";
  $("#evaluation").hidden = area !== "evaluacion";
  $("#applicants").hidden = area !== "aspirantes";
  $("#help-page").hidden = area !== "ayuda";
  for (const link of document.querySelectorAll("[data-tab]")) {
    if (link.dataset.tab === area) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  if (area === "evaluacion" && current() && $("#details-form").dataset.record !== currentId) render();
  if (area === "aspirantes") {
    renderList();
    if (member && !unsavedRecords().length) refreshShared();
  }
}

function sameCall() {
  const previous = current();
  if (!previous.name.trim() || !previous.course.trim() || previous.sample) return;
  const context = ["school", "region", "district", "course", "hours"];
  modal("Otro aspirante de esta convocatoria", "Crear ficha", [
    el("p", context.map(key => previous[key]).filter(Boolean).join(" · ")),
    el("p", "Solo se copiarán los datos de la convocatoria. Revisá en Aspirantes si ya existe una ficha para esta persona."),
    labeled("name", "Apellido y nombre del nuevo aspirante", { required: "", maxlength: 120 })
  ], data => {
    const name = data.get("name").trim();
    if (!name) return "Escribí el apellido y nombre.";
    const next = blankRecord("quick");
    for (const field of context) next[field] = previous[field];
    next.name = name;
    next.coverage = previous.coverage === "legacy" ? "subject" : previous.coverage;
    records.push(next);
    currentId = next.id;
    $("#import-status").hidden = true;
    store();
    render();
    window.scrollTo({ top: 0 });
    toast("Ficha creada. Revisá los datos de la convocatoria.");
  });
}

function newRecord() {
  const blank = records.find(record => !hasContent(record));
  const record = blank || blankRecord("quick");
  record.mode = "quick";
  record.coverage = "subject";
  if (!blank) records.push(record);
  currentId = record.id;
  $("#import-status").hidden = true;
  store();
  render();
  openPage("evaluacion");
  window.scrollTo({ top: 0 });
}

function confirmDelete(all) {
  const record = current();
  const total = savedRecords().length;
  if (importBusy || restoreBusy) {
    toast("Esperá a que termine la importación para borrar datos.");
    return;
  }
  if (all ? !total : !record || !hasContent(record)) return;

  const place = member ? " del espacio de la comisión." : " de esta pestaña.";
  const summary = all
    ? "Se " + (total === 1 ? "borrará 1 evaluación" : "borrarán " + total + " evaluaciones") + place
    : "Se borrarán los datos y antecedentes de " + (record.name.trim() || "la evaluación abierta") + place;
  modal(
    all ? "¿Seguro que querés borrar todas las evaluaciones?" : "¿Seguro que querés borrar esta evaluación?",
    all ? "Borrar todo" : "Borrar evaluación",
    [el("p", summary), el("p", "Para recuperar una evaluación borrada necesitás un respaldo JSON guardado.")],
    async () => {
      if (importBusy || restoreBusy) return "Esperá a que termine la importación para borrar datos.";
      if (member) {
        const error = await removeShared(all ? savedRecords() : [record]);
        if (error) return error;
      }
      records = all ? [] : records.filter(item => item.id !== record.id);
      if (!current()) {
        const blank = records.find(item => !hasContent(item)) || blankRecord("quick");
        if (!records.includes(blank)) records.push(blank);
        currentId = blank.id;
      }

      const retainedFiles = new Set(records.flatMap(item => item.files.map(file => file.id)));
      for (const fileId of new Set([...temp.keys(), ...pdfInputs.keys()])) {
        if (retainedFiles.has(fileId)) continue;
        temp.delete(fileId);
        pdfInputs.delete(fileId);
      }
      $("#import-status").hidden = true;
      $("#import-status").textContent = "";
      $("#print-sheet").replaceChildren();
      if (all) $("#search").value = "";
      store();
      render();
      toast(all ? "Se borraron las evaluaciones" + place : "Evaluación borrada.");
      queueMicrotask(() => (all ? $("#search") : $("#details-form").elements.name).focus());
    },
    { destructive: true }
  );
}

function invalidate(record) {
  record.reviewed = false;
  store();
}

function render() {
  const record = current();
  if (!record) return;
  const form = $("#details-form");
  for (const field of fields) form.elements[field].value = record[field];
  $("#notes").value = record.notes;
  $("#coverage").value = record.coverage;
  $("#identity").value = record.identity;
  $("#legacy-notice").hidden = record.coverage !== "legacy";
  if (form.dataset.record !== record.id) {
    form.dataset.record = record.id;
    $("#extra-fields").open = fields.some(key => !["course", "name"].includes(key) && record[key].trim());
    $("#optional-documents").open = Boolean(record.files.length);
  }
  renderMode(record);
  renderFiles();
  renderRubric();
  renderSummary();
  updateCommissionBar();
  if (!$("#applicants").hidden) renderList();
}

function renderSummary() {
  const record = current();
  const result = score(record);
  $("#nav-count").textContent = savedRecords().length;
  $("[data-action=same-call]").hidden = record.sample || !record.name.trim() || !record.course.trim();
  $("[data-action=delete-current]").disabled = !hasContent(record);
  $("#score-status").textContent = result.identityMissing ? "DNI no presentado" : record.reviewed ? "Revisión registrada" : "En revisión";
  $("#score-total").textContent = result.total === null ? "—" : fmt(result.total);
  $("#score-progress").style.width = ((result.total ?? 0) * 10) + "%";
  $("#score-items").replaceChildren(...rubric.map(group => {
    const line = el("div", null, { class: "score-line" });
    line.append(el("span", group.name), el("span", (result.identityMissing ? "—" : fmt(result[group.id])) + " / " + group.max));
    return line;
  }));
  const gate = $("#gate");
  gate.classList.toggle("ok", Boolean(result.title));
  if (result.identityMissing) gate.textContent = "Sin puntaje por falta de copia del DNI. Se conservan los antecedentes cargados.";
  else if (record.coverage === "legacy") gate.textContent = "Puntaje anterior conservado. Para aplicar el acuerdo, elegí el tipo de convocatoria y revisá Títulos.";
  else if (usesScale(record)) {
    if (result.title) gate.textContent = titleDescription(record) + (result.pending || result.incompleteExperience || result.ambiguousCertificates ? ". Revisá los demás antecedentes." : "");
    else if (result.needsCriterion && record.detailTitle === "missing") gate.textContent = "Hay una constancia académica validada. Revisá la categoría o la constancia.";
    else if (selectedTitle(record) === "missing") gate.textContent = "Sin acreditación. La ficha queda sin puntaje total.";
    else if (selectedTitle(record) === "pending") gate.textContent = "Elegí la categoría de Títulos. Si falta verificarla, dejá la ficha en revisión.";
    else gate.textContent = "Validá la constancia que respalda la categoría elegida para calcular el total.";
  }
  else if (record.reviewed && !result.title) gate.textContent = "La comisión registró que el título excluyente quedó sin acreditar.";
  else if (record.mode === "quick" && record.quick.title === "pending") gate.textContent = "Verificá el título antes de registrar la revisión. Mientras tanto, la ficha queda en borrador.";
  else if (record.mode === "quick" && !result.title) gate.textContent = "Sin título acreditado, la ficha queda sin puntaje total. Confirmalo solo si lo resolvió la comisión.";
  else if (!result.title) gate.textContent = "El puntaje total requiere un título habilitante validado.";
  else if (result.ambiguousCertificates) gate.textContent = "Hay constancias con el mismo nombre. Compará sus respaldos y registrá los identificadores de las distintas.";
  else if (result.pending || result.incompleteExperience) gate.textContent = "Título validado. Quedan antecedentes o períodos por revisar.";
  else gate.textContent = "Título habilitante validado.";
  $("[data-action=complete]").textContent = record.reviewed ? "Reabrir revisión" : "Registrar revisión";
}

const titleLabels = { pending: "Por verificar", valid: "Acreditado · 5,00", missing: "Sin acreditar" };
const titleHelp = record => !usesScale(record) ? "otherTitle" : record.coverage === "coord" ? "coordTitle" : record.coverage === "subject2" ? "secondTitle" : "title";
const titleHint = record => ({
  coord: "Verificá el perfil y el respaldo de la experiencia. El CV solo no la acredita. Calculá los trienios por separado.",
  subject: "Elegí una categoría. Para valorar estudiantes regulares, la convocatoria debe ser de segunda instancia.",
  subject2: "Para estudiantes, verificá la regularidad y el avance. Más del 50 % y menos del 75 % suma 1 punto. Desde el 75 %, 2."
})[record.coverage];
const titleCategory = (record, key) => (record.coverage === "coord" ? coordScale : titleScale)[key];
function titleDescription(record) {
  const key = selectedTitle(record);
  const category = titleCategory(record, key);
  return category ? category.label + " · " + fmt(category.points) : titleLabels[key];
}

function titleSelect(record, controlId, hintId) {
  const select = el("select", null, { id: controlId, "aria-describedby": hintId });
  for (const value of titleCriteria(record)) {
    const category = titleCategory(record, value);
    const name = category ? fmt(category.points) + " · " + category.label : titleLabels[value];
    const option = el("option", name, { value });
    option.selected = value === selectedTitle(record);
    select.append(option);
  }
  if (record.coverage === "legacy") select.disabled = true;
  return select;
}

function changeCoverage() {
  const record = current();
  const next = $("#coverage").value;
  if (next === record.coverage) return;
  $("#coverage").value = record.coverage;
  if (importBusy || restoreBusy) return toast("Esperá a que termine la importación.");
  const apply = () => {
    record.coverage = next;
    record.quick.title = record.detailTitle = "pending";
    for (const doc of record.docs) {
      if (types[doc.type]?.group !== "title" || doc.state === "excluded") continue;
      doc.state = "pending";
      doc.verified = false;
    }
    invalidate(record);
    render();
  };
  if (!record.reviewed && record.quick.title === "pending" && record.detailTitle === "pending"
      && !record.docs.some(doc => types[doc.type]?.group === "title" && isValid(doc))) return apply();
  modal("¿Aplicar el criterio de " + coverageNames[next] + "?", "Aplicar y revisar", [
    el("p", "La ficha volverá a revisión. Tendrás que volver a elegir la categoría de Títulos y validar sus constancias. Conservás los documentos, los otros rubros y las observaciones.")
  ], apply);
}

const quickHints = {
  title: "Verificá el título exigido para el espacio o cargo.",
  training: "0,50 por certificación pertinente. Máximo 1.",
  course: "0,25 por curso específico de más de 30 módulos. Máximo 1.",
  experience: "1 punto por cada 36 meses completos por ítem. Máximo 3 en total."
};

function renderMode(record) {
  const quick = record.mode === "quick";
  for (const control of document.querySelectorAll("[data-mode]")) {
    control.setAttribute("aria-pressed", String(control.dataset.mode === record.mode));
  }
  $("#method-note").textContent = quick
    ? "Elegí los puntos que verificaste en el legajo. No hace falta adjuntar archivos."
    : "Agregá los antecedentes que revisaste. Podés hacerlo sin adjuntar archivos.";
  $("#detail-tools").hidden = quick;
  const container = $("#quick-scores");
  container.hidden = !quick;
  container.replaceChildren();
  if (!quick) return;
  for (const { id: key, name } of rubric) {
    const row = el("div", null, { class: "quick-row" });
    const label = el("label", name, { for: "quick-" + key });
    const copy = el("div");
    const scaled = key === "title" && usesScale(record);
    const helpKey = key === "title" ? titleHelp(record) : key;
    copy.append(captionWithHelp(label, helpKey, name), el("small", scaled ? titleHint(record) : quickHints[key], { id: "hint-" + key }));
    if (key === "title") {
      const input = titleSelect(record, "quick-title", "hint-title");
      input.dataset.quick = "title";
      row.classList.add("quick-title-row");
      row.append(copy, input);
      container.append(row);
      continue;
    }
    const select = el("select", null, { id: "quick-" + key, "data-quick": key, "aria-describedby": "hint-" + key });
    for (const value of quickValues[key]) {
      const option = el("option", fmt(value), { value });
      option.selected = value === record.quick[key];
      select.append(option);
    }
    row.append(copy, select);
    container.append(row);
  }
}

function switchMode(target) {
  const record = current();
  const mode = target.dataset.mode;
  if (record.mode === mode) return;
  if (importBusy || restoreBusy) return toast("Esperá a que termine la lectura para cambiar la forma de carga.");
  const apply = () => {
    record.mode = mode;
    invalidate(record);
    render();
  };
  if (!record.reviewed && !hasQuick(record) && !hasDetail(record)) return apply();
  modal("¿Cambiar la forma de carga?", "Cambiar", [
    el("p", "Vas a usar " + target.textContent + ". Se conserva lo que cargaste en cada opción. Solo cuenta para el total la que elijas."),
    el("p", "La ficha quedará en revisión. Controlá los puntajes y las observaciones antes de volver a registrarla.")
  ], apply);
}

function documentRows(docs) {
  const list = el("ul", null, { class: "evidence-list" });
  for (const doc of docs) {
    const row = el("li");
    const label = el("div");
    const title = doc.label || "Antecedente sin nombre";
    label.append(captionWithHelp(el("strong", title), doc.type, title));
    const context = [doc.source, doc.page ? "pág. " + doc.page : "", doc.type === "course" && doc.modules ? doc.modules + " módulos" : ""].filter(Boolean);
    if (context.length) label.append(el("small", context.join(" · ")));
    const actions = el("div", null, { class: "entry-actions" });
    const state = isValid(doc) ? "valid" : doc.state === "excluded" ? "excluded" : "pending";
    actions.append(el("span", statusLabels[state], { class: "badge " + state }));
    actions.append(button("Revisar", "edit-evidence", "button ghost compact", {
      "data-id": doc.id, "aria-label": "Revisar " + doc.label
    }));
    row.append(label, actions);
    list.append(row);
  }
  return list;
}

function renderRubric() {
  const record = current();
  const result = score(record);
  const container = $("#rubric");
  if (record.mode === "quick") return container.replaceChildren();
  const openRows = new Set([...container.querySelectorAll("details[open]")].map(node => node.dataset.group));
  const initial = !container.children.length;
  container.replaceChildren();
  const unknown = record.docs.filter(doc => doc.type === "unknown");
  if (unknown.length) {
    const queue = el("section", null, { class: "rubric-row" });
    const body = el("div", null, { class: "rubric-body" });
    body.append(captionWithHelp(el("strong", "Antecedentes sin clasificar"), "unknown", "antecedentes sin clasificar"), documentRows(unknown));
    queue.append(body);
    container.append(queue);
  }
  for (const group of rubric) {
    const docs = record.docs.filter(doc => types[doc.type]?.group === group.id);
    const scaled = group.id === "title" && usesScale(record);
    const section = el("details", null, { class: "rubric-row", "data-group": group.id });
    section.open = openRows.has(group.id) || (initial && group.id === "title") || docs.some(doc => doc.state === "pending");
    const heading = el("summary");
    const caption = el("span", null, { class: "field-caption rubric-label" });
    caption.append(el("span", group.name), createHelp(group.id === "title" ? titleHelp(record) : group.id, group.name));
    heading.append(caption, el("span", (result.identityMissing ? "—" : fmt(result[group.id])) + " / " + group.max, { class: "rubric-points" }));
    const body = el("div", null, { class: "rubric-body" });
    if (scaled) {
      body.append(el("p", titleHint(record) + " Validá el respaldo de una sola categoría.", { id: "detail-title-hint" }),
        el("label", "Categoría de Títulos", { for: "detail-title" }), titleSelect(record, "detail-title", "detail-title-hint"));
    } else body.append(el("p", group.text));
    if (group.id === "experience") {
      body.append(el("p", "Cargá los meses netos acreditados en cada ítem, descontando los períodos superpuestos dentro del mismo ítem."));
      const wrapper = el("div", null, { class: "experience-inputs" });
      for (const [field, wording] of [["teacherMonths", "Meses netos de docencia"], ["jobMonths", "Meses netos de trabajo profesional"]]) {
        const label = el("label", wording);
        const input = el("input", null, { type: "number", min: 0, max: 12000, step: 1, inputmode: "numeric", "data-months": field, placeholder: "0" });
        input.value = record[field];
        const confirm = button("Confirmar meses", "confirm-months", "button secondary compact", { "data-field": field });
        updateExperienceButton(confirm, record);
        wrapper.append(fieldWithHelp(input, label, field, wording), confirm);
      }
      body.append(wrapper);
    }
    if (docs.length) body.append(documentRows(docs));
    else body.append(el("p", "Todavía no hay constancias en este rubro."));
    const defaultType = { title: scaled ? "academic" : "degree", training: "postgraduate", course: "course", experience: "teacher" };
    body.append(button("+ Agregar constancia", "new-evidence", "button ghost compact", { "data-type": defaultType[group.id] }));
    section.append(heading, body);
    container.append(section);
  }
}

function renderFiles() {
  const record = current();
  const files = $("#file-list");
  const links = $("#link-list");
  files.replaceChildren();
  links.replaceChildren();
  if (record.files.length) {
    const list = el("div", null, { class: "file-area" });
    for (const file of record.files) {
      const row = el("div", null, { class: "file-row" });
      const left = el("div");
      left.append(el("strong", file.name), el("small", file.hint || file.state));
      const actions = el("div", null, { class: "button-row" });
      row.append(left, actions);
      if (pdfInputs.has(file.id) && temp.get(file.id)?.some(page => page.scan && !page.ocrTried)) {
        actions.append(button("Leer escaneos", "ocr", "button secondary compact", { "data-id": file.id }));
      }
      if (file.scans && !temp.has(file.id)) left.append(el("small", "Volvé a agregar el PDF para leer los escaneos."));
      if (temp.get(file.id)?.some(page => page.text.trim())) {
        actions.append(button("Ver texto", "view-text", "button ghost compact", { "data-id": file.id }));
      }
      list.append(row);
    }
    files.append(list);
  }
  if (record.links.length) {
    const list = el("div", null, { class: "file-area" });
    list.append(el("small", "Abrí el legajo con tu cuenta de Drive para consultar los originales."));
    record.links.forEach((link, index) => {
      const row = el("div", null, { class: "file-row" });
      row.append(anchor((link.folder ? "Carpeta" : "Archivo") + " de Drive " + (index + 1), link.url));
      row.append(button("Quitar", "remove-link", "button ghost compact", { "data-id": link.key }));
      list.append(row);
    });
    links.append(list);
  }
}

function updateExperienceButton(target, record) {
  const type = target.dataset.field === "teacherMonths" ? "teacher" : "job";
  const { seal, confirmed } = experienceReview(record, type);
  target.textContent = confirmed ? "Meses confirmados" : "Confirmar meses";
  target.disabled = !seal || confirmed;
}

function rowState(record, result) {
  if (result.identityMissing) return record.reviewed ? "DNI no presentado" : "En revisión · falta DNI";
  if (record.reviewed) return result.title ? "Revisión registrada" : "Título sin acreditar";
  return result.pending || result.incompleteExperience || result.ambiguousCertificates ? "Por revisar" : "En revisión";
}

function renderList() {
  const rows = $("#applicant-rows");
  const query = normalize($("#search").value).trim();
  const saved = savedRecords();
  $("[data-action=delete-all]").disabled = !saved.length;
  $("[data-action=tabulados]").disabled = !saved.length;
  const items = saved.filter(record => !query || normalize([record.name, record.dni, record.course, record.school, record.district].join(" ")).includes(query));
  rows.replaceChildren();
  if (!items.length) {
    const row = el("tr");
    row.append(el("td", query ? "No hay coincidencias." : "Todavía no hay evaluaciones cargadas.", { colspan: 6, class: "empty" }));
    rows.append(row);
  }
  for (const record of items) {
    const result = score(record);
    const row = el("tr");
    const name = el("td", record.name || "Sin nombre");
    if (record.dni || record.sample) name.append(el("small", record.sample ? "Caso ficticio" : "DNI " + record.dni));
    const status = el("td");
    status.append(el("span", rowState(record, result), { class: "badge " + (record.reviewed ? result.title ? "valid" : "excluded" : "pending") }));
    const action = el("td");
    action.append(button("Abrir", "open-record", "button secondary compact", { "data-id": record.id, "aria-label": "Abrir " + (record.name || "evaluación sin nombre") }));
    row.append(name, el("td", record.course || "—"), el("td", record.district || "—"), status,
      el("td", result.total === null ? "—" : fmt(result.total)), action);
    rows.append(row);
  }
}

function modal(title, submitLabel, body, onSave, { destructive = false } = {}) {
  $("#modal-title").textContent = title;
  $("#modal-body").replaceChildren(...body);
  const submit = $("#modal-submit");
  submit.textContent = submitLabel;
  submit.classList.toggle("primary", !destructive);
  submit.classList.toggle("danger", destructive);
  $("#modal-error").hidden = true;
  modalSave = onSave;
  $("#modal").showModal();
  if (destructive) $("#modal .modal-actions [data-action=close]").focus();
}

function labeled(name, wording, attributes = {}, value = "", tag = "input", helpKey) {
  const label = el("label", wording);
  const input = el(tag, null, { name, ...attributes });
  if (input.type === "checkbox") {
    input.checked = Boolean(value);
    label.classList.add("check-label");
  } else input.value = value;
  return fieldWithHelp(input, label, helpKey, wording);
}

function selectField(name, wording, options, value, helpKey) {
  const label = el("label", wording);
  const input = el("select", null, { name });
  for (const [key, option] of Object.entries(options)) input.append(el("option", option, { value: key }));
  input.value = value;
  return fieldWithHelp(input, label, helpKey, wording);
}

function evidenceDialog(existing, selected) {
  const record = current();
  const doc = existing || {
    id: id(), type: selected || "unknown", fileId: "", source: "", page: null, label: "", note: "", state: "pending",
    modules: "", verified: false, teaching: false, national: false
  };
  const choices = Object.entries(types).filter(([key, type]) =>
    type.group !== "title" || (key === "academic") === usesScale(record));
  const initialType = types[doc.type]?.group !== "title" ? doc.type
    : usesScale(record) ? "academic" : doc.type === "academic" ? "unknown" : doc.type;
  const kind = selectField("type", "Rubro del antecedente", Object.fromEntries(choices.map(([key, type]) => [key, key === "academic" && record.coverage !== "subject2" ? "Título de la convocatoria" : type.name])), initialType, "proofType");
  const detail = el("div", null, { class: "field-caption proof-details" });
  const fieldsToToggle = {
    modules: labeled("modules", "Cantidad certificada de módulos", { type: "number", min: 0, max: 12000, step: 1 }, doc.modules, "input", "proofModules"),
    teaching: labeled("teaching", "Se acreditó la capacitación docente.", { type: "checkbox" }, doc.teaching, "input", "teaching"),
    national: labeled("national", "Se verificó la validez nacional y el encuadre en ETP.", { type: "checkbox" }, doc.national, "input", "national")
  };
  function updateFields() {
    const type = kind.querySelector("select").value;
    fieldsToToggle.modules.hidden = type !== "course";
    fieldsToToggle.teaching.hidden = !types[type].teaching;
    fieldsToToggle.national.hidden = !types[type].national;
    const key = type === "academic" && record.coverage === "coord" ? "coordAcademic" : type;
    detail.replaceChildren(el("p", help[key][0]), createHelp(key, type === "academic" ? "acreditación de Títulos" : types[type].name));
  }
  kind.addEventListener("change", updateFields);
  updateFields();
  modal(existing ? "Revisar antecedente" : "Agregar antecedente", "Guardar antecedente", [
    labeled("label", "Nombre de la constancia", { required: "", maxlength: 180 }, doc.label, "input", "proofName"),
    labeled("certificateRef", "Identificador de constancia (opcional)", { maxlength: 180 }, doc.certificateRef || "", "input", "certificateRef"),
    kind, detail,
    labeled("source", "Archivo, enlace o referencia", { maxlength: 200 }, doc.source, "input", "proofSource"),
    labeled("page", "Página (si corresponde)", { type: "number", min: 1, max: 12000, step: 1 }, doc.page || "", "input", "proofPage"),
    ...Object.values(fieldsToToggle),
    labeled("verified", "Verifiqué la certificación, la institución emisora y la pertinencia para el espacio o cargo.", { type: "checkbox" }, doc.verified, "input", "proofCheck"),
    selectField("state", "Estado de revisión", statusLabels, doc.state, "proofStatus"),
    labeled("note", "Observaciones", { rows: 2, maxlength: 400 }, doc.note, "textarea", "proofNote")
  ], data => {
    const type = data.get("type");
    const state = data.get("state");
    const edited = { ...doc, type, state, label: data.get("label").trim(), certificateRef: (data.get("certificateRef") || "").trim(), source: data.get("source").trim(),
      page: count(data.get("page")) || null, modules: type === "course" ? data.get("modules") : "",
      note: data.get("note").trim(), verified: data.has("verified"), teaching: Boolean(types[type].teaching && data.has("teaching")),
      national: Boolean(types[type].national && data.has("national")) };
    if (!edited.label) return "Ingresá el nombre de la constancia.";
    if (state === "valid" && !isValid(edited)) {
      return "Para validar, elegí el rubro y confirmá los requisitos indicados. Un curso debe acreditar más de 30 módulos.";
    }
    const index = record.docs.findIndex(item => item.id === edited.id);
    if (index < 0) record.docs.push(edited);
    else record.docs[index] = edited;
    for (const type of ["teacher", "job"]) {
      if ((edited.type === type && isValid(edited)) || (existing?.type === type && isValid(existing))) record[type + "Seal"] = null;
    }
    invalidate(record);
    renderRubric();
    const section = [...$("#rubric").querySelectorAll("details")].find(row => row.dataset.group === types[type].group);
    if (section) section.open = true;
    renderSummary();
  });
}

function complete() {
  const record = current();
  if (record.reviewed) {
    invalidate(record);
    renderSummary();
    toast("Se reabrió la evaluación.");
    return;
  }
  if (!record.name.trim() || !record.course.trim()) {
    toast("Completá el nombre del aspirante y el espacio, módulo o cargo.");
    $("#details-form").elements[record.name.trim() ? "course" : "name"].focus();
    return;
  }
  if (record.identity === "missing") {
    if (importBusy) return toast("Esperá a que termine la lectura de documentos.");
    modal("Registrar sin puntaje", "Confirmar revisión", [
      el("p", "La ficha quedará sin puntaje por falta de copia del DNI. Se conservarán los antecedentes."),
      labeled("commission", "Revisé el legajo y confirmo que falta el DNI.", { type: "checkbox", required: "" })
    ], () => {
      record.reviewed = true;
      store();
      renderSummary();
      toast("Revisión registrada sin puntaje.");
    });
    return;
  }
  if (record.coverage === "legacy") {
    toast("Elegí el tipo de convocatoria y verificá la categoría de Títulos.");
    $("#coverage").focus();
    return;
  }
  if (importBusy) {
    toast("Esperá a que termine la lectura de documentos.");
    return;
  }
  const result = score(record);
  if (record.mode === "quick" && record.quick.title === "pending") {
    toast("Elegí la categoría de Títulos o dejá la ficha en revisión.");
    $("#quick-title").focus();
    return;
  }
  if (result.needsCriterion) {
    toast($("#gate").textContent);
    $("#detail-title").closest("details").open = true;
    $("#detail-title").focus();
    return;
  }
  if (result.ambiguousCertificates) {
    toast("Compará las constancias del mismo nombre. Agregá sus identificadores o marcá las copias como No se computa.");
    $("#rubric-title").scrollIntoView({ block: "start" });
    return;
  }
  if (result.pending || result.incompleteExperience) {
    toast("Revisá los antecedentes pendientes y completá los meses acreditados donde corresponda.");
    $("#rubric-title").scrollIntoView({ block: "start" });
    return;
  }
  modal("Registrar revisión", "Confirmar revisión", [
    el("p", result.title
      ? "La ficha registrará " + fmt(result.total) + " puntos sobre 10 con los antecedentes validados."
      : "La ficha quedará sin puntaje total por falta de acreditación."),
    ...(usesScale(record) && result.title ? [el("p", titleDescription(record))] : []),
    ...(record.mode === "detail" && record.files.some(file => file.scans || file.state === "Error de lectura" || file.total > 200)
      ? [el("p", "Algunas páginas requieren revisión manual. Consultá los originales antes de confirmar.")] : []),
    labeled("commission", "Verifiqué el nombre y el número en el DNI, revisé el legajo y confirmo esta valoración.", { type: "checkbox", required: "" })
  ], () => {
    record.reviewed = true;
    record.identity = "verified";
    $("#identity").value = record.identity;
    store();
    renderSummary();
    toast("Revisión registrada.");
  });
}

const pdfInputs = new Map();
let pdfLibrary;
let ocrLibrary;
const localAsset = filename => new URL("./vendor/" + filename, import.meta.url).href;

async function loadPdf(bytes) {
  pdfLibrary ??= import("./vendor/pdf.min.mjs");
  const { getDocument, GlobalWorkerOptions } = await pdfLibrary;
  GlobalWorkerOptions.workerSrc = localAsset("pdf.worker.min.mjs");
  const loading = getDocument({
    data: new Uint8Array(bytes.slice(0)), isEvalSupported: false, useSystemFonts: true,
    standardFontDataUrl: localAsset("standard_fonts/"), wasmUrl: localAsset("wasm/"),
    cMapUrl: localAsset("cmaps/"), cMapPacked: true
  });
  try {
    return { pdf: await loading.promise, loading };
  } catch (error) {
    await loading.destroy().catch(() => {});
    throw error;
  }
}

async function readPdf(bytes) {
  const { pdf, loading } = await loadPdf(bytes);
  const pages = [];
  try {
    const total = pdf.numPages;
    for (let number = 1; number <= Math.min(total, 200); number++) {
      const page = await pdf.getPage(number);
      const content = await page.getTextContent();
      const text = content.items.map(item => (item.str || "") + (item.hasEOL ? "\n" : " ")).join("").trim();
      pages.push({ number, text, scan: text.replace(/\s+/g, "").length < 18 });
      page.cleanup();
    }
    return { pages, total };
  } finally {
    await loading.destroy();
  }
}

function ingest(record, filename, key, pages, total, isPdf) {
  if (pages.length) temp.set(key, pages);
  const additions = suggest(pages.filter(page => !page.scan), filename, key);
  for (const evidence of additions) {
    const exists = record.docs.some(doc => doc.fileId === key && doc.page === evidence.page);
    if (!exists) record.docs.push(evidence);
  }
  const scans = pages.filter(page => page.scan).length;
  const remaining = pages.filter(page => page.scan && !page.ocrTried).length;
  const unreadable = scans - remaining;
  const previous = record.files.find(file => file.id === key);
  const hint = [
    isPdf ? pages.length + " de " + total + (total === 1 ? " página" : " páginas") : "Texto leído",
    (pages.length - scans) + " con texto",
    remaining ? remaining + " para OCR" : "",
    unreadable ? unreadable + " sin texto legible" : "",
    record.docs.filter(doc => doc.fileId === key).length + " en la grilla"
  ].filter(Boolean);
  if (!isPdf) hint.splice(1, 1);
  const file = { id: key, name: filename, total, read: pages.length - scans, scans, state: "Leído", hint: hint.join(" · ") };
  if (previous) Object.assign(previous, file);
  else record.files.push(file);
}

async function addFiles(fileList) {
  const files = [...fileList];
  if (!files.length || importBusy) return;
  const record = current();
  const notice = $("#import-status");
  importBusy = true;
  notice.hidden = false;
  const feedback = [];
  try {
    for (const file of files) {
      notice.textContent = "Leyendo " + file.name + "…";
      if (file.size > 35 * 1024 * 1024 || !/\.(pdf|txt)$/i.test(file.name)) {
        feedback.push(file.name + " · formato o tamaño fuera del límite");
        continue;
      }
      let key;
      try {
        const bytes = await file.arrayBuffer();
        const digest = await crypto.subtle.digest("SHA-256", bytes);
        key = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
        if (record.files.some(item => item.id === key) && temp.has(key)) {
          feedback.push(file.name + " · ya incorporado");
          continue;
        }
        const isPdf = /\.pdf$/i.test(file.name);
        const { pages, total } = isPdf ? await readPdf(bytes)
          : { pages: (await file.text()).slice(0, 800000).split("\f").map((text, index) => ({ text, number: index + 1, scan: false })), total: 0 };
        if (isPdf && pages.some(page => page.scan)) pdfInputs.set(key, bytes);
        ingest(record, file.name, key, pages, total, isPdf);
        invalidate(record);
      } catch (error) {
        const summary = error.name === "PasswordException" ? "PDF protegido con contraseña."
          : "No se pudo leer este archivo. Revisalo manualmente o pegá el texto.";
        key ??= id();
        const failed = { id: key, name: file.name, state: "Error de lectura", read: 0, scans: 0, total: 0, hint: summary };
        const previous = record.files.find(item => item.id === key);
        if (previous) Object.assign(previous, failed);
        else record.files.push(failed);
        feedback.push(file.name + " · " + summary);
        invalidate(record);
      }
    }
  } finally {
    importBusy = false;
    if (record.id === currentId) {
      notice.textContent = feedback.length ? feedback.join("  |  ") : "Lectura completa. Revisá las sugerencias en la grilla.";
      renderFiles();
      renderRubric();
      renderSummary();
    } else notice.hidden = true;
  }
}

function loadOcr() {
  ocrLibrary ??= new Promise((resolve, reject) => {
    const script = el("script", null, { src: localAsset("tesseract.min.js") });
    script.onload = () => resolve(window.Tesseract);
    script.onerror = () => {
      ocrLibrary = null;
      script.remove();
      reject(new Error("OCR indisponible"));
    };
    document.head.append(script);
  });
  return ocrLibrary;
}

async function runOcr(fileId) {
  if (importBusy) return;
  const record = current();
  const meta = record.files.find(file => file.id === fileId);
  const pages = temp.get(fileId);
  const bytes = pdfInputs.get(fileId);
  if (!meta || !pages || !bytes) return;
  const work = pages.filter(page => page.scan && !page.ocrTried).slice(0, 12);
  const notice = $("#import-status");
  notice.hidden = false;
  importBusy = true;
  let worker;
  let loading;
  try {
    notice.textContent = "Preparando el reconocimiento de texto en español…";
    const Tesseract = await loadOcr();
    worker = await Tesseract.createWorker("spa", 1, {
      workerPath: localAsset("worker.min.js"),
      corePath: localAsset("tesseract-core-lstm.wasm.js"),
      langPath: localAsset("lang"),
      workerBlobURL: false, cacheMethod: "none"
    });
    const reference = await loadPdf(bytes);
    const { pdf } = reference;
    loading = reference.loading;
    for (let index = 0; index < work.length; index++) {
      const page = work[index];
      notice.textContent = "OCR de " + meta.name + " · " + (index + 1) + " de " + work.length;
      const pdfPage = await pdf.getPage(page.number);
      const base = pdfPage.getViewport({ scale: 1 });
      const viewport = pdfPage.getViewport({ scale: Math.min(2.2, 2200 / Math.max(base.width, base.height)) });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      try {
        await pdfPage.render({ canvas, canvasContext: canvas.getContext("2d"), viewport }).promise;
        const result = await worker.recognize(canvas);
        if (result.data.text.trim().length > page.text.trim().length) page.text = result.data.text;
        page.scan = page.text.replace(/\s+/g, "").length < 18;
        page.ocrTried = true;
      } finally {
        canvas.width = 0;
        canvas.height = 0;
        pdfPage.cleanup();
      }
    }
    notice.textContent = "OCR finalizado. Compará las sugerencias con el documento original antes de validarlas.";
  } catch {
    notice.textContent = "El OCR no pudo completar la lectura. Podés reintentar o revisar el PDF manualmente.";
  } finally {
    if (worker) await worker.terminate().catch(() => {});
    if (loading) await loading.destroy().catch(() => {});
    ingest(record, meta.name, fileId, pages, meta.total, true);
    if (!pages.some(page => page.scan && !page.ocrTried)) pdfInputs.delete(fileId);
    invalidate(record);
    importBusy = false;
    if (record.id === currentId) {
      renderFiles();
      renderRubric();
      renderSummary();
    } else notice.hidden = true;
  }
}

function linksDialog() {
  const record = current();
  modal("Agregar enlaces de Drive", "Guardar enlaces", [
    el("p", "Pegá los enlaces del legajo de este aspirante. También podés seleccionar el fragmento del correo que los contiene. Verificá que correspondan a esta convocatoria."),
    labeled("links", "Enlaces o texto del correo", { rows: 5, required: "", maxlength: 30000 }, "", "textarea")
  ], data => {
    const links = driveLinks(data.get("links"));
    if (!links.length) return "No encontré un enlace de Google Drive compatible.";
    let added = 0;
    for (const link of links) {
      if (record.links.some(other => other.key === link.key)) continue;
      record.links.push(link);
      added++;
    }
    invalidate(record);
    renderFiles();
    renderSummary();
    toast(added ? "Enlaces incorporados al legajo." : "Los enlaces ya estaban en el legajo.");
  });
}

function pasteDialog() {
  const record = current();
  modal("Leer texto de una constancia", "Detectar antecedentes", [
    labeled("source", "Referencia del documento", { maxlength: 160, placeholder: "Nombre del archivo o constancia" }),
    labeled("text", "Texto del documento", { rows: 8, required: "", maxlength: 100000 }, "", "textarea")
  ], data => {
    const text = data.get("text").trim();
    if (!text) return "Pegá el texto del documento.";
    const key = "texto-" + fingerprint(text);
    if (record.files.some(file => file.id === key) && temp.has(key)) return "Ya se incorporó este contenido.";
    const source = data.get("source").trim() || "Texto pegado";
    ingest(record, source, key, text.split("\f").map((page, index) => ({ number: index + 1, text: page, scan: false })), 0, false);
    invalidate(record);
    renderFiles();
    renderRubric();
    renderSummary();
    toast("Texto leído. Revisá la grilla de valoración.");
  });
}

function showText(fileId) {
  const source = current().files.find(item => item.id === fileId);
  const pages = temp.get(fileId);
  if (!source || !pages) return;
  const body = pages.filter(page => page.text.trim()).map(page => "Página " + page.number + "\n" + page.text).join("\n\n");
  modal("Texto de " + source.name, "Listo", [
    labeled("read", "Texto para revisión", { rows: 12, readonly: "" }, body, "textarea")
  ], () => {});
}

function sample() {
  if (member) {
    toast("Podés abrir el caso ficticio desde otra pestaña sin iniciar sesión.");
    return;
  }
  let record = records.find(item => item.sample);
  if (!record) {
    record = Object.assign(blankRecord("quick"), {
      sample: true, name: "Caso de ejemplo", school: "Centro de Formación Profesional (ficticio)", region: "10",
      district: "Mercedes", course: "Prácticas de cocina", hours: "72 h"
    });
    record.quick = { title: "profExp", training: 0.5, course: 0.5, experience: 1 };
    record.notes = "Verifiqué el profesorado con experiencia en las págs. 4 y 5 y el postítulo en la pág. 7. Computé dos cursos de 40 módulos y 36 meses de trabajo en cocina. Dejé fuera un curso de 30 módulos.";
    const placeholder = records.findIndex(candidate => !hasContent(candidate));
    if (placeholder < 0) records.push(record);
    else records[placeholder] = record;
  }
  currentId = record.id;
  $("#import-status").hidden = true;
  store();
  render();
  openPage("evaluacion");
  toast("Caso ficticio para practicar. Podés cambiar los puntos y revisar el total.");
}

function download(filename, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = el("a", null, { href: url, download: filename });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function backup() {
  const serialized = JSON.stringify({ format: token, records: savedRecords() }, null, 2);
  download("respaldo-valoracion-fp.json", serialized, "application/json;charset=utf-8");
}

async function restore(file) {
  if (!file || restoreBusy) return;
  restoreBusy = true;
  try {
    if (file.size > 15 * 1024 * 1024) throw new Error("large");
    const incoming = JSON.parse(await file.text());
    if (incoming.format !== token || !Array.isArray(incoming.records)) throw new Error("invalid");
    const source = incoming.records.slice(0, 500).map(cleanRecord).filter(record => record && (!member || !record.sample));
    if (!source.length) {
      toast("El respaldo no contiene evaluaciones.");
      return;
    }
    const snapshot = ({ id, ...record }) => JSON.stringify(record);
    const fingerprints = new Set(records.map(snapshot));
    let added = 0;
    for (const record of source) {
      const signature = snapshot(record);
      if (fingerprints.has(signature)) continue;
      fingerprints.add(signature);
      if (records.some(existing => existing.id === record.id)) {
        if (member) continue;
        record.id = id();
      }
      records.push(record);
      added++;
    }
    store();
    renderSummary();
    renderList();
    toast(added ? "Evaluaciones importadas: " + added + "." : "Las evaluaciones del respaldo ya estaban cargadas.");
  } catch {
    toast("Usá un respaldo JSON válido de este evaluador (hasta 15 MB).");
  } finally {
    restoreBusy = false;
  }
}

function titleStatus(record, result) {
  if (result.identityMissing) return "Sin valoración por falta de DNI";
  if (usesScale(record)) return result.title ? titleDescription(record) : result.needsCriterion ? "Por verificar" : titleLabels[selectedTitle(record)];
  if (result.title) return "Acreditado";
  if (record.mode === "quick") return titleLabels[record.quick.title];
  return record.reviewed ? "Sin acreditar" : "Por verificar";
}

function tabulados() {
  const all = savedRecords();
  if (!all.length) return toast("Todavía no hay evaluaciones cargadas.");
  const report = informeTabulados(all, score, rowState, titleStatus);
  download("Tabulados-EPS.docx", report, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
}

function csv() {
  const rows = [[...fields.map(key => labels[key]), ...rubric.map(group => group.name), "Total", "Estado", "Caso ficticio", "Observaciones", "Forma de carga", "Criterio de Títulos", "Tipo de convocatoria"]];
  for (const record of savedRecords()) {
    const result = score(record);
    rows.push([...fields.map(key => record[key]), ...rubric.map(group => (result.identityMissing ? "—" : fmt(result[group.id]))),
      result.total === null ? "" : fmt(result.total), rowState(record, result), record.sample ? "Sí" : "", record.notes,
      record.mode === "quick" ? "Carga rápida" : "Por constancia", titleStatus(record, result), record.coverage === "legacy" ? "Ficha anterior" : coverageNames[record.coverage]]);
  }
  const escape = value => {
    const cell = String(value).replace(/\r\n|\r/g, "\n");
    const safe = /^(?:[\s\u200b]*[=+\-@]|[\t\r\n])/u.test(cell) ? "'" + cell : cell;
    return '"' + safe.replaceAll('"', '""') + '"';
  };
  download("valoracion-fp.csv", "\ufeff" + rows.map(row => row.map(escape).join(";")).join("\r\n"), "text/csv;charset=utf-8");
}

function printRecord() {
  const record = current();
  if (!hasContent(record)) {
    toast("Completá los datos del aspirante para imprimir la ficha.");
    return;
  }
  const result = score(record);
  const header = el("h1", "Valoración de títulos y antecedentes");
  const subtitle = el("p", "Formación Profesional · Anexo VIII · " + rowState(record, result) + (record.sample ? " · Caso ficticio" : ""));
  const list = el("dl");
  for (const field of fields) {
    const row = el("div");
    row.append(el("dt", labels[field] + " ·"), el("dd", record[field] || "—"));
    list.append(row);
  }
  const table = el("table");
  const heading = el("tr");
  for (const title of ["Rubro", "Máximo", "Obtenido"]) heading.append(el("th", title, { scope: "col" }));
  const head = el("thead");
  head.append(heading);
  const body = el("tbody");
  for (const group of rubric) {
    const row = el("tr");
    row.append(el("td", group.name), el("td", group.max), el("td", (result.identityMissing ? "—" : fmt(result[group.id]))));
    body.append(row);
  }
  const total = el("tr");
  total.append(el("td", "Total"), el("td", 10), el("td", result.identityMissing ? "Sin puntaje por falta de DNI" : result.total === null ? "Título · " + titleStatus(record, result) : fmt(result.total)));
  body.append(total);
  table.append(head, body);
  const evidence = el("ul");
  for (const doc of record.docs) {
    const source = doc.source && doc.source !== doc.label ? " · " + doc.source : "";
    const status = isValid(doc) ? "valid" : doc.state === "excluded" ? "excluded" : "pending";
    evidence.append(el("li", doc.label + source + (doc.page ? " · pág. " + doc.page : "") + " · " + statusLabels[status] + (doc.note ? " · " + doc.note : "")));
  }
  const periods = el("p", "Meses netos de docencia: " + (record.teacherMonths || "—") + " · Meses netos de trabajo profesional: " + (record.jobMonths || "—"));
  const source = el("p");
  source.append(anchor("Documento base · Anexo VIII", annex));
  const detail = record.mode === "quick"
    ? [el("p", "Carga rápida · " + (record.reviewed ? "Revisión del legajo confirmada" : "Borrador para revisión"))]
    : [periods, el("h2", "Documentación revisada"), evidence.childElementCount ? evidence : el("p", "Sin antecedentes registrados.")];
  const criterion = record.coverage === "legacy" ? "Ficha anterior al acuerdo de la comisión"
    : coverageNames[record.coverage] + " · " + titleStatus(record, result);
  $("#print-sheet").replaceChildren(header, subtitle, list, table, el("p", criterion), ...detail,
    el("h2", "Observaciones"), el("p", record.notes || "—", { class: "print-notes" }), source, el("p", "Comisión evaluadora", { class: "sig" }));
  window.print();
}

window.addEventListener("afterprint", () => $("#print-sheet").replaceChildren());

const actions = {
  mode: switchMode, "same-call": sameCall, "print-guide": () => window.print(),
  demo: sample, new: newRecord, links: linksDialog, paste: pasteDialog, backup, csv, tabulados, print: printRecord, complete,
  "delete-current": () => confirmDelete(false),
  "delete-all": () => confirmDelete(true),
  files: () => { if (!importBusy) $("#file-input").click(); },
  restore: () => $("#restore-input").click(),
  close: () => { if (!modalBusy) $("#modal").close(); },
  "commission-login": loginCommission,
  "commission-save": saveShared,
  "commission-refresh": () => refreshShared(),
  "commission-resolve": resolveShared,
  "commission-members": manageMembers,
  "commission-logout": logoutCommission,
  "new-evidence": target => evidenceDialog(null, target.dataset.type),
  "edit-evidence": target => evidenceDialog(current().docs.find(doc => doc.id === target.dataset.id)),
  "open-record": target => {
    currentId = target.dataset.id;
    $("#import-status").hidden = true;
    store();
    render();
    openPage("evaluacion");
    window.scrollTo({ top: 0 });
  },
  "remove-link": target => {
    const record = current();
    record.links = record.links.filter(link => link.key !== target.dataset.id);
    invalidate(record);
    renderFiles();
    renderSummary();
  },
  "view-text": target => showText(target.dataset.id),
  "ocr": target => runOcr(target.dataset.id),
  "confirm-months": target => {
    const record = current();
    const type = target.dataset.field === "teacherMonths" ? "teacher" : "job";
    const { seal } = experienceReview(record, type);
    if (!seal) return;
    record[type + "Seal"] = seal;
    invalidate(record);
    renderRubric();
    renderSummary();
  }
};

document.addEventListener("click", event => {
  const target = event.target.closest("[data-action]");
  if (target && Object.hasOwn(actions, target.dataset.action)) actions[target.dataset.action](target);
});
$("#details-form").addEventListener("submit", event => event.preventDefault());
$("#details-form").addEventListener("input", event => {
  const input = event.target;
  const record = current();
  if (input.id === "identity") return;
  if (input.name === "dni") input.value = input.value.replace(/\D/g, "").slice(0, 10);
  if (["name", "dni"].includes(input.name) && record.identity === "verified" && record[input.name] !== input.value) {
    record.identity = "pending";
    $("#identity").value = "pending";
  }
  const newCourse = input.name === "course" && courseKey(record.course) !== courseKey(input.value);
  const previousCourse = record.course.trim();
  if (fields.includes(input.name)) record[input.name] = input.value;
  if (newCourse) {
    if (previousCourse) record.detailTitle = "pending";
    if (previousCourse && hasQuick(record) && record.quick.title !== "pending") {
      record.quick.title = "pending";
      if (record.mode === "quick") toast("Cambiaste el espacio o cargo. Volvé a verificar el título y los demás rubros.");
      renderMode(record);
    }
    for (const doc of record.docs.filter(isValid)) {
      doc.state = "pending";
      doc.verified = false;
    }
    record.teacherSeal = null;
    record.jobSeal = null;
    renderRubric();
  }
  invalidate(record);
  renderSummary();
});
$("#identity").addEventListener("change", event => {
  const record = current();
  record.identity = event.target.value;
  invalidate(record);
  render();
});
$("#coverage").addEventListener("change", changeCoverage);
$("#rubric").addEventListener("change", event => {
  if (event.target.id !== "detail-title") return;
  const record = current();
  if (!usesScale(record) || !titleCriteria(record).includes(event.target.value)) return;
  record.detailTitle = event.target.value;
  invalidate(record);
  renderSummary();
  $("#rubric [data-group=title] .rubric-points").textContent = (record.identity === "missing" ? "—" : fmt(score(record).title)) + " / 5";
});
$("#quick-scores").addEventListener("change", event => {
  const key = event.target.dataset.quick;
  const record = current();
  if (record.mode !== "quick" || !Object.hasOwn(quickValues, key)) return;
  const value = key === "title" ? event.target.value : Number(event.target.value);
  if (!(key === "title" ? titleCriteria(record) : quickValues[key]).includes(value)) return;
  record.quick[key] = value;
  invalidate(record);
  renderSummary();
});
$("#notes").addEventListener("input", event => {
  const record = current();
  record.notes = event.target.value;
  invalidate(record);
  renderSummary();
});
$("#rubric").addEventListener("input", event => {
  const input = event.target;
  const field = input.dataset.months;
  if (!field) return;
  const target = $(`#rubric [data-action=confirm-months][data-field=${field}]`);
  if (!input.validity.valid) {
    target.disabled = true;
    return;
  }
  const record = current();
  if (record[field] !== input.value) record[field === "teacherMonths" ? "teacherSeal" : "jobSeal"] = null;
  record[field] = input.value;
  invalidate(record);
  updateExperienceButton(target, record);
  const result = score(record);
  $("#rubric [data-group=experience] .rubric-points").textContent = (result.identityMissing ? "—" : fmt(result.experience)) + " / 3";
  renderSummary();
});
$("#rubric").addEventListener("change", event => {
  const input = event.target;
  const field = input.dataset.months;
  if (field && !input.validity.valid) {
    input.value = current()[field];
    updateExperienceButton($(`#rubric [data-action=confirm-months][data-field=${field}]`), current());
    toast("Ingresá los meses como un número entero entre 0 y 12.000.");
  }
});
$("#modal-form").addEventListener("submit", async event => {
  event.preventDefault();
  if (modalBusy) return;
  modalBusy = true;
  $("#modal-submit").disabled = true;
  try {
    const error = await modalSave?.(new FormData(event.target));
    if (error === true) {
      $("#modal-error").hidden = true;
    } else if (error) {
      $("#modal-error").textContent = error;
      $("#modal-error").hidden = false;
    } else $("#modal").close();
  } finally {
    modalBusy = false;
    $("#modal-submit").disabled = false;
  }
});
$("#modal").addEventListener("cancel", event => { if (modalBusy) event.preventDefault(); });
$("#modal").addEventListener("close", () => {
  // Un cierre previo puede llegar cuando ya se abrió otra confirmación.
  if ($("#modal").open) return;
  modalSave = null;
  $("#modal-body").replaceChildren();
});
$("#search").addEventListener("input", renderList);
$("#file-input").addEventListener("change", event => {
  addFiles(event.target.files);
  event.target.value = "";
});
$("#restore-input").addEventListener("change", event => {
  restore(event.target.files[0]);
  event.target.value = "";
});
const drop = $("#drop-area");
drop.addEventListener("dragover", event => { event.preventDefault(); drop.classList.add("drag"); });
drop.addEventListener("dragleave", () => drop.classList.remove("drag"));
drop.addEventListener("drop", event => {
  event.preventDefault();
  drop.classList.remove("drag");
  addFiles(event.dataTransfer.files);
});
window.addEventListener("hashchange", page);
window.addEventListener("focus", () => {
  if (member && !$("#applicants").hidden && !$("#modal").open && !unsavedRecords().length) refreshShared();
});
window.addEventListener("beforeunload", event => {
  if (member && unsavedRecords().length) event.preventDefault();
});

installHelp();
initial();
render();
page();
commissionAccess();
