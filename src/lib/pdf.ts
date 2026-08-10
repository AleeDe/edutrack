/**
 * Client-side PDF generation for invoices.
 *
 * html2pdf.js pulls in html2canvas and jsPDF (~600 KB), so it is imported
 * dynamically — the bundle only loads when the admin actually downloads a PDF,
 * keeping the invoices page itself light.
 */

/** Filenames go into a real filesystem, so strip anything awkward. */
function safeFilename(value: string): string {
  return (
    value
      .replace(/[^a-z0-9]+/gi, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 80) || "invoice"
  );
}

/**
 * Shared html2pdf configuration, so a PDF that gets downloaded and one that
 * gets sent over WhatsApp are byte-for-byte the same document.
 */
function pdfOptions(element: HTMLElement, filename: string) {
  return {
    // Tuple, not number[] — html2pdf's types require a fixed-length margin.
    margin: [8, 8, 8, 8] as [number, number, number, number],
    filename: `${safeFilename(filename)}.pdf`,
    image: { type: "jpeg" as const, quality: 0.98 },
    html2canvas: {
      // 2× keeps the stamp and signature strokes crisp rather than fuzzy.
      scale: 2,
      useCORS: true,
      backgroundColor: "#ffffff",
      // The invoice may be scrolled inside a dialog; without this the
      // capture starts at the current scroll offset and clips the top.
      scrollX: 0,
      scrollY: 0,
      windowWidth: element.scrollWidth,
      windowHeight: element.scrollHeight,
    },
    jsPDF: {
      unit: "mm" as const,
      format: "a4",
      orientation: "portrait" as const,
    },
    // `pagebreak` is supported at runtime but missing from the package's
    // bundled type definition, so it is spread in past the declared shape.
    ...({ pagebreak: { mode: ["css", "legacy"] } } as object),
  };
}

export async function downloadElementAsPdf(
  element: HTMLElement,
  filename: string
): Promise<void> {
  // Default import: the package ships a UMD bundle with no named exports.
  const html2pdf = (await import("html2pdf.js")).default;

  await html2pdf().set(pdfOptions(element, filename)).from(element).save();
}

/**
 * Renders the same PDF to a base64 string instead of downloading it, for
 * posting to /api/send-whatsapp-media.
 *
 * Returns raw base64 with no data: prefix — that's what Evolution's `media`
 * field expects.
 */
export async function elementToPdfBase64(
  element: HTMLElement,
  filename: string
): Promise<string> {
  const html2pdf = (await import("html2pdf.js")).default;

  // outputPdf("datauristring") is the documented way to get the bytes out
  // without touching the filesystem.
  const dataUri: string = await html2pdf()
    .set(pdfOptions(element, filename))
    .from(element)
    .outputPdf("datauristring");

  return dataUri.replace(/^data:application\/pdf(;[^;,]+)*;base64,/, "");
}
