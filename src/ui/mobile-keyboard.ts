/** Pixels hidden by the on-screen keyboard, from the layout and visual viewports. */
export function keyboardInset(layoutHeight: number, visualHeight: number, visualOffsetTop: number): number {
	return Math.max(0, layoutHeight - visualHeight - visualOffsetTop);
}

/**
 * Mobile keyboard support: keep the focused field inside the modal's own
 * scroller, and shrink the sheet when the on-screen keyboard covers it.
 * Nothing here scrolls or zooms the document behind the modal.
 */
export function installMobileKeyboardSupport(doc: Document, win: Window): () => void {
	const scrollFieldIntoView = (target: HTMLElement): void => {
		const scroller = target.closest<HTMLElement>(
			".pdfbat-modal-body, .pdfbat-form-body, .modal-content, .pdfbat-results",
		);
		if (!scroller) return;
		const field = target.getBoundingClientRect();
		const box = scroller.getBoundingClientRect();
		if (field.bottom > box.bottom - 16) {
			scroller.scrollTop += field.bottom - box.bottom + 24;
		} else if (field.top < box.top + 8) {
			scroller.scrollTop -= box.top - field.top + 16;
		}
	};

	const onFocus = (event: FocusEvent): void => {
		const target = event.target;
		if (!(target instanceof HTMLElement)) return;
		if (!target.matches("input, textarea, select, [contenteditable='true']")) return;
		if (!target.closest(".pdfbat-modal")) return;
		win.setTimeout(() => {
			if (doc.activeElement === target) scrollFieldIntoView(target);
		}, 120);
	};

	const viewport = win.visualViewport;
	const onViewport = (): void => {
		if (!viewport) return;
		const inset = keyboardInset(win.innerHeight, viewport.height, viewport.offsetTop);
		doc.documentElement.style.setProperty("--pdfbat-keyboard-inset", `${Math.round(inset)}px`);
		for (const modal of Array.from(doc.querySelectorAll<HTMLElement>(".pdfbat-modal"))) {
			modal.classList.toggle("pdfbat-keyboard-open", inset > 80);
		}
	};

	doc.addEventListener("focusin", onFocus, true);
	viewport?.addEventListener("resize", onViewport);
	viewport?.addEventListener("scroll", onViewport);

	return () => {
		doc.removeEventListener("focusin", onFocus, true);
		viewport?.removeEventListener("resize", onViewport);
		viewport?.removeEventListener("scroll", onViewport);
		doc.documentElement.style.removeProperty("--pdfbat-keyboard-inset");
		for (const modal of Array.from(doc.querySelectorAll<HTMLElement>(".pdfbat-modal"))) {
			modal.classList.remove("pdfbat-keyboard-open");
		}
	};
}
