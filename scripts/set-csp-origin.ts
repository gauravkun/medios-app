// Fill the API origin into dist/_headers after `expo export`, so the Content-Security-Policy always
// allows exactly the API that EXPO_PUBLIC_BACKEND_URL points at (public/_headers holds a placeholder).
import { readFileSync, writeFileSync } from "node:fs";

const PLACEHOLDER = "__API_ORIGIN__";
const file = "dist/_headers";
const backend = process.env.EXPO_PUBLIC_BACKEND_URL;
if (!backend) throw new Error("Missing EXPO_PUBLIC_BACKEND_URL; cannot set the API origin in the CSP.");

const origin = new URL(backend).origin;
const text = readFileSync(file, "utf8");
if (!text.includes(PLACEHOLDER)) throw new Error(`${file} has no ${PLACEHOLDER} placeholder.`);
writeFileSync(file, text.replaceAll(PLACEHOLDER, origin));
console.log(`CSP: API origin set to ${origin}`);
