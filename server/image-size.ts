import { z } from "zod";

export const imageRatio = z.enum(["3:4", "1:1", "16:9"]);
export type ImageRatio = z.infer<typeof imageRatio>;
export const imageSizes = {
  "3:4": { width: 1080, height: 1440 },
  "1:1": { width: 1080, height: 1080 },
  "16:9": { width: 1536, height: 864 },
} as const;
