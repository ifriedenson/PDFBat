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
	"OCR needs Obsidian's desktop worker, which the mobile WebView does not run reliably. No file was written. Use desktop Obsidian for OCR.":
		"OCR necesita el worker de escritorio de Obsidian, que el WebView móvil no ejecuta de forma fiable. No se escribió ningún archivo. Usa Obsidian de escritorio para el OCR.",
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
	"filled": "rellenado",
	"empty": "vacío",
	"required": "obligatorio",
	"text": "texto",
	"date": "fecha",
	"Checkbox": "Casilla",
	"checkbox": "casilla",
	"radio group": "grupo de opciones",
	"dropdown": "menú desplegable",
	"list box": "cuadro de lista",
	"push button": "botón",
	"signature": "firma",
	"unsupported field": "campo no compatible",
	"XFA form": "Formulario XFA",
	"Dynamic XFA forms": "Formularios XFA dinámicos",
	"A static XFA form is filled through its AcroForm fields and saved without the XFA layer. A dynamic XFA form is refused by name with one sentence and offers create-fields or flatten-to-print. PDFBat does not run Adobe's XFA layout engine and never draws a guessed layout.":
		"Un formulario XFA estático se rellena mediante sus campos AcroForm y se guarda sin la capa XFA. Un formulario XFA dinámico se rechaza por su nombre con una frase y ofrece crear campos o aplanar para imprimir. PDFBat no ejecuta el motor de diseño XFA de Adobe y nunca dibuja un diseño adivinado.",
	"Fill static form": "Rellenar formulario estático",
	"Create fields": "Crear campos",
	"Flatten printable pages": "Aplanar páginas imprimibles",
	"Place fields on the page": "Colocar campos en la página",
	"Preview page": "Página de vista previa",
	"Find label rows and boxes": "Buscar filas de etiquetas y recuadros",
	"Accept": "Aceptar",
	"Accept all": "Aceptar todo",
	"Rendering page…": "Dibujando la página…",
	"Scanning…": "Escaneando…",
	"Drag a box on the page to set its position and size, then name it below. Or scan the page for label rows and empty boxes and accept the proposals you want. Nothing is created until you choose Create copy.":
		"Arrastra un recuadro en la página para fijar su posición y tamaño, y luego ponle un nombre abajo. O escanea la página para encontrar filas de etiquetas y recuadros vacíos y acepta las propuestas que quieras. No se crea nada hasta que elijas Crear copia.",
	"Drag on the page to set a field box. The form below shows the coordinates and asks for a name.":
		"Arrastra en la página para fijar el recuadro del campo. El formulario de abajo muestra las coordenadas y pide un nombre.",
	"No label rows or empty boxes found on this page. Draw a field box instead.":
		"No se encontraron filas de etiquetas ni recuadros vacíos en esta página. Dibuja un recuadro de campo.",
	"The page has no static content to preview. Use Create fields or Flatten printable pages above.":
		"La página no tiene contenido estático que previsualizar. Usa Crear campos o Aplanar páginas imprimibles arriba.",
	"PDFBat can create fields on the printable page, or flatten the page content to a print copy. It will not draw a guessed XFA layout.":
		"PDFBat puede crear campos en la página imprimible o aplanar el contenido de la página en una copia para imprimir. No dibujará un diseño XFA adivinado.",
	"PDFBat: this PDF has no form fields. Opening Add fields.":
		"PDFBat: este PDF no tiene campos de formulario. Abriendo Añadir campos.",
	"This is a dynamic XFA form: its page content is not the real layout, so PDFBat cannot fill it without showing the wrong fields.":
		"Este es un formulario XFA dinámico: el contenido de la página no es el diseño real, así que PDFBat no puede rellenarlo sin mostrar campos incorrectos.",
	"This XFA form has static page content, so PDFBat can fill its AcroForm fields and remove the XFA layer.":
		"Este formulario XFA tiene contenido de página estático, así que PDFBat puede rellenar sus campos AcroForm y quitar la capa XFA.",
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
	"Give this page its own copy": "Dar a esta página su propia copia",
	"Give this page its own copy of the shared form": "Dar a esta página su propia copia del formulario compartido",
	"Give this object its own clip": "Dar a este objeto su propio recorte",
	"Give this object its own copy of the shared clipping path": "Dar a este objeto su propia copia de la ruta de recorte compartida",
	"Split out of clip": "Separar del recorte",
	"Remove the clipping path from this object": "Quitar la ruta de recorte de este objeto",
	"Split transparency group": "Dividir grupo de transparencia",
	"Split a safe transparency group into its member objects": "Dividir un grupo de transparencia seguro en sus objetos miembros",
	"Open appearance": "Abrir apariencia",
	"Open annotation appearance": "Abrir apariencia de la anotación",
	"Appearance": "Apariencia",
	"Colour": "Color",
	"This object now has its own clipping path. Other objects keep the shared clip.":
		"Este objeto ahora tiene su propia ruta de recorte. Los demás objetos conservan el recorte compartido.",
	"The clip was removed from this object. Other objects keep their clip.":
		"Se quitó el recorte de este objeto. Los demás objetos conservan su recorte.",
	"The safe transparency group was split into its member objects.":
		"El grupo de transparencia seguro se dividió en sus objetos miembros.",
	"The object colour changed.": "Cambió el color del objeto.",
	"its transparency group has a blend mode, soft mask or alpha below 1":
		"su grupo de transparencia tiene un modo de fusión, una máscara suave o alfa por debajo de 1",
	"This page now has its own copy of the form. Other pages keep the shared form.":
		"Esta página ahora tiene su propia copia del formulario. Las demás páginas conservan el formulario compartido.",
	"This page has no text, image, path, form, inline image, shading, pattern or annotation objects in its content stream.":
		"Esta página no tiene objetos de texto, imagen, trazado, formulario, imagen incrustada, sombreado, patrón o anotación en su flujo de contenido.",
	"Inline image": "Imagen incrustada",
	"Shading": "Sombreado",
	"Pattern": "Patrón",
	"Annotation": "Anotación",
	"Other object": "Otro objeto",
	"ready to move or delete.": "listo para mover o eliminar.",
	"its clipping path is not copied": "su trazado de recorte no se copia",
	"an annotation appearance stream cannot be copied": "no se puede copiar el flujo de apariencia de una anotación",
	"this XObject type cannot be copied": "este tipo de XObject no se puede copiar",
	"Edit page objects": "Editar objetos de la página",
	"Select, move, delete or copy text, images and paths": "Seleccionar, mover, eliminar o copiar texto, imágenes y trazados",
	"Select a text run, image or path, then move, delete, copy or paste it.":
		"Seleccione texto, una imagen o un trazado y muévalo, elimínelo, cópielo o péguelo.",
	"Select a text run, image or path. Move it, delete it, or copy and paste it on another page. Only that object's operators change; the original is never changed.":
		"Seleccione un fragmento de texto, una imagen o un trazado. Muévalo, elimínelo, o cópielo y péguelo en otra página. Solo cambian los operadores de ese objeto; el archivo original nunca cambia.",
	"Select a text run, image or path. Drag it or use the arrow keys to move it. Delete it, or copy it and paste it on another page of this file or another open PDF. Only that object's operators change; the original file is never changed.":
		"Seleccione un fragmento de texto, una imagen o un trazado. Arrástrelo o use las teclas de flecha para moverlo. Elimínelo, o cópielo y péguelo en otra página de este archivo o de otro PDF abierto. Solo cambian los operadores de ese objeto; el archivo original nunca cambia.",
	"Page object overlay": "Superposición de objetos de la página",
	"Objects on this page": "Objetos de esta página",
	"Undo the last object edit": "Deshacer la última edición de objeto",
	"Delete object": "Eliminar objeto",
	"Delete the selected object": "Eliminar el objeto seleccionado",
	"Copy object": "Copiar objeto",
	"Copy the selected object": "Copiar el objeto seleccionado",
	"Paste here": "Pegar aquí",
	"Paste the copied object on this page": "Pegar el objeto copiado en esta página",
	"Save a new copy": "Guardar una copia nueva",
	"This page has no text, image or path objects in its content stream.":
		"Esta página no tiene objetos de texto, imagen o trazado en su flujo de contenido.",
	"Select an object. This page has a transparency group, so copy is refused and move or delete stays on this page.":
		"Seleccione un objeto. Esta página tiene un grupo de transparencia, así que se rechaza copiar y mover o eliminar se queda en esta página.",
	"Select an object on the page or in the list. Drag a corner to resize; drag the round handle to rotate. Arrow keys move it by 1 pt; hold Shift for 10 pt.":
		"Seleccione un objeto en la página o en la lista. Arrastre una esquina para cambiar el tamaño; arrastre el tirador redondo para girar. Las flechas lo mueven 1 pt; mantenga Mayús para 10 pt.",
	"Drag the object or its handles. Only that object's operators change; the original file is never changed.":
		"Arrastre el objeto o sus tiradores. Solo cambian los operadores de ese objeto; el archivo original nunca cambia.",
	"Object tools": "Herramientas del objeto",
	"Show object transform, text and z-order tools": "Mostrar herramientas de transformación, texto y orden de capas del objeto",
	"Edit text": "Editar texto",
	"Rotate left": "Girar a la izquierda",
	"Rotate right": "Girar a la derecha",
	"Shear left": "Inclinar a la izquierda",
	"Shear right": "Inclinar a la derecha",
	"Send backward": "Enviar atrás",
	"Bring forward": "Traer adelante",
	"Only the string changes. Position, size, spacing and the existing font stay as they are.":
		"Solo cambia la cadena. La posición, el tamaño, el espaciado y la fuente existente se mantienen tal como están.",
	"New text": "Texto nuevo",
	"Apply text": "Aplicar texto",
	"Select a text object first.": "Seleccione primero un objeto de texto.",
	"Rotated": "Girado",
	"Resized": "Redimensionado",
	"Sheared": "Inclinado",
	"Changed text to": "Texto cambiado a",
	"Moved one step later in the paint order.": "Movido un paso después en el orden de pintado.",
	"Moved one step earlier in the paint order.": "Movido un paso antes en el orden de pintado.",
	"Scaled to the target page box": "Escalado al cuadro de página de destino",
	"Target page rotation corrected": "Rotación de la página de destino corregida",
	"This object is already at the edge of its content stream. PDFBat cannot move it further in that direction.":
		"Este objeto ya está en el borde de su flujo de contenido. PDFBat no puede moverlo más en esa dirección.",
	"This text uses a composite font. This slice cannot map a new string through its character map, so nothing was written.":
		"Este texto usa una fuente compuesta. Esta entrega no puede asignar una cadena nueva mediante su mapa de caracteres, así que no se escribió nada.",
	"This text uses a custom font encoding. This slice cannot map a new string through it, so nothing was written.":
		"Este texto usa una codificación de fuente personalizada. Esta entrega no puede asignar una cadena nueva mediante ella, así que no se escribió nada.",
	"This text uses a font encoding other than WinAnsi or Standard. This slice cannot edit it, so nothing was written.":
		"Este texto usa una codificación de fuente distinta de WinAnsi o Standard. Esta entrega no puede editarlo, así que no se escribió nada.",
	"This text uses an embedded font with no usable widths. This slice cannot measure a new string, so nothing was written.":
		"Este texto usa una fuente incrustada sin anchos utilizables. Esta entrega no puede medir una cadena nueva, así que no se escribió nada.",
	"This text object has more than one string run in TJ. This slice cannot replace it without reflowing, so nothing was written.":
		"Este objeto de texto tiene más de una tirada de cadena en TJ. Esta entrega no puede reemplazarlo sin redistribuir, así que no se escribió nada.",
	"This text object has a show operator without a string. This slice cannot edit it, so nothing was written.":
		"Este objeto de texto tiene un operador de dibujo sin cadena. Esta entrega no puede editarlo, así que no se escribió nada.",
	"This text object has more than one show operation. This slice can edit only a single Tj or TJ run, so nothing was written.":
		"Este objeto de texto tiene más de una operación de dibujo. Esta entrega solo puede editar una única tirada Tj o TJ, así que no se escribió nada.",
	"This text object uses more than one font. This slice cannot map a new string through those fonts, so nothing was written.":
		"Este objeto de texto usa más de una fuente. Esta entrega no puede asignar una cadena nueva mediante esas fuentes, así que no se escribió nada.",
	"This text object uses a font that is not in its page resources. This slice cannot edit it, so nothing was written.":
		"Este objeto de texto usa una fuente que no está en los recursos de su página. Esta entrega no puede editarlo, así que no se escribió nada.",
	"The new text has a line break. This slice does not reflow text, so nothing was written.":
		"El texto nuevo tiene un salto de línea. Esta entrega no redistribuye el texto, así que no se escribió nada.",
	"The selected object is not text. Nothing was written.": "El objeto seleccionado no es texto. No se escribió nada.",
	"The new text is wider than the object's box plus 10%. This slice does not reflow, so nothing was written.":
		"El texto nuevo es más ancho que el cuadro del objeto más un 10 %. Esta entrega no redistribuye, así que no se escribió nada.",
	"No objects are listed for this page.": "No hay objetos listados para esta página.",
	"Select an object first.": "Seleccione un objeto primero.",
	"Copy an object first, then paste it here.": "Copie un objeto primero y luego péguelo aquí.",
	"There is no object edit to undo.": "No hay ninguna edición de objeto que deshacer.",
	"Undid the last object edit.": "Se deshizo la última edición de objeto.",
	"PDFBat: no object edit to save.": "PDFBat: no hay ninguna edición de objeto que guardar.",
	"PDFBat: saved object edits in": "PDFBat: ediciones de objeto guardadas en",
	"object on page": "objeto en la página",
	"page": "página",
	"ready to move, delete or copy.": "listo para mover, eliminar o copiar.",
	"Moved": "Movido",
	"Deleted": "Eliminado",
	"Copied": "Copiado",
	"Pasted": "Pegado",
	"Paste here, or open another PDF's object view and paste it there.":
		"Pegue aquí, o abra la vista de objetos de otro PDF y pegue allí.",
	"on this page": "en esta página",
	"Text object": "Objeto de texto",
	"This object is inside a clipping path. This slice cannot split a clip, so PDFBat will not move or delete it.":
		"Este objeto está dentro de una ruta de recorte. Esta entrega no puede dividir un recorte, así que PDFBat no lo moverá ni lo eliminará.",
	"Cannot copy this object:": "No se puede copiar este objeto:",
	"it is inside a clipping path": "está dentro de una ruta de recorte",
	"it uses a soft mask or blend mode": "usa una máscara suave o un modo de fusión",
	"it uses a named colour space": "usa un espacio de color con nombre",
	"the page has a transparency group": "la página tiene un grupo de transparencia",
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
	"Path": "Trazado",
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

	"Add text": "Añadir texto",
	"Text to add": "Texto para añadir",
	"Text size": "Tamaño del texto",
	"Text colour": "Color del texto",
	"One line of text in a standard 14 font. PDFBat does not embed a font.": "Una línea de texto con una de las 14 fuentes estándar. PDFBat no incrusta ninguna fuente.",
	"Click the page where the new text starts.": "Haz clic en la página donde empieza el texto nuevo.",
	"Add text cancelled.": "Añadir texto cancelado.",
	"Added text": "Texto añadido",
	"Open form": "Abrir formulario",
	"Open the selected form and list its objects": "Abrir el formulario seleccionado y listar sus objetos",
	"Open the selected annotation appearance and list its objects": "Abrir la apariencia de anotación seleccionada y listar sus objetos",
	"This is a Form XObject. Open it to edit the objects inside.": "Este es un objeto Form XObject. Ábrelo para editar los objetos de dentro.",
	"Inside form": "Dentro del formulario",
	"Inside annotation appearance": "Dentro de la apariencia de la anotación",
	"Changes here apply to this annotation only.": "Los cambios aquí se aplican solo a esta anotación.",
	"Changes here apply on every page that paints this form:": "Los cambios aquí se aplican en cada página que pinta este formulario:",
	"Back to page": "Volver a la página",
	"Back to the page object list": "Volver a la lista de objetos de la página",
	"Form": "Formulario",
	"Return to the page before adding new text. This slice adds text to page content, not inside a form.": "Vuelve a la página antes de añadir texto nuevo. Esta entrega añade texto al contenido de la página, no dentro de un formulario.",
	"Type some text before adding it. Nothing was written.": "Escribe algún texto antes de añadirlo. No se escribió nada.",
	"The new text has a line break. Add one line at a time; nothing was written.": "El texto nuevo tiene un salto de línea. Añade una línea cada vez; no se escribió nada.",
	"The text position is not a number. Nothing was written.": "La posición del texto no es un número. No se escribió nada.",
	"The text size must be between 4 and 144 points. Nothing was written.": "El tamaño del texto debe estar entre 4 y 144 puntos. No se escribió nada.",
	"The text colour is not valid. Nothing was written.": "El color del texto no es válido. No se escribió nada.",
	"This font is not one of the standard 14 fonts. Nothing was written.": "Esta fuente no es una de las 14 fuentes estándar. No se escribió nada.",
	"Drag a box on the page where the new text should wrap.": "Arrastra un recuadro en la página donde debe ajustarse el texto nuevo.",
	"Text wraps inside the box. Choose the alignment, line height and a standard 14 font. PDFBat does not embed a font.":
		"El texto se ajusta dentro del recuadro. Elige la alineación, la altura de línea y una de las 14 fuentes estándar. PDFBat no incrusta ninguna fuente.",
	"Alignment": "Alineación",
	"Left": "Izquierda",
	"Centre": "Centro",
	"Right": "Derecha",
	"Line height": "Altura de línea",
	"Text wraps inside the box. Choose a standard or vault font. A vault TTF or OTF is embedded as a subset; a missing glyph is refused.":
		"El texto se ajusta dentro del recuadro. Elige una fuente estándar o del cofre. Una TTF u OTF del cofre se incrusta como subconjunto; si falta un glifo, se rechaza.",
	"Text wraps inside the box. Choose a standard or vault font. A vault TTF or OTF is embedded as a subset; Arabic, Hebrew, Indic, Thai and vertical CJK are shaped by the font, and a missing glyph, missing shaping table or colour font is refused.":
		"El texto se ajusta dentro del recuadro. Elige una fuente estándar o del cofre. Una TTF u OTF del cofre se incrusta como subconjunto; el árabe, el hebreo, las lenguas índicas, el tailandés y el CJK vertical se moldean con la fuente, y se rechaza un glifo ausente, una tabla de moldeado ausente o una fuente en color.",
	"Writing mode": "Modo de escritura",
	"Horizontal": "Horizontal",
	"Vertical CJK column": "Columna CJK vertical",
	"Text direction": "Dirección del texto",
	"Left to right": "De izquierda a derecha",
	"Right to left": "De derecha a izquierda",
	"Copy text": "Copiar texto",
	"Copied text": "Texto copiado",
	"Replacement font": "Fuente de reemplazo",
	"Keep the original font": "Mantener la fuente original",
	"The whole string is replaced. Keep the original font for Latin text, or choose a vault font to shape Arabic, Hebrew, Indic, Thai or a vertical column. Position and size stay as they are.":
		"Se reemplaza toda la cadena. Mantén la fuente original para el texto latino, o elige una fuente del cofre para moldear árabe, hebreo, lenguas índicas, tailandés o una columna vertical. La posición y el tamaño se mantienen.",
	"The whole string is replaced. Each show run keeps the font that replaces its own placement, and position, size and spacing stay as they are.":
		"Se reemplaza toda la cadena. Cada tirada de dibujo conserva la fuente que reemplaza su propia posición, y la posición, el tamaño y el espaciado se mantienen tal como están.",
	"Vault fonts": "Fuentes del cofre",
	"Run": "Tirada",
	"Add another run": "Añadir otra tirada",
	"Remove run": "Quitar tirada",
	"Fit text to box width": "Ajustar el texto al ancho del recuadro",
	"Minimum size": "Tamaño mínimo",
	"Calculating the fitted size…": "Calculando el tamaño ajustado…",
	"Fits at": "Cabe a",
	"The font file could not be read. Nothing was written.": "No se pudo leer el archivo de fuente. No se escribió nada.",
	"The font file for {name} is empty. Nothing was written.": "El archivo de fuente de {name} está vacío. No se escribió nada.",
	"The minimum text size must be between 4 and 144 points. Nothing was written.": "El tamaño mínimo del texto debe estar entre 4 y 144 puntos. No se escribió nada.",
	"Redo": "Rehacer",
	"Undo the last PDFBat edit": "Deshacer la última edición de PDFBat",
	"PDFBat: nothing to undo for this PDF. Redaction is not in the history.": "PDFBat: no hay nada que deshacer en este PDF. La censura no está en el historial.",
	"PDFBat: nothing to redo for this PDF. Redaction is not in the history.": "PDFBat: no hay nada que rehacer en este PDF. La censura no está en el historial.",
	"PDFBat: undid the last change.": "PDFBat: se deshizo el último cambio.",
	"PDFBat: redid the last change.": "PDFBat: se rehizo el último cambio.",
	"Redo the last PDFBat edit": "Rehacer la última edición de PDFBat",
	"Redo the last object edit": "Rehacer la última edición de objeto",
	"There is no object edit to redo.": "No hay ninguna edición de objeto que rehacer.",
	"Redid the last object edit.": "Se rehizo la última edición de objeto.",
	"Undid the last object edit. Press Ctrl/Cmd+Shift+Z to redo.": "Se deshizo la última edición de objeto. Pulsa Ctrl/Cmd+Mayús+Z para rehacer.",
	"Runs and fonts:": "Tiradas y fuentes:",
	"Undo and redo cover object and page edits only. Redaction is not in this history.":
		"Deshacer y rehacer cubren solo ediciones de objetos y páginas. La censura no está en este historial.",
	"Type some text before replacing the object. Nothing was written.": "Escribe algún texto antes de reemplazar el objeto. No se escribió nada.",
	"The new text is wider than the object's box plus 10%. PDFBat does not reflow, so nothing was written.":
		"El texto nuevo es más ancho que el cuadro del objeto más el 10 %. PDFBat no redistribuye, así que no se escribió nada.",
	"The new text has a line break. PDFBat does not reflow text, so nothing was written.":
		"El texto nuevo tiene un salto de línea. PDFBat no redistribuye el texto, así que no se escribió nada.",
	"This text uses a composite Type0/CMap font. PDFBat cannot map a new string through it, so nothing was written.":
		"Este texto usa una fuente compuesta Type0/CMap. PDFBat no puede asignar una cadena nueva mediante ella, así que no se escribió nada.",
	"This text object does not set a font before every show operation. The run mapping is ambiguous, so nothing was written.":
		"Este objeto de texto no establece una fuente antes de cada operación de dibujo. La asignación de tiradas es ambigua, así que no se escribió nada.",
	"This text object has no show operation that PDFBat can replace. Nothing was written.":
		"Este objeto de texto no tiene ninguna operación de dibujo que PDFBat pueda reemplazar. No se escribió nada.",
	"The text box size is not valid. Nothing was written.": "El tamaño del recuadro de texto no es válido. No se escribió nada.",
	"The text alignment is not valid. Nothing was written.": "La alineación del texto no es válida. No se escribió nada.",
	"The line height must be between 0.8 and 3. Nothing was written.": "La altura de línea debe estar entre 0,8 y 3. No se escribió nada.",
	"The new text has a control character. Nothing was written.": "El texto nuevo tiene un carácter de control. No se escribió nada.",
	"This form has a singular matrix. PDFBat cannot place text inside it safely.": "Este formulario tiene una matriz singular. PDFBat no puede colocar texto dentro de forma segura.",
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
	[
		/^(\d+) proposed fields?$/,
		(m) => `${m[1]} campo${m[1] === "1" ? " propuesto" : "s propuestos"}`,
	],
	[
		/^page (\d+) · (\d+) × (\d+) pt$/,
		(m) => `página ${m[1]} · ${m[2]} × ${m[3]} pt`,
	],
	[
		/^(.+): (\d+) fields?, (\d+) editable(?:, (\d+) required)?\. A new copy is written\.$/,
		(m) =>
			`${m[1]}: ${m[2]} campos, ${m[3]} editables${m[4] ? `, ${m[4]} obligatorios` : ""}. Se escribe una copia nueva.`,
	],
	[
		/^(.+) carries (\d+) XFA packets? \((.+)\)\. The values below are read from the file's datasets packet\.$/,
		(m) =>
			`${m[1]} contiene ${m[2]} ${m[2] === "1" ? "paquete XFA" : "paquetes XFA"} (${m[3]}). Los valores de abajo se leen del paquete datasets del archivo.`,
	],
	[/^This field is required\.$/, () => "Este campo es obligatorio."],
	[
		/^This value is too wide for the field \(about (\d+) characters fit\)\.$/,
		(m) => `Este valor es demasiado ancho para el campo (caben unos ${m[1]} caracteres).`,
	],
	[
		/^(\d+) of (\d+) editable fields? filled(?:; (\d+) required fields? (?:is|are) empty)?\.$/,
		(m) =>
			`${m[1]} de ${m[2]} campos editables rellenados${m[3] ? `; ${m[3]} campo${m[3] === "1" ? " obligatorio vacío" : "s obligatorios vacíos"}` : ""}.`,
	],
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
	[/^Reorder pages of (.+)$/, (m) => `Reordenar páginas de ${m[1]}`],
	[
		/^(.+): highlights, underlines, strikeouts and sticky notes are written as real PDF annotations\. Free text boxes and stamps are painted into the page itself, so they look the same in Obsidian, Acrobat and Preview\. Select whole lines from the text layer rather than dragging, so every mark lands on the words you chose\.$/,
		(m) =>
			`${m[1]}: los resaltados, subrayados, tachados y notas adhesivas se escriben como anotaciones PDF reales. Los cuadros de texto libre y los sellos se pintan en la propia página, así que se ven igual en Obsidian, Acrobat y Preview. Seleccione líneas completas de la capa de texto en vez de arrastrar, para que cada marca caiga sobre las palabras elegidas.`,
	],
	[
		/^(.+): searches the PDF's text layer\. Tick the hits you want and they become highlights in a new copy, without going through the annotate dialog\.$/,
		(m) =>
			`${m[1]}: busca en la capa de texto del PDF. Marque los resultados que quiera y se convertirán en resaltados en una copia nueva, sin pasar por el diálogo de anotación.`,
	],
	[/^Select all (\d+) lines? on page (\d+)$/, (m) => `Seleccionar las ${m[1]} ${m[1] === "1" ? "línea" : "líneas"} de la página ${m[2]}`],
	[/^(\d+) pages?$/, (m) => `${m[1]} ${m[1] === "1" ? "página" : "páginas"}`],
	[
		/^Click pages in the new order, or use the arrows below\. All (\d+) pages? (?:is|are) needed; the result is a new file\.$/,
		(m) => `Haga clic en las páginas en el orden nuevo o use las flechas de abajo. Se necesitan las ${m[1]} páginas; el resultado es un archivo nuevo.`,
	],
	[/^New order \((\d+) of (\d+) pages?\)$/, (m) => `Orden nuevo (${m[1]} de ${m[2]} páginas)`],
	[
		/^(.+): add text fields, checkboxes, radio groups, dropdowns, list boxes and buttons, rename existing fields, and set their order\. Coordinates are in points from the bottom-left of the page\. A new copy is written next to the original\.$/,
		(m) =>
			`${m[1]}: añade campos de texto, casillas, grupos de opción, menús desplegables, listas y botones, renombra campos existentes y fija su orden. Las coordenadas están en puntos desde la esquina inferior izquierda de la página. Se escribe una copia nueva junto al original.`,
	],
	[
		/^(Page number|Header|Footer|Date) (text|position)$/,
		(m) => {
			const label =
				{ "Page number": "Número de página", Header: "Encabezamiento", Footer: "Pie de página", Date: "Fecha" }[
					m[1]
				] ?? m[1];
			return `${m[2] === "text" ? "Texto" : "Posición"}: ${label}`;
		},
	],
	[/^Page (\d+) draws an inline image\. This slice cannot edit inline images, so no objects were listed\.$/,
		(m) => `La página ${m[1]} dibuja una imagen en línea. Esta entrega no puede editar imágenes en línea, así que no se listó ningún objeto.`,
	],
	[
		/^Page (\d+) has an unbalanced (Q|q) operator\. PDFBat cannot map its objects safely\.$/,
		(m) => `La página ${m[1]} tiene un operador ${m[2]} desequilibrado. PDFBat no puede asignar sus objetos de forma segura.`,
	],
	[
		/^Page (\d+) has nested BT operators\. PDFBat cannot split its text objects safely\.$/,
		(m) => `La página ${m[1]} tiene operadores BT anidados. PDFBat no puede dividir sus objetos de texto de forma segura.`,
	],
	[
		/^Page (\d+) has an ET without BT\. PDFBat cannot split its text objects safely\.$/,
		(m) => `La página ${m[1]} tiene un ET sin BT. PDFBat no puede dividir sus objetos de texto de forma segura.`,
	],
	[
		/^Page (\d+) draws text outside BT and ET\. PDFBat cannot list that text safely\.$/,
		(m) => `La página ${m[1]} dibuja texto fuera de BT y ET. PDFBat no puede listar ese texto de forma segura.`,
	],
	[
		/^Page (\d+) has a text object that crosses a content stream\. This slice cannot split it safely\.$/,
		(m) => `La página ${m[1]} tiene un objeto de texto que cruza un flujo de contenido. Esta entrega no puede dividirlo de forma segura.`,
	],
	[
		/^Page (\d+) draws XObject \/(.+), but its resource is missing\. PDFBat cannot list its objects safely\.$/,
		(m) => `La página ${m[1]} dibuja el XObject /${m[2]}, pero falta su recurso. PDFBat no puede listar sus objetos de forma segura.`,
	],
	[
		/^Page (\d+) draws Form XObject \/(.+)\. This slice cannot edit objects inside a form, so no objects were listed\.$/,
		(m) => `La página ${m[1]} dibuja el XObject de formulario /${m[2]}. Esta entrega no puede editar objetos dentro de un formulario, así que no se listó ningún objeto.`,
	],
	[
		/^Page (\d+) draws XObject \/(.+) of type (.+)\. This slice can edit only image XObjects\.$/,
		(m) => `La página ${m[1]} dibuja el XObject /${m[2]} de tipo ${m[3]}. Esta entrega solo puede editar XObjects de imagen.`,
	],
	[
		/^This page has a transparency group\. This slice cannot copy from it safely\.$/,
		() => `Esta página tiene un grupo de transparencia. Esta entrega no puede copiar desde ella de forma segura.`,
	],
	[
		/^Annotation (\d+) \/AP \/(N|R) has no .*$/,
		(m) => `La anotación ${m[1]} no tiene un flujo de apariencia /AP /${m[2]}. PDFBat no puede editarla. No se escribió nada.`,
	],
	[
		/^Annotation (\d+) \/AP \/(N|R) is a stateful appearance dictionary\..*$/,
		(m) => `La anotación ${m[1]} /AP /${m[2]} es un diccionario de apariencia con estados. PDFBat edita un solo flujo de apariencia, así que no se escribió nada.`,
	],
	[
		/^Annotation (\d+) \/AP \/(N|R) is not a readable stream\..*$/,
		(m) => `La anotación ${m[1]} /AP /${m[2]} no es un flujo legible. No se escribió nada.`,
	],
	[
		/^Annotation (\d+) \/AP \/(N|R) is not a stream\..*$/,
		(m) => `La anotación ${m[1]} /AP /${m[2]} no es un flujo. No se escribió nada.`,
	],
	[
		/^Annotation (\d+) \/AP \/(N|R) is not a Form XObject\..*$/,
		(m) => `La anotación ${m[1]} /AP /${m[2]} no es un Form XObject. PDFBat no puede editarla. No se escribió nada.`,
	],
	[
		/^Annotation (\d+) \/AP \/(N|R) uses a Type3 font\..*$/,
		(m) => `La anotación ${m[1]} /AP /${m[2]} usa una fuente Type3. PDFBat no puede editar texto de apariencia Type3 de forma segura. No se escribió nada.`,
	],
	[
		/^Annotation appearance @ap:\d+:(N|R) is an image-only stream\..*$/,
		(m) => `La apariencia de anotación /${m[1]} es un flujo solo de imagen. PDFBat no puede editar su texto ni su color, así que no se escribió nada.`,
	],
	[
		/^Annotation (\d+) is no longer on page (\d+)\..*$/,
		(m) => `La anotación ${m[1]} ya no está en la página ${m[2]}. Actualice la lista de objetos.`,
	],
	[
		/^Form \/(.+) is a transparency group, but (.+)\. PDFBat cannot (copy a member|paste into it|split it) without changing the result, so nothing was (copied|written)\.$/,
		(m) => `El formulario /${m[1]} es un grupo de transparencia, pero ${m[2]}. PDFBat no puede ${m[3] === "copy a member" ? "copiar un miembro" : m[3] === "paste into it" ? "pegar en él" : "dividirlo"} sin cambiar el resultado, así que no se ${m[4] === "copied" ? "copió" : "escribió"} nada.`,
	],
	[
		/^Form \/(.+) is rotated or skewed\..*$/,
		(m) => `El formulario /${m[1]} está girado o inclinado. PDFBat no puede reasignar un objeto en él con exactitud, así que no se copió nada.`,
	],
	[
		/^Form \/(.+) is nested inside another form\..*$/,
		(m) => `El formulario /${m[1]} está anidado dentro de otro formulario. PDFBat solo divide un grupo de transparencia de nivel superior. No se escribió nada.`,
	],
	[
		/^Form \/(.+) is painted more than once on page (\d+)\..*$/,
		(m) => `El formulario /${m[1]} se pinta más de una vez en la página ${m[2]}. PDFBat no puede dividirlo de forma segura. No se escribió nada.`,
	],
	[
		/^Form \/(.+) is not painted once on page (\d+)\..*$/,
		(m) => `El formulario /${m[1]} no se pinta una sola vez en la página ${m[2]}. PDFBat no puede dividirlo de forma segura. No se escribió nada.`,
	],
	[
		/^(.+) is clipped outside a q…Q block\..*$/,
		(m) => `${m[1]} está recortado fuera de un bloque q…Q. PDFBat no puede dividir ese recorte de forma segura. No se escribió nada.`,
	],
	[
		/^(.+) already has its own clipping path\..*$/,
		(m) => `${m[1]} ya tiene su propia ruta de recorte. PDFBat no hizo ninguna copia.`,
	],
	[
		/^(.+) is not inside a clipping path\..*$/,
		(m) => `${m[1]} no está dentro de una ruta de recorte. No hay ningún recorte que dividir.`,
	],
	[
		/^(.+) inside \/(.+) is clipped\..*$/,
		(m) => `${m[1]} dentro de /${m[2]} está recortado. PDFBat no puede dividir un grupo con un miembro recortado. No se escribió nada.`,
	],
	[
		/^(.+) is not text or a path\..*$/,
		(m) => `${m[1]} no es texto ni un trazado. PDFBat no puede cambiar su color. No se escribió nada.`,
	],
	[
		/^(.+) is not a transparency group\..*$/,
		(m) => `${m[1]} no es un grupo de transparencia. No hay nada que dividir.`,
	],
	[
		/^An annotation appearance is not a transparency group\..*$/,
		() => `Una apariencia de anotación no es un grupo de transparencia. No se escribió nada.`,
	],
	[
		/^The colour must have red, green and blue values from 0 to 1\..*$/,
		() => `El color debe tener valores de rojo, verde y azul de 0 a 1. No se escribió nada.`,
	],
	[
		/^Form \/(.+) has a singular transform\..*$/,
		(m) => `El formulario /${m[1]} tiene una transformación singular. PDFBat no puede copiar desde él de forma segura. No se copió nada.`,
	],
	[
		/^Form \/(.+) is not painted on page (\d+)\..*$/,
		(m) => `El formulario /${m[1]} no se pinta en la página ${m[2]}. Actualice la lista de objetos.`,
	],
	[
		/^Form \/(.+) has no object reference\..*$/,
		(m) => `El formulario /${m[1]} no tiene referencia de objeto. PDFBat no puede editarlo de forma segura.`,
	],
	[
		/^Form \/(.+) has no readable content stream\..*$/,
		(m) => `El formulario /${m[1]} no tiene un flujo de contenido legible.`,
	],
	[
		/^Form \/(.+) calls itself or a cyclic form tree\..*$/,
		(m) => `El formulario /${m[1]} se llama a sí mismo o forma un árbol cíclico. PDFBat se detuvo antes de leerlo, así que no se escribió nada.`,
	],
	[
		/^Form \/(.+) is already used only on page (\d+)\..*$/,
		(m) => `El formulario /${m[1]} ya se usa solo en la página ${m[2]}. PDFBat no hizo ninguna copia.`,
	],
	[
		/^This object is inside a clipping path\. This slice cannot split a clip, so nothing was changed\.$/,
		() => `Este objeto está dentro de una ruta de recorte. Esta entrega no puede dividir un recorte, así que no se cambió nada.`,
	],
	[
		/^This object is inside a clipping path\. This slice cannot split a clip, so nothing was copied\.$/,
		() => `Este objeto está dentro de una ruta de recorte. Esta entrega no puede dividir un recorte, así que no se copió nada.`,
	],
	[
		/^This object uses a soft mask or blend mode\. This slice cannot copy it safely\.$/,
		() => `Este objeto usa una máscara suave o un modo de fusión. Esta entrega no puede copiarlo de forma segura.`,
	],
	[
		/^This object uses a named colour space\. This slice cannot copy it safely\.$/,
		() => `Este objeto usa un espacio de color con nombre. Esta entrega no puede copiarlo de forma segura.`,
	],
	[
		/^This object has a singular transform\. PDFBat cannot move it safely\.$/,
		() => `Este objeto tiene una transformación singular. PDFBat no puede moverlo de forma segura.`,
	],
	[
		/^That page object is no longer in this PDF\. Refresh the object list\.$/,
		() => `Ese objeto de página ya no está en este PDF. Actualice la lista de objetos.`,
	],
	[
		/^Page (\d+) does not exist in the target PDF\.$/,
		(m) => `La página ${m[1]} no existe en el PDF de destino.`,
	],
	[
		/^The page content stream changed while editing\. Nothing was written\.$/,
		() => `El flujo de contenido de la página cambió durante la edición. No se escribió nada.`,
	],
	[
		/^The page content stream is missing\. Nothing was written\.$/,
		() => `Falta el flujo de contenido de la página. No se escribió nada.`,
	],
	[
		/^The glyph for "(.+)" is missing from this text object's font\. Nothing was written\.$/,
		(m) => `Falta el glifo de «${m[1]}» en la fuente de este objeto de texto. No se escribió nada.`,
	],
	[
		/^The character U\+([0-9A-F]+) is a control character\. Nothing was written\.$/,
		(m) => `El carácter U+${m[1]} es un carácter de control. No se escribió nada.`,
	],
	[
		/^The font file (.+) is not a TTF or OTF font that PDFBat can read\. Nothing was written\.$/,
		(m) => `El archivo de fuente ${m[1]} no es una TTF u OTF que PDFBat pueda leer. No se escribió nada.`,
	],
	[
		/^The font file (.+) has no readable outlines\. Nothing was written\.$/,
		(m) => `El archivo de fuente ${m[1]} no tiene contornos legibles. No se escribió nada.`,
	],
	[
		/^The font file for (.+) is empty\. Nothing was written\.$/,
		(m) => `El archivo de fuente de ${m[1]} está vacío. No se escribió nada.`,
	],
	[
		/^The font (.+) has no glyph for U\+([0-9A-F]+) "(.+)"\. Choose another font or character; nothing was written\.$/,
		(m) => `La fuente ${m[1]} no tiene glifo para U+${m[2]} «${m[3]}». Elige otra fuente u otro carácter; no se escribió nada.`,
	],
	[
		/^The font (.+) maps "(.+)" to more than one glyph\. The run mapping is ambiguous, so nothing was written\.$/,
		(m) => `La fuente ${m[1]} asigna «${m[2]}» a más de un glifo. La asignación de tiradas es ambigua, así que no se escribió nada.`,
	],
	[
		/^The font "(.+)" is not in this text block\. Choose its font file again; nothing was written\.$/,
		(m) => `La fuente «${m[1]}» no está en este bloque de texto. Elige otra vez su archivo de fuente; no se escribió nada.`,
	],
	[
		/^The text fits at (.+) pt, below the (.+) pt minimum\. Make the box wider or the text shorter; nothing was written\.$/,
		(m) => `El texto cabe a ${m[1]} pt, por debajo del mínimo de ${m[2]} pt. Haz el recuadro más ancho o el texto más corto; no se escribió nada.`,
	],
	[
		/^This text uses vertical Type0 writing\. PDFBat cannot reflow vertical text, so nothing was written\.$/,
		() => "Este texto usa escritura Type0 vertical. PDFBat no puede redistribuir texto vertical, así que no se escribió nada.",
	],
	[
		/^This text uses the named Type0\/CMap encoding (.+)\. PDFBat can edit only Identity-H text, so nothing was written\.$/,
		(m) => `Este texto usa la codificación Type0/CMap con nombre ${m[1]}. PDFBat solo puede editar texto Identity-H, así que no se escribió nada.`,
	],
	[
		/^This text uses a Type0 font with no descendant CID font\. PDFBat cannot edit it, so nothing was written\.$/,
		() => "Este texto usa una fuente Type0 sin fuente CID descendiente. PDFBat no puede editarlo, así que no se escribió nada.",
	],
	[
		/^This text uses a Type0 font with no ToUnicode map\. PDFBat cannot tell which character each glyph means, so nothing was written\.$/,
		() => "Este texto usa una fuente Type0 sin mapa ToUnicode. PDFBat no puede saber qué carácter representa cada glifo, así que no se escribió nada.",
	],
	[
		/^This text uses a Type0 font with an empty ToUnicode map\. PDFBat cannot tell which character each glyph means, so nothing was written\.$/,
		() => "Este texto usa una fuente Type0 con un mapa ToUnicode vacío. PDFBat no puede saber qué carácter representa cada glifo, así que no se escribió nada.",
	],
	[
		/^This Type0 font has no ToUnicode mapping for glyph code (.+)\. PDFBat cannot read the old string, so nothing was written\.$/,
		(m) => `Esta fuente Type0 no tiene asignación ToUnicode para el código de glifo ${m[1]}. PDFBat no puede leer la cadena antigua, así que no se escribió nada.`,
	],
	[
		/^The font (.+) has no glyph for "(.+)"\. Choose another character or font; nothing was written\.$/,
		(m) => `La fuente ${m[1]} no tiene glifo para «${m[2]}». Elige otro carácter u otra fuente; no se escribió nada.`,
	],
	[
		/^Form \/(.+) is not painted on page (\d+)\. Refresh the object list\.$/,
		(m) => `El formulario /${m[1]} no se pinta en la página ${m[2]}. Actualiza la lista de objetos.`,
	],
	[
		/^Form \/(.+) calls itself or a cyclic form tree\. PDFBat stopped before reading it, so nothing was written\.$/,
		(m) => `El formulario /${m[1]} se llama a sí mismo o forma un árbol cíclico. PDFBat se detuvo antes de leerlo, así que no se escribió nada.`,
	],
	[
		/^(.+) is an annotation appearance stream\. PDFBat can move or delete it, but cannot edit its contents safely\. Nothing was written\.$/,
		(m) => `${m[1]} es un flujo de apariencia de anotación. PDFBat puede moverlo o eliminarlo, pero no puede editar su contenido de forma segura. No se escribió nada.`,
	],
	[
		/^(.+) is an annotation\. PDFBat can move or delete it, but cannot resize or rotate its appearance stream safely\. Nothing was written\.$/,
		(m) => `${m[1]} es una anotación. PDFBat puede moverla o eliminarla, pero no puede cambiar el tamaño ni girar su flujo de apariencia de forma segura. No se escribió nada.`,
	],
	[
		/^(.+) cannot be copied\. PDFBat can move or delete it on its own page\.$/,
		(m) => `No se puede copiar ${m[1]}. PDFBat puede moverla o eliminarla en su propia página.`,
	],
	[
		/^Form \/(.+) has no readable content stream\.$/,
		(m) => `El formulario /${m[1]} no tiene un flujo de contenido legible.`,
	],
	[
		/^Form \/(.+) has an unbalanced Q operator\. PDFBat cannot map its objects safely\.$/,
		(m) => `El formulario /${m[1]} tiene un operador Q sin pareja. PDFBat no puede mapear sus objetos de forma segura.`,
	],
	[
		/^Page (\d+) does not exist; this PDF has (\d+) pages\.$/,
		(m) => `La página ${m[1]} no existe; este PDF tiene ${m[2]} páginas.`,
	],
	[
		/^The text needs (.+) pt of height but the box is (.+) pt\. Make the box taller or the text shorter; nothing was written\.$/,
		(m) => `El texto necesita ${m[1]} pt de alto pero el recuadro mide ${m[2]} pt. Haz el recuadro más alto o el texto más corto; no se escribió nada.`,
	],
	[
		/^This text object uses font \/(.+), which is not in this content's resources\. PDFBat cannot edit it, so nothing was written\.$/,
		(m) => `Este objeto de texto usa la fuente /${m[1]}, que no está en los recursos de este contenido. PDFBat no puede editarlo, así que no se escribió nada.`,
	],
	[
		/^The glyph for "(.+)" is missing from font (.+)\. Nothing was written\.$/,
		(m) => `Falta el glifo de «${m[1]}» en la fuente ${m[2]}. No se escribió nada.`,
	],
	[
		/^Figure on page (\d+) has no alt text\.$/,
		(m) => `La figura de la página ${m[1]} no tiene texto alternativo.`,
	],
	[
		/^Heading (H[1-6]) on page (\d+) skips from H(\d+)\.$/,
		(m) => `El encabezado ${m[1]} de la página ${m[2]} salta desde H${m[3]}.`,
	],
	[
		/^Table on page (\d+) has no header cell \(TH\)\.$/,
		(m) => `La tabla de la página ${m[1]} no tiene celda de encabezado (TH).`,
	],
	[
		/^Page (\d+) has no marked content\.$/,
		(m) => `La página ${m[1]} no tiene contenido marcado.`,
	],
	[
		/^Page (\d+) has no parent-tree entry for its marked content\.$/,
		(m) => `La página ${m[1]} no tiene entrada en el árbol padre para su contenido marcado.`,
	],
	[
		/^Page (\d+) marked content (\d+) has no structure element\.$/,
		(m) => `El contenido marcado ${m[2]} de la página ${m[1]} no tiene elemento de estructura.`,
	],
	[
		/^Link on page (\d+) has no text\.$/,
		(m) => `El enlace de la página ${m[1]} no tiene texto.`,
	],
	[
		/^Language: (.+)$/,
		(m) => `Idioma: ${m[1]}`,
	],
	[
		/^Title: (.+)$/,
		(m) => `Título: ${m[1]}`,
	],
	[
		/^(\d+) figures? checked\.$/,
		(m) => `${m[1]} figura${m[1] === "1" ? "" : "s"} comprobada${m[1] === "1" ? "" : "s"}.`,
	],
	[
		/^(\d+) headings? checked\.$/,
		(m) => `${m[1]} encabezado${m[1] === "1" ? "" : "s"} comprobado${m[1] === "1" ? "" : "s"}.`,
	],
	[
		/^(\d+) tables? checked\.$/,
		(m) => `${m[1]} tabla${m[1] === "1" ? "" : "s"} comprobada${m[1] === "1" ? "" : "s"}.`,
	],
	[
		/^(\d+) pages? checked\.$/,
		(m) => `${m[1]} página${m[1] === "1" ? "" : "s"} comprobada${m[1] === "1" ? "" : "s"}.`,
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
