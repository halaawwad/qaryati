import { spawn, spawnSync } from 'node:child_process';
import { join } from 'node:path';

// Separate process groups on POSIX; taskkill's tree operation on Windows.
// This is deliberately scoped to the process created by this invocation.
export function runProcess(command, args, { env, cwd, timeout, signal }) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new Error('Interrupted')); return; }
    const child = spawn(command, args, { cwd, env, shell: false, windowsHide: true,
      detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '', settled = false;
    const append = chunk => { output = (output + chunk).slice(-1000000); };
    child.stdout.on('data', append);
    child.stderr.on('data', append);
    const terminate = () => {
      if (!child.pid) return;
      if (process.platform === 'win32') {
        const result = spawnSync(join(process.env.SystemRoot || 'C:\\Windows', 'System32/taskkill.exe'),
          ['/PID', String(child.pid), '/T', '/F'], { env, windowsHide: true, timeout: 10000, stdio: 'ignore' });
        if (result.error || result.status !== 0) throw new Error('Could not confirm subprocess tree termination');
      } else {
        try { process.kill(-child.pid, 'SIGKILL'); }
        catch (error) { if (error.code !== 'ESRCH') throw error; }
      }
    };
    const finish = (error, stop = false) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      // POSIX also removes remaining group members after a normal leader exit.
      try { if (stop || process.platform !== 'win32') terminate(); }
      catch (failure) { error = new Error(`${error?.message || command}: ${failure.message}`); }
      child.stdout.destroy(); child.stderr.destroy();
      if (error) child.unref();
      if (error) reject(new Error(`${error.message}\n${output}`));
      else resolve(output.trim());
    };
    const abort = () => finish(new Error(`${command} interrupted`), true);
    const timer = setTimeout(() => finish(new Error(`${command} timed out`), true), timeout);
    signal?.addEventListener('abort', abort, { once: true });
    child.on('error', error => finish(new Error(`${command} could not start: ${error.code}`)));
    child.on('close', code => finish(code === 0 ? undefined : new Error(`${command} failed (exit ${code})`)));
  });
}
