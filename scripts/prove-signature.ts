import { mkdirSync, writeFileSync } from "node:fs";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { createSelfSignedCertificate } from "../src/pdf/certificate";
import { createSignatureField, signPdf, verifySignatures } from "../src/pdf/signature";

const outDir = "docs/screenshots/0.32.0/proof";

async function main(): Promise<void> {
	const doc = await PDFDocument.create();
	doc.setTitle("PDFBat signature proof");
	doc.setAuthor("PDFBat");
	const font = await doc.embedFont(StandardFonts.Helvetica);
	const first = doc.addPage([612, 792]);
	first.drawText("Signed PDF with a real PKCS#7 signature.", {
		x: 54,
		y: 720,
		size: 16,
		font,
	});
	first.drawText("Change one byte in this file and verification must fail.", {
		x: 54,
		y: 690,
		size: 11,
		font,
	});
	doc.addPage([612, 792]).drawText("Second page stays in the signed byte range.", {
		x: 54,
		y: 720,
		size: 12,
		font,
	});
	const withField = await createSignatureField(await doc.save(), {
		name: "Approval",
		page: 1,
		x: 54,
		y: 90,
		width: 240,
		height: 60,
	});
	const certificate = await createSelfSignedCertificate({
		commonName: "PDFBat Proof Signer",
		organization: "PDFBat",
		country: "GB",
	});
	const signed = await signPdf(withField, {
		field: "Approval",
		privateKeyPem: certificate.privateKeyPem,
		certificatePem: certificate.certificatePem,
		reason: "Proof of a real signature",
	});
	const signedRecords = await verifySignatures(signed);

	const marker = Buffer.from(signed).indexOf(Buffer.from("Approval"));
	if (marker < 0) throw new Error("Could not find a covered byte to change.");
	const tampered = new Uint8Array(signed);
	const changedOffset = marker + 1;
	tampered[changedOffset] ^= 0x01;
	const tamperedRecords = await verifySignatures(tampered);

	mkdirSync(outDir, { recursive: true });
	writeFileSync(`${outDir}/signed.pdf`, signed);
	writeFileSync(`${outDir}/tampered-one-byte.pdf`, tampered);
	const report = {
		file: `${outDir}/signed.pdf`,
		bytes: signed.length,
		signature: signedRecords[0],
		tamperedFile: `${outDir}/tampered-one-byte.pdf`,
		tamperedByteOffset: changedOffset,
		tamperedSignature: tamperedRecords[0],
		pass:
			signedRecords[0]?.integrity === "valid" &&
			signedRecords[0]?.changedAfterSigning === false &&
			tamperedRecords[0]?.integrity === "invalid" &&
			tamperedRecords[0]?.changedAfterSigning === true,
	};
	writeFileSync(`${outDir}/proof.json`, `${JSON.stringify(report, null, 2)}\n`);
	process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
	if (!report.pass) process.exitCode = 1;
}

void main();
