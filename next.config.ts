import type { NextConfig } from "next";

const config: NextConfig = {
  serverExternalPackages: ["ffmpeg-static", "@prisma/adapter-pg", "pg"],
  outputFileTracingIncludes: {
    "/api/**": ["./skills/**/*", "./knowledge/**/*", "./prompts/**/*", "./assets/**/*", "./public/mock/**/*", "./node_modules/ffmpeg-static/ffmpeg"],
  },
};
export default config;
