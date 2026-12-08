import Percy from '@percy/core';
import { createRequire } from 'node:module';
import { percyBuildLink } from '../shared/playbooks.ts';
import { loadLocalEnv } from './env.ts';

const require = createRequire(import.meta.url);
const percySdk = require('@percy/sdk-utils') as {
  percy: { enabled?: boolean | null };
  isPercyEnabled: () => Promise<boolean>;
};

type Owned = { percy: Percy; previousAddress: string | undefined };

let owned: Owned | null = null;

function resetPercyClient() {
  percySdk.percy.enabled = null;
}

/** The agent for this run is up. The public build link arrives when the run finishes. */
export async function percyAgentEnabled() {
  if (!owned) return false;
  resetPercyClient();
  return Boolean(await percySdk.isPercyEnabled());
}

/** True when the snapshot post disabled Percy, which means the agent rejected it. */
export function percyRejectedSnapshot() {
  return percySdk.percy.enabled === false;
}

function addressOf(percy: Percy) {
  const address = (percy as Percy & { address?: () => string | undefined }).address?.();
  if (!address) throw new Error('Percy did not open a local address.');
  return address;
}

async function portBusy(port: number) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/percy/healthcheck`, { signal: AbortSignal.timeout(1000) });
    return response.status > 0;
  } catch {
    return false;
  }
}

function startPercy(token: string, port: number) {
  return new Promise<Percy>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Percy took too long to start.')), 15_000);
    Percy.start({ token, port, loglevel: 'error', deferUploads: true }).then(
      (percy) => {
        clearTimeout(timer);
        resolve(percy);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/** Start a Percy build for this run. A busy or slow Percy does not stop the playbook. */
export async function beginPercyRun() {
  loadLocalEnv();
  const token = process.env.PERCY_TOKEN?.trim();
  if (!token || owned) return false;
  const previousAddress = process.env.PERCY_SERVER_ADDRESS;
  let percy: Percy | null = null;
  let lastError: unknown;
  for (const port of [5338, 5348, 5358]) {
    if (await portBusy(port)) continue;
    try {
      percy = await startPercy(token, port);
      break;
    } catch (error) {
      lastError = error;
    }
  }
  if (!percy) {
    const message = lastError instanceof Error ? lastError.message : 'Percy could not start.';
    console.error(message.replace(token, 'PERCY_TOKEN'));
    return false;
  }
  process.env.PERCY_SERVER_ADDRESS = addressOf(percy);
  resetPercyClient();
  owned = { percy, previousAddress };
  return true;
}

/** Finish the Percy build and leave the Sightline server running. */
export async function finishPercyRun() {
  const current = owned;
  owned = null;
  if (!current) return;
  try {
    await current.percy.stop();
  } catch (error) {
    const token = process.env.PERCY_TOKEN?.trim();
    const message = error instanceof Error ? error.message : 'Percy could not finish the build.';
    console.error(token ? message.replace(token, 'PERCY_TOKEN') : message);
  }
  const build = (current.percy as Percy & { build?: { url?: unknown } }).build;
  const link = percyBuildLink(build?.url) ?? percyBuildLink(await readBuildUrl());
  if (current.previousAddress) process.env.PERCY_SERVER_ADDRESS = current.previousAddress;
  else delete process.env.PERCY_SERVER_ADDRESS;
  resetPercyClient();
  return link;
}

async function readBuildUrl() {
  const address = process.env.PERCY_SERVER_ADDRESS?.trim();
  if (!address) return;
  try {
    const response = await fetch(new URL('/percy/healthcheck', address));
    if (!response.ok) return;
    const body = (await response.json()) as { build?: { url?: unknown } };
    return body.build?.url;
  } catch {
    return;
  }
}
