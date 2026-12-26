import {
  ContourSlice,
  SceneAttachment,
} from '../types/novel';

export const DEFAULT_IMAGE_WRAP_PADDING_PX = 14;

/**
 * Pure RGBA buffer analyzer that detects alpha transparency and extracts
 * horizontal scanline contour bands (`leftRatio` and `rightRatio` in [0..1]).
 * Used for both uploaded PNG/WebP images and unit tests.
 */
export function computeAlphaContourFromRgba(
  rgba: Uint8ClampedArray | number[],
  width: number,
  height: number,
  numBands = 48,
  alphaThreshold = 24
): { hasTransparency: boolean; contourSlices: ContourSlice[] } {
  if (width <= 0 || height <= 0 || rgba.length < width * height * 4) {
    return {
      hasTransparency: false,
      contourSlices: Array.from({ length: numBands }, () => ({
        leftRatio: 0,
        rightRatio: 1,
        isEmpty: false,
      })),
    };
  }

  let transparentPixelCount = 0;
  const totalPixels = width * height;
  const rawSlices: ContourSlice[] = [];

  for (let band = 0; band < numBands; band++) {
    const yStart = Math.floor((band * height) / numBands);
    const yEnd = Math.max(yStart + 1, Math.floor(((band + 1) * height) / numBands));

    let minX = width;
    let maxX = -1;

    for (let y = yStart; y < yEnd && y < height; y++) {
      const rowOffset = y * width * 4;
      for (let x = 0; x < width; x++) {
        const alpha = rgba[rowOffset + x * 4 + 3];
        if (alpha < 240) {
          transparentPixelCount++;
        }
        if (alpha >= alphaThreshold) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
        }
      }
    }

    if (maxX < minX) {
      rawSlices.push({ leftRatio: 0.5, rightRatio: 0.5, isEmpty: true });
    } else {
      rawSlices.push({
        leftRatio: Number((minX / width).toFixed(4)),
        rightRatio: Number(((maxX + 1) / width).toFixed(4)),
        isEmpty: false,
      });
    }
  }

  // Smooth adjacent scanline bands (radius 1) so wrapped text follows a clean organic curve
  const smoothedSlices: ContourSlice[] = rawSlices.map((slice, idx) => {
    const neighbors = [rawSlices[idx - 1], slice, rawSlices[idx + 1]].filter(
      (s): s is ContourSlice => Boolean(s && !s.isEmpty)
    );
    if (neighbors.length === 0) {
      return { leftRatio: 0.5, rightRatio: 0.5, isEmpty: true };
    }
    const minLeft = Math.min(...neighbors.map((n) => n.leftRatio));
    const maxRight = Math.max(...neighbors.map((n) => n.rightRatio));
    return {
      leftRatio: minLeft,
      rightRatio: maxRight,
      isEmpty: false,
    };
  });

  // Consider image transparent if at least 1.5% of pixels have alpha < 240
  const hasTransparency = transparentPixelCount > totalPixels * 0.015;

  return {
    hasTransparency,
    contourSlices: smoothedSlices,
  };
}

/**
 * Processes an uploaded image file (.png, .jpg, .webp, .svg, .gif), preserves PNG alpha
 * transparency, extracts its 48-band alpha contour silhouette, and returns a SceneAttachment
 * defaulted to 'wrap' mode with DEFAULT_IMAGE_WRAP_PADDING_PX (14px).
 */
export function processImageFileToAttachment(
  file: File,
  pageNumber: number,
  contentWidth: number,
  defaultY = 88
): Promise<SceneAttachment> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (ev) => {
      const dataUrlRaw = ev.target?.result as string;
      const img = new Image();
      img.onload = () => {
        const maxProcessWidth = 640;
        const scale = img.width > maxProcessWidth ? maxProcessWidth / img.width : 1;
        const canvasW = Math.max(16, Math.round(img.width * scale));
        const canvasH = Math.max(16, Math.round(img.height * scale));

        const canvas = document.createElement('canvas');
        canvas.width = canvasW;
        canvas.height = canvasH;
        const ctx = canvas.getContext('2d');

        if (!ctx) {
          const aspect = img.width / Math.max(1, img.height);
          const initW = Math.min(240, Math.round(contentWidth * 0.46));
          const initH = Math.round(initW / aspect);
          resolve({
            id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: file.name,
            dataUrl: dataUrlRaw,
            mimeType: file.type || 'image/png',
            isTransparentPng: file.type === 'image/png' || file.name.toLowerCase().endsWith('.png'),
            pageNumber,
            x: Math.round((contentWidth - initW) / 2),
            y: defaultY,
            width: initW,
            height: initH,
            aspectRatio: aspect,
            wrapMode: 'wrap',
            contourMode:
              file.type === 'image/png' || file.name.toLowerCase().endsWith('.png')
                ? 'alpha-contour'
                : 'square',
            paddingPx: DEFAULT_IMAGE_WRAP_PADDING_PX,
            contourSlices: [],
            opacity: 1,
          });
          return;
        }

        ctx.clearRect(0, 0, canvasW, canvasH);
        ctx.drawImage(img, 0, 0, canvasW, canvasH);

        const imgData = ctx.getImageData(0, 0, canvasW, canvasH);
        const isPngFile =
          file.type === 'image/png' ||
          file.type === 'image/webp' ||
          file.type === 'image/svg+xml' ||
          file.name.toLowerCase().endsWith('.png') ||
          file.name.toLowerCase().endsWith('.webp') ||
          file.name.toLowerCase().endsWith('.svg');

        const { hasTransparency, contourSlices } = computeAlphaContourFromRgba(
          imgData.data,
          canvasW,
          canvasH,
          48
        );

        const treatAsTransparentPng = isPngFile && hasTransparency;
        // CRITICAL: Export as image/png whenever transparent or PNG so alpha channel is 100% preserved!
        const finalDataUrl =
          treatAsTransparentPng || isPngFile
            ? canvas.toDataURL('image/png')
            : canvas.toDataURL('image/jpeg', 0.86);

        const aspectRatio = canvasW / Math.max(1, canvasH);
        const initW = Math.min(
          250,
          Math.max(130, Math.round(contentWidth * 0.48))
        );
        const initH = Math.max(60, Math.round(initW / aspectRatio));

        resolve({
          id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: file.name.replace(/\.[^.]+$/, ''),
          dataUrl: finalDataUrl,
          mimeType: treatAsTransparentPng || isPngFile ? 'image/png' : 'image/jpeg',
          isTransparentPng: treatAsTransparentPng,
          pageNumber,
          x: Math.max(0, Math.round((contentWidth - initW) / 2)),
          y: defaultY,
          width: initW,
          height: initH,
          aspectRatio,
          wrapMode: 'wrap',
          contourMode: treatAsTransparentPng ? 'alpha-contour' : 'square',
          paddingPx: DEFAULT_IMAGE_WRAP_PADDING_PX,
          contourSlices,
          opacity: 1,
        });
      };
      img.onerror = reject;
      img.src = dataUrlRaw;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

/**
 * Generates a built-in transparent PNG illustration (a curved vintage coupe car with
 * transparent windows inside the cabin and a transparent outer background, modeled after
 * the reference diagram) so users can test PNG alpha-contour warping and internal transparency
 * with a single click!
 */
export function createSampleTransparentCarAttachment(
  pageNumber: number,
  contentWidth: number,
  defaultY = 76
): SceneAttachment {
  const canvasW = 360;
  const canvasH = 190;
  const canvas = document.createElement('canvas');
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.clearRect(0, 0, canvasW, canvasH);

    // Draw curved vintage coupe body (sloping hood on left, arched roof in center-right)
    ctx.save();
    ctx.beginPath();
    // Start at front lower bumper (left)
    ctx.moveTo(28, 138);
    // Front headlight & sloping hood
    ctx.quadraticCurveTo(24, 96, 68, 82);
    ctx.lineTo(122, 74);
    // Windshield sloping up to roof
    ctx.quadraticCurveTo(148, 22, 175, 20);
    // Arched roof to rear fender
    ctx.bezierCurveTo(255, 16, 312, 48, 342, 138);
    // Bottom chassis line
    ctx.lineTo(28, 138);
    ctx.closePath();

    const bodyGrad = ctx.createLinearGradient(0, 20, 0, 145);
    bodyGrad.addColorStop(0, '#facc15');
    bodyGrad.addColorStop(1, '#f59e0b');
    ctx.fillStyle = bodyGrad;
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#b45309';
    ctx.stroke();

    // Cut out TWO genuinely transparent windows inside the car body (`destination-out`)
    // so the page background OR underlying text ("Send Text Backward") shows right through the windows!
    ctx.globalCompositeOperation = 'destination-out';
    // Front window cutout
    ctx.beginPath();
    ctx.moveTo(142, 72);
    ctx.quadraticCurveTo(156, 34, 182, 34);
    ctx.lineTo(198, 34);
    ctx.lineTo(198, 72);
    ctx.closePath();
    ctx.fill();

    // Rear window cutout
    ctx.beginPath();
    ctx.moveTo(210, 34);
    ctx.quadraticCurveTo(255, 34, 274, 72);
    ctx.lineTo(210, 72);
    ctx.closePath();
    ctx.fill();

    // Restore normal drawing for window frames, fenders & wheels
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = '#d97706';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(142, 78, 56, 52);
    ctx.strokeRect(206, 78, 56, 52);

    // Front & Rear curved fenders
    ctx.fillStyle = '#ea580c';
    ctx.beginPath();
    ctx.arc(92, 138, 44, Math.PI, 0, false);
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#c2410c';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(276, 138, 46, Math.PI, 0, false);
    ctx.fill();

    // Left Wheel
    ctx.beginPath();
    ctx.arc(92, 144, 34, 0, Math.PI * 2);
    ctx.fillStyle = '#18181b';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(92, 144, 17, 0, Math.PI * 2);
    ctx.fillStyle = '#ef4444';
    ctx.fill();

    // Right Wheel
    ctx.beginPath();
    ctx.arc(276, 144, 34, 0, Math.PI * 2);
    ctx.fillStyle = '#18181b';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(276, 144, 17, 0, Math.PI * 2);
    ctx.fillStyle = '#ef4444';
    ctx.fill();
    ctx.restore();
  }

  const imgData = ctx ? ctx.getImageData(0, 0, canvasW, canvasH) : null;
  const { contourSlices } = imgData
    ? computeAlphaContourFromRgba(imgData.data, canvasW, canvasH, 48)
    : { contourSlices: [] };

  const initW = Math.min(240, Math.round(contentWidth * 0.5));
  const aspectRatio = canvasW / canvasH;
  const initH = Math.round(initW / aspectRatio);

  return {
    id: `att-car-${Date.now().toString(36)}`,
    name: 'Transparent Coupe (PNG)',
    dataUrl: canvas.toDataURL('image/png'),
    mimeType: 'image/png',
    isTransparentPng: true,
    pageNumber,
    x: Math.max(0, Math.round((contentWidth - initW) / 2)),
    y: defaultY,
    width: initW,
    height: initH,
    aspectRatio,
    wrapMode: 'wrap',
    contourMode: 'alpha-contour',
    paddingPx: DEFAULT_IMAGE_WRAP_PADDING_PX,
    contourSlices,
    opacity: 1,
  };
}

export interface LineObstacleGeometry {
  kind: 'none' | 'blocked-full' | 'split';
  /** Available width (px) on the left of the image contour (0 if image touches left margin) */
  leftWidthPx: number;
  /** Width (px) of the blocked contour + padding gap */
  gapPx: number;
  /** Available width (px) on the right of the image contour (0 if image touches right margin) */
  rightWidthPx: number;
}

/**
 * Computes the horizontal text obstacle for a single visual line spanning `[lineTopY, lineBottomY]`
 * on a page of width `contentWidth`.
 * - Ignores `'behind-text'` and `'in-front'` attachments (they layer under/over text).
 * - Blocks the entire line for `'top-bottom'` attachments.
 * - Computes exact scanline contour (`'alpha-contour'`) or straight box (`'square'`) + `paddingPx` for `'wrap'` attachments.
 */
export function computeLineWrapGeometry(
  lineTopY: number,
  lineBottomY: number,
  contentWidth: number,
  pageAttachments: SceneAttachment[]
): LineObstacleGeometry {
  if (!pageAttachments || pageAttachments.length === 0) {
    return {
      kind: 'none',
      leftWidthPx: contentWidth,
      gapPx: 0,
      rightWidthPx: 0,
    };
  }

  let combinedObsLeft = contentWidth;
  let combinedObsRight = 0;
  let hasWrapObstacle = false;

  for (const att of pageAttachments) {
    if (att.wrapMode === 'behind-text' || att.wrapMode === 'in-front') {
      continue;
    }

    const pad = Math.max(0, att.paddingPx ?? DEFAULT_IMAGE_WRAP_PADDING_PX);
    const boxTop = att.y - pad;
    const boxBottom = att.y + att.height + pad;

    // Does this text line vertically intersect the padded attachment region?
    if (lineBottomY <= boxTop || lineTopY >= boxBottom) {
      continue;
    }

    if (att.wrapMode === 'top-bottom') {
      return {
        kind: 'blocked-full',
        leftWidthPx: 0,
        gapPx: contentWidth,
        rightWidthPx: 0,
      };
    }

    // Wrap Around mode ('wrap')
    const useContour =
      att.contourMode === 'alpha-contour' &&
      att.isTransparentPng &&
      att.contourSlices &&
      att.contourSlices.length > 0;

    let minLeftRatio = 0;
    let maxRightRatio = 1;

    if (useContour) {
      const nSlices = att.contourSlices.length;
      // Expand vertical sample window by `pad * 0.6` so top/bottom curves also get radial padding
      const sampleTopY = Math.max(att.y, lineTopY - pad * 0.6) - att.y;
      const sampleBottomY =
        Math.min(att.y + att.height, lineBottomY + pad * 0.6) - att.y;

      const startBand = Math.max(
        0,
        Math.min(nSlices - 1, Math.floor((sampleTopY / Math.max(1, att.height)) * nSlices))
      );
      const endBand = Math.max(
        startBand,
        Math.min(nSlices - 1, Math.ceil((sampleBottomY / Math.max(1, att.height)) * nSlices))
      );

      let foundOpaqueBand = false;
      let bandMinL = 1;
      let bandMaxR = 0;

      for (let b = startBand; b <= endBand; b++) {
        const s = att.contourSlices[b];
        if (s && !s.isEmpty) {
          foundOpaqueBand = true;
          if (s.leftRatio < bandMinL) bandMinL = s.leftRatio;
          if (s.rightRatio > bandMaxR) bandMaxR = s.rightRatio;
        }
      }

      if (!foundOpaqueBand) {
        // Entire horizontal band across the PNG is transparent!
        continue;
      }

      minLeftRatio = bandMinL;
      maxRightRatio = bandMaxR;
    }

    const obsLeft = Math.max(
      0,
      Math.round(att.x + minLeftRatio * att.width - pad)
    );
    const obsRight = Math.min(
      contentWidth,
      Math.round(att.x + maxRightRatio * att.width + pad)
    );

    if (obsRight > obsLeft) {
      hasWrapObstacle = true;
      if (obsLeft < combinedObsLeft) combinedObsLeft = obsLeft;
      if (obsRight > combinedObsRight) combinedObsRight = obsRight;
    }
  }

  if (!hasWrapObstacle) {
    return {
      kind: 'none',
      leftWidthPx: contentWidth,
      gapPx: 0,
      rightWidthPx: 0,
    };
  }

  // Minimum usable column width to fit at least a short word (~44px)
  const MIN_COL_PX = 44;
  const rawLeftW = combinedObsLeft;
  const rawRightW = Math.max(0, contentWidth - combinedObsRight);

  const usableLeftW = rawLeftW >= MIN_COL_PX ? rawLeftW : 0;
  const usableRightW = rawRightW >= MIN_COL_PX ? rawRightW : 0;

  if (usableLeftW === 0 && usableRightW === 0) {
    return {
      kind: 'blocked-full',
      leftWidthPx: 0,
      gapPx: contentWidth,
      rightWidthPx: 0,
    };
  }

  // Recompute exact gap so `usableLeftW + gapPx + usableRightW === contentWidth`
  const effectiveObsLeft = usableLeftW;
  const effectiveObsRight =
    usableRightW > 0 ? combinedObsRight : contentWidth;
  const gapPx = Math.max(0, effectiveObsRight - effectiveObsLeft);

  return {
    kind: 'split',
    leftWidthPx: usableLeftW,
    gapPx,
    rightWidthPx: usableRightW,
  };
}

export interface WarpedLineSegment {
  /** Start char offset in slice.sliceText */
  start: number;
  /** End char offset in slice.sliceText */
  end: number;
  /** Text rendered on the left of the obstacle (or full line when `gapPx === 0`) */
  leftText: string;
  /** Text rendered on the right of the obstacle (when obstacle splits the line or sits on left) */
  rightText: string;
  leftWidthPx: number;
  gapPx: number;
  rightWidthPx: number;
  isBlockedLine: boolean;
}

let sharedMeasureCtx: CanvasRenderingContext2D | null = null;

export function measureTextWidthInFont(
  text: string,
  fontCss: string | undefined,
  fallbackPxPerChar: number
): number {
  if (!text) return 0;
  if (typeof document !== 'undefined' && fontCss) {
    try {
      if (!sharedMeasureCtx) {
        const c = document.createElement('canvas');
        sharedMeasureCtx = c.getContext('2d');
      }
      if (sharedMeasureCtx) {
        sharedMeasureCtx.font = fontCss;
        return sharedMeasureCtx.measureText(text).width;
      }
    } catch {
      // Fallback to character estimate
    }
  }
  return text.length * fallbackPxPerChar;
}

/**
 * Takes a slice's text (`sliceText`) and lays it out line-by-line starting at vertical
 * coordinate `sliceStartY` on the page, wrapping words around any `'wrap'` or `'top-bottom'`
 * attachments on that page!
 * - If an attachment is in the middle of the page (like the yellow car reference image),
 *   words flow on the left (`leftText`) up to `leftWidthPx`, jump across `gapPx` (the contour + padding),
 *   and continue on the right (`rightText`) up to `rightWidthPx` on the exact same line!
 */
export function layoutSliceLinesWithContourWrap(
  sliceText: string,
  sliceStartY: number,
  lineHeightPx: number,
  contentWidth: number,
  baseCharsPerLine: number,
  pageAttachments: SceneAttachment[],
  firstLineIndentPx = 0,
  fontCss?: string
): WarpedLineSegment[] {
  const activeWrapAttachments = pageAttachments.filter(
    (a) => a.wrapMode === 'wrap' || a.wrapMode === 'top-bottom'
  );
  if (activeWrapAttachments.length === 0 || sliceText.length === 0) {
    return [];
  }

  const pxPerChar = contentWidth / Math.max(24, baseCharsPerLine);
  const result: WarpedLineSegment[] = [];
  let cursor = 0;
  let lineIndex = 0;
  const maxSafetyLines = 160;

  /**
   * Helper to pull words from `sliceText` starting at `fromIdx` that fit within `widthPx`
   */
  const takeChunkForWidth = (fromIdx: number, widthPx: number): number => {
    if (fromIdx >= sliceText.length || widthPx <= 0) return fromIdx;
    const targetMaxWidth = Math.max(18, widthPx - 4);
    const maxCharsEstimate = Math.max(4, Math.ceil((widthPx / pxPerChar) * 1.35));
    let i = fromIdx;

    while (i < sliceText.length && i - fromIdx < maxCharsEstimate) {
      if (sliceText[i] === '\n') {
        return i + 1;
      }
      const nextSlice = sliceText.slice(fromIdx, i + 1);
      const measuredW = measureTextWidthInFont(nextSlice, fontCss, pxPerChar);
      if (measuredW > targetMaxWidth) {
        break;
      }
      i++;
    }

    if (i >= sliceText.length) {
      return sliceText.length;
    }

    // Backtrack to last word boundary (space/tab) if available so words aren't split mid-word
    let wrapAt = -1;
    for (let k = i; k > fromIdx + Math.max(1, Math.floor((i - fromIdx) * 0.3)); k--) {
      if (sliceText[k - 1] === ' ' || sliceText[k - 1] === '\t') {
        wrapAt = k;
        break;
      }
    }

    if (wrapAt !== -1) {
      return wrapAt;
    }

    return Math.max(fromIdx + 1, i);
  };

  while (cursor < sliceText.length && lineIndex < maxSafetyLines) {
    const lineTopY = sliceStartY + lineIndex * lineHeightPx;
    const lineBottomY = lineTopY + lineHeightPx;
    const geom = computeLineWrapGeometry(
      lineTopY,
      lineBottomY,
      contentWidth,
      activeWrapAttachments
    );

    if (geom.kind === 'blocked-full') {
      result.push({
        start: cursor,
        end: cursor,
        leftText: '',
        rightText: '',
        leftWidthPx: 0,
        gapPx: contentWidth,
        rightWidthPx: 0,
        isBlockedLine: true,
      });
      lineIndex++;
      continue;
    }

    if (geom.kind === 'none') {
      const effectiveW =
        lineIndex === 0
          ? Math.max(60, contentWidth - firstLineIndentPx)
          : contentWidth;
      const nextCursor = takeChunkForWidth(cursor, effectiveW);
      result.push({
        start: cursor,
        end: nextCursor,
        leftText: sliceText.slice(cursor, nextCursor),
        rightText: '',
        leftWidthPx: contentWidth,
        gapPx: 0,
        rightWidthPx: 0,
        isBlockedLine: false,
      });
      cursor = nextCursor;
      lineIndex++;
      continue;
    }

    // geom.kind === 'split' (Contour or Square Wrap around image!)
    const effectiveLeftW =
      lineIndex === 0 && geom.leftWidthPx > 0
        ? Math.max(0, geom.leftWidthPx - firstLineIndentPx)
        : geom.leftWidthPx;

    let afterLeft = cursor;
    if (effectiveLeftW >= 40) {
      afterLeft = takeChunkForWidth(cursor, effectiveLeftW);
    }

    const leftText = sliceText.slice(cursor, afterLeft);

    let afterRight = afterLeft;
    if (
      geom.rightWidthPx >= 40 &&
      afterLeft < sliceText.length &&
      !leftText.endsWith('\n')
    ) {
      afterRight = takeChunkForWidth(afterLeft, geom.rightWidthPx);
    }

    const rightText = sliceText.slice(afterLeft, afterRight);

    // Ensure progress if both columns were too narrow for a long unbroken token
    if (afterRight === cursor && cursor < sliceText.length) {
      afterRight = Math.min(sliceText.length, cursor + 6);
    }

    result.push({
      start: cursor,
      end: afterRight,
      leftText,
      rightText,
      leftWidthPx: geom.leftWidthPx,
      gapPx: geom.gapPx,
      rightWidthPx: geom.rightWidthPx,
      isBlockedLine: false,
    });

    cursor = afterRight;
    lineIndex++;
  }

  return result;
}

/**
 * Builds SVG polygon points (`x,y x,y ...`) in image-local coordinates `[0..width, 0..height]`
 * representing the detected alpha silhouette contour (or straight rectangle) for visual inspection.
 */
export function buildContourSvgPolygonPoints(att: SceneAttachment): string {
  if (
    att.contourMode === 'square' ||
    !att.isTransparentPng ||
    !att.contourSlices ||
    att.contourSlices.length === 0
  ) {
    return `0,0 ${att.width},0 ${att.width},${att.height} 0,${att.height}`;
  }

  const n = att.contourSlices.length;
  const leftPts: string[] = [];
  const rightPts: string[] = [];

  for (let i = 0; i < n; i++) {
    const s = att.contourSlices[i];
    if (s.isEmpty) continue;
    const y = Math.round(((i + 0.5) / n) * att.height);
    const lx = Math.round(s.leftRatio * att.width);
    const rx = Math.round(s.rightRatio * att.width);
    leftPts.push(`${lx},${y}`);
    rightPts.unshift(`${rx},${y}`);
  }

  if (leftPts.length === 0) {
    return `0,0 ${att.width},0 ${att.width},${att.height} 0,${att.height}`;
  }

  return [...leftPts, ...rightPts].join(' ');
}

/**
 * Builds a CSS `polygon(...)` string in percentage coordinates for `clip-path`
 * so the interactive mouse hit-target of a transparent PNG matches its actual non-transparent contour,
 * allowing clicks in the transparent corners (where wrapped text sits) to pass straight through to the text!
 */
export function buildCssClipPolygon(att: SceneAttachment): string | undefined {
  if (
    att.contourMode === 'square' ||
    !att.isTransparentPng ||
    !att.contourSlices ||
    att.contourSlices.length === 0
  ) {
    return undefined;
  }

  const n = att.contourSlices.length;
  const leftPts: string[] = [];
  const rightPts: string[] = [];

  for (let i = 0; i < n; i++) {
    const s = att.contourSlices[i];
    if (s.isEmpty) continue;
    const yPct = (((i + 0.5) / n) * 100).toFixed(1);
    const lPct = (Math.max(0, s.leftRatio * 100 - 2)).toFixed(1);
    const rPct = (Math.min(100, s.rightRatio * 100 + 2)).toFixed(1);
    leftPts.push(`${lPct}% ${yPct}%`);
    rightPts.unshift(`${rPct}% ${yPct}%`);
  }

  if (leftPts.length < 2) return undefined;
  return `polygon(${[...leftPts, ...rightPts].join(', ')})`;
}

