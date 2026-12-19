import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const sourceDir = path.join(rootDir, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
const targetDir = path.join(rootDir, 'public', 'mediapipe', 'wasm');

if (!fs.existsSync(sourceDir)) {
  console.warn(`[copy-mediapipe-wasm] Source directory not found: ${sourceDir}`);
  process.exit(0);
}

fs.rmSync(targetDir, { recursive: true, force: true });
fs.mkdirSync(targetDir, { recursive: true });
fs.cpSync(sourceDir, targetDir, { recursive: true });

const files = fs.readdirSync(targetDir);
console.log(`[copy-mediapipe-wasm] Copied ${files.length} files to public/mediapipe/wasm`);
