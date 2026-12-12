/**
 * PDFBat's UI translation layer. English is the source language. The catalog
 * covers the strings added with comment threads, FDF/XFDF, visible signing,
 * attachments, measurement, comparison and layer removal (0.29.0-0.31.0).
 *
 * The dictionary is keyed by the exact English UI string so a dialog can keep
 * its source text and the localizer can translate it in place. A missing
 * Spanish entry fails tests/i18n.test.ts, which runs inside `npm run check`.
 */

import { EXTRA_SPANISH } from "./i18n-extra";

export type PdfBatLanguage = "en" | "es";

export const SPANISH: Record<string, string> = {
	...EXTRA_SPANISH,
	"Attachments": "Adjuntos",
	"Embedded files": "Archivos incrustados",
	"Add a file": "Añadir un archivo",
	"Add a vault file as an attachment in a new copy": "Añadir un archivo del cofre como adjunto en una copia nueva",
	"Extract": "Extraer",
	"Delete": "Eliminar",
	"Close": "Cerrar",
	"Cancel": "Cancelar",
	"This PDF has no embedded files.": "Este PDF no tiene archivos incrustados.",
	"Attach": "Adjuntar",
	"Attach a file": "Adjuntar un archivo",
	"Read": "Leer",
	"Edit": "Editar",
	"Convert": "Convertir",
	"Output": "Salida",
	"Advanced": "Avanzado",
	"Finish": "Terminar",
	"Document": "Documento",
	"Markup": "Marcado",
	"Fill form": "Rellenar formulario",
	"Reset form": "Restablecer formulario",
	"Export XFDF": "Exportar XFDF",
	"Import XFDF": "Importar XFDF",
	"Export FDF": "Exportar FDF",
	"Import FDF": "Importar FDF",
	"Sign": "Firmar",
	"Stamp or watermark": "Sello o marca de agua",
	"Image watermark": "Marca de agua de imagen",
	"Solid background": "Fondo sólido",
	"Remove watermark": "Quitar marca de agua",
	"Remove background": "Quitar fondo",
	"Edit metadata": "Editar metadatos",
	"Reduce size": "Reducir tamaño",
	"Add signature field": "Añadir campo de firma",
	"Sign visibly": "Firmar de forma visible",
	"Compare two PDFs": "Comparar dos PDF",
	"Measure": "Medir",
	"Form fields": "Campos de formulario",
	"Write form values as FDF": "Escribe los valores del formulario como FDF",
	"Read form values from FDF": "Lee los valores del formulario desde FDF",
	"Write annotations and form values as XFDF": "Escribe anotaciones y valores de formulario como XFDF",
	"Read annotations and form values from XFDF": "Lee anotaciones y valores de formulario desde XFDF",
	"Add a typed or image signature": "Añade una firma escrita o una imagen",
	"Add a stamp or watermark": "Añade un sello o una marca de agua",
	"Tile or place a picture as a watermark or background": "Mosaico o imagen colocada como marca de agua o fondo",
	"Paint one colour behind every selected page": "Pinta un color detrás de cada página seleccionada",
	"Change the document's title and author": "Cambia el título y el autor del documento",
	"Re-encode images and drop unused objects": "Recodifica las imágenes y quita los objetos sin uso",
	"Place an empty signature field": "Coloca un campo de firma vacío",
	"Type, draw or place a PNG in a signature field; no certificate": "Escribe, dibuja o coloca un PNG en un campo de firma; sin certificado",
	"Text, pixels and moved pages, with a report": "Texto, píxeles y páginas movidas, con un informe",
	"Distance, perimeter and area with a unit scale": "Distancia, perímetro y área con una escala de unidad",
	"Create fields and rename or reorder them": "Crea campos y cámbiales el nombre o el orden",
	"Extract {name} to the vault": "Extraer {name} al cofre",
	"Delete {name} in a new copy of the PDF": "Eliminar {name} en una copia nueva del PDF",

	"Comment threads": "Hilos de comentarios",
	"Author for new replies": "Autor de las respuestas nuevas",
	"Reading comments…": "Leyendo comentarios…",
	"This PDF has no comments yet. Add a highlight, note or stamp first.": "Este PDF aún no tiene comentarios. Añade primero un resaltado, una nota o un sello.",
	"Jump to page": "Ir a la página",
	"Status": "Estado",
	"Set status": "Establecer estado",
	"Reply": "Responder",
	"Add reply": "Añadir respuesta",
	"Type a reply first.": "Escribe primero una respuesta.",
	"No comment text.": "Sin texto de comentario.",

	"Fill form fields": "Rellenar campos del formulario",
	"Data format": "Formato de datos",
	"Import data": "Importar datos",
	"Export data": "Exportar datos",
	"Reset to defaults": "Restablecer valores",
	"Save flattened copy": "Guardar copia aplanada",
	"Save filled copy": "Guardar copia rellenada",
	"Bake the answers into the page and remove the interactive fields": "Fijar las respuestas en la página y quitar los campos interactivos",

	"Links": "Enlaces",
	"Existing links": "Enlaces existentes",
	"This PDF has no link annotations yet.": "Este PDF aún no tiene anotaciones de enlace.",
	"Add a link": "Añadir un enlace",
	"Add to the plan": "Añadir al plan",
	"Nothing queued yet.": "Nada en cola todavía.",
	"Write link changes": "Escribir cambios de enlaces",
	"Remove": "Quitar",
	"Retarget as": "Cambiar destino a",
	"External URL": "URL externa",
	"Page in this PDF": "Página de este PDF",
	"Target page": "Página de destino",
	"URL": "Dirección URL",
	"Keep": "Mantener",

	"Redact an area or picture": "Censurar un área o una imagen",
	"Previous page": "Página anterior",
	"Next page": "Página siguiente",
	"Undo last box": "Deshacer último recuadro",
	"Clear page": "Limpiar página",
	"Redact in a new copy": "Censurar en una copia nueva",
	"Drag a redaction box": "Arrastra un recuadro de censura",
	"This page has no text layer and no pictures. A box here removes painted paths only.": "Esta página no tiene capa de texto ni imágenes. Un recuadro aquí solo quita trazados pintados.",
	"PDFBat could not inspect this page before redaction.": "PDFBat no pudo inspeccionar esta página antes de la censura.",
	"Text runs and painted paths that touch the box are removed whole. Picture pixels under the box are rewritten. Check the result before you share it.": "Las tiradas de texto y los trazados pintados que tocan el recuadro se quitan enteros. Los píxeles de la imagen bajo el recuadro se reescriben. Revisa el resultado antes de compartirlo.",
	"Undo the last redaction box": "Deshacer el último recuadro de censura",
	"Clear every redaction box on this page": "Quitar todos los recuadros de censura de esta página",

	"Sign a signature field": "Firmar un campo de firma",
	"Signature fields": "Campos de firma",
	"Reading signature fields…": "Leyendo campos de firma…",
	"No certificate and no trust chain.": "Sin certificado y sin cadena de confianza.",
	"Apply visible signature": "Aplicar firma visible",
	"Signature written": "Firma escrita",
	"Visible signature written": "Firma visible escrita",
	"Document digest (SHA-256):": "Resumen del documento (SHA-256):",
	"Changed when signing": "Cambios al firmar",
	"Changed after signing: none. Read the field again to compare each page with its stored digest.": "Cambios después de firmar: ninguno. Lee el campo otra vez para comparar cada página con su resumen guardado.",
	"Signature style": "Estilo de firma",
	"Type a name": "Escribir un nombre",
	"Draw with mouse or finger": "Dibujar con el ratón o el dedo",
	"Place a PNG": "Colocar un PNG",
	"This PDF has no signature fields. Create one first, then return here.": "Este PDF no tiene campos de firma. Crea uno primero y vuelve aquí.",
	"This field is signed. Its visible mark is in the page; choose an unsigned field to add another signature.": "Este campo está firmado. Su marca visible está en la página; elige un campo sin firmar para añadir otra firma.",
	"Name to show in the signature": "Nombre que se mostrará en la firma",
	"Drawn in Helvetica italic inside the field rectangle.": "Se dibuja en Helvetica cursiva dentro del rectángulo del campo.",
	"Draw inside the box with a mouse, pen or finger. The strokes are embedded as a transparent PNG.": "Dibuja dentro del recuadro con el ratón, un lápiz o el dedo. Los trazos se incrustan como PNG transparente.",
	"Draw the visible signature": "Dibujar la firma visible",
	"Clear drawing": "Borrar dibujo",
	"PNG image": "Imagen PNG",
	"Choose a transparent or white-background PNG.": "Elige un PNG transparente o con fondo blanco.",
	"Signed": "Firmado",
	"Unsigned": "Sin firmar",

	"Measure a page": "Medir una página",
	"Measurement": "Medición",
	"Unit": "Unidad",
	"PDF points per unit": "Puntos PDF por unidad",
	"Example: 72 points = 1 inch. Change this to calibrate a drawing.": "Ejemplo: 72 puntos = 1 pulgada. Cámbialo para calibrar un plano.",
	"Scale source": "Origen de la escala",
	"PDF default": "Valor PDF",
	"Ruler on page": "Regla en la página",
	"Draw a known dimension once, then use that scale for every measurement in this PDF.": "Dibuja una dimensión conocida una vez y usa esa escala para cada medición de este PDF.",
	"Known length": "Longitud conocida",
	"The real length of the line you draw on the page.": "La longitud real de la línea que dibujas en la página.",
	"Apply scale": "Aplicar escala",
	"Reset to PDF default": "Restablecer al valor PDF",
	"Scale remembered for this document. Click the page to measure.": "Escala recordada para este documento. Haz clic en la página para medir.",
	"Find and remove a watermark from the page content": "Buscar y quitar una marca de agua del contenido de la página",
	"Find and remove a page-covering background": "Buscar y quitar un fondo que cubre la página",
	"Click to add measurement points": "Haz clic para añadir puntos de medición",
	"Undo point": "Deshacer punto",
	"Clear": "Limpiar",
	"Save measurement": "Guardar medición",
	"Distance (2 points)": "Distancia (2 puntos)",
	"Perimeter (closed line)": "Perímetro (línea cerrada)",
	"Area (polygon)": "Área (polígono)",
	"Millimetres (mm)": "Milímetros (mm)",
	"Centimetres (cm)": "Centímetros (cm)",
	"Inches (in)": "Pulgadas (in)",
	"Points (pt)": "Puntos (pt)",
	"Feet (ft)": "Pies (ft)",
	"Metres (m)": "Metros (m)",
	"The scale must be a positive number of PDF points per unit.": "La escala debe ser un número positivo de puntos PDF por unidad.",
	"Apply the ruler scale before saving.": "Aplica la escala de la regla antes de guardar.",
	"Distance": "Distancia",
	"Perimeter": "Perímetro",
	"Area": "Área",

	"Compare PDFs": "Comparar PDF",
	"Visual": "Vista visual",
	"Text": "Texto",
	"Second PDF": "Segundo PDF",
	"Export report": "Exportar informe",
	"Compare": "Comparar",
	"Comparing…": "Comparando…",
	"Rendering both PDFs…": "Dibujando ambos PDF…",
	"No page differs.": "Ninguna página es distinta.",
	"No page text differs.": "El texto de ninguna página es distinto.",
	"Changed": "Cambiadas",
	"Added": "Añadidas",
	"Removed": "Quitadas",
	"Identical": "Idéntica",
	"Text changed": "Texto cambiado",
	"Pixels changed": "Píxeles cambiados",
	"Text and pixels changed": "Texto y píxeles cambiados",
	"Only in the first PDF": "Solo en el primer PDF",
	"Only in the second PDF": "Solo en el segundo PDF",
	"First PDF": "Primer PDF",
	"None": "Ninguna",
	"(no page)": "(sin página)",

	"Remove watermark or background": "Quitar marca de agua o fondo",
	"Remove layers": "Quitar capas",
	"Remove selected": "Quitar seleccionados",
	"No repeated text or page-covering image was found.": "No se encontró texto repetido ni una imagen que cubra la página.",
	"This candidate cannot be removed safely.": "Este candidato no se puede quitar de forma segura.",
	"Watermark": "Marca de agua",
	"Background": "Fondo",
	"Page-covering image": "Imagen que cubre la página",
	"Made by PDFBat": "Hecho por PDFBat",
	"Found in the page content": "Encontrado en el contenido de la página",
	"Text:": "Texto:",

	"Check signed field": "Comprobar campo firmado",
	"Signature check": "Comprobación de firma",
	"Changed after signing": "Cambios después de firmar",
	"None. Every page matches the digest stored at signing.": "Ninguna. Todas las páginas coinciden con el resumen guardado al firmar.",
	"Draw the known dimension first, then apply the scale.": "Dibuja primero la dimensión conocida y luego aplica la escala.",
	"Enter the known length and apply the scale.": "Escribe la longitud conocida y aplica la escala.",
	"Click the end of the known dimension.": "Haz clic en el extremo de la dimensión conocida.",
	"Reading embedded files…": "Leyendo archivos incrustados…",
	"Open a PDF to see its embedded files.": "Abre un PDF para ver sus archivos incrustados.",
	"Page": "Página",
	"Page {page}": "Página {page}",
	"Pages": "Páginas",
	"Visual signature": "Firma visible",
	"Visible signature": "Firma visible",
	"Make this scan searchable": "Buscar texto en el escaneo",
	"Install the OCR add-on": "Instala el complemento OCR",
	"English": "Inglés",
	"German": "Alemán",
	"French": "Francés",
	"Spanish": "Español",
	"Italian": "Italiano",
	"Portuguese": "Portugués",
};

export const REQUIRED_ENGLISH: string[] = Object.keys(SPANISH);

let forced: PdfBatLanguage | null = null;

/** Test hook; the running plugin uses Obsidian's configured language. */
export function setPdfBatLanguageForTests(language: PdfBatLanguage | null): void {
	forced = language;
}

const KIND_ES: Record<string, string> = {
	Distance: "Distancia",
	Perimeter: "Perímetro",
	Area: "Área",
};

const PATTERNS: Array<[RegExp, (match: RegExpMatchArray) => string]> = [
	[/^(\d+) of (\d+) editable fields? changed\.$/, (m) => `${m[1]} de ${m[2]} campos editables cambiados.`],
	[/^(\d+) pages? with text changes, (\d+) added, (\d+) removed\.$/, (m) => `${m[1]} ${m[1] === "1" ? "página" : "páginas"} con cambios de texto, ${m[2]} añadidas, ${m[3]} quitadas.`],
	[/^(\d+) changed pages?, (\d+) added, (\d+) removed\.$/, (m) => `${m[1]} ${m[1] === "1" ? "página cambiada" : "páginas cambiadas"}, ${m[2]} añadidas, ${m[3]} quitadas.`],
	[/^Page (\d+) of (\d+)$/, (m) => `Página ${m[1]} de ${m[2]}`],
	[/^Page (\d+)$/, (m) => `Página ${m[1]}`],
	[/^Calibration: 1 (\w+) = ([\d.]+) PDF points\.$/, (m) => `Calibración: 1 ${m[1]} = ${m[2]} puntos PDF.`],
	[/^Scale for this document: 1 (\w+) = ([\d.]+) PDF points\.$/, (m) => `Escala de este documento: 1 ${m[1]} = ${m[2]} puntos PDF.`],
	[/^Click (\d+) points on the page to start\.$/, (m) => `Haz clic en ${m[1]} puntos de la página para empezar.`],
	[/^Click (\d+) more points?\.$/, (m) => `Haz clic en ${m[1]} punto${m[1] === "1" ? "" : "s"} más.`],
	[/^(Distance|Perimeter|Area) ([\d.]+) (mm|cm|in|pt|ft|m)(²?)$/, (m) => `${KIND_ES[m[1]]} ${m[2]} ${m[3]}${m[4]}`],
	[/^Scale applied from a (.+) (\w+) line\. Click the page to measure\.$/, (m) => `Escala aplicada desde una línea de ${m[1]} ${m[2]}. Haz clic en la página para medir.`],
	[/^Click two points on a known dimension\. Then type its real length in (\w+)\.$/, (m) => `Haz clic en dos puntos de una dimensión conocida. Luego escribe su longitud real en ${m[1]}.`],
	[/^Watermark: (.+)$/, (m) => `Marca de agua: ${m[1]}`],
	[/^Background: (.+)$/, (m) => `Fondo: ${m[1]}`],
	[/^Fondo: Page-covering image$/, () => "Fondo: Imagen que cubre la página"],
	[/^Made by PDFBat · pages (.+)$/, (m) => `Hecho por PDFBat · páginas ${m[1]}`],
	[/^Found in the page content · pages (.+)$/, (m) => `Encontrado en el contenido de la página · páginas ${m[1]}`],
	[/^Text: “(.+)”$/, (m) => `Texto: «${m[1]}»`],
	[
		/^(.+): drag a box over the text or picture to remove\. Pixels inside a partly covered picture are rewritten and the old image object is dropped; a fully covered picture is removed\. Glyphs and painted paths under the box are removed whole\. A black box is drawn on top\. The original file is never changed\.$/,
		(m) =>
			`${m[1]}: arrastra un recuadro sobre el texto o la imagen que quieres quitar. Los píxeles dentro de una imagen cubierta en parte se reescriben y el objeto de imagen antiguo se elimina; una imagen cubierta por completo se quita. Los glifos y trazados pintados bajo el recuadro se quitan enteros. Se dibuja un recuadro negro encima. El archivo original nunca cambia.`,
	],
	[
		/^This page has no text layer and (\d+) pictures?\. It looks like a scan\. A box that covers part of a picture rewrites its pixels and drops the old image object\. The text layer in a scan is part of the picture, so OCR is needed before a text search can find it\.$/,
		(m) =>
			`Esta página no tiene capa de texto y tiene ${m[1]} ${m[1] === "1" ? "imagen" : "imágenes"}. Parece un escaneo. Un recuadro que cubre parte de una imagen reescribe sus píxeles y elimina el objeto de imagen antiguo. La capa de texto de un escaneo forma parte de la imagen, así que hace falta OCR antes de que una búsqueda de texto pueda encontrarla.`,
	],
	[
		/^This page has (\d+) pictures? PDFBat cannot decode for pixel redaction: (.+)\. Saving will stop with a named error; the source stays unchanged\.$/,
		(m) =>
			`Esta página tiene ${m[1]} ${m[1] === "1" ? "imagen que PDFBat no puede decodificar" : "imágenes que PDFBat no puede decodificar"} para la censura de píxeles: ${m[2]}. Guardar se detendrá con un error con nombre; el original no cambia.`,
	],
	[
		/^(.+): (\d+) pages?\. PDFBat renders each page at 288 dpi, recognises its words and writes an invisible text layer over the scan\. Pages saved at \/Rotate 90, 180 or 270 are placed upright in the viewer and get their text layer in that upright position\. The page image, annotations, forms and metadata stay in place; the source file is not changed\.$/,
		(m) =>
			`${m[1]}: ${m[2]} ${m[2] === "1" ? "página" : "páginas"}. PDFBat dibuja cada página a 288 dpi, reconoce sus palabras y escribe una capa de texto invisible sobre el escaneo. Las páginas guardadas con /Rotate 90, 180 o 270 se colocan derechas en el visor y reciben su capa de texto en esa posición derecha. La imagen de la página, las anotaciones, los formularios y los metadatos se conservan; el archivo original no cambia.`,
	],
	[/^(.+) · modified (.+)$/, (m) => `${m[1]} · modificado ${m[2]}`],
	[/^modified (.+)$/, (m) => `modificado ${m[1]}`],
	[/^Page (\d+) · (signed|unsigned)(.*)$/, (m) => `Página ${m[1]} · ${m[2] === "signed" ? "firmada" : "sin firmar"}${m[3]}`],
	[/^Watermark: (.+)$/, (m) => `Marca de agua: ${m[1]}`],
	[/^(.+): PDFBat found (\d+) layer candidates?\. Pick the layers to remove\. A preview shows where each one sits\. The source file is never changed\.$/, (m) => `${m[1]}: PDFBat encontró ${m[2]} ${m[2] === "1" ? "capa candidata" : "capas candidatas"}. Elige ${m[2] === "1" ? "la capa" : "las capas"} que quieres quitar. Una vista previa muestra dónde está cada una. El archivo original nunca cambia.`],
	[/^Set the field value \/(.+) to a visible signature\.$/, (m) => `Se estableció el valor del campo /${m[1]} en una firma visible.`],
	[/^Wrote the typed-text appearance stream and pointed the widget \/AP \/N at it\.$/, () => "Se escribió el flujo de apariencia del texto y se apuntó el widget /AP /N a él."],
	[/^Drew the visible mark on page (\d+) and kept the original page content\.$/, (m) => `Se dibujó la marca visible en la página ${m[1]} y se conservó el contenido original.`],
	[/^Wrote the document digest (.+)\.\.\. to the signature dictionary\.$/, (m) => `Se escribió el resumen del documento ${m[1]}... en el diccionario de firma.`],
	[/^No certificate, no \/ByteRange and no \/Contents were written\.$/, () => "No se escribió ningún certificado, ni /ByteRange, ni /Contents."],
	[/^(.+): this writes a visible signature with a document digest\. It is not a certificate and not a cryptographic signature\.$/, (m) => `${m[1]}: esto escribe una firma visible con un resumen del documento. No es un certificado ni una firma criptográfica.`],
	[/^Field (.+) on page (\d+)\. The visible mark and its \/AP \/N appearance are in the new PDF\.$/, (m) => `Campo ${m[1]} en la página ${m[2]}. La marca visible y su apariencia /AP /N están en el PDF nuevo.`],
	[/^(.+): (\d+) embedded files?\. Extracting writes a vault file\. Adding or deleting writes a new PDF; the source is never changed\.$/, (m) => `${m[1]}: ${m[2]} ${m[2] === "1" ? "archivo incrustado" : "archivos incrustados"}. Extraer escribe un archivo en el cofre. Añadir o eliminar escribe un PDF nuevo; el original nunca cambia.`],
	[/^(.+): (\d+) embedded files?\. Extracting writes a new file in the vault\. Adding or deleting writes a new PDF next to the original; the source is never changed\.$/, (m) => `${m[1]}: ${m[2]} ${m[2] === "1" ? "archivo incrustado" : "archivos incrustados"}. Extraer escribe un archivo nuevo en el cofre. Añadir o eliminar escribe un PDF nuevo junto al original; el original nunca cambia.`],
	[/^(.+): (\d+) fields?, (\d+) editable\. A new copy is written\.$/, (m) => `${m[1]}: ${m[2]} ${m[2] === "1" ? "campo" : "campos"}, ${m[3]} editables. Se escribe una copia nueva.`],
	[/^Compare (.+) with another PDF\. The visual tab renders both pages side by side and marks changed pixels\. The text tab compares the text layer in reading order\.$/, (m) => `Compara ${m[1]} con otro PDF. La pestaña visual dibuja ambas páginas una al lado de otra y marca los píxeles cambiados. La pestaña de texto compara la capa de texto en orden de lectura.`],
	[/^(.+): choose a unit, set how many PDF points make one unit, then click the page\. The result is written as an annotation in a new copy; the original is never changed\.$/, (m) => `${m[1]}: elige una unidad, indica cuántos puntos PDF forman una unidad y haz clic en la página. El resultado se escribe como una anotación en una copia nueva; el original nunca cambia.`],
	[/^Pages (.+) no longer match the digest stored at signing\.$/, (m) => `Las páginas ${m[1]} ya no coinciden con el resumen guardado al firmar.`],
	[/^Saved signature: “(.+)”$/, (m) => `Firma guardada: «${m[1]}»`],
	[
		/^OCR add-on: (.+)$/,
		(m) =>
			`Complemento OCR: ${{ "Not installed": "No instalado", "Not installed (the last attempt failed)": "No instalado (falló el último intento)", "Not installed (incomplete)": "No instalado (incompleto)" }[m[1]] ?? m[1]}`,
	],
	[
		/^One click downloads (.+) from PDFBat's own GitHub release \((.+)\), verifies the pinned SHA-256 \((.+)\) and unpacks all (\d+) entries into this plugin's ocr folder\. Nothing downloads at load or without this click\.$/,
		(m) =>
			`Un clic descarga ${m[1]} desde la versión propia de PDFBat en GitHub (${m[2]}), verifica el SHA-256 fijado (${m[3]}) y descomprime las ${m[4]} entradas en la carpeta ocr del complemento. Nada se descarga al cargar ni sin este clic.`,
	],
	[
		/^(.+): integrity means the bytes covered by \/ByteRange still match the signed digest\. PDFBat reports every certificate as untrusted because it has no trust store and does not check revocation\.$/,
		(m) =>
			`${m[1]}: la integridad significa que los bytes cubiertos por /ByteRange siguen coincidiendo con el resumen firmado. PDFBat informa cada certificado como no confiable porque no tiene almacén de confianza ni comprueba la revocación.`,
	],
	[/^Integrity: valid — the signed bytes still match\.$/, () => "Integridad: válida — los bytes firmados siguen coincidiendo."],
	[/^Integrity: invalid — (.+)\.$/, (m) => `Integridad: no válida — ${m[1]}.`],
	[/^Covers whole document: (yes|no)$/, (m) => `Cubre todo el documento: ${m[1] === "yes" ? "sí" : "no"}`],
	[
		/^Changed after signing: (yes|no)( — the file no longer ends at the signed revision, or its signed bytes differ\.| — the signed bytes are the whole file\.)?$/,
		(m) =>
			`Cambiado después de firmar: ${m[1] === "yes" ? "sí" : "no"}${m[2] === " — the file no longer ends at the signed revision, or its signed bytes differ." ? " — el archivo ya no termina en la revisión firmada, o sus bytes firmados son distintos." : m[2] === " — the signed bytes are the whole file." ? " — los bytes firmados son todo el archivo." : ""}`,
	],
	[/^Certificate names: (.+)$/, (m) => `Nombres del certificado: ${m[1]}`],
	[/^Issuer: (.+)$/, (m) => `Emisor: ${m[1]}`],
	[/^Serial: (.+)$/, (m) => `Número de serie: ${m[1]}`],
	[/^Validity: (.+) to (.+)$/, (m) => `Validez: ${m[1]} a ${m[2]}`],
	[/^Self-signed: (yes|no)$/, (m) => `Autofirmado: ${m[1] === "yes" ? "sí" : "no"}`],
	[/^Expired: (yes|no)$/, (m) => `Caducado: ${m[1] === "yes" ? "sí" : "no"}`],
	[/^SubFilter: (.+)$/, (m) => `SubFiltro: ${m[1]}`],
	[/^Signed at: (.+)$/, (m) => `Firmado el: ${m[1]}`],
	[/^Trust: untrusted — (.+)$/, (m) => `Confianza: no confiable — ${m[1]}`],
	[/^Approval: (valid|invalid)$/, (m) => `Aprobación: ${m[1] === "valid" ? "válida" : "no válida"}`],
	[
		/^(\d+) comments? in (\d+) PDF\(s\); (\d+) unresolved\. A comment counts as resolved only when its \/State says Accepted, Rejected, Completed or Resolved; a reply does not resolve it\.$/,
		(m) =>
			`${m[1]} ${m[1] === "1" ? "comentario" : "comentarios"} en ${m[2]} PDF; ${m[3]} sin resolver. Un comentario cuenta como resuelto solo cuando su /State dice Accepted, Rejected, Completed o Resolved; una respuesta no lo resuelve.`,
	],
	[
		/^The OCR add-on is not installed correctly \((.+)\)\. (\d+) required files are missing\. Reinstall it from the release or a vault zip\. The engine runs locally on this device; no vault content is ever sent anywhere\.$/,
		(m) =>
			`El complemento OCR no está instalado correctamente (${m[1]}). Faltan ${m[2]} archivos necesarios. Reinstálelo desde la versión o desde un zip del cofre. El motor se ejecuta localmente en este dispositivo; ningún contenido del cofre se envía a ninguna parte.`,
	],
];

function patterned(text: string): string | null {
	for (const [pattern, build] of PATTERNS) {
		const match = text.match(pattern);
		if (match) return build(match);
	}
	return null;
}

function configuredLanguage(): string {
	const override = (window as unknown as { __pdfbatLanguage?: string }).__pdfbatLanguage;
	if (override) return override;
	if (forced) return forced;
	try {
		const loader = (window as unknown as { require?: (id: string) => unknown }).require;
		const module = loader?.("obsidian") as { getLanguage?: () => string } | undefined;
		if (typeof module?.getLanguage === "function") return module.getLanguage();
	} catch {
		// Running outside Obsidian (tests or a plain browser).
	}
	try {
		const stored = window.localStorage.getItem("language");
		if (stored) return stored;
	} catch {
		// No local storage in a test or a restricted frame.
	}
	try {
		return document.documentElement.lang || navigator.language || "en";
	} catch {
		return "en";
	}
}

export function getPdfBatLanguage(): PdfBatLanguage {
	return configuredLanguage().toLowerCase().startsWith("es") ? "es" : "en";
}

export function translate(text: string): string {
	if (getPdfBatLanguage() !== "es") return text;
	return SPANISH[text] ?? patterned(text) ?? text;
}

function translateTextNode(node: Text): void {
	const current = node.nodeValue ?? "";
	if (current.trim().length === 0) return;
	const leading = current.match(/^\s*/)?.[0] ?? "";
	const trailing = current.match(/\s*$/)?.[0] ?? "";
	const core = current.slice(leading.length, current.length - trailing.length);
	const translated = translate(core);
	if (translated && translated !== core) node.nodeValue = `${leading}${translated}${trailing}`;
}

const ATTRIBUTES = ["placeholder", "aria-label", "title", "alt"];

/** Translate the plugin UI under one root. User page text is never passed here. */
export function localizeTree(root: HTMLElement): void {
	if (getPdfBatLanguage() !== "es" || !root) return;
	const documentRef = root.ownerDocument;
	if (!documentRef) return;
	const walker = documentRef.createTreeWalker(root, 4); // NodeFilter.SHOW_TEXT
	const nodes: Text[] = [];
	let current = walker.nextNode();
	while (current) {
		nodes.push(current as Text);
		current = walker.nextNode();
	}
	for (const node of nodes) {
		const parent = node.parentElement;
		if (parent?.closest("pre, code, script, style, textarea")) continue;
		translateTextNode(node);
	}
	for (const element of [root, ...Array.from(root.querySelectorAll<HTMLElement>("*"))]) {
		for (const attribute of ATTRIBUTES) {
			const value = element.getAttribute(attribute);
			if (!value) continue;
			const translated = translate(value);
			if (translated && translated !== value) element.setAttribute(attribute, translated);
		}
	}
}

const UI_ROOTS =
	".modal-container, .pdfbat-panel, .pdfbat-attachments, .pdfbat-settings-tab, .notice-container";

function insidePluginUi(node: Node): boolean {
	const element = node.nodeType === 1 ? (node as Element) : node.parentElement;
	return Boolean(element?.closest(UI_ROOTS));
}

/**
 * Observe plugin dialogs and plugin sidebars. Returns a disconnect function.
 * The observer starts before the first dialog exists and catches later ones.
 */
export function startLocalizer(): () => void {
	if (typeof MutationObserver === "undefined" || typeof document === "undefined" || !document.body) {
		return () => undefined;
	}
	const observer = new MutationObserver((records) => {
		if (getPdfBatLanguage() !== "es") return;
		for (const record of records) {
			if (record.type === "characterData") {
				const node = record.target as Text;
				if (!node.parentElement?.closest("pre, code, script, style, textarea")) {
					translateTextNode(node);
				}
				continue;
			}
			for (const node of Array.from(record.addedNodes)) {
				if (node.nodeType === 1) {
					const element = node as HTMLElement;
					if (element.matches(UI_ROOTS) || element.closest(UI_ROOTS)) localizeTree(element);
				} else if (node.nodeType === 3 && insidePluginUi(node)) {
					translateTextNode(node as Text);
				}
			}
		}
	});
	observer.observe(document.body, {
		subtree: true,
		childList: true,
		characterData: true,
	});
	return () => observer.disconnect();
}
