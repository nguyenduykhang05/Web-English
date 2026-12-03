import { spawn, execSync } from 'child_process';
import { existsSync, readFileSync } from 'fs';
import path from 'path';

function readApiPort() {
  const envPort = Number(process.env.PORT);
  if (Number.isFinite(envPort) && envPort > 0) return envPort;
  const envFile = path.join(process.cwd(), '.env');
  if (existsSync(envFile)) {
    const raw = readFileSync(envFile, 'utf8');
    const match = raw.match(/^\s*PORT\s*=\s*(\d+)\s*$/m);
    if (match) {
      const parsed = Number(match[1]);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
  }
  return 4000;
}

function prefixStream(stream, label, target) {
  if (!stream) return;
  let buffer = '';
  stream.on('data', (chunk) => {
    buffer += chunk.toString();
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      target.write(`[${label}] ${line}\n`);
    }
  });
  stream.on('end', () => {
    if (buffer.length > 0) {
      target.write(`[${label}] ${buffer}\n`);
    }
  });
}

function killTree(child) {
  if (!child || !child.pid || child.killed) return;
  if (process.platform === 'win32') {
    try {
      execSync(`taskkill /pid ${child.pid} /T /F`, { stdio: 'ignore' });
      return;
    } catch {
      // fall back to standard kill
    }
  }
  try {
    child.kill('SIGTERM');
  } catch {
    // ignore already-exited child
  }
}

async function waitForApiReady(port, apiChild, timeoutMs = 60000) {
  const deadline = Date.now() + timeoutMs;
  const healthUrl = `http://127.0.0.1:${port}/health`;

  while (Date.now() < deadline) {
    if (apiChild.exitCode !== null) {
      return false;
    }
    try {
      const res = await fetch(healthUrl, { signal: AbortSignal.timeout(1000) });
      if (res.ok) return true;
    } catch {
      // API still booting
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

function spawnNpmScript(scriptName) {
  if (process.platform === 'win32') {
    return spawn('cmd.exe', ['/d', '/s', '/c', `npm run ${scriptName}`], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  }
  return spawn('npm', ['run', scriptName], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

async function main() {
  const apiPort = readApiPort();
  let shuttingDown = false;
  let webChild = null;

  const apiChild = spawnNpmScript('dev:api');
  prefixStream(apiChild.stdout, '0', process.stdout);
  prefixStream(apiChild.stderr, '0', process.stderr);

  const shutdown = (code = 0) => {
    if (shuttingDown) return;
    shuttingDown = true;
    killTree(webChild);
    killTree(apiChild);
    process.exit(code);
  };

  process.on('SIGINT', () => shutdown(0));
  process.on('SIGTERM', () => shutdown(0));

  apiChild.on('exit', (code) => {
    if (!shuttingDown) {
      console.error(`[0] API process exited with code ${code ?? 1}`);
      shutdown(code ?? 1);
    }
  });

  const apiReady = await waitForApiReady(apiPort, apiChild);
  if (shuttingDown) return;
  if (!apiReady) {
    console.error(`[0] API did not become ready on http://127.0.0.1:${apiPort}/health`);
    shutdown(1);
    return;
  }

  webChild = spawnNpmScript('dev:web');
  prefixStream(webChild.stdout, '1', process.stdout);
  prefixStream(webChild.stderr, '1', process.stderr);

  webChild.on('exit', (code) => {
    if (!shuttingDown) {
      console.error(`[1] Web process exited with code ${code ?? 0}`);
      shutdown(code ?? 0);
    }
  });
}

void main();
