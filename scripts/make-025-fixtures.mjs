#!/usr/bin/env node
/**
 * Builds the 0.25.0-0.27.0 rendering fixtures. Development only:
 * `npm run check` does not run it, and the generated PDFs are committed.
 *
 * Inputs are four open fonts, downloaded once into /tmp/fonts:
 *   NotoSansJP-Regular.ttf  (Noto Sans JP, SIL Open Font License 1.1)
 *   Twemoji.Mozilla.ttf     (Twemoji Mozilla COLR build, CC-BY 4.0)
 *   cbdt-subset.ttf         (Noto Color Emoji CBDT/CBLC subset, OFL 1.1)
 *   sbix-subset.ttf         (Noto Color Emoji sbix subset, OFL 1.1)
 * The Japanese font is subset with vhea/vmtx kept; the emoji fonts with their
 * colour tables kept. Every subset is 3-11 KB and lives inside the fixtures.
 *
 * Usage: node scripts/make-025-fixtures.mjs
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";

const JP_FONT = "/tmp/fonts/jp-vertical.ttf";
const EMOJI_FONT = "/tmp/fonts/twemoji-subset.ttf";
const CBDT_FONT = "/tmp/fonts/cbdt-subset.ttf";
const SBIX_FONT = "/tmp/fonts/sbix-subset.ttf";

function pdf(objects) {
	// objects: array of {dict, stream?: Buffer}. Object numbers are index + 1.
	const parts = [];
	let length = 0;
	const push = (text) => {
		const bytes = Buffer.from(text, "latin1");
		parts.push(bytes);
		length += bytes.length;
	};
	const offsets = [];
	push("%PDF-1.7\n%\xE2\xE3\xCF\xD3\n");
	for (let index = 0; index < objects.length; index += 1) {
		offsets.push(length);
		const object = objects[index];
		const data = object.stream;
		const dict = data
			? `<< ${object.dict} /Length ${data.length} >>`
			: `<< ${object.dict} >>`;
		push(`${index + 1} 0 obj\n${dict}\n`);
		if (data) {
			push("stream\n");
			parts.push(data);
			length += data.length;
			push("\nendstream\n");
		}
		push("endobj\n");
	}
	const xrefOffset = length;
	let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
	for (const offset of offsets) xref += `${String(offset).padStart(10, "0")} 00000 n \n`;
	push(xref);
	push(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);
	return Buffer.concat(parts);
}

function stream(dict, text) {
	if (text === null) return { dict };
	return { dict, stream: Buffer.isBuffer(text) ? text : Buffer.from(text, "latin1") };
}

function utf16be(code) {
	if (code <= 0xffff) return code.toString(16).padStart(4, "0");
	const value = code - 0x10000;
	const high = 0xd800 + (value >> 10);
	const low = 0xdc00 + (value & 0x3ff);
	return high.toString(16).padStart(4, "0") + low.toString(16).padStart(4, "0");
}

function unicodeCMap(pairs) {
	// pairs: [gid, codepoint]
	const lines = pairs
		.map(([gid, code]) => `<${gid.toString(16).padStart(4, "0")}> <${utf16be(code)}>`)
		.join("\n");
	return Buffer.from(
		`/CIDInit /ProcSet findresource begin
12 dict begin
begincmap
/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def
/CMapName /Adobe-Identity-UCS def
/CMapType 2 def
1 begincodespacerange
<0000> <FFFF>
endcodespacerange
${pairs.length} beginbfchar
${lines}
endbfchar
endcmap
CMapName currentdict /CMap defineresource pop
end
end
`,
		"latin1",
	);
}

function charToGid(pairs) {
	return Object.fromEntries(pairs.map(([gid, code]) => [String.fromCodePoint(code), gid]));
}

function hexString(codes) {
	return `<${codes.map((code) => code.toString(16).padStart(4, "0")).join("")}>`;
}

function buildVertical(fontBytes, pairs) {
	const gid = charToGid(pairs);
	const content = `BT /F1 36 Tf 1 0 0 1 280 470 Tm ${hexString(["日", "本", "語"].map((c) => gid[c]))} Tj ET
BT /F1 36 Tf 1 0 0 1 220 470 Tm ${hexString(["縦", "書", "き"].map((c) => gid[c]))} Tj ET
0 0 1 RG 3 w 280 380 40 40 re S
`;
	// Object order: catalog, pages, page, contents, F1, CIDFont, descriptor, fontfile, tounicode, cmap
	const cmap = stream(
		"/Type /CMap /CMapName /Identity-V /WMode 1 /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >>",
		`/CIDInit /ProcSet findresource begin
12 dict begin
begincmap
/CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> def
/CMapName /Identity-V def
/CMapType 1 def
/WMode 1 def
1 begincodespacerange
<0000> <FFFF>
endcodespacerange
1 begincidrange
<0000> <FFFF> 0
endcidrange
endcmap
CMapName currentdict /CMap defineresource pop
end
end
`,
	);
	return pdf([
		stream("/Type /Catalog /Pages 2 0 R", null),
		stream("/Type /Pages /Kids [3 0 R] /Count 1", null),
		stream(
			"/Type /Page /Parent 2 0 R /MediaBox [0 0 360 520] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R",
			null,
		),
		stream("", content),
		stream("/Type /Font /Subtype /Type0 /BaseFont /PDFBatJPVertical /Encoding 10 0 R /DescendantFonts [6 0 R] /ToUnicode 9 0 R", null),
		stream(
			"/Type /Font /Subtype /CIDFontType2 /BaseFont /PDFBatJPVertical /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor 7 0 R /CIDToGIDMap /Identity /DW 1000",
			null,
		),
		stream(
			"/Type /FontDescriptor /FontName /PDFBatJPVertical /Flags 4 /FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 700 /StemV 80 /FontFile2 8 0 R",
			null,
		),
		stream(`/Length1 ${fontBytes.length}`, fontBytes),
		stream("", unicodeCMap(pairs)),
		cmap,
	]);
}

function buildEmoji(fontBytes, pairs, baseFont = "PDFBatEmoji") {
	const gid = charToGid(pairs);
	const codes = ["😀", "🎉", "🌈"].map((char) => gid[char]);
	const content = `BT /F1 72 Tf 1 0 0 1 24 30 Tm ${hexString(codes)} Tj ET\n`;
	return pdf([
		stream("/Type /Catalog /Pages 2 0 R", null),
		stream("/Type /Pages /Kids [3 0 R] /Count 1", null),
		stream(
			"/Type /Page /Parent 2 0 R /MediaBox [0 0 320 120] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R",
			null,
		),
		stream("", content),
		stream(`/Type /Font /Subtype /Type0 /BaseFont /${baseFont} /Encoding /Identity-H /DescendantFonts [6 0 R] /ToUnicode 9 0 R`, null),
		stream(
			`/Type /Font /Subtype /CIDFontType2 /BaseFont /${baseFont} /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor 7 0 R /CIDToGIDMap /Identity /DW 1000`,
			null,
		),
		stream(
			`/Type /FontDescriptor /FontName /${baseFont} /Flags 4 /FontBBox [0 -250 1000 900] /ItalicAngle 0 /Ascent 800 /Descent -200 /CapHeight 700 /StemV 80 /FontFile2 8 0 R`,
			null,
		),
		stream(`/Length1 ${fontBytes.length}`, fontBytes),
		stream("", unicodeCMap(pairs)),
	]);
}

function rgbImage(width, height, pixel) {
	const data = Buffer.alloc(width * height * 3);
	for (let y = 0; y < height; y += 1) {
		for (let x = 0; x < width; x += 1) {
			const [r, g, b] = pixel(x, y);
			const offset = (y * width + x) * 3;
			data[offset] = r;
			data[offset + 1] = g;
			data[offset + 2] = b;
		}
	}
	return data;
}

function grayImage(width, height, pixel) {
	const data = Buffer.alloc(width * height);
	for (let y = 0; y < height; y += 1) {
		for (let x = 0; x < width; x += 1) data[y * width + x] = pixel(x, y);
	}
	return data;
}

function buildSoftMask() {
	const red = rgbImage(100, 100, () => [255, 0, 0]);
	const mask = grayImage(100, 100, (x) => (x < 50 ? 0 : 255));
	const content = `1 1 1 rg 0 0 300 300 re f
q 150 0 0 100 0 200 cm /Im1 Do Q
1 1 0 rg 0 100 300 100 re f
q 0 100 300 100 re W n /GS1 gs /Fm1 Do Q
q 0 0 300 100 re W n /Sh1 sh Q
`;
	// 1 catalog, 2 pages, 3 page, 4 content, 5 image, 6 smask, 7 form, 8 extgstate, 9 shading, 10 function
	return pdf([
		stream("/Type /Catalog /Pages 2 0 R", null),
		stream("/Type /Pages /Kids [3 0 R] /Count 1", null),
		stream(
			"/Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources << /XObject << /Im1 5 0 R /Fm1 7 0 R >> /ExtGState << /GS1 8 0 R >> /Shading << /Sh1 9 0 R >> >> /Contents 4 0 R",
			null,
		),
		stream("", content),
		stream(
			"/Type /XObject /Subtype /Image /Width 100 /Height 100 /ColorSpace /DeviceRGB /BitsPerComponent 8 /SMask 6 0 R",
			red,
		),
		stream(
			"/Type /XObject /Subtype /Image /Width 100 /Height 100 /ColorSpace /DeviceGray /BitsPerComponent 8 /Decode [0 1]",
			mask,
		),
		stream(
			"/Type /XObject /Subtype /Form /BBox [0 0 300 300] /Group << /Type /Group /S /Transparency /CS /DeviceRGB /I true >> /Resources << >>",
			"0 0 1 rg 150 100 150 100 re f\n",
		),
		stream("/Type /ExtGState /BM /Multiply /CA 1 /ca 1", null),
		stream(
			"/ShadingType 2 /ColorSpace /DeviceRGB /Coords [0 0 300 0] /Function 10 0 R /Extend [true true]",
			null,
		),
		stream(
			"/FunctionType 2 /Domain [0 1] /C0 [1 0 0] /C1 [0 0 1] /N 1",
			null,
		),
	]);
}

function buildTransferMask() {
	const content = `1 1 1 rg 0 0 100 100 re f
q /GS1 gs 1 0 0 rg 0 0 100 100 re f Q
`;
	// Type 4 PostScript transfer function: 1 - x. The soft-mask form is black
	// on the left and white on the right; the transfer makes the red fill opaque
	// on the left and clear on the right. pdf.js evaluates the function without
	// eval or a script element.
	return pdf([
		stream("/Type /Catalog /Pages 2 0 R", null),
		stream("/Type /Pages /Kids [3 0 R] /Count 1", null),
		stream(
			"/Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Resources << /ExtGState << /GS1 7 0 R >> >> /Contents 4 0 R",
			null,
		),
		stream("", content),
		stream(
			"/Type /XObject /Subtype /Form /BBox [0 0 100 100] /Group << /Type /Group /S /Transparency /CS /DeviceRGB /I true >> /Resources << >>",
			"0 g 0 0 50 100 re f\n1 g 50 0 50 100 re f\n",
		),
		stream("/FunctionType 4 /Domain [0 1] /Range [0 1]", "{ 1 exch sub }\n"),
		stream("/Type /ExtGState /SMask << /G 5 0 R /S /Luminosity /TR 6 0 R >>", null),
	]);
}

function buildGradientMask(name, transferDict, samples = null) {
	const gradient = grayImage(100, 1, (x) => Math.round((x / 99) * 255));
	const content = `1 1 1 rg 0 0 100 100 re f
q /GS1 gs 1 0 0 rg 0 0 100 100 re f Q
`;
	const objects = [
		stream("/Type /Catalog /Pages 2 0 R", null),
		stream("/Type /Pages /Kids [3 0 R] /Count 1", null),
		stream(
			"/Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Resources << /ExtGState << /GS1 7 0 R >> >> /Contents 4 0 R",
			null,
		),
		stream("", content),
		stream(
			"/Type /XObject /Subtype /Image /Width 100 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8",
			gradient,
		),
		stream(
			"/Type /XObject /Subtype /Form /BBox [0 0 100 100] /Group << /Type /Group /S /Transparency /CS /DeviceGray /I true >> /Resources << /XObject << /Grad 5 0 R >> >>",
			"q 100 0 0 100 0 0 cm /Grad Do Q\n",
		),
		stream("/Type /ExtGState /SMask << /G 6 0 R /S /Luminosity /TR 8 0 R >>", null),
	];
	if (samples) objects.push(stream(transferDict, samples));
	else objects.push(stream(transferDict, null));
	return { name, bytes: pdf(objects) };
}

function buildSampledTransferMask() {
	// Type 0 samples: 255 at x=0, 0 at x=1. On the gradient mask this gives
	// alpha 0.75 at x=25, 0.5 at x=50 and 0.25 at x=75.
	return buildGradientMask(
		"sampled-transfer-mask.pdf",
		"/FunctionType 0 /Domain [0 1] /Range [0 1] /Size [2] /BitsPerSample 8 /Order 1 /Encode [0 1] /Decode [0 1]",
		Buffer.from([0xff, 0x00]),
	);
}

function buildExponentialTransferMask() {
	// Type 2 exponential: alpha = x^2 on the gradient mask.
	return buildGradientMask(
		"exponential-transfer-mask.pdf",
		"/FunctionType 2 /Domain [0 1] /C0 [0] /C1 [1] /N 2",
	);
}

function buildOperatorTransferMask() {
	// Type 4 with more operators than the 0.26.0 invert: abs(2x - 1).
	return buildGradientMask(
		"operator-transfer-mask.pdf",
		"/FunctionType 4 /Domain [0 1] /Range [0 1]",
		Buffer.from("{ 2 mul 1 sub abs }\n", "latin1"),
	);
}

function buildBlendModes() {
	const modes = [
		"Normal",
		"Multiply",
		"Screen",
		"Overlay",
		"Darken",
		"Lighten",
		"ColorDodge",
		"ColorBurn",
		"HardLight",
		"SoftLight",
		"Difference",
		"Exclusion",
		"Hue",
		"Saturation",
		"Color",
		"Luminosity",
	];
	let content = "1 1 1 rg 0 0 100 320 re f\n";
	for (let index = 0; index < modes.length; index += 1) {
		const y = index * 20;
		content += `0.2 0.4 0.6 rg 0 ${y} 100 20 re f\n`;
		content += `q /GS${index + 1} gs 0.6 0.4 0.2 rg 0 ${y} 100 20 re f Q\n`;
	}
	const objects = [
		stream("/Type /Catalog /Pages 2 0 R", null),
		stream("/Type /Pages /Kids [3 0 R] /Count 1", null),
	];
	const gsNames = modes.map((_, index) => `/GS${index + 1} ${5 + index} 0 R`).join(" ");
	objects.push(
		stream(
			`/Type /Page /Parent 2 0 R /MediaBox [0 0 100 320] /Resources << /ExtGState << ${gsNames} >> >> /Contents 4 0 R`,
			null,
		),
		stream("", content),
	);
	for (const mode of modes) {
		objects.push(stream(`/Type /ExtGState /BM /${mode} /CA 1 /ca 1`, null));
	}
	return { name: "blend-modes.pdf", bytes: pdf(objects) };
}

function buildDeepBlendGroup() {
	const content = `0 1 1 rg 0 0 300 100 re f
/GSMultiply gs /FmOuter Do
`;
	// Page cyan -> outer red group Multiply -> middle blue group Screen ->
	// inner green group HardLight. The three visible inner regions compute to
	// black (red only), blue (magenta mid) and green (HardLight inner).
	return pdf([
		stream("/Type /Catalog /Pages 2 0 R", null),
		stream("/Type /Pages /Kids [3 0 R] /Count 1", null),
		stream(
			"/Type /Page /Parent 2 0 R /MediaBox [0 0 300 100] /Resources << /XObject << /FmOuter 5 0 R >> /ExtGState << /GSMultiply 8 0 R >> >> /Contents 4 0 R",
			null,
		),
		stream("", content),
		stream(
			"/Type /XObject /Subtype /Form /BBox [0 0 300 100] /Group << /Type /Group /S /Transparency /CS /DeviceRGB /I true >> /Resources << /XObject << /FmMid 6 0 R >> /ExtGState << /GSScreen 9 0 R >> >>",
			"1 0 0 rg 50 10 200 80 re f\n/GSScreen gs /FmMid Do\n",
		),
		stream(
			"/Type /XObject /Subtype /Form /BBox [0 0 300 100] /Group << /Type /Group /S /Transparency /CS /DeviceRGB /I true >> /Resources << /XObject << /FmInner 7 0 R >> /ExtGState << /GSHardLight 10 0 R >> >>",
			"0 0 1 rg 100 30 100 40 re f\n/GSHardLight gs /FmInner Do\n",
		),
		stream(
			"/Type /XObject /Subtype /Form /BBox [0 0 300 100] /Group << /Type /Group /S /Transparency /CS /DeviceRGB /I true >> /Resources << >>",
			"0 1 0 rg 125 40 50 20 re f\n",
		),
		stream("/Type /ExtGState /BM /Multiply /CA 1 /ca 1", null),
		stream("/Type /ExtGState /BM /Screen /CA 1 /ca 1", null),
		stream("/Type /ExtGState /BM /HardLight /CA 1 /ca 1", null),
	]);
}

function buildClippedMask() {
	const content = `1 1 1 rg 0 0 100 100 re f
q /GS1 gs 1 0 0 rg 0 0 100 100 re f Q
`;
	// The mask is black everywhere, then a white fill is clipped to the right
	// half. Outside the clip the mask stays black (transparent); inside it is
	// white (opaque). The clip is inside the mask form, not on the page.
	return pdf([
		stream("/Type /Catalog /Pages 2 0 R", null),
		stream("/Type /Pages /Kids [3 0 R] /Count 1", null),
		stream(
			"/Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Resources << /ExtGState << /GS1 6 0 R >> >> /Contents 4 0 R",
			null,
		),
		stream("", content),
		stream(
			"/Type /XObject /Subtype /Form /BBox [0 0 100 100] /Group << /Type /Group /S /Transparency /CS /DeviceRGB /I true >> /Resources << >>",
			"0 g 0 0 100 100 re f\nq 50 0 50 100 re W n 1 g 0 0 100 100 re f Q\n",
		),
		stream("/Type /ExtGState /SMask << /G 5 0 R /S /Luminosity >>", null),
	]);
}

function buildNestedBlend() {
	const content = `0 1 1 rg 0 0 300 100 re f
/GS1 gs /FmOuter Do
`;
	// Outer group: red fill, then a green form blended with Screen. The group
	// itself is painted with Multiply onto cyan, so the inner area is green and
	// the rest is black. This exercises a blend inside a nested group, not a
	// single fill on the page.
	return pdf([
		stream("/Type /Catalog /Pages 2 0 R", null),
		stream("/Type /Pages /Kids [3 0 R] /Count 1", null),
		stream(
			"/Type /Page /Parent 2 0 R /MediaBox [0 0 300 100] /Resources << /XObject << /FmOuter 5 0 R /FmInner 6 0 R >> /ExtGState << /GS1 7 0 R /GS2 8 0 R >> >> /Contents 4 0 R",
			null,
		),
		stream("", content),
		stream(
			"/Type /XObject /Subtype /Form /BBox [0 0 300 100] /Group << /Type /Group /S /Transparency /CS /DeviceRGB /I true >> /Resources << /XObject << /FmInner 6 0 R >> /ExtGState << /GS2 8 0 R >> >>",
			"1 0 0 rg 50 10 200 80 re f\n/GS2 gs /FmInner Do\n",
		),
		stream(
			"/Type /XObject /Subtype /Form /BBox [0 0 300 100] /Group << /Type /Group /S /Transparency /CS /DeviceRGB /I true >> /Resources << >>",
			"0 1 0 rg 100 30 100 40 re f\n",
		),
		stream("/Type /ExtGState /BM /Multiply /CA 1 /ca 1", null),
		stream("/Type /ExtGState /BM /Screen /CA 1 /ca 1", null),
	]);
}

function buildOverprint() {
	const content = `1 1 1 rg 0 0 300 100 re f
1 0 0 rg 20 20 140 60 re f
/GS1 gs 1 1 0 0 k 100 20 140 60 re f
`;
	// Overprint is a separation-preview setting. Screen viewers, including
	// pdf.js, paint the top object normally; this fixture proves the settings
	// parse without breaking the page, not that overprint preview is simulated.
	return pdf([
		stream("/Type /Catalog /Pages 2 0 R", null),
		stream("/Type /Pages /Kids [3 0 R] /Count 1", null),
		stream(
			"/Type /Page /Parent 2 0 R /MediaBox [0 0 300 100] /Resources << /ExtGState << /GS1 5 0 R >> >> /Contents 4 0 R",
			null,
		),
		stream("", content),
		stream("/Type /ExtGState /OP true /op true /OPM 1 /CA 1 /ca 1", null),
	]);
}

function buildXfa() {
	const datasets = `<?xml version="1.0" encoding="UTF-8"?>
<xfa:datasets xmlns:xfa="http://www.xfa.org/schema/xfa-data/1.0/">
	<xfa:data>
		<form1>
			<employeeName>Ada Lovelace</employeeName>
			<department>Analytical Engine</department>
			<startDate>1843-01-01</startDate>
			<approved>true</approved>
		</form1>
	</xfa:data>
</xfa:datasets>`;
	const template = `<?xml version="1.0" encoding="UTF-8"?>
<xdp:xdp xmlns:xdp="http://ns.adobe.com/xdp/">
	<template xmlns="http://www.xfa.org/schema/xfa-template/3.3/">
		<subform name="form1">
			<field name="employeeName"><ui><textEdit /></ui></field>
			<field name="department"><ui><textEdit /></ui></field>
			<field name="startDate"><ui><dateTimeEdit /></ui></field>
			<field name="approved"><ui><checkButton /></ui></field>
		</subform>
	</template>
</xdp:xdp>`;
	const content = `BT /F1 16 Tf 20 160 Td (Name: Ada Lovelace) Tj ET
BT /F1 16 Tf 20 130 Td (Department: Analytical Engine) Tj ET
BT /F1 16 Tf 20 100 Td (Start date: 1843-01-01) Tj ET
`;
	return pdf([
		stream("/Type /Catalog /Pages 2 0 R /AcroForm << /Fields [] /XFA [(template) 6 0 R (datasets) 5 0 R] /NeedsRendering false >>", null),
		stream("/Type /Pages /Kids [3 0 R] /Count 1", null),
		stream(
			"/Type /Page /Parent 2 0 R /MediaBox [0 0 400 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 7 0 R",
			null,
		),
		stream("/Type /Font /Subtype /Type1 /BaseFont /Helvetica", null),
		stream("", datasets),
		stream("", template),
		stream("", content),
	]);
}

function buildCmapDeclared(fontBytes, pairs) {
	const gid = charToGid(pairs);
	const content = `BT /F1 24 Tf 1 0 0 1 20 40 Tm ${hexString([gid["日"]])} Tj ET\n`;
	return pdf([
		stream("/Type /Catalog /Pages 2 0 R", null),
		stream("/Type /Pages /Kids [3 0 R] /Count 1", null),
		stream(
			"/Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R",
			null,
		),
		stream("", content),
		stream("/Type /Font /Subtype /Type0 /BaseFont /PDFBatCmap /Encoding /UniJIS-UTF16-V /DescendantFonts [6 0 R] /ToUnicode 9 0 R", null),
		stream(
			"/Type /Font /Subtype /CIDFontType2 /BaseFont /PDFBatCmap /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor 7 0 R /CIDToGIDMap /Identity /DW 1000",
			null,
		),
		stream(
			"/Type /FontDescriptor /FontName /PDFBatCmap /Flags 4 /FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 700 /StemV 80 /FontFile2 8 0 R",
			null,
		),
		stream(`/Length1 ${fontBytes.length}`, fontBytes),
		stream("", unicodeCMap(pairs)),
	]);
}

const jpPairs = [
	[4, 0x65e5],
	[6, 0x672c],
	[10, 0x8a9e],
	[2, 0x306e],
	[8, 0x7e26],
	[5, 0x66f8],
	[1, 0x304d],
	[3, 0x4e8c],
	[9, 0x884c],
	[7, 0x76ee],
];
const emojiPairs = [
	[3, 0x1f600],
	[2, 0x1f389],
	[1, 0x1f308],
];

const jpFont = readFileSync(JP_FONT);
const emojiFont = readFileSync(EMOJI_FONT);
const cbdtFont = readFileSync(CBDT_FONT);
const sbixFont = readFileSync(SBIX_FONT);
mkdirSync("tests/fixtures", { recursive: true });
const gradientMasks = [
	buildSampledTransferMask(),
	buildExponentialTransferMask(),
	buildOperatorTransferMask(),
];
const outputs = {
	"tests/fixtures/vertical-cjk.pdf": buildVertical(jpFont, jpPairs),
	"tests/fixtures/colour-emoji.pdf": buildEmoji(emojiFont, emojiPairs),
	"tests/fixtures/cbdt-emoji.pdf": buildEmoji(cbdtFont, emojiPairs, "PDFBatCBDT"),
	"tests/fixtures/sbix-emoji.pdf": buildEmoji(sbixFont, emojiPairs, "PDFBatSBIX"),
	"tests/fixtures/soft-mask.pdf": buildSoftMask(),
	"tests/fixtures/transfer-mask.pdf": buildTransferMask(),
	"tests/fixtures/sampled-transfer-mask.pdf": gradientMasks[0].bytes,
	"tests/fixtures/exponential-transfer-mask.pdf": gradientMasks[1].bytes,
	"tests/fixtures/operator-transfer-mask.pdf": gradientMasks[2].bytes,
	"tests/fixtures/blend-modes.pdf": buildBlendModes().bytes,
	"tests/fixtures/deep-blend-group.pdf": buildDeepBlendGroup(),
	"tests/fixtures/clipped-mask.pdf": buildClippedMask(),
	"tests/fixtures/nested-blend.pdf": buildNestedBlend(),
	"tests/fixtures/overprint.pdf": buildOverprint(),
	"tests/fixtures/xfa-form.pdf": buildXfa(),
	"tests/fixtures/cmap-declared.pdf": buildCmapDeclared(jpFont, jpPairs),
};
for (const [path, bytes] of Object.entries(outputs)) {
	writeFileSync(path, bytes);
	console.log(
		`${path} ${bytes.length} bytes sha256=${createHash("sha256").update(bytes).digest("hex").slice(0, 16)}`,
	);
}
