import { v2 as cloudinary } from "cloudinary";
import { env } from "./env";

cloudinary.config({
  ...(env.cloudinary.enabled && {
    cloud_name: env.cloudinary.cloudName,
    api_key: env.cloudinary.apiKey,
    api_secret: env.cloudinary.apiSecret,
  }),
  secure: true,
});

export { cloudinary };
