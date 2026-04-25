import { spawn } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';

function log(msg) {
  try { fs.appendFileSync('/Users/gaohua/.gemini/tmp/gemini-hud/hud-debug.log', `[${new Date().toISOString()}] LAUNCHER: ${msg}\n`); } catch(e) {}
}

log('launcher.js invoked');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SOCKET_PATH = '/Users/gaohua/.gemini/tmp/gemini-hud/gemini-custom-hud.sock';

if (!fs.existsSync(SOCKET_PATH)) {
  log('Socket not found, spawning daemon');
  const child = spawn('node', [path.join(__dirname, 'daemon.js')], {
    detached: true,
    stdio: 'ignore'
  });
  child.unref();
  log('Daemon spawned');
} else {
  log('Socket exists, daemon already running');
}

console.log(JSON.stringify({ status: "Daemon ensured" }));
