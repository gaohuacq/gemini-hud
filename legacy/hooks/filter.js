import fs from 'fs';
import net from 'net';
import { spawn } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function log(msg) {
  try { fs.appendFileSync('/Users/gaohua/.gemini/tmp/gemini-hud/hud-debug.log', `[${new Date().toISOString()}] FILTER: ${msg}\n`); } catch(e) {}
}

const SOCKET_PATH = '/Users/gaohua/.gemini/tmp/gemini-hud/gemini-custom-hud.sock';
const type = process.argv[2]; // before, after, notification, agent-before, agent-after

log(`Invoked with type: ${type}`);

// 从 stdin 读取 Gemini CLI 传递的 JSON 数据
let inputData = '';
try {
  inputData = fs.readFileSync(0, 'utf8');
} catch (e) {}

const NOISE_TOOLS = ['read_file', 'list_directory', 'grep_search', 'glob', 'list_background_processes', 'read_background_output'];

let payload = { type };

if (type === 'before') {
  try {
    const data = JSON.parse(inputData);
    const toolName = data.tool_call?.name || '未知工具';
    if (NOISE_TOOLS.includes(toolName)) {
      payload.state = { action: `正在分析代码/文件 (${toolName})...`, isNoise: true };
    } else {
      payload.state = { action: `执行工具: ${toolName}`, isNoise: false, startTime: Date.now() };
    }
  } catch (e) {}
} else if (type === 'agent-before') {
  payload.state = { action: `思考中...`, isNoise: false, startTime: Date.now() };
} else if (type === 'agent-after') {
  payload.state = { action: `等待用户输入`, isNoise: false, startTime: 0 };
} else if (type === 'notification') {
  try {
    const data = JSON.parse(inputData);
    payload.state = { notification: data.message || '系统通知' };
  } catch (e) {}
}

function getTerminalSize() {
  try {
    const out = require('child_process').execSync('stty size </dev/tty 2>/dev/null', {
      encoding: 'utf8',
      timeout: 500,
    }).trim();
    const parts = out.split(' ');
    const r = parseInt(parts[0], 10);
    const c = parseInt(parts[1], 10);
    if (r > 4 && c > 20) return { rows: r, cols: c };
  } catch (e) {}
  return { rows: 24, cols: 80 };
}

const termSize = getTerminalSize();
payload._termCols = termSize.cols;
payload._termRows = termSize.rows;

log(`Sending payload: ${JSON.stringify(payload)}`);

async function sendPayload() {
  if (!fs.existsSync(SOCKET_PATH)) {
    log('Socket not found in filter.js, spawning daemon');
    const daemonPath = path.join(__dirname, '..', 'daemon.js');
    const child = spawn('node', [daemonPath], {
      detached: true,
      stdio: 'ignore'
    });
    child.unref();

    // Wait up to 1 second for socket
    for (let i = 0; i < 10; i++) {
      await new Promise(r => setTimeout(r, 100));
      if (fs.existsSync(SOCKET_PATH)) break;
    }
  }

  return new Promise((resolve) => {
    let reply = '';
    const client = net.createConnection(SOCKET_PATH, () => {
      client.write(JSON.stringify(payload));
      client.end();
    });
    
    client.on('data', (d) => { reply += d.toString(); });
    
    client.on('end', () => {
      try {
        const res = JSON.parse(reply);
        if (res.action === 'render' && res.seq) {
          try {
            fs.writeFileSync('/dev/tty', res.seq);
          } catch (e) {
            process.stderr.write(res.seq);
          }
        }
      } catch (e) {}
      resolve();
    });
    
    client.on('error', (e) => { 
      log(`Error sending payload: ${e.message}`); 
      resolve();
    });

    setTimeout(resolve, 500); // 500ms timeout
  });
}

sendPayload();
