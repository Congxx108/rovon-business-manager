import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingIncludes: {
    "/api/catalog/**": [
      "./node_modules/@img/sharp-linux-x64/lib/*.node",
      "./node_modules/@img/sharp-libvips-linux-x64/lib/*.so*",
    ],
    "/api/catalog/factory/pdf": [
      "./assets/fonts/*",
      "./assets/textures/*",
      "./assets/trade-documents/NotoSansSC-Regular.ttf",
    ],
    "/api/share/*/image": [
      "./node_modules/@img/sharp-linux-x64/lib/*.node",
      "./node_modules/@img/sharp-libvips-linux-x64/lib/*.so*",
    ],
    "/api/share/*/pdf": [
      "./node_modules/@img/sharp-linux-x64/lib/*.node",
      "./node_modules/@img/sharp-libvips-linux-x64/lib/*.so*",
      "./assets/fonts/*",
      "./assets/textures/*",
      "./assets/trade-documents/NotoSansSC-Regular.ttf",
    ],
    "/api/catalog/factory/fonts": ["./assets/fonts/*"],
    "/api/catalog/factory/textures": ["./assets/textures/*"],
    "/api/trade-documents/assets": [
      "./node_modules/@img/sharp-linux-x64/lib/*.node",
      "./node_modules/@img/sharp-libvips-linux-x64/lib/*.so*",
    ],
    "/api/trade-documents/*/pdf": ["./assets/trade-documents/**/*"],
    "/api/trade-documents/*/issue": ["./assets/trade-documents/**/*"],
  },
  turbopack: {
    root: process.cwd(),
  },
};

export default nextConfig;
