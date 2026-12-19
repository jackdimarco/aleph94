export interface FittedViewport {
  readonly width: number;
  readonly height: number;
}

export function computeFittedViewport(
  stageWidth: number,
  stageHeight: number,
  bufferWidth: number,
  bufferHeight: number,
  paddingPx: number = 0,
  maxHeight?: number,
): FittedViewport {
  const usableWidth = Math.max(0, stageWidth - paddingPx * 2);
  const paddedHeight = Math.max(0, stageHeight - paddingPx * 2);
  const usableHeight =
    maxHeight !== undefined && maxHeight > 0
      ? Math.min(paddedHeight, maxHeight)
      : paddedHeight;

  if (
    usableWidth <= 0 ||
    usableHeight <= 0 ||
    bufferWidth <= 0 ||
    bufferHeight <= 0
  ) {
    return { width: Math.max(0, bufferWidth), height: Math.max(0, bufferHeight) };
  }

  const stageAspect = usableWidth / usableHeight;
  const bufferAspect = bufferWidth / bufferHeight;

  if (stageAspect >= bufferAspect) {
    const height = Math.floor(usableHeight);
    const width = Math.floor(height * bufferAspect);
    return { width, height };
  }

  const width = Math.floor(usableWidth);
  const height = Math.floor(width / bufferAspect);
  return { width, height };
}
