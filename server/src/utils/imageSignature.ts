/**
 * Trust the file bytes, not the Content-Type the browser sent.
 * JPEG, PNG, and WebP are the only formats product uploads accept.
 */
export const isAllowedImage = (buf: Buffer): boolean => {
  if (buf.length < 12) return false;
  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isPng =
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  const isWebp =
    buf.toString("ascii", 0, 4) === "RIFF" &&
    buf.toString("ascii", 8, 12) === "WEBP";
  return isJpeg || isPng || isWebp;
};
