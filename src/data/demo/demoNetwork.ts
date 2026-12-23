import type { Repository } from '../repository';
import { friendlyError } from '../supabase/errors';

/**
 * A bad network in the demo, to see what people see then:
 *   localStorage.setItem('demo.net', 'off')    nothing gets through
 *   localStorage.setItem('demo.net', 'slow')   everything takes four seconds more
 */
export function withDemoNetwork(repo: Repository): Repository {
  const net = () => globalThis.localStorage?.getItem('demo.net') ?? null;
  return new Proxy(repo, {
    get(target, key) {
      const value = Reflect.get(target, key) as unknown;
      if (typeof value !== 'function' || key === 'onAuthChange') return value;
      return (...args: unknown[]) => {
        const mode = net();
        const run = () => (value as (...a: unknown[]) => unknown).apply(target, args);
        if (mode === 'off') return new Promise((_, no) => setTimeout(() => no(new Error(friendlyError('TypeError: Network request failed'))), 300));
        return mode === 'slow' ? new Promise((r) => setTimeout(r, 4000)).then(run) : run();
      };
    },
  });
}
