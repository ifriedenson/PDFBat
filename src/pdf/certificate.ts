import forge from "node-forge";
import { installSecureForgeRandom } from "./forge-random";
import { PdfOpError } from "./ops";

export interface CertificateSubject {
	commonName: string;
	organization: string;
	country: string;
}

export interface SigningCertificate {
	privateKeyPem: string;
	certificatePem: string;
	subject: CertificateSubject;
	fingerprint: string;
	notBefore: string;
	notAfter: string;
	serialNumber: string;
}

export interface CertificateSummary {
	subject: CertificateSubject;
	fingerprint: string;
	notBefore: string;
	notAfter: string;
	serialNumber: string;
	selfSigned: boolean;
}

function clean(value: string, label: string, max: number): string {
	const result = value.trim().replace(/\\s+/g, " ");
	if (result.length === 0) throw new PdfOpError(`Type the ${label}.`);
	if (result.length > max) throw new PdfOpError(`The ${label} is too long (${max} characters at most).`);
	return result;
}

function base64UrlToBigInteger(value: string): forge.jsbn.BigInteger {
	const padded = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
	const binary = forge.util.decode64(padded);
	return new forge.jsbn.BigInteger(forge.util.bytesToHex(binary), 16);
}

/**
 * WebCrypto makes the RSA key. forge's own generator expects Node's
 * crypto.randomBytes, which Obsidian's Electron renderer does not expose, so the
 * key is exported as JWK and rebuilt as a forge key for the existing signer.
 */
async function generateRsaKey(): Promise<forge.pki.rsa.PrivateKey> {
	const pair = await crypto.subtle.generateKey(
		{
			name: "RSASSA-PKCS1-v1_5",
			modulusLength: 2048,
			publicExponent: new Uint8Array([1, 0, 1]),
			hash: "SHA-256",
		},
		true,
		["sign", "verify"],
	);
	const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
	if (!jwk.n || !jwk.e || !jwk.d || !jwk.p || !jwk.q || !jwk.dp || !jwk.dq || !jwk.qi) {
		throw new PdfOpError("This device could not export the new RSA key.");
	}
	return forge.pki.setRsaPrivateKey(
		base64UrlToBigInteger(jwk.n),
		base64UrlToBigInteger(jwk.e),
		base64UrlToBigInteger(jwk.d),
		base64UrlToBigInteger(jwk.p),
		base64UrlToBigInteger(jwk.q),
		base64UrlToBigInteger(jwk.dp),
		base64UrlToBigInteger(jwk.dq),
		base64UrlToBigInteger(jwk.qi),
	);
}

/** Make one RSA key and a self-signed X.509 certificate. Nothing leaves the device. */
export async function createSelfSignedCertificate(
	subject: CertificateSubject,
): Promise<SigningCertificate> {
	const commonName = clean(subject.commonName, "name", 80);
	const organization = clean(subject.organization, "organisation", 80);
	const country = clean(subject.country, "country code", 2).toUpperCase();
	if (!/^[A-Z]{2}$/.test(country)) {
		throw new PdfOpError("Use a two-letter country code, for example GB, US or ES.");
	}
	installSecureForgeRandom();
	const privateKey = await generateRsaKey();
	const certificate = forge.pki.createCertificate();
	certificate.publicKey = forge.pki.setRsaPublicKey(privateKey.n, privateKey.e);
	const serialDigest = forge.md.sha256.create();
	serialDigest.update(
		`${privateKey.n.toString(16)}:${privateKey.e.toString(16)}:${Date.now()}`,
	);
	certificate.serialNumber = `01${serialDigest.digest().toHex()}`;
	const now = new Date();
	certificate.validity.notBefore = new Date(now.getTime() - 24 * 60 * 60 * 1000);
	certificate.validity.notAfter = new Date(now);
	certificate.validity.notAfter.setFullYear(now.getFullYear() + 10);
	const attributes = [
		{ name: "commonName", value: commonName },
		{ name: "organizationName", value: organization },
		{ name: "countryName", value: country },
	];
	certificate.setSubject(attributes);
	certificate.setIssuer(attributes);
	certificate.setExtensions([
		{ name: "basicConstraints", cA: false, critical: true },
		{ name: "keyUsage", digitalSignature: true, nonRepudiation: true, critical: true },
		{ name: "extKeyUsage", emailProtection: true },
		{ name: "subjectAltName", altNames: [{ type: 1, value: commonName }] },
	]);
	certificate.sign(privateKey, forge.md.sha256.create());

	const der = forge.asn1.toDer(forge.pki.certificateToAsn1(certificate)).getBytes();
	const digest = forge.md.sha256.create();
	digest.update(der);
	return {
		privateKeyPem: forge.pki.privateKeyToPem(privateKey),
		certificatePem: forge.pki.certificateToPem(certificate),
		subject: { commonName, organization, country },
		fingerprint: digest.digest().toHex().toUpperCase().match(/.{2}/g)?.join(":") ?? "",
		notBefore: certificate.validity.notBefore.toISOString(),
		notAfter: certificate.validity.notAfter.toISOString(),
		serialNumber: certificate.serialNumber,
	};
}

function field(value: forge.pki.Certificate["subject"], name: string): string {
	const entry = value.getField(name) as unknown as { value?: unknown } | undefined;
	return typeof entry?.value === "string" || typeof entry?.value === "number"
		? String(entry.value)
		: "";
}

/** Read the stored certificate for display. The private key is not needed here. */
export function summarizeCertificate(certificatePem: string): CertificateSummary {
	let certificate: forge.pki.Certificate;
	try {
		certificate = forge.pki.certificateFromPem(certificatePem);
	} catch (error) {
		throw new PdfOpError(
			`The stored certificate cannot be read (${error instanceof Error ? error.message : String(error)}).`,
		);
	}
	const serial = certificate.serialNumber;
	const der = forge.asn1.toDer(forge.pki.certificateToAsn1(certificate)).getBytes();
	const digest = forge.md.sha256.create();
	digest.update(der);
	const issuer = forge.asn1.toDer(
		(forge.pki as unknown as {
			distinguishedNameToAsn1(value: unknown): forge.asn1.Asn1;
		}).distinguishedNameToAsn1(certificate.issuer),
	).getBytes();
	const subject = forge.asn1.toDer(
		(forge.pki as unknown as {
			distinguishedNameToAsn1(value: unknown): forge.asn1.Asn1;
		}).distinguishedNameToAsn1(certificate.subject),
	).getBytes();
	return {
		subject: {
			commonName: field(certificate.subject, "CN"),
			organization: field(certificate.subject, "O"),
			country: field(certificate.subject, "C"),
		},
		fingerprint: digest.digest().toHex().toUpperCase().match(/.{2}/g)?.join(":") ?? "",
		notBefore: certificate.validity.notBefore.toISOString(),
		notAfter: certificate.validity.notAfter.toISOString(),
		serialNumber: serial,
		selfSigned: issuer === subject,
	};
}
