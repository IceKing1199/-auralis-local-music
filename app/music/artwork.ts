const MAX_COVER_SIZE = 960;

function loadImage(file: File) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    const url = URL.createObjectURL(file);
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Браузер не смог прочитать это изображение"));
    };
    image.src = url;
  });
}

export async function prepareCover(file: File) {
  const extension = file.name.split(".").pop()?.toLowerCase();
  const knownImage = extension && ["jpg", "jpeg", "png", "webp", "gif", "avif", "heic", "heif"].includes(extension);
  if (!file.type.startsWith("image/") && !knownImage) throw new Error("Выберите изображение");
  const image = await loadImage(file);
  const sourceSize = Math.min(image.naturalWidth, image.naturalHeight);
  if (!sourceSize) throw new Error("Изображение повреждено");

  const outputSize = Math.min(MAX_COVER_SIZE, sourceSize);
  const sourceX = Math.max(0, (image.naturalWidth - sourceSize) / 2);
  const sourceY = Math.max(0, (image.naturalHeight - sourceSize) / 2);
  const canvas = document.createElement("canvas");
  canvas.width = outputSize;
  canvas.height = outputSize;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Не удалось подготовить обложку");
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(image, sourceX, sourceY, sourceSize, sourceSize, 0, 0, outputSize, outputSize);

  const webp = canvas.toDataURL("image/webp", 0.88);
  return webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/jpeg", 0.9);
}
