import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// 1. Clean previous logs and socket
try { fs.unlinkSync('/Users/gaohua/.gemini/tmp/gemini-hud/hud-debug.log'); } catch (e) {}
try { fs.unlinkSync('/Users/gaohua/.gemini/tmp/gemini-hud/gemini-custom-hud.sock'); } catch (e) {}
try { execSync('pkill -f "node.*daemon.js"'); } catch (e) {}

console.log('--- Sandbox starting ---');

// Send a mock event
try {
  // Pass current TTY to child process so it can print the bar
  execSync(`node ${path.join(__dirname, 'hooks/filter.js')} agent-before`, { stdio: 'inherit' });
  console.log('Sent agent-before event');
} catch(e) {
  console.error('Failed to send event:', e.message);
}

setTimeout(() => {
  // Read log
  console.log('\n--- Daemon Logs ---');
  try {
    console.log(fs.readFileSync('/Users/gaohua/.gemini/tmp/gemini-hud/hud-debug.log', 'utf8'));
  } catch(e) {
    console.error('Could not read debug log.', e.message);
  }
  
  // Cleanup
  try { execSync('pkill -f "node.*daemon.js"'); } catch (e) {}
  console.log('--- Sandbox finished ---');
  process.exit(0);
}, 1500);