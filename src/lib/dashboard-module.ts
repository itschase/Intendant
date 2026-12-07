export class DashboardModuleLoadError extends Error {
  constructor(cause: unknown) {
    super('Dashboard workspace module failed to load', { cause });
  }
}

export async function loadDashboardModule<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load();
  } catch (cause) {
    // React and the browser can both cache a rejected import for this page load.
    throw new DashboardModuleLoadError(cause);
  }
}
