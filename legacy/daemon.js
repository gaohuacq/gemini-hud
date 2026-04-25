import fs from 'fs';
import net from 'net';
import { exec, execSync } from 'child_process';
import chalk from 'chalk';

const SOCKET_PATH = '/Users/gaohua/.gemini/tmp/gemini-hud/gemini-custom-hud.sock';
const HUD_HEIGHT = 4; // Top border, Action, Models, Bottom border
const QUOTA_POLL_INTERVAL = 30000; // 30秒更新一次配额

// 防止递归：如果已经在运行 gemini stats，则不要再次启动
if (process.env.GEMINI_HUD_POLLING) {
  process.exit(0);
}

let modelStats = [
  { name: 'Pro', current: 15, limit: 50, reset: '12m' },
  { name: 'Flash', current: 80, limit: 100, reset: '5m' }
];
let lastQuotaPoll = 0;
let isPolling = false;
let currentState = { action: '准备就绪', isNoise: false, startTime: 0 };

function generateProgressBar(ratio, width = 10) {
  const filledWidth = Math.max(0, Math.min(width, Math.round(ratio * width)));
  const emptyWidth = Math.max(0, width - filledWidth);
  return chalk.green('█'.repeat(filledWidth)) + chalk.gray('░'.repeat(emptyWidth));
}

function pollQuota() {
  if (isPolling) return;
  isPolling = true;
  exec("gemini --extensions '' --output-format json -p '/stats model'", {
    env: { ...process.env, GEMINI_HUD_POLLING: 'true' },
    timeout: 25000
  }, (error, stdout) => {
    isPolling = false;
    if (error) return;
    try {
      const data = JSON.parse(stdout);
      if (data.stats && Array.isArray(data.stats.models)) {
        modelStats = data.stats.models.map(m => ({
          name: m.name,
          current: m.usage || 0,
          limit: m.limit || 1,
          reset: m.reset_time || 'N/A'
        }));
      }
    } catch (e) {}
  });
}

const cachedTermSize = { rows: 24, cols: 80 };

function getTerminalSize() {
  if (cachedTermSize.rows > 4 && cachedTermSize.cols > 20) {
    return { ...cachedTermSize };
  }
  return { rows: 24, cols: 80 };
}

let prevScrollBottom = 0;

function renderHUD() {
  const now = Date.now();
  if (now - lastQuotaPoll > QUOTA_POLL_INTERVAL) {
    pollQuota();
    lastQuotaPoll = now;
  }

  // 计算耗时
  let durationStr = '';
  if (currentState.startTime && !currentState.isNoise) {
    const dur = Math.floor((now - currentState.startTime) / 1000);
    durationStr = `⏱️  ${dur.toString().padStart(2, '0')}s`;
  }

  const modelLine = modelStats.map(m => {
    const ratio = Math.min(m.current / m.limit, 1);
    const color = ratio > 0.8 ? chalk.red : (ratio > 0.5 ? chalk.yellow : chalk.cyan);
    return `${chalk.bold(m.name)} [${generateProgressBar(ratio, 8)}] ${color(m.current)}/${m.limit} (${m.reset})`;
  }).join(' | ');

  const { rows, cols } = getTerminalSize();
  const scrollBottom = Math.max(4, rows - HUD_HEIGHT);
  
  if (scrollBottom < 4) return ''; // 终端太小，不渲染

  const lineChar = '─';
  const topBorder = '╭' + lineChar.repeat(Math.max(0, cols - 2)) + '╮';
  const actionText = (currentState.action || '').substring(0, Math.max(0, cols - 30));
  const middleLine1 = chalk.blue('│ ') + chalk.yellow('⚡ Action: ') + chalk.white(actionText.padEnd(Math.max(0, cols - 30))) + chalk.gray(durationStr.padStart(Math.max(0, Math.min(20, cols - actionText.length - 15)))) + chalk.blue(' │');
  const modelText = modelLine.substring(0, Math.max(0, cols - 14));
  const middleLine2 = chalk.blue('│ ') + chalk.magenta('📊 Models: ') + modelText.padEnd(Math.max(0, cols - 14)) + chalk.blue('│');
  const bottomBorder = '╰' + lineChar.repeat(Math.max(0, cols - 2)) + '╯';

  const bar = [topBorder, middleLine1, middleLine2, bottomBorder];

  let seq = '';
  // 1. 开始终端同步输出 (防止闪烁)
  seq += '\x1b[?2026h'; 
  seq += '\x1b7'; // 2. 保存光标
  seq += '\x1b[?25l'; // 3. 隐藏光标
  
  // 4. 设置滚动区域 (DECSTBM)，保护底部不被滚动冲刷
  seq += `\x1b[1;${scrollBottom}r`;
  
  // 清理终端大小变化留下的残影
  if (prevScrollBottom > 0 && prevScrollBottom < scrollBottom) {
    for (let i = prevScrollBottom + 1; i <= scrollBottom; i++) {
      seq += `\x1b[${i};1H\x1b[2K`;
    }
  }
  prevScrollBottom = scrollBottom;

  // 5. 将 HUD 绘制在滚动区域之外的底部
  for (let i = 0; i < bar.length; i++) {
    const row = scrollBottom + 1 + i;
    seq += `\x1b[${row};1H`; // 移动光标
    seq += '\x1b[2K'; // 清理该行
    seq += bar[i]; // 写入内容
  }

  // 6. 恢复光标状态并结束同步输出
  seq += '\x1b[?25h'; 
  seq += '\x1b8'; 
  seq += '\x1b[?2026l'; 

  return seq;
}

// 确保清理残留的 Socket
if (fs.existsSync(SOCKET_PATH)) {
  try { fs.unlinkSync(SOCKET_PATH); } catch (e) {}
}

const server = net.createServer((socket) => {
  let buf = '';
  socket.on('data', (d) => { buf += d.toString(); });
  socket.on('end', () => {
    try {
      const payload = JSON.parse(buf);
      if (payload._termCols) cachedTermSize.cols = payload._termCols;
      if (payload._termRows) cachedTermSize.rows = payload._termRows;
      
      if (payload.state) {
        currentState = { ...currentState, ...payload.state };
      }
      
      // 返回渲染好的字符串，由客户端负责打印
      const renderedStr = renderHUD();
      socket.write(JSON.stringify({ action: 'render', seq: renderedStr }));
    } catch (e) {}
  });
  socket.on('error', () => {});
});

server.listen(SOCKET_PATH);

// 保持进程存活的自动清理
const IDLE_TIMEOUT_MS = 10 * 60 * 1000;
let idleTimer;

function resetIdleTimer() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (fs.existsSync(SOCKET_PATH)) {
      try { fs.unlinkSync(SOCKET_PATH); } catch (e) {}
    }
    process.exit(0);
  }, IDLE_TIMEOUT_MS);
}
resetIdleTimer();

function cleanup() {
  if (fs.existsSync(SOCKET_PATH)) {
    try { fs.unlinkSync(SOCKET_PATH); } catch (e) {}
  }
  process.exit();
}

process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);
process.on('exit', cleanup);
process.on('uncaughtException', cleanup);
