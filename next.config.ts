import type { NextConfig } from "next";

const sharpRuntimeFiles = [
  "./node_modules/@img/sharp-linux-x64/lib/*.node",
  "./node_modules/@img/sharp-libvips-linux-x64/lib/*.so*",
];

const nextConfig: NextConfig = {
  outputFileTracingIncludes: {
    "/api/production/sheet": [...sharpRuntimeFiles,"./assets/trade-documents/NotoSansSC-Regular.ttf"],
    "/api/catalog/**": sharpRuntimeFiles,
    "/api/catalog/factory/pdf": [
      "./assets/fonts/*",
      "./assets/textures/*",
      "./assets/trade-documents/NotoSansSC-Regular.ttf",
    ],
    "/api/share/*/image": sharpRuntimeFiles,
    "/api/share/*/pdf": [
      ...sharpRuntimeFiles,
      "./assets/fonts/*",
      "./assets/textures/*",
      "./assets/trade-documents/NotoSansSC-Regular.ttf",
    ],
    "/api/catalog/factory/fonts": ["./assets/fonts/*"],
    "/api/catalog/factory/textures": ["./assets/textures/*"],
    "/api/trade-documents/assets": sharpRuntimeFiles,
    "/api/orders/*/attachments": sharpRuntimeFiles,
    "/api/ai/ocr-waybill": sharpRuntimeFiles,
    "/api/trade-documents/*/pdf": ["./assets/trade-documents/**/*"],
    "/api/trade-documents/*/issue": ["./assets/trade-documents/**/*"],
  },
  turbopack: {
    root: process.cwd(),
  },
};

export default nextConfig;
