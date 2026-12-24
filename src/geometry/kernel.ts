import Module, { type ManifoldToplevel } from 'manifold-3d';

let instance: ManifoldToplevel | undefined;
let loading: Promise<void> | undefined;

export function initKernel(): Promise<void> {
  loading ??= Module().then((module) => {
    module.setup();
    instance = module;
  });
  return loading;
}

type Own = <D extends { delete(): void }>(object: D) => D;

export function scoped<T>(use: (own: Own) => T): T {
  const owned: { delete(): void }[] = [];
  try {
    return use((object) => {
      owned.push(object);
      return object;
    });
  } finally {
    for (const object of owned) object.delete();
  }
}

export function kernel(): ManifoldToplevel {
  if (!instance) throw new Error('Geometry kernel is not initialised: await initKernel() first');
  return instance;
}
