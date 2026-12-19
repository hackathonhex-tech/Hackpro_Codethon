import fs from 'fs';
import path from 'path';

export default async function globalTeardown() {
  const dataDir = path.resolve(process.cwd(), 'data');
  try {
    if (fs.existsSync(dataDir)) {
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  } catch {}
}
