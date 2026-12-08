import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const envFile = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.env');

/** Read sightline/.env. A PERCY_TOKEN in that file is used on the next snapshot. Other variables are set only when the shell has not already set them. */
export function loadLocalEnv() {
  let text = '';
  try {
    text = fs.readFileSync(envFile, 'utf8');
  } catch {
    return;
  }
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const split = trimmed.indexOf('=');
    if (split <= 0) continue;
    const key = trimmed.slice(0, split).trim();
    let value = trimmed.slice(split + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    if (key === 'PERCY_TOKEN') {
      if (value) process.env.PERCY_TOKEN = value;
      continue;
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

loadLocalEnv();
