import { randomUUID } from 'node:crypto';
import { createConnection, createServer } from 'node:net';

const hostOwner = Symbol.for('dsh-message-toolbar.retry-owner');

function endpoint(id) {
  const name = 'dsh-mtt-retry-' + id;
  if (process.platform === 'win32') return '\\\\.\\pipe\\' + name;
  if (process.platform === 'linux') return '\0' + name;
  return '/tmp/' + name;
}

// A native generation can outlive the toolbar context that submitted it.
// Keep one lazy, data-free endpoint per host process, including across reloads.
// The OS releases it when the host exits, even if that host's PID is reused.
export function retryOwner() {
  if (process[hostOwner]) return process[hostOwner].ready;
  const id = randomUUID();
  const server = createServer(socket => socket.destroy());
  const ready = new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(endpoint(id), () => {
      server.off('error', reject);
      server.on('error', error => process.emitWarning(error));
      server.unref();
      resolve(id);
    });
  }).catch(error => {
    delete process[hostOwner];
    throw error;
  });
  process[hostOwner] = { id, ready };
  return ready;
}

export async function retryOwnerAlive(id) {
  if (typeof id !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)) return false;
  if (process[hostOwner]?.id === id) return true;
  return new Promise((resolve, reject) => {
    const socket = createConnection(endpoint(id));
    socket.once('connect', () => { socket.destroy(); resolve(true); });
    socket.once('error', error => {
      if (error.code === 'ENOENT' || error.code === 'ECONNREFUSED') resolve(false);
      else reject(error);
    });
    socket.setTimeout(1500, () => socket.destroy(new Error('无法确认其他窗口的重答状态，请稍后重试。')));
  });
}
