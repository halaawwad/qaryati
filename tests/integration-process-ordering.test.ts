import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { it, expect, vi, afterEach } from 'vitest';

const mock = vi.hoisted(() => ({ spawn: vi.fn(), spawnSync: vi.fn() }));
vi.mock('node:child_process', () => mock);
import { runProcess } from '../scripts/integration-process.mjs';
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
it.each(['timeout', 'interrupt'])('%s remains failed even when termination synchronously reports exit zero', async mode => {
  vi.useFakeTimers();
  const child = Object.assign(new EventEmitter(), { pid: 12345, stdout: new PassThrough(), stderr: new PassThrough(), unref: vi.fn() });
  mock.spawn.mockReturnValue(child);
  // Simulate the exact dangerous ordering deterministically on either OS.
  const terminate = () => { child.emit('close', 0); return { status: 0 }; };
  mock.spawnSync.mockImplementation(terminate);
  vi.spyOn(process, 'kill').mockImplementation(() => { terminate(); return true; });
  const controller = new AbortController();
  const remove = vi.spyOn(controller.signal, 'removeEventListener');
  const outcome = runProcess('fixture', [], { env: {}, cwd: process.cwd(), timeout: 100, signal: controller.signal }).catch((error: Error) => error);
  if (mode === 'timeout') await vi.advanceTimersByTimeAsync(100); else controller.abort();
  expect((await outcome).message).toContain(mode === 'timeout' ? 'timed out' : 'interrupted');
  expect(remove).toHaveBeenCalledWith('abort', expect.any(Function));
  expect(vi.getTimerCount()).toBe(0);
  expect(child.stdout.destroyed).toBe(true); expect(child.stderr.destroyed).toBe(true);
});
