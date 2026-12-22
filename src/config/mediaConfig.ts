export const IMAGE_GENERATION_ENABLED = false;

export const PHOTO_UPLOAD_ENABLED = true;

export const MAX_PHOTO_MB = 5;

export const MAX_PHOTOS_PER_MESSAGE = 3;

export const PHOTO_MAX_DIMENSION_PX = 1280;

export const PHOTO_RETENTION_DAYS = 7;

export const PHOTO_VISION_TOKEN_COST = 600;

export const ALLOWED_PHOTO_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

export type AllowedPhotoMimeType = (typeof ALLOWED_PHOTO_MIME_TYPES)[number];

export const IMAGE_CREATION_DISABLED_MESSAGE =
  "Image creation isn't available right now. I can still help with questions and text.";
