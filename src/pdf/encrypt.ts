import { PDFDocument as EncryptingDocument } from "@cantoo/pdf-lib";
import { asPdfReadError, PdfOpError } from "./ops";
import { openPdfDocument } from "./pdfjs";

export type PrintPermission = "none" | "low" | "high";

export interface ProtectOptions {
	/** Password needed to open the file. Empty means it opens without a prompt. */
	userPassword: string;
	/** Password that unlocks full access and defines the permission bits. */
	ownerPassword: string;
	printing: PrintPermission;
	copying: boolean;
	modifying: boolean;
	annotating: boolean;
}

export interface ProtectionInfo {
	encrypted: boolean;
	/** /V from the encryption dictionary. */
	version: number | null;
	/** /R from the encryption dictionary. */
	revision: number | null;
	/** /Length of the encryption key, in bits. */
	keyBits: number | null;
	algorithm: "AES-256" | "AES-128" | "RC4" | "unknown" | null;
	/** Signed /P exactly as stored. */
	permissionBits: number | null;
	permissions: {
		printing: PrintPermission;
		copying: boolean;
		modifying: boolean;
		annotating: boolean;
	} | null;
}

/**
 * Read the encryption dictionary without decrypting. The dictionary itself is
 * never encrypted, so these values are reliable; the permissions are claims the
 * viewer enforces, not a cryptographic proof of what a determined reader can do.
 */
export function readProtection(bytes: Uint8Array): ProtectionInfo {
	const latin = new TextDecoder("latin1").decode(bytes);
	const reference = /\/Encrypt\s+(\d+)\s+(\d+)\s+R/.exec(latin);
	// The encryption dictionary must be readable before decryption, so it is a
	// plain indirect object; find that object rather than guessing from the trailer.
	let dictionary = "";
	if (reference) {
		const object = new RegExp(
			`(?:^|[\\r\\n])${reference[1]}\\s+${reference[2]}\\s+obj([\\s\\S]{0,3000}?)endobj`,
		).exec(latin);
		dictionary = object?.[1] ?? "";
	}
	if (!dictionary) {
		dictionary = /\/Encrypt\s*<<([\s\S]{0,1500}?)>>/.exec(latin)?.[1] ?? "";
	}
	if (!dictionary) {
		const standard = /\/Filter\s*\/Standard/.exec(latin);
		if (standard) {
			dictionary = latin.slice(Math.max(0, standard.index - 300), standard.index + 1200);
		}
	}

	if (!/\/Encrypt\b/.test(latin)) {
		return {
			encrypted: false,
			version: null,
			revision: null,
			keyBits: null,
			algorithm: null,
			permissionBits: null,
			permissions: null,
		};
	}

	const number = (key: string): number | null => {
		const match = new RegExp(`/${key}\\s+(-?\\d+)`).exec(dictionary);
		return match ? Number(match[1]) : null;
	};
	const version = number("V");
	const revision = number("R");
	const keyBits = number("Length");
	const bits = number("P");
	const algorithm: ProtectionInfo["algorithm"] = /AESV3/.test(dictionary)
		? "AES-256"
		: /AESV2/.test(dictionary)
			? "AES-128"
			: version === 1 || version === 2
				? "RC4"
				: dictionary.length > 0
					? "unknown"
					: null;

	let permissions: ProtectionInfo["permissions"] = null;
	if (bits !== null) {
		const unsigned = bits >>> 0;
		const printAllowed = (unsigned & 4) !== 0;
		const highQuality = (unsigned & 2048) !== 0;
		permissions = {
			printing: !printAllowed ? "none" : highQuality ? "high" : "low",
			copying: (unsigned & 16) !== 0,
			modifying: (unsigned & 8) !== 0,
			annotating: (unsigned & 32) !== 0,
		};
	}

	return {
		encrypted: true,
		version,
		revision,
		keyBits,
		algorithm,
		permissionBits: bits,
		permissions,
	};
}

function validate(options: ProtectOptions): void {
	if (options.userPassword.length === 0 && options.ownerPassword.length === 0) {
		throw new PdfOpError("Give the file an open password, an owner password, or both.");
	}
	if (options.ownerPassword.length === 0) {
		throw new PdfOpError(
			"An owner password is required: it unlocks full access and defines the permissions.",
		);
	}
	if (options.userPassword.length > 127 || options.ownerPassword.length > 127) {
		throw new PdfOpError("Passwords longer than 127 characters are truncated by PDF readers.");
	}
}

/**
 * Write a new PDF encrypted with AES-256 (ISO 32000-2 /V 5 /R 6) and the chosen
 * permissions, using @cantoo/pdf-lib's standard security handler. The output is
 * proven before it is returned: pdf.js must open it with the user password and
 * the owner password, and must reject a wrong password.
 */
export async function protectPdf(
	bytes: Uint8Array,
	options: ProtectOptions,
): Promise<Uint8Array> {
	validate(options);

	let doc;
	try {
		doc = await EncryptingDocument.load(bytes, { updateMetadata: false });
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		if (/encrypt|password/i.test(message)) {
			throw new PdfOpError("This PDF is already password protected.");
		}
		throw asPdfReadError(error, "Could not read this file as a PDF");
	}
	if (doc.isEncrypted) throw new PdfOpError("This PDF is already password protected.");
	if (doc.getPageCount() === 0) throw new PdfOpError("This PDF has no pages.");

	const printing =
		options.printing === "none"
			? false
			: options.printing === "low"
				? ("lowResolution" as const)
				: ("highResolution" as const);

	doc.encrypt({
		userPassword: options.userPassword,
		ownerPassword: options.ownerPassword,
		algorithm: "AES-256",
		permissions: {
			printing,
			copying: options.copying,
			modifying: options.modifying,
			annotating: options.annotating,
			fillingForms: options.modifying,
			contentAccessibility: true,
			documentAssembly: options.modifying,
		},
	});

	const output = await doc.save({ useObjectStreams: true, updateFieldAppearances: false });

	// Prove the file opens with the intended passwords before handing it over.
	const info = readProtection(output);
	if (!info.encrypted || info.algorithm !== "AES-256") {
		throw new PdfOpError("The encrypted file was written without the expected AES-256 handler.");
	}

	const opens = async (password: string): Promise<boolean> => {
		try {
			const pdf = await openPdfDocument(output, password);
			await pdf.destroy();
			return true;
		} catch {
			return false;
		}
	};

	if (!(await opens(options.userPassword))) {
		throw new PdfOpError("The protected file could not be reopened with the open password.");
	}
	if (!(await opens(options.ownerPassword))) {
		throw new PdfOpError("The protected file could not be reopened with the owner password.");
	}
	const wrong = `${options.userPassword}-wrong-${options.ownerPassword.length}`;
	if (wrong !== options.userPassword && wrong !== options.ownerPassword && (await opens(wrong))) {
		throw new PdfOpError("The protected file opened with a wrong password; it was not written.");
	}

	return output;
}
