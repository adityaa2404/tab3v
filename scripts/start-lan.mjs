import { spawn } from 'node:child_process';
import { isIPv4 } from 'node:net';
import { networkInterfaces } from 'node:os';
import { createRequire } from 'node:module';

const [address, port = '3000', ...extra] = process.argv.slice(2);
const assigned = Object.values(networkInterfaces()).flat()
  .some((network) => network && !network.internal && network.address === address);
const privateRange = /^(10\.|172\.(1[6-9]|2[0-9]|3[01])\.|192\.168\.)/;

if (!isIPv4(address || '') || !privateRange.test(address) || !assigned ||
    !/^\d{1,5}$/.test(port) || Number(port) < 1024 || Number(port) > 65535 || extra.length) {
  console.error('Usage: npm run start:lan -- <local private IPv4 address> [port from 1024 to 65535]');
  process.exit(1);
}

const next = createRequire(import.meta.url).resolve('next/dist/bin/next');
const child = spawn(process.execPath, [next, 'start', '-H', address, '-p', String(Number(port))], {
  stdio: 'inherit',
  env: {
    ...process.env,
    APP_ALLOW_INSECURE_LAN: 'true',
    APP_ALLOWED_HOSTS: address + ':' + Number(port),
    APP_ENABLE_DIAGNOSTIC_REPORTS: 'true',
  },
});
child.on('error', (error) => {
  console.error(error.message);
  process.exitCode = 1;
});
child.on('exit', (code) => {
  process.exitCode = code ?? 1;
});
