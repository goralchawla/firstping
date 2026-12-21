const maxText = 100_000;
const formats: Record<string, string> = {
  txt: "text/plain",
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

class CVError extends Error {}
const shorter = "Choose a shorter CV or enter your details manually.";
const invalid = "Choose a valid PDF, DOCX or UTF-8 TXT file.";

async function readPDF(data: Uint8Array) {
  const { getDocument, PDFWorker } = await import("pdfjs-dist");
  const port = new Worker(new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url), { type: "module" });
  const worker = PDFWorker.create({ port, verbosity: 0 });
  const task = getDocument({ data, worker, verbosity: 0, useWorkerFetch: false, useWasm: false,
    disableFontFace: true, disableWorkerRendering: true });

  async function extract() {
    const document = await task.promise;
    if (document.numPages > 25) throw new CVError("Choose a PDF with 25 pages or fewer.");
    let text = "";
    for (let i = 1; i <= document.numPages; i++) {
      const page = await document.getPage(i);
      const reader = page.streamTextContent().getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        for (const item of value.items) {
          if ("str" in item) text += item.str + (item.hasEOL ? "\n" : " ");
          if (text.length > maxText) throw new CVError(shorter);
        }
      }
      page.cleanup();
      text += "\n";
    }
    return text;
  }

  // Terminate the dedicated worker even if parsing or cleanup gets stuck.
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const failed = new Promise<never>((_, reject) => {
      port.onerror = () => reject(new CVError("PDF reader unavailable. Try a DOCX or TXT file."));
      timer = setTimeout(() => reject(new CVError("PDF took too long to read. " + shorter)), 15_000);
    });
    return await Promise.race([extract().finally(() => task.destroy()), failed]);
  } catch (error) {
    if (error instanceof Error && error.name === "PasswordException") {
      throw new CVError("Choose a PDF without password protection.");
    }
    throw error;
  } finally {
    clearTimeout(timer);
    worker.destroy();
    port.terminate();
  }
}

function parseXML(bytes: Uint8Array) {
  const xml = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(xml)) throw new CVError(invalid);
  const document = new DOMParser().parseFromString(xml, "application/xml");
  if (document.querySelector("parsererror")) throw new CVError(invalid);
  return document;
}

async function readDOCX(data: Uint8Array) {
  const { unzipSync } = await import("fflate");
  const body = "word/document.xml";
  const types = "[Content_Types].xml";
  const needed = new Set([body, types]);
  let entries = 0;
  let remaining = 2 * 1024 * 1024;
  // Filter before allocation. Ignore media, embedded documents and external relationships.
  const parts = unzipSync(data, {
    filter({ name, originalSize, size }) {
      if (++entries > 512) throw new CVError(shorter);
      if (name !== body && name !== types) return false;
      if (!needed.delete(name)) throw new CVError(invalid);
      remaining -= Math.max(size, originalSize);
      if (remaining < 0) throw new CVError(shorter);
      return true;
    },
  });
  if (needed.size) throw new CVError(invalid);
  const overrides = parseXML(parts[types]).getElementsByTagNameNS("*", "Override");
  if (![...overrides].some(node => node.getAttribute("PartName") === "/" + body &&
      node.getAttribute("ContentType") === formats.docx + ".main+xml")) throw new CVError(invalid);

  const root = parseXML(parts[body]).documentElement;
  const ns = root.namespaceURI;
  if (root.localName !== "document" || (ns !== "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
    && ns !== "http://purl.oclc.org/ooxml/wordprocessingml/main")) throw new CVError(invalid);
  let text = "";
  for (const element of root.getElementsByTagNameNS(ns, "*")) {
    if (element.localName === "p" || element.localName === "br") text += "\n";
    if (element.localName === "tab") text += "\t";
    if (element.localName === "t" && !element.childElementCount) text += element.textContent;
    if (text.length > maxText) throw new CVError(shorter);
  }
  return text;
}

export async function readCV(file: File): Promise<string> {
  if (!file.size) throw new CVError("This file is empty. Choose another CV.");
  if (file.size > 5 * 1024 * 1024) throw new CVError("Choose a file of 5 MB or less.");
  const ext = file.name.match(/\.(pdf|docx|txt)$/i)?.[1].toLowerCase();
  const type = file.type.split(";")[0];
  if (!ext || (type && type !== "application/octet-stream" && type !== formats[ext])) {
    throw new CVError(invalid);
  }
  try {
    const data = new Uint8Array(await file.arrayBuffer());
    const header = String.fromCharCode(...data.subarray(0, 5));
    if ((ext === "pdf") !== (header === "%PDF-") ||
        (ext === "docx") !== header.startsWith("PK\x03\x04")) throw new CVError(invalid);
    const text = ext === "pdf" ? await readPDF(data) : ext === "docx" ? await readDOCX(data)
      : new TextDecoder("utf-8", { fatal: true }).decode(data);
    if (text.length > maxText) throw new CVError(shorter);
    if (/[\x00-\x08\x0b\x0e-\x1f]/.test(text)) throw new CVError(invalid);
    if (!text.trim()) {
      throw new CVError("No text found. Use a CV with selectable text or enter your details manually.");
    }
    return text.replace(/\r\n?/g, "\n").trim();
  } catch (error) {
    if (error instanceof CVError) throw error;
    throw new CVError("Couldn’t read the CV. Export a fresh PDF, DOCX or UTF-8 TXT file, or enter your details manually.");
  }
}
