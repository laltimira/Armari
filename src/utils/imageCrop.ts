/**
 * Crops a specific garment region from an image using Gemini normalized bounding boxes
 * [ymin, xmin, ymax, xmax] on a 0..1000 scale.
 * Never includes pixels outside the target piece box.
 */
export async function cropImageByBoundingBox(
  imageDataUrl: string,
  boundingBox?: number[]
): Promise<string> {
  if (
    !boundingBox ||
    !Array.isArray(boundingBox) ||
    boundingBox.length !== 4 ||
    boundingBox.some((n) => typeof n !== 'number' || Number.isNaN(n))
  ) {
    return imageDataUrl;
  }

  let [ymin, xmin, ymax, xmax] = boundingBox;
  ymin = Math.max(0, Math.min(1000, ymin));
  xmin = Math.max(0, Math.min(1000, xmin));
  ymax = Math.max(0, Math.min(1000, ymax));
  xmax = Math.max(0, Math.min(1000, xmax));

  if (ymax <= ymin + 10 || xmax <= xmin + 10) {
    return imageDataUrl;
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const natW = img.naturalWidth;
      const natH = img.naturalHeight;
      if (!natW || !natH) {
        resolve(imageDataUrl);
        return;
      }

      // Gentle 2.5% padding around the detected garment so hems/collars aren't clipped
      const boxW = xmax - xmin;
      const boxH = ymax - ymin;
      const padX = Math.round(boxW * 0.035);
      const padY = Math.round(boxH * 0.035);

      const finalXmin = Math.max(0, xmin - padX);
      const finalYmin = Math.max(0, ymin - padY);
      const finalXmax = Math.min(1000, xmax + padX);
      const finalYmax = Math.min(1000, ymax + padY);

      const sx = Math.floor((finalXmin / 1000) * natW);
      const sy = Math.floor((finalYmin / 1000) * natH);
      const sw = Math.max(1, Math.ceil(((finalXmax - finalXmin) / 1000) * natW));
      const sh = Math.max(1, Math.ceil(((finalYmax - finalYmin) / 1000) * natH));

      // Scale down large crops to keep localStorage lightweight while preserving crisp detail
      const maxDim = 760;
      const scale = Math.min(1, maxDim / Math.max(sw, sh));
      const drawW = Math.max(1, Math.round(sw * scale));
      const drawH = Math.max(1, Math.round(sh * scale));

      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(imageDataUrl);
        return;
      }

      // If the piece is noticeably wider than a 3:4 portrait card (e.g., shoes, handbags, belts),
      // place ONLY the cropped piece centered on a clean studio backdrop matching the 3:4 card ratio
      // so object-cover cards across the app never clip the edges of the item.
      const aspect = drawW / drawH;
      if (aspect > 0.92) {
        const targetW = Math.max(drawW + 48, 420);
        const targetH = Math.round(targetW * (4 / 3));
        const fitScale = Math.min((targetW * 0.86) / sw, (targetH * 0.86) / sh);
        const fitW = Math.max(1, Math.round(sw * fitScale));
        const fitH = Math.max(1, Math.round(sh * fitScale));

        canvas.width = targetW;
        canvas.height = targetH;
        ctx.fillStyle = '#F2EDE4';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(
          img,
          sx,
          sy,
          sw,
          sh,
          Math.round((targetW - fitW) / 2),
          Math.round((targetH - fitH) / 2),
          fitW,
          fitH
        );
      } else {
        canvas.width = drawW;
        canvas.height = drawH;
        ctx.fillStyle = '#F2EDE4';
        ctx.fillRect(0, 0, drawW, drawH);
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, drawW, drawH);
      }

      try {
        resolve(canvas.toDataURL('image/jpeg', 0.88));
      } catch {
        resolve(imageDataUrl);
      }
    };
    img.onerror = () => resolve(imageDataUrl);
    img.src = imageDataUrl;
  });
}

/**
 * Downscales and compresses uploaded image data URLs so single or multi-garment
 * uploads fit comfortably in localStorage and Firestore without hitting quota limits.
 */
export async function compressUploadedImage(
  imageDataUrl: string,
  maxDim = 960,
  quality = 0.82
): Promise<string> {
  if (!imageDataUrl || !imageDataUrl.startsWith('data:image/')) {
    return imageDataUrl;
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const natW = img.naturalWidth;
      const natH = img.naturalHeight;
      if (!natW || !natH) {
        resolve(imageDataUrl);
        return;
      }

      const maxCurrent = Math.max(natW, natH);
      const isAlreadyCompactJpeg =
        imageDataUrl.startsWith('data:image/jpeg') &&
        maxCurrent <= maxDim &&
        imageDataUrl.length <= 240_000;

      if (isAlreadyCompactJpeg) {
        resolve(imageDataUrl);
        return;
      }

      const scale = Math.min(1, maxDim / maxCurrent);
      const targetW = Math.max(1, Math.round(natW * scale));
      const targetH = Math.max(1, Math.round(natH * scale));

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(imageDataUrl);
        return;
      }

      ctx.fillStyle = '#F2EDE4';
      ctx.fillRect(0, 0, targetW, targetH);
      ctx.drawImage(img, 0, 0, targetW, targetH);

      try {
        resolve(canvas.toDataURL('image/jpeg', quality));
      } catch {
        resolve(imageDataUrl);
      }
    };
    img.onerror = () => resolve(imageDataUrl);
    img.src = imageDataUrl;
  });
}

