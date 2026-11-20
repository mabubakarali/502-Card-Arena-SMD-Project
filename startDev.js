import { spawn } from 'node:child_process';

const expoArgs = process.argv.slice(2);
const port = Number(process.env.ROOM_SERVER_PORT || 3210);
const children = [];
let shuttingDown = false;

function launch(args) {
  const child = spawn(process.execPath, args, { stdio: 'inherit', env: process.env });
  children.push(child);
  child.on('error', error => console.error(`Could not start ${args.join(' ')}: ${error.message}`));
  return child;
}

function stopAll(signal = 'SIGTERM') {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) if (child.exitCode === null && !child.killed) child.kill(signal);
}

process.on('SIGINT', () => stopAll('SIGINT'));
process.on('SIGTERM', () => stopAll('SIGTERM'));

async function hasRoomServer() {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(900) });
    const data = await response.json();
    return response.ok && data.ok === true && data.service === '502-room-server';
  } catch {
    return false;
  }
}

async function waitForRoomServer(server) {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    if (await hasRoomServer()) return true;
    if (server.exitCode !== null) return false;
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  return false;
}

async function start() {
  if (await hasRoomServer()) {
    console.log(`Reusing the 502 room server already running on port ${port}.`);
  } else {
    const server = launch(['roomServer.js']);
    const ready = await waitForRoomServer(server);
    if (!ready) {
      console.error(`Could not start the 502 room server on port ${port}. If another app owns this port, stop it or set ROOM_SERVER_PORT to a free port and update the room server address in the app.`);
      stopAll();
      process.exitCode = 1;
      return;
    }
  }

  const expo = launch(['node_modules/expo/bin/cli', 'start', ...expoArgs]);
  expo.on('exit', () => stopAll());
}

start().catch(error => {
  console.error(`Startup failed: ${error.message}`);
  stopAll();
  process.exitCode = 1;
});
