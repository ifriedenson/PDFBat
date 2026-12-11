import {
	PDFArray,
	PDFDict,
	PDFHexString,
	PDFName,
	PDFNumber,
	PDFRef,
	PDFSignature,
	PDFString,
	PDFWidgetAnnotation,
	type PDFDocument,
} from "pdf-lib";
import forge from "node-forge";
import { installSecureForgeRandom } from "./forge-random";
import { PdfOpError, loadPdf } from "./ops";
import { assertStandardFontText } from "./text";

export interface SignatureFieldOptions {
	name: string;
	/** 1-based page number. */
	page: number;
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface SignatureFieldInfo {
	name: string;
	page: number;
	signed: boolean;
	subFilter?: string;
}

export interface SignatureIdentity {
	commonName: string;
	organization?: string;
	issuer: string;
	serialNumber: string;
	notBefore: string;
	notAfter: string;
	selfSigned: boolean;
	expired: boolean;
}

export interface SignatureVerification {
	field: string;
	integrity: "valid" | "invalid";
	coversWholeDocument: boolean;
	/** True when bytes were added or changed after the signed revision. */
	changedAfterSigning?: boolean;
	identity: SignatureIdentity;
	trust: "untrusted";
	trustReason: string;
	signedAt?: string;
	subFilter: string;
	error?: string;
}

export interface SignOptions {
	field: string;
	privateKeyPem: string;
	certificatePem: string;
	passphrase?: string;
	reason?: string;
	location?: string;
	contactInfo?: string;
	/** Bytes reserved for the DER signature. Default 16384. */
	signatureLength?: number;
}

const V = PDFName.of("V");
const SUB_FILTER = PDFName.of("SubFilter");
const BYTE_RANGE = PDFName.of("ByteRange");
const CONTENTS = PDFName.of("Contents");
const SIG_FLAGS = PDFName.of("SigFlags");
const DEFAULT_SIGNATURE_LENGTH = 16384;
const MAX_SIGNATURE_LENGTH = 65536;
const BYTE_RANGE_WIDTH = 10;
const CONTEXT_SPECIFIC_CLASS = forge.asn1.Class.CONTEXT_SPECIFIC;
// Tag number 0 inside a context-specific class: a certificate container or the
// signed attributes in a CMS SignerInfo. The ASN.1 enum names the tag number only.
const CONTEXT_SPECIFIC_ZERO_TAG = forge.asn1.Type.NONE;

function escapePdfString(value: string): string {
	return PDFString.of(value).toString();
}

function signatureField(doc: PDFDocument, name: string): PDFSignature {
	const form = doc.getForm();
	const field = form.getFields().find((candidate) => candidate.getName() === name);
	if (!field) {
		const names = form
			.getFields()
			.filter((candidate) => candidate instanceof PDFSignature)
			.map((candidate) => candidate.getName());
		throw new PdfOpError(
			names.length === 0
				? "This PDF has no signature fields. Create one first."
				: `There is no signature field named "${name}". Fields: ${names.join(", ")}.`,
		);
	}
	if (!(field instanceof PDFSignature)) {
		throw new PdfOpError(`"${name}" is a form field, not a signature field.`);
	}
	return field;
}

/** Create a real /FT /Sig field and its widget on a page. */
export async function createSignatureField(
	bytes: Uint8Array,
	options: SignatureFieldOptions,
): Promise<Uint8Array> {
	const name = options.name.trim();
	if (name.length === 0) throw new PdfOpError("Type a name for the signature field.");
	assertStandardFontText(name, "The signature field name");
	const doc = await loadPdf(bytes);
	if (doc.getPageCount() === 0) throw new PdfOpError("This PDF has no pages.");
	if (!Number.isInteger(options.page) || options.page < 1 || options.page > doc.getPageCount()) {
		throw new PdfOpError(
			`Page ${options.page} does not exist; this PDF has ${doc.getPageCount()} page${
				doc.getPageCount() === 1 ? "" : "s"
			}.`,
		);
	}
	if (
		![options.x, options.y, options.width, options.height].every((value) =>
			Number.isFinite(value),
		) ||
		options.width <= 0 ||
		options.height <= 0
	) {
		throw new PdfOpError("The signature box needs a positive width and height.");
	}
	const page = doc.getPage(options.page - 1);
	if (
		options.x < 0 ||
		options.y < 0 ||
		options.x + options.width > page.getWidth() + 0.5 ||
		options.y + options.height > page.getHeight() + 0.5
	) {
		throw new PdfOpError(
			`The signature box does not fit on page ${options.page} (${Math.round(
				page.getWidth(),
			)} x ${Math.round(page.getHeight())} points).`,
		);
	}
	const form = doc.getForm();
	if (form.getFields().some((field) => field.getName() === name)) {
		throw new PdfOpError(`A field named "${name}" already exists.`);
	}

	const widget = doc.context.obj({
		Type: "Annot",
		Subtype: "Widget",
		FT: "Sig",
		T: PDFString.of(name),
		F: 4,
		Rect: [options.x, options.y, options.x + options.width, options.y + options.height],
		P: page.ref,
	});
	widget.set(PDFName.of("Ff"), PDFNumber.of(0));
	const fieldRef = doc.context.register(widget);
	form.acroForm.addField(fieldRef);
	page.node.addAnnot(fieldRef);
	form.acroForm.dict.set(SIG_FLAGS, PDFNumber.of(3));

	// A classic xref keeps the later incremental signing update readable by
	// strict readers such as pdf.js. Object streams are fine for ordinary
	// saves, but an incremental classic xref cannot safely use them as /Prev.
	const output = await doc.save({ useObjectStreams: false, updateFieldAppearances: false });
	const check = await listSignatureFields(output);
	if (!check.some((field) => field.name === name)) {
		throw new PdfOpError("The signature field could not be read back, so nothing was written.");
	}
	return output;
}

function widgetOf(field: PDFSignature): PDFWidgetAnnotation | undefined {
	const widgets = field.acroField.getWidgets();
	return widgets[0];
}

function pageNumberOf(doc: PDFDocument, widget: PDFWidgetAnnotation | undefined): number {
	const pageRef = widget?.P();
	if (!pageRef) return 1;
	const index = doc.getPages().findIndex((page) => page.ref === pageRef);
	return index < 0 ? 1 : index + 1;
}

/** Every signature field, in AcroForm order. */
export async function listSignatureFields(bytes: Uint8Array): Promise<SignatureFieldInfo[]> {
	const doc = await loadPdf(bytes);
	const fields = doc
		.getForm()
		.getFields()
		.filter((field): field is PDFSignature => field instanceof PDFSignature);
	return fields.map((field) => {
		const value = field.acroField.dict.lookup(V);
		const signed = value instanceof PDFDict;
		const subFilter = value instanceof PDFDict ? subFilterOf(value) : undefined;
		return {
			name: field.getName(),
			page: pageNumberOf(doc, widgetOf(field)),
			signed,
			...(subFilter ? { subFilter } : {}),
		};
	});
}

function subFilterOf(value: unknown): string | undefined {
	if (!(value instanceof PDFDict)) return undefined;
	const filter = value.lookup(SUB_FILTER);
	return filter instanceof PDFName ? filter.decodeText() : undefined;
}

function lastStartXref(bytes: Uint8Array): number {
	const text = new TextDecoder("latin1").decode(bytes);
	const match = /startxref\s+(\d+)\s+%%EOF\s*$/.exec(text);
	if (!match) throw new PdfOpError("This PDF has no readable startxref, so it cannot be signed.");
	const offset = Number(match[1]);
	if (!Number.isInteger(offset) || offset < 0 || offset >= bytes.length) {
		throw new PdfOpError("This PDF has an invalid startxref, so it cannot be signed.");
	}
	return offset;
}

function dnDer(dn: unknown): string {
	const pki = forge.pki as unknown as {
		distinguishedNameToAsn1(value: unknown): forge.asn1.Asn1;
	};
	return forge.asn1.toDer(pki.distinguishedNameToAsn1(dn)).getBytes();
}

function bytesToBinary(bytes: Uint8Array): string {
	return forge.util.binary.raw.encode(bytes);
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
	const length = parts.reduce((sum, part) => sum + part.length, 0);
	const output = new Uint8Array(length);
	let offset = 0;
	for (const part of parts) {
		output.set(part, offset);
		offset += part.length;
	}
	return output;
}

function parsePrivateKey(pem: string, passphrase?: string): forge.pki.rsa.PrivateKey {
	const label = /-----BEGIN ([A-Z ]+)-----/.exec(pem)?.[1] ?? "";
	if (!/PRIVATE KEY/.test(label)) {
		throw new PdfOpError("The private key must be a PEM RSA PRIVATE KEY or PRIVATE KEY block.");
	}
	try {
		if (passphrase) return forge.pki.decryptRsaPrivateKey(pem, passphrase);
		const key = forge.pki.privateKeyFromPem(pem);
		if (!key.n) {
			throw new Error("not an RSA key");
		}
		return key;
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		throw new PdfOpError(
			`Could not read the private key (${message}). PDFBat supports RSA PEM keys only; EC keys and passphrase-protected keys need the correct passphrase.`,
		);
	}
}

function signatureDictionary(
	sigRef: PDFRef,
	field: PDFSignature,
	options: SignOptions,
	hexLength: number,
): string {
	const widget = widgetOf(field);
	const rect = widget?.getRectangle();
	if (!rect) throw new PdfOpError(`The signature field "${options.field}" has no rectangle.`);
	const parts = [
		"<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /adbe.pkcs7.detached",
		`/ByteRange [${"0".repeat(BYTE_RANGE_WIDTH)} ${"0".repeat(BYTE_RANGE_WIDTH)} ${"0".repeat(
			BYTE_RANGE_WIDTH,
		)} ${"0".repeat(BYTE_RANGE_WIDTH)}]`,
		`/Contents <${"0".repeat(hexLength)}>`,
	];
	if (options.reason) parts.push(`/Reason ${escapePdfString(options.reason)}`);
	if (options.location) parts.push(`/Location ${escapePdfString(options.location)}`);
	if (options.contactInfo) parts.push(`/ContactInfo ${escapePdfString(options.contactInfo)}`);
	parts.push(`/M ${escapePdfString(pdfDate(new Date()))}`);
	parts.push(">>");
	return `${sigRef.objectNumber} 0 obj\n${parts.join("\n")}\nendobj\n`;
}

function pdfDate(date: Date): string {
	const pad = (value: number) => String(value).padStart(2, "0");
	return `D:${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(
		date.getUTCDate(),
	)}${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
}

function fieldObject(field: PDFSignature, sigRef: PDFRef, pageRef: PDFRef): string {
	const widget = widgetOf(field);
	const rect = widget?.getRectangle();
	if (!rect) throw new PdfOpError(`The signature field "${field.getName()}" has no rectangle.`);
	const name = field.getName();
	return `${field.acroField.ref.objectNumber} 0 obj\n<< /Type /Annot /Subtype /Widget /FT /Sig /T ${escapePdfString(
		name,
	)} /F 4 /Rect [${rect.x} ${rect.y} ${rect.x + rect.width} ${rect.y + rect.height}] /P ${
		pageRef.objectNumber
	} 0 R /V ${sigRef.objectNumber} 0 R >>\nendobj\n`;
}

function countObjects(doc: PDFDocument): number {
	let max = 0;
	for (const [ref] of doc.context.enumerateIndirectObjects()) {
		max = Math.max(max, ref.objectNumber);
	}
	return max;
}

function writeXref(
	fieldNum: number,
	fieldOffset: number,
	sigNum: number,
	sigOffset: number,
	rootNum: number,
	size: number,
	prev: number,
	xrefOffset: number,
): string {
	const entry = (offset: number) => `${String(offset).padStart(10, "0")} 00000 n\r\n`;
	return `xref\n${fieldNum} 1\n${entry(fieldOffset)}${sigNum} 1\n${entry(
		sigOffset,
	)}trailer\n<< /Size ${size} /Root ${rootNum} 0 R /Prev ${prev} >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
}

function setByteRange(appendix: string, values: number[]): string {
	const marker = "/ByteRange [";
	const start = appendix.indexOf(marker);
	if (start < 0) throw new PdfOpError("The signature placeholder could not be written.");
	const tokenStart = start + marker.length;
	const token = values.map((value) => String(value).padStart(BYTE_RANGE_WIDTH, "0")).join(" ");
	if (!values.every((value) => value >= 0 && value < 10 ** BYTE_RANGE_WIDTH)) {
		throw new PdfOpError("This PDF is too large to sign with 10-digit ByteRange offsets.");
	}
	return appendix.slice(0, tokenStart) + token + appendix.slice(tokenStart + token.length);
}

/**
 * Sign one unsigned signature field with a real detached CMS signature.
 *
 * The original bytes are kept as an exact prefix; an incremental update adds a
 * new Sig dictionary and a new version of the field, then a new xref whose
 * /Prev points at the old one. The /Contents hex string (including its angle
 * brackets) is excluded from the two ByteRange spans; those spans are hashed
 * with SHA-256 and the digest is signed. The DER signature is written into the
 * fixed-width placeholder, so no byte offset moves after hashing.
 */
export async function signPdf(bytes: Uint8Array, options: SignOptions): Promise<Uint8Array> {
	installSecureForgeRandom();
	const signatureLength = options.signatureLength ?? DEFAULT_SIGNATURE_LENGTH;
	if (
		!Number.isInteger(signatureLength) ||
		signatureLength < 2048 ||
		signatureLength > MAX_SIGNATURE_LENGTH ||
		signatureLength % 2 !== 0
	) {
		throw new PdfOpError(
			`Signature space must be an even number of bytes between 2048 and ${MAX_SIGNATURE_LENGTH}.`,
		);
	}
	if (options.privateKeyPem.includes("-----BEGIN EC PRIVATE KEY-----")) {
		throw new PdfOpError("EC private keys are not supported yet; supply an RSA key.");
	}
	const key = parsePrivateKey(options.privateKeyPem, options.passphrase);
	let certificate: forge.pki.Certificate;
	try {
		certificate = forge.pki.certificateFromPem(options.certificatePem);
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		throw new PdfOpError(`Could not read the certificate (${message}).`);
	}
	if (!(certificate.publicKey as unknown as { n?: unknown }).n) {
		throw new PdfOpError("The certificate's public key is not RSA; EC certificates are not supported.");
	}

	const doc = await loadPdf(bytes);
	const field = signatureField(doc, options.field);
	if (field.acroField.dict.lookup(V) instanceof PDFDict) {
		throw new PdfOpError(`The field "${options.field}" is already signed.`);
	}
	const widget = widgetOf(field);
	const pageRef = widget?.P();
	if (!pageRef) throw new PdfOpError(`The field "${options.field}" is not on a page.`);
	const maxObject = countObjects(doc);
	const sigRef = PDFRef.of(maxObject + 1, 0);
	const fieldNum = field.acroField.ref.objectNumber;
	const sigNum = sigRef.objectNumber;
	const hexLength = signatureLength * 2;
	const prev = lastStartXref(bytes);
	const xrefHead = new TextDecoder("latin1").decode(bytes.slice(prev, prev + 16)).trimStart();
	if (!xrefHead.startsWith("xref")) {
		throw new PdfOpError(
			"This PDF uses a cross-reference stream. Create the signature field with PDFBat first; signing appends a classic incremental xref.",
		);
	}
	const root = doc.context.trailerInfo.Root;
	if (!(root instanceof PDFRef)) throw new PdfOpError("This PDF has no catalog reference.");

	const fieldText = fieldObject(field, sigRef, pageRef);
	const sigText = signatureDictionary(sigRef, field, options, hexLength);
	const objects = `${fieldText}${sigText}`;
	const fieldOffset = bytes.length;
	const sigOffset = bytes.length + fieldText.length;
	const xrefOffset = bytes.length + objects.length;
	const size = Math.max(maxObject + 1, fieldNum + 1, sigNum + 1);
	const xref = writeXref(fieldNum, fieldOffset, sigNum, sigOffset, root.objectNumber, size, prev, xrefOffset);
	const total = bytes.length + objects.length + xref.length;

	const contentsMarker = "/Contents <";
	const markerIndex = objects.indexOf(contentsMarker);
	if (markerIndex < 0) throw new PdfOpError("The signature placeholder could not be located.");
	const contentsStart = bytes.length + markerIndex + contentsMarker.length - 1;
	const contentsEnd = contentsStart + hexLength + 2;
	const values = [0, contentsStart, contentsEnd, total - contentsEnd];
	const objectsWithRange = setByteRange(objects, values);
	if (objectsWithRange.length !== objects.length) {
		throw new PdfOpError("The signature placeholder changed length, so signing was stopped.");
	}
	const appendix = objectsWithRange + xref;
	const filled = concatBytes([bytes, new TextEncoder().encode(appendix)]);
	if (filled.length !== total) throw new PdfOpError("The signed file length changed unexpectedly.");

	const covered = concatBytes([
		filled.slice(0, contentsStart),
		filled.slice(contentsEnd),
	]);
	const p7 = forge.pkcs7.createSignedData();
	p7.content = forge.util.createBuffer(bytesToBinary(covered));
	p7.addCertificate(certificate);
	try {
		p7.addSigner({
			key,
			certificate,
			digestAlgorithm: forge.pki.oids.sha256,
			authenticatedAttributes: [
				{ type: forge.pki.oids.contentType, value: forge.pki.oids.data },
				{ type: forge.pki.oids.messageDigest },
				{ type: forge.pki.oids.signingTime },
			],
		});
		p7.sign({ detached: true });
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		throw new PdfOpError(`The signature could not be created (${message}).`);
	}
	const der = forge.asn1.toDer(p7.toAsn1()).getBytes();
	const derHex = forge.util.bytesToHex(der).toUpperCase();
	if (derHex.length > hexLength) {
		throw new PdfOpError(
			`The signature needs ${Math.ceil(
				derHex.length / 2,
			)} bytes but only ${signatureLength} were reserved. Increase the signature space.`,
		);
	}
	const padded = derHex.padEnd(hexLength, "0");
	const hexStart = contentsStart + 1;
	for (let index = 0; index < padded.length; index++) {
		filled[hexStart + index] = padded.charCodeAt(index);
	}

	// Prove the result before returning it: ByteRange, digest, CMS signature and
	// certificate must all check out. If anything fails, no file is written.
	const check = await verifySignatures(filled);
	const record = check.find((entry) => entry.field === options.field);
	if (!record || record.integrity !== "valid") {
		throw new PdfOpError(
			`The new signature did not verify${record?.error ? ` (${record.error})` : ""}; nothing was written.`,
		);
	}
	return filled;
}

interface CmsParts {
	signedData: forge.asn1.Asn1;
	certificates: forge.pki.Certificate[];
	signers: forge.asn1.Asn1[];
}

function asn1Value(node: forge.asn1.Asn1): unknown {
	return (node as unknown as { value: unknown }).value;
}

function asn1Children(node: forge.asn1.Asn1): forge.asn1.Asn1[] {
	const value = asn1Value(node);
	return Array.isArray(value) ? (value as forge.asn1.Asn1[]) : [];
}

function parseCms(contents: Uint8Array): CmsParts {
	let node: forge.asn1.Asn1;
	try {
		// forge's typings only expose the boolean `strict` form of this option,
		// but the runtime accepts parseAllBytes: false. The hex placeholder is
		// padded to a fixed width with zeros, so trailing bytes are expected.
		const options = { parseAllBytes: false } as unknown as boolean;
		node = forge.asn1.fromDer(forge.util.createBuffer(bytesToBinary(contents)), options);
	} catch (error) {
		throw new Error(
			`the signature data is not readable DER (${error instanceof Error ? error.message : String(error)})`,
		);
	}
	const contentInfo = node.value as forge.asn1.Asn1[];
	const explicit = contentInfo?.[1];
	const signedData = explicit?.value?.[0] as forge.asn1.Asn1 | undefined;
	if (!signedData) throw new Error("the signature has no SignedData");
	const parts = signedData.value as forge.asn1.Asn1[];
	const certificates: forge.pki.Certificate[] = [];
	for (const part of parts) {
		if (part.tagClass === CONTEXT_SPECIFIC_CLASS && part.type === CONTEXT_SPECIFIC_ZERO_TAG) {
			for (const entry of part.value as forge.asn1.Asn1[]) {
				try {
					certificates.push(forge.pki.certificateFromAsn1(entry));
				} catch {
					// A certificate container may include other certificate choices;
					// ignore anything forge cannot read as X.509.
				}
			}
		}
	}
	const signerSet = parts[parts.length - 1];
	const signers = (signerSet?.value ?? []) as forge.asn1.Asn1[];
	return { signedData, certificates, signers };
}

function attrMap(signer: forge.asn1.Asn1): Map<string, forge.asn1.Asn1> {
	const map = new Map<string, forge.asn1.Asn1>();
	for (const part of asn1Children(signer)) {
		if (part.tagClass !== CONTEXT_SPECIFIC_CLASS || part.type !== CONTEXT_SPECIFIC_ZERO_TAG)
			continue;
		for (const attribute of asn1Children(part)) {
			const values = asn1Children(attribute);
			if (values.length < 2) continue;
			const oidValue = asn1Value(values[0]);
			if (typeof oidValue !== "string") continue;
			const oid = forge.asn1.derToOid(oidValue);
			const value = asn1Children(values[1])[0];
			if (value) map.set(oid, value);
		}
	}
	return map;
}

function signedAttributesDer(signer: forge.asn1.Asn1): string | null {
	for (const part of asn1Children(signer)) {
		if (part.tagClass !== CONTEXT_SPECIFIC_CLASS || part.type !== CONTEXT_SPECIFIC_ZERO_TAG)
			continue;
		const set = forge.asn1.create(
			forge.asn1.Class.UNIVERSAL,
			forge.asn1.Type.SET,
			true,
			part.value,
		);
		return forge.asn1.toDer(set).getBytes();
	}
	return null;
}

function attributeValue(
	attributes: forge.pki.Certificate["subject"],
	name: string,
): string | undefined {
	const field = attributes.getField(name) as unknown as { value?: unknown } | undefined;
	if (!field) return undefined;
	const value = field.value;
	return typeof value === "string" || typeof value === "number" ? String(value) : undefined;
}

function identityOf(cert: forge.pki.Certificate): SignatureIdentity {
	const cn = attributeValue(cert.subject, "CN") ?? "(no common name)";
	const organization = attributeValue(cert.subject, "O");
	const issuer = attributeValue(cert.issuer, "CN") ?? "(no issuer common name)";
	const selfSigned = dnDer(cert.subject) === dnDer(cert.issuer);
	const now = Date.now();
	return {
		commonName: cn,
		...(organization ? { organization: String(organization) } : {}),
		issuer,
		serialNumber: cert.serialNumber,
		notBefore: cert.validity.notBefore.toISOString(),
		notAfter: cert.validity.notAfter.toISOString(),
		selfSigned,
		expired: now < cert.validity.notBefore.getTime() || now > cert.validity.notAfter.getTime(),
	};
}

function timeOf(value: forge.asn1.Asn1): string | undefined {
	try {
		if (value.type === forge.asn1.Type.UTCTIME) {
			return forge.asn1.utcTimeToDate(value.value as string).toISOString();
		}
		if (value.type === forge.asn1.Type.GENERALIZEDTIME) {
			return forge.asn1.generalizedTimeToDate(value.value as string).toISOString();
		}
	} catch {
		return undefined;
	}
	return undefined;
}

function verifyOne(
	fieldName: string,
	subFilter: string,
	byteRange: number[],
	contents: Uint8Array,
	bytes: Uint8Array,
): SignatureVerification {
	const emptyIdentity: SignatureIdentity = {
		commonName: "(unknown)",
		issuer: "(unknown)",
		serialNumber: "",
		notBefore: "",
		notAfter: "",
		selfSigned: false,
		expired: false,
	};
	const base = {
		field: fieldName,
		integrity: "invalid" as const,
		coversWholeDocument: false,
		identity: emptyIdentity,
		trust: "untrusted" as const,
		trustReason:
			"PDFBat has no certificate trust store and does not check revocation, so this signature cannot prove who the signer is.",
		subFilter,
	};
	if (byteRange.length !== 4 || byteRange.some((value) => !Number.isFinite(value))) {
		return { ...base, error: "the signature has no valid /ByteRange" };
	}
	const [firstOffset, firstLength, secondOffset, secondLength] = byteRange;
	const coversWholeDocument =
		firstOffset === 0 && secondOffset + secondLength === bytes.length;
	if (
		firstOffset < 0 ||
		firstLength < 0 ||
		secondOffset < 0 ||
		secondLength < 0 ||
		firstOffset + firstLength > bytes.length ||
		secondOffset + secondLength > bytes.length
	) {
		return { ...base, error: "the /ByteRange lies outside the file" };
	}
	const covered = concatBytes([
		bytes.slice(firstOffset, firstOffset + firstLength),
		bytes.slice(secondOffset, secondOffset + secondLength),
	]);

	try {
		const { certificates, signers } = parseCms(contents);
		if (signers.length === 0) return { ...base, coversWholeDocument, error: "no signer found" };
		const signer = signers[0];
		const values = signer.value as forge.asn1.Asn1[];
		const sid = values[1];
		const issuerNode = (sid.value as forge.asn1.Asn1[])[0];
		const serialNode = (sid.value as forge.asn1.Asn1[])[1];
		const serial = forge.util.bytesToHex(serialNode.value as string).replace(/^0+/, "");
		const issuerDer = forge.asn1.toDer(issuerNode).getBytes();
		const cert = certificates.find((candidate) => {
			if (candidate.serialNumber.replace(/^0+/, "") !== serial) return false;
			return dnDer(candidate.issuer) === issuerDer;
		});
		if (!cert) return { ...base, coversWholeDocument, error: "the signer certificate is missing" };
		const identity = identityOf(cert);
		const attrs = attrMap(signer);
		const digestAttr = attrs.get(forge.pki.oids.messageDigest);
		const typeAttr = attrs.get(forge.pki.oids.contentType);
		const timeAttr = attrs.get(forge.pki.oids.signingTime);
		const attrsDer = signedAttributesDer(signer);
		const signatureNode = values[5];
		const signature = signatureNode.value as string;
		const digest = forge.md.sha256.create();
		digest.update(bytesToBinary(covered));
		const expected = digest.digest().toHex();
		const actual = digestAttr ? forge.util.bytesToHex(digestAttr.value as string) : "";
		const typeOk =
			typeAttr !== undefined && forge.asn1.derToOid(typeAttr.value as string) === forge.pki.oids.data;
		if (!attrsDer) return { ...base, coversWholeDocument, identity, error: "no signed attributes" };
		if (actual.toLowerCase() !== expected.toLowerCase()) {
			return {
				...base,
				coversWholeDocument,
				identity,
				error: "the document digest does not match the signed attributes",
			};
		}
		if (!typeOk) return { ...base, coversWholeDocument, identity, error: "wrong content type" };
		const attrsDigest = forge.md.sha256.create();
		attrsDigest.update(attrsDer);
		let signatureOk = false;
		try {
			signatureOk = (
				cert.publicKey as unknown as {
					verify(digest: string, signature: string): boolean;
				}
			).verify(attrsDigest.digest().bytes(), signature);
		} catch {
			signatureOk = false;
		}
		if (!signatureOk) {
			return { ...base, coversWholeDocument, identity, error: "the CMS signature is invalid" };
		}
		const trustReason = identity.selfSigned
			? `The certificate is self-signed and was not issued by a certificate authority. PDFBat has no trust store and does not check revocation. This proves the signed bytes are intact and names "${identity.commonName}", but a stranger has no reason to trust that name.${
					identity.expired ? " The certificate is outside its validity period." : ""
				}`
			: `The certificate is issued by "${identity.issuer}". PDFBat has no trust store and does not check revocation, so this proves the signed bytes are intact and names "${identity.commonName}", but not that a stranger trusts that name.${
					identity.expired ? " The certificate is outside its validity period." : ""
				}`;
		return {
			...base,
			integrity: "valid",
			coversWholeDocument,
			identity,
			trustReason,
			subFilter,
			...(timeAttr ? { signedAt: timeOf(timeAttr) } : {}),
		};
	} catch (error) {
		return {
			...base,
			coversWholeDocument,
			error: error instanceof Error ? error.message : String(error),
		};
	}
}

/** Verify every signature field that carries a /V signature dictionary. */
export async function verifySignatures(bytes: Uint8Array): Promise<SignatureVerification[]> {
	const doc = await loadPdf(bytes);
	const records: SignatureVerification[] = [];
	for (const field of doc.getForm().getFields()) {
		if (!(field instanceof PDFSignature)) continue;
		const value = field.acroField.dict.lookup(V);
		if (!(value instanceof PDFDict)) continue;
		const subFilter = subFilterOf(value) ?? "unknown";
		const rangeValue = value.lookup(BYTE_RANGE);
		const contentsValue = value.lookup(CONTENTS);
		if (!(rangeValue instanceof PDFArray) || !(contentsValue instanceof PDFHexString)) {
			records.push({
				field: field.getName(),
				integrity: "invalid",
				coversWholeDocument: false,
				changedAfterSigning: true,
				identity: {
					commonName: "(unknown)",
					issuer: "(unknown)",
					serialNumber: "",
					notBefore: "",
					notAfter: "",
					selfSigned: false,
					expired: false,
				},
				trust: "untrusted",
				trustReason: "PDFBat has no certificate trust store and does not check revocation.",
				subFilter,
				error: "the signature dictionary has no readable /ByteRange or /Contents",
			});
			continue;
		}
		const range = rangeValue.asArray().map((entry) => {
			const resolved = doc.context.lookup(entry);
			return resolved instanceof PDFNumber ? resolved.asNumber() : Number.NaN;
		});
		const record = verifyOne(field.getName(), subFilter, range, contentsValue.asBytes(), bytes);
		records.push({
			...record,
			changedAfterSigning: record.integrity === "invalid" || !record.coversWholeDocument,
		});
	}
	return records;
}

/** A readable report that never upgrades an untrusted certificate into an identity proof. */
export function verificationMarkdown(
	fileName: string,
	records: SignatureVerification[],
): string {
	const lines = [`# Digital signatures in ${fileName}`, ""];
	if (records.length === 0) {
		lines.push("This PDF has no signed signature fields.", "");
		return lines.join("\n");
	}
	for (const record of records) {
		lines.push(
			`## ${record.field}`,
			"",
			`- Integrity: ${record.integrity}`,
			`- Covers whole document: ${record.coversWholeDocument ? "yes" : "no"}`,
			`- Changed after signing: ${record.changedAfterSigning ?? !record.coversWholeDocument ? "yes" : "no"}`,
			`- Signer certificate names: ${record.identity.commonName}${
				record.identity.organization ? ` (${record.identity.organization})` : ""
			}`,
			`- Issuer: ${record.identity.issuer}`,
			`- Serial: ${record.identity.serialNumber || "(none)"}`,
			`- Validity: ${record.identity.notBefore} to ${record.identity.notAfter}`,
			`- Self-signed: ${record.identity.selfSigned ? "yes" : "no"}`,
			`- Expired: ${record.identity.expired ? "yes" : "no"}`,
			`- SubFilter: ${record.subFilter}`,
			...(record.signedAt ? [`- Signed at: ${record.signedAt}`] : []),
			`- Trust: untrusted — ${record.trustReason}`,
			...(record.error ? [`- Error: ${record.error}`] : []),
			"",
		);
	}
	lines.push(
		"Integrity covers the bytes in /ByteRange only. It does not prove the signer's real-world identity, does not check certificate revocation, and does not add a trusted timestamp.",
		"",
	);
	return lines.join("\n");
}
