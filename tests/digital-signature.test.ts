import { createHash } from "node:crypto";
import { PDFDocument, StandardFonts } from "pdf-lib";
import forge from "node-forge";
import { describe, expect, it } from "vitest";
import {
	createSignatureField,
	listSignatureFields,
	signPdf,
	verificationMarkdown,
	verifySignatures,
} from "../src/pdf/signature";
import { createSelfSignedCertificate } from "../src/pdf/certificate";
import { PdfOpError } from "../src/pdf/ops";
import { openPdfDocument } from "../src/pdf/pdfjs";
import { protectPdf } from "../src/pdf/encrypt";

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

interface Identity {
	keyPem: string;
	certPem: string;
	encryptedKeyPem: string;
	commonName: string;
}

function makeIdentity(commonName = "Test Signer"): Identity {
	const keys = forge.pki.rsa.generateKeyPair(2048);
	const cert = forge.pki.createCertificate();
	cert.publicKey = keys.publicKey;
	cert.serialNumber = "01";
	cert.validity.notBefore = new Date(Date.now() - 24 * 60 * 60 * 1000);
	cert.validity.notAfter = new Date(Date.now() + 24 * 60 * 60 * 1000);
	const attributes = [
		{ name: "commonName", value: commonName },
		{ name: "organizationName", value: "PDFBat Tests" },
	];
	cert.setSubject(attributes);
	cert.setIssuer(attributes);
	cert.sign(keys.privateKey, forge.md.sha256.create());
	return {
		keyPem: forge.pki.privateKeyToPem(keys.privateKey),
		certPem: forge.pki.certificateToPem(cert),
		encryptedKeyPem: forge.pki.encryptRsaPrivateKey(keys.privateKey, "correct horse", {
			algorithm: "aes256",
		}),
		commonName,
	};
}

async function fixture(): Promise<Uint8Array> {
	const doc = await PDFDocument.create();
	doc.setTitle("TamperTarget");
	const font = await doc.embedFont(StandardFonts.Helvetica);
	const page = doc.addPage([500, 700]);
	page.drawText("Signed page text survives.", { x: 50, y: 600, size: 14, font });
	return doc.save();
}

async function withField(): Promise<{ bytes: Uint8Array; identity: Identity }> {
	const identity = makeIdentity();
	const source = await fixture();
	const bytes = await createSignatureField(source, {
		name: "Approval",
		page: 1,
		x: 72,
		y: 72,
		width: 200,
		height: 60,
	});
	return { bytes, identity };
}

describe("signature fields", () => {
	it("creates a real /Sig widget that lists back and does not change the source", async () => {
		const source = await fixture();
		const before = sha256(source);
		const output = await createSignatureField(source, {
			name: "Approval",
			page: 1,
			x: 72,
			y: 72,
			width: 200,
			height: 60,
		});
		expect(sha256(source)).toBe(before);
		const fields = await listSignatureFields(output);
		expect(fields).toEqual([
			{ name: "Approval", page: 1, signed: false },
		]);
		const doc = await PDFDocument.load(output);
		const field = doc.getForm().getSignature("Approval");
		expect(field.acroField.getWidgets()[0]?.getRectangle()).toEqual({
			x: 72,
			y: 72,
			width: 200,
			height: 60,
		});
	});

	it("refuses duplicate names, off-page rectangles, bad boxes and a fieldless sign request", async () => {
		const source = await fixture();
		await expect(
			createSignatureField(source, {
				name: "Outside",
				page: 1,
				x: 400,
				y: 72,
				width: 200,
				height: 60,
			}),
		).rejects.toBeInstanceOf(PdfOpError);
		await expect(
			createSignatureField(source, {
				name: "",
				page: 1,
				x: 72,
				y: 72,
				width: 200,
				height: 60,
			}),
		).rejects.toBeInstanceOf(PdfOpError);
		const withOne = await createSignatureField(source, {
			name: "Approval",
			page: 1,
			x: 72,
			y: 72,
			width: 200,
			height: 60,
		});
		await expect(
			createSignatureField(withOne, {
				name: "Approval",
				page: 1,
				x: 72,
				y: 72,
				width: 200,
				height: 60,
			}),
		).rejects.toBeInstanceOf(PdfOpError);
		const key = makeIdentity();
		await expect(
			signPdf(source, {
				field: "Missing",
				privateKeyPem: key.keyPem,
				certificatePem: key.certPem,
			}),
		).rejects.toBeInstanceOf(PdfOpError);
	});
});

describe("CMS signing and verification", () => {
	it("signs a real ByteRange, verifies integrity and names the certificate without trusting it", async () => {
		const { bytes, identity } = await withField();
		const before = sha256(bytes);
		const signed = await signPdf(bytes, {
			field: "Approval",
			privateKeyPem: identity.keyPem,
			certificatePem: identity.certPem,
			reason: "Reviewed",
			location: "Vault",
		});
		expect(sha256(bytes)).toBe(before);
		expect(Buffer.from(signed).includes(Buffer.from("BEGIN RSA PRIVATE KEY"))).toBe(false);
		expect(await listSignatureFields(signed)).toEqual([
			{ name: "Approval", page: 1, subFilter: "adbe.pkcs7.detached", signed: true },
		]);

		const records = await verifySignatures(signed);
		expect(records).toHaveLength(1);
		const record = records[0]!;
		expect(record.integrity).toBe("valid");
		expect(record.coversWholeDocument).toBe(true);
		expect(record.subFilter).toBe("adbe.pkcs7.detached");
		expect(record.identity.commonName).toBe("Test Signer");
		expect(record.identity.organization).toBe("PDFBat Tests");
		expect(record.identity.selfSigned).toBe(true);
		expect(record.identity.expired).toBe(false);
		expect(record.trust).toBe("untrusted");
		expect(record.trustReason).toContain("self-signed");
		expect(record.trustReason).toContain("stranger has no reason to trust");
		expect(record.changedAfterSigning).toBe(false);
		expect(record.signedAt).toBeTruthy();

		const pdf = await openPdfDocument(signed);
		try {
			const text = await (await pdf.getPage(1)).getTextContent();
			expect(text.items.map((item) => item.str).join("")).toContain("Signed page text");
		} finally {
			await pdf.destroy();
		}

		const markdown = verificationMarkdown("fixture.pdf", records);
		expect(markdown).toContain("Integrity: valid");
		expect(markdown).toContain("untrusted");
		expect(markdown).toContain("does not check revocation");
		expect(markdown).toContain("does not prove the signer's real-world identity");
	});

	it("signs with a passphrase-protected key when the passphrase is right", async () => {
		const { bytes, identity } = await withField();
		const signed = await signPdf(bytes, {
			field: "Approval",
			privateKeyPem: identity.encryptedKeyPem,
			certificatePem: identity.certPem,
			passphrase: "correct horse",
		});
		const records = await verifySignatures(signed);
		expect(records[0]?.integrity).toBe("valid");
		expect(records[0]?.identity.commonName).toBe("Test Signer");
	});

	it("reports invalid when one covered byte is changed", async () => {
		const { bytes, identity } = await withField();
		const signed = await signPdf(bytes, {
			field: "Approval",
			privateKeyPem: identity.keyPem,
			certificatePem: identity.certPem,
		});
		const marker = Buffer.from(signed).indexOf(Buffer.from("Approval"));
		expect(marker).toBeGreaterThan(0);
		const tampered = new Uint8Array(signed);
		tampered[marker] = tampered[marker] === 0x53 ? 0x54 : 0x53;
		const records = await verifySignatures(tampered);
		expect(records[0]?.integrity).toBe("invalid");
		expect(records[0]?.changedAfterSigning).toBe(true);
		expect(records[0]?.error).toBeTruthy();
	});

	it("makes a self-made certificate and signs with it", async () => {
		const made = await createSelfSignedCertificate({
			commonName: "Real Signer",
			organization: "PDFBat Tests",
			country: "gb",
		});
		expect(made.subject.country).toBe("GB");
		expect(made.fingerprint).toMatch(/^[0-9A-F]{2}(:[0-9A-F]{2})+$/);
		const { bytes } = await withField();
		const signed = await signPdf(bytes, {
			field: "Approval",
			privateKeyPem: made.privateKeyPem,
			certificatePem: made.certificatePem,
		});
		const record = (await verifySignatures(signed))[0]!;
		expect(record.integrity).toBe("valid");
		expect(record.identity.commonName).toBe("Real Signer");
		expect(record.identity.selfSigned).toBe(true);
		expect(record.changedAfterSigning).toBe(false);
	});

	it("refuses a signed field, a wrong passphrase, an EC key and encrypted input", async () => {
		const { bytes, identity } = await withField();
		const signed = await signPdf(bytes, {
			field: "Approval",
			privateKeyPem: identity.keyPem,
			certificatePem: identity.certPem,
		});
		await expect(
			signPdf(signed, {
				field: "Approval",
				privateKeyPem: identity.keyPem,
				certificatePem: identity.certPem,
			}),
		).rejects.toBeInstanceOf(PdfOpError);
		await expect(
			signPdf(bytes, {
				field: "Approval",
				privateKeyPem: identity.encryptedKeyPem,
				certificatePem: identity.certPem,
				passphrase: "wrong",
			}),
		).rejects.toBeInstanceOf(PdfOpError);
		const ecKey = `-----BEGIN EC PRIVATE KEY-----
MHcCAQEEIBG1j1b5lP1Jm0l6Q0sQ0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q
0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0
Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0
Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0Q0
-----END EC PRIVATE KEY-----`;
		await expect(
			signPdf(bytes, {
				field: "Approval",
				privateKeyPem: ecKey,
				certificatePem: identity.certPem,
			}),
		).rejects.toBeInstanceOf(PdfOpError);
		const encrypted = await protectPdf(await fixture(), {
			userPassword: "open",
			ownerPassword: "owner",
			printing: "high",
			copying: false,
			modifying: false,
			annotating: false,
		});
		await expect(listSignatureFields(encrypted)).rejects.toBeInstanceOf(PdfOpError);
	});

	it("refuses a certificate whose public key does not match the signing key", async () => {
		const { bytes, identity } = await withField();
		const other = makeIdentity("Other Signer");
		await expect(
			signPdf(bytes, {
				field: "Approval",
				privateKeyPem: identity.keyPem,
				certificatePem: other.certPem,
			}),
		).rejects.toBeInstanceOf(PdfOpError);
	});
});
