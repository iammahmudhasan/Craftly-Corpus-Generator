#!/usr/bin/env node
// Checks that the hosts members and archives go through accept the post-quantum key exchange
// X25519MLKEM768 (docs/decisions/0024). The connection is offered nothing else, so it opens only
// if the host supports it. Needs Node with OpenSSL 3.5 or newer (Node 24).
import tls from 'node:tls';

const GROUP = 'X25519MLKEM768';
const HOSTS = (process.env.PQ_HOSTS || 'workspace.craftlyrobot.com vtvxsofkpbtreuzprfxg.supabase.co ac171a69bffba431850c5d079156a562.r2.cloudflarestorage.com').split(' ');

const check = (host) =>
  new Promise((resolve) => {
    const done = (ok, detail) => {
      socket.destroy();
      console.log(`${ok ? 'ok  ' : 'FAIL'} ${host} ${detail}`);
      resolve(ok);
    };
    const socket = tls.connect({ host, port: 443, servername: host, ecdhCurve: GROUP, minVersion: 'TLSv1.3', timeout: 15_000 }, () => done(true, `${socket.getProtocol()} ${GROUP}`));
    socket.on('error', (e) => done(false, e.message));
    socket.on('timeout', () => done(false, 'timeout'));
  });

const results = await Promise.all(HOSTS.map(check));
process.exitCode = results.every(Boolean) ? 0 : 1;
