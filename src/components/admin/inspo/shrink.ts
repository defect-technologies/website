import { INSPO_QUALITY, INSPO_TYPE, shrunkSize } from "@/lib/inspo";

/**
 * The photo as a JPEG no larger than the builder needs. A transparent PNG gets a white page behind it, because JPEG
 * has no transparency and would show black. Throws when the browser can't read the file as an image.
 */
export async function shrinkPhoto(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const { width, height } = shrunkSize(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("this browser can't resize photos");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, width, height);
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("the photo couldn't be resized"))), INSPO_TYPE, INSPO_QUALITY));
}
