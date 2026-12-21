import assert from "node:assert/strict";
import test from "node:test";
import { strToU8, zipSync } from "fflate";
import { readCV } from "../lib/cv.ts";

test("TXT keeps Unicode and line breaks without sending a request", async t => {
  const request = t.mock.method(globalThis, "fetch", () => { throw new Error("Unexpected network request"); });
  const file = new File(["\uFEFFआशा\r\nJava, C++ and SQL\n"], "CV.TXT", { type: "text/plain" });
  assert.equal(await readCV(file), "आशा\nJava, C++ and SQL");
  assert.equal(request.mock.callCount(), 0);
});

test("empty or excessive CVs have actionable errors", async () => {
  await assert.rejects(readCV(new File([], "cv.pdf")), /empty/);
  await assert.rejects(readCV(new File(["  \n"], "cv.txt")), /selectable text/);
  await assert.rejects(readCV(new File(["a".repeat(100_001)], "cv.txt")), /shorter/);
  const big = new File([new Uint8Array(5 * 1024 * 1024 + 1)], "cv.docx");
  await assert.rejects(readCV(big), /5 MB/);
});

test("file extension, media type and actual bytes must agree", async () => {
  for (const file of [
    new File(["Python"], "cv.doc"),
    new File(["Python"], "cv.txt", { type: "application/pdf" }),
    new File(["Python"], "cv.pdf"),
    new File(["%PDF-1.7"], "cv.txt"),
    new File(["Python\u0000"], "cv.txt"),
    new File([new Uint8Array([0xff])], "cv.txt"),
    new File(["%PDF-1.7"], "cv.docx"),
    new File([zipSync({ "cv.txt": strToU8("Python") })], "cv.docx"),
  ]) await assert.rejects(readCV(file), /PDF, DOCX or UTF-8 TXT/);
});

test("DOCX rejects excessive XML and entity declarations before DOM parsing", async () => {
  const docx = (manifest: string, body: string) => new File([zipSync({
    "[Content_Types].xml": strToU8(manifest), "word/document.xml": strToU8(body),
  })], "cv.docx");
  await assert.rejects(readCV(docx("<Types/>", "a".repeat(2 * 1024 * 1024))), /shorter/);
  await assert.rejects(readCV(docx("<!DOCTYPE Types><Types/>", "<document/>")), /Choose a valid/);
});
