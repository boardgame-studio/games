/** The images of the game by their IDs. Those that could not load are missing. */
export type Images = ReadonlyMap<string, HTMLImageElement>;

/** Loads every image first, so that the cards can be drawn at once. */
export async function loadImages(
  assets: Readonly<Record<string, string>>,
  onError: (id: string) => void,
): Promise<Images> {
  const images = new Map<string, HTMLImageElement>();
  await Promise.all(
    Object.entries(assets).map(async ([id, url]) => {
      const image = new Image();
      image.src = url;
      try {
        await image.decode();
        images.set(id, image);
      } catch {
        onError(id);
      }
    }),
  );
  return images;
}

/** Draws an image into a box of a canvas, or returns `false` when it has no size to draw. */
export function drawImage(
  context: CanvasRenderingContext2D,
  image: HTMLImageElement | undefined,
  width: number,
  height: number,
): boolean {
  if (!image || image.naturalWidth === 0 || image.naturalHeight === 0) return false;
  context.drawImage(image, 0, 0, width, height);
  return true;
}
