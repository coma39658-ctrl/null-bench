import encodeQR from "qr";
import decodeQR from "qr/decode.js";
import { QRCanvas, frameLoop, rearCamera } from "qr/dom.js";

async function decodeImageFile(file) {
  const allowedTypes = new Set(["image/png", "image/jpeg", "image/webp", "image/avif", "image/gif", "image/bmp"]);
  if (!(file instanceof Blob) || !allowedTypes.has(file.type.toLowerCase()) || file.size <= 0 || file.size > 8 * 1024 * 1024) {
    throw new Error("QR_IMAGE_FILE_INVALID");
  }
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch (_) {
    throw new Error("QR_IMAGE_DECODE_FAILED");
  }
  try {
    const maxDimension = 2048;
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = typeof OffscreenCanvas !== "undefined"
      ? new OffscreenCanvas(width, height)
      : Object.assign(document.createElement("canvas"), { width, height });
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("QR_CANVAS_UNAVAILABLE");
    context.drawImage(bitmap, 0, 0, width, height);
    try {
      return decodeQR(context.getImageData(0, 0, width, height), { effort: Infinity, timeLimit: Infinity });
    } catch (error) {
      const originalMessage = String(error?.message || error);
      if (originalMessage === "finder" || /QR.?not.?found|finder pattern/i.test(originalMessage)) {
        throw new Error("QR_NOT_FOUND", { cause: error });
      }
      throw new Error("QR_DECODE_FAILED", { cause: error });
    }
  } finally {
    bitmap.close?.();
  }
}

async function startCamera(video, onDecoded) {
  if (!(video instanceof HTMLVideoElement) || typeof onDecoded !== "function") {
    throw new Error("QR_CAMERA_ARGUMENTS_INVALID");
  }
  const scanner = new QRCanvas();
  const camera = await rearCamera(video);
  let stopped = false;
  let busy = false;
  let cancelFrame = () => {};
  const stop = () => {
    if (stopped) return;
    stopped = true;
    cancelFrame();
    camera.stop();
  };
  cancelFrame = frameLoop(() => {
    if (stopped || busy) return;
    busy = true;
    Promise.resolve().then(() => camera.readFrame(scanner)).then(decoded => {
      if (decoded !== undefined && decoded !== null && !stopped) {
        stop();
        onDecoded(decoded);
      }
    }).catch(() => {}).finally(() => { busy = false; });
  });
  return stop;
}

function encodeDataUrl(text) {
  if (typeof text !== "string" || text.length === 0) throw new Error("QR_TEXT_INVALID");
  if (text.length > 8192) throw new Error("QR_TEXT_TOO_LONG");
  try {
    return encodeQR(text, "data-url", { ecc: "quartile", border: 4, scale: 6 });
  } catch (error) {
    if (/capacity overflow/i.test(String(error?.message || error))) {
      throw new Error("QR_TEXT_CAPACITY_EXCEEDED", { cause: error });
    }
    throw new Error("QR_ENCODE_FAILED", { cause: error });
  }
}

globalThis.EZERO_QR = Object.freeze({ encodeDataUrl, decodeImageFile, startCamera });
