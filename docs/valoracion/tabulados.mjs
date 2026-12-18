const enc = new TextEncoder();
const esc = v => String(v ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g,"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/\"/g,"&quot;").replace(/'/g,"&apos;");
const norm = s => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
const alpha = (a,b) => String(a ?? "").localeCompare(String(b ?? ""),"es-AR",{sensitivity:"base"});
const ar = n => new Intl.NumberFormat("es-AR",{minimumFractionDigits:2,maximumFractionDigits:2}).format(n);
const crcTable = (()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;t[n]=c>>>0}return t})();
function crc32(bytes){let c=0xffffffff;for(const b of bytes)c=crcTable[(c^b)&255]^(c>>>8);return(c^0xffffffff)>>>0}
function zip(files){const locals=[],centrals=[];let offset=0;for(const [name,content] of files){const n=enc.encode(name),d=enc.encode(content),crc=crc32(d),lh=new Uint8Array(30+n.length),lv=new DataView(lh.buffer);lv.setUint32(0,0x04034b50,true);lv.setUint16(4,20,true);lv.setUint16(6,0x0800,true);lv.setUint32(14,crc,true);lv.setUint32(18,d.length,true);lv.setUint32(22,d.length,true);lv.setUint16(26,n.length,true);lh.set(n,30);locals.push(lh,d);const ch=new Uint8Array(46+n.length),cv=new DataView(ch.buffer);cv.setUint32(0,0x02014b50,true);cv.setUint16(4,20,true);cv.setUint16(6,20,true);cv.setUint16(8,0x0800,true);cv.setUint32(16,crc,true);cv.setUint32(20,d.length,true);cv.setUint32(24,d.length,true);cv.setUint16(28,n.length,true);cv.setUint32(42,offset,true);ch.set(n,46);centrals.push(ch);offset+=lh.length+d.length}const centralSize=centrals.reduce((s,x)=>s+x.length,0),end=new Uint8Array(22),v=new DataView(end.buffer);v.setUint32(0,0x06054b50,true);v.setUint16(8,files.length,true);v.setUint16(10,files.length,true);v.setUint32(12,centralSize,true);v.setUint32(16,offset,true);const all=[...locals,...centrals,end],size=all.reduce((s,x)=>s+x.length,0),out=new Uint8Array(size);let p=0;for(const x of all){out.set(x,p);p+=x.length}return out}

function run(value, bold, color) {
  const format = (bold ? "<w:b/>" : "") + (color ? '<w:color w:val="' + color + '"/>' : "");
  const lines = String(value ?? "").split(/\r\n?|\n/).map(s => '<w:t xml:space="preserve">' + esc(s) + '</w:t>');
  return "<w:r><w:rPr>" + format + "</w:rPr>" + lines.join("<w:br/>") + "</w:r>";
}

function p(value, style = "", page = false) {
  const format = style ? '<w:pStyle w:val="' + style + '"/><w:keepNext/>' : "<w:keepLines/>";
  const spacing = style === "Heading3" ? 115 : 50;
  return "<w:p><w:pPr>" + format + (page ? "<w:pageBreakBefore/>" : "") +
    '<w:spacing w:before="' + spacing + '" w:after="55"/></w:pPr>' + run(value) + "</w:p>";
}

const headers = ["Postulante", "DNI", "Hs. / mód.", "Fecha", "Títulos", "Formación", "Cursos", "Experiencia", "Total", "Estado"];
const widths = [3340, 1360, 1200, 1390, 1040, 1390, 1010, 1450, 1180, 2240];
function cell(value, index, row) {
  const header = row === 0, total = index === 8;
  const fill = header ? (total ? "006D69" : "15364B") : total ? "DFF2EF" : row % 2 ? "F1F5F8" : "FFFFFF";
  const color = header ? "FFFFFF" : total ? "00625E" : "172E41";
  const align = index === 0 || index === 9 ? "left" : "center";
  return '<w:tc><w:tcPr><w:tcW w:w="' + widths[index] + '" w:type="dxa"/><w:shd w:fill="' + fill +
    '"/><w:vAlign w:val="center"/></w:tcPr><w:p><w:pPr>' + (header ? "<w:keepNext/>" : "") +
    '<w:spacing w:before="40" w:after="40"/><w:jc w:val="' + align + '"/></w:pPr>' +
    run(value, header || total, color) + '</w:p></w:tc>';
}

function table(rows) {
  const grid = widths.map(w => '<w:gridCol w:w="' + w + '"/>').join("");
  const borders = ["top", "left", "bottom", "right", "insideH", "insideV"].map(side =>
    '<w:' + side + ' w:val="single" w:sz="4" w:color="CFDCE3"/>').join("");
  const body = [headers, ...rows].map((values, row) => "<w:tr><w:trPr><w:cantSplit/>" +
    (row === 0 ? "<w:tblHeader/>" : "") + "</w:trPr>" +
    values.map((v, i) => cell(v, i, row)).join("") + "</w:tr>").join("");
  return '<w:tbl><w:tblPr><w:tblW w:w="' + widths.reduce((a,b) => a+b, 0) +
    '" w:type="dxa"/><w:tblBorders>' + borders + '</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="88" w:type="dxa"/><w:right w:w="88" w:type="dxa"/></w:tblCellMar>' +
    '</w:tblPr><w:tblGrid>' + grid + '</w:tblGrid>' + body + '</w:tbl>';
}

const compact = value => String(value || "").trim().replace(/\s+/g, " ");
const display = value => compact(value).toLocaleUpperCase("es-AR");
const cityName = r => display(r.district) || "CIUDAD SIN CONSIGNAR";
function schoolName(r) {
  const school = compact(r.school);
  const key = norm(school), city = norm(r.district);
  if (city === "mercedes" && /^(agraria|eesa (n )?(1 )?agraria) cfp (n )?403$/.test(key))
    return "EPS Industria Alimentaria · Agraria / CFP 403";
  if (city === "suipacha" && key.includes("eps gastronomia")) return "EPS Gastronomía";
  if (!key || /^(no consignad[oa]|sin consignar)( en la planilla)?$/.test(key)) return "EPS sin consignar";
  return /^eps\b/i.test(school) ? school : "EPS · " + school;
}

function cargo(r) {
  const label = display(r.course).replace(/^FG\s*[-–—/]\s*/, "").replace(/^CS\.?\s+/, "CIENCIAS ");
  if (/^(coordinador(a)?|coordinacion)( de trayectorias)?$/.test(norm(label))) return "COORDINACIÓN DE TRAYECTORIAS";
  return label || "CARGO SIN CONSIGNAR";
}

function group(records, getLabel) {
  const groups = new Map();
  for (const r of records) {
    const label = getLabel(r), key = norm(label);
    if (!groups.has(key)) groups.set(key, { label, records: [] });
    groups.get(key).records.push(r);
  }
  return [...groups.values()].sort((a,b) => alpha(a.label, b.label));
}

const fullName = r => (compact(r.name).replace(/,\s*/g, ", ") || "Sin nombre") + (r.sample ? " · Caso ficticio" : "");
const dateLabel = date => date ? date.replace(/^(\d{4})-(\d\d)-(\d\d)$/, "$3/$2/$1") : "—";

// El informe se genera en el navegador y no incorpora adjuntos ni enlaces del legajo.
export function informeTabulados(records, score, estado, criterio) {
  const content = [], notes = [];
  for (const city of group(records, cityName)) {
    const count = city.records.length;
    content.push(p(city.label + "   /   Valoración de títulos y antecedentes", "Title", content.length > 0));
    content.push(p("Anexo VIII   ·   " + count + (count === 1 ? " postulación" : " postulaciones") +
      "   ·   Orden alfabético por cargo y apellido   ·   El guion indica un dato ausente o sin valoración."));
    notes.push(p(city.label + "   /   Criterios y observaciones", "Title", true));
    for (const school of group(city.records, schoolName)) {
      content.push(p(school.label, "Heading1"));
      notes.push(p(school.label, "Heading1"));
      for (const job of group(school.records, cargo)) {
        const rows = [];
        content.push(p(job.label, "Heading3"));
        notes.push(p(job.label, "Heading3"));
        for (const r of job.records.sort((a,b) => alpha(a.name,b.name))) {
          const result = score(r);
          const points = ["title","training","course","experience","total"].map(key =>
            r.identity === "missing" || result[key] == null ? "—" : ar(result[key]));
          const status = estado(r,result);
          const hours = compact(r.hours).replace(/^(\d+) módulos semanales$/i, "$1 mód.");
          rows.push([fullName(r), r.dni || "—", hours || "—", dateLabel(r.date), ...points, status]);
          const info = [fullName(r), city.label, r.region && "Región " + r.region, r.school, r.hours && (/^\d+$/.test(r.hours) ? r.hours + " hs. / mód." : r.hours), r.course].filter(Boolean);
          notes.push(p(info.join("   ·   "), "Heading2"));
          notes.push(p([criterio(r,result), r.notes || "Sin observaciones."].filter(Boolean).join("\n")));
        }
        content.push(table(rows));
      }
    }
  }
  content.push(...notes);
 const footer = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:pPr><w:tabs><w:tab w:val="right" w:pos="15700"/></w:tabs></w:pPr>${run("Comisión Evaluadora    /    Educación Profesional Secundaria    ·    Uso interno",true,"426078")}<w:r><w:tab/></w:r>${run("Página ")}<w:fldSimple w:instr="PAGE"/>${run(" de ")}<w:fldSimple w:instr="NUMPAGES"/></w:p></w:ftr>`;
 const document=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${content.join("")}<w:sectPr><w:footerReference xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" w:type="default" r:id="rId2"/><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/><w:pgMar w:top="720" w:right="540" w:bottom="760" w:footer="360" w:left="540"/><w:cols w:space="425"/></w:sectPr></w:body></w:document>`;
 const styles=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:sz w:val="19"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="80"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri"/><w:sz w:val="19"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:rPr><w:b/><w:color w:val="12304A"/><w:sz w:val="36"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/><w:rPr><w:color w:val="147D78"/><w:sz w:val="22"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:keepNext/></w:pPr><w:rPr><w:b/><w:color w:val="12304A"/><w:sz w:val="28"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:pPr><w:keepNext/></w:pPr><w:rPr><w:b/><w:color w:val="147D78"/><w:sz w:val="22"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:pPr><w:keepNext/></w:pPr><w:rPr><w:b/><w:color w:val="12304A"/><w:sz w:val="20"/></w:rPr></w:style></w:styles>`;
 const rel=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
 const types=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/></Types>`;
 const docRel=`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/></Relationships>`;
 return zip([["[Content_Types].xml",types],["_rels/.rels",rel],["word/document.xml",document],["word/styles.xml",styles],["word/footer1.xml",footer],["word/_rels/document.xml.rels",docRel]]);
}
