// localStorage that never throws. With the browser's storage blocked ("block all cookies") even touching
// localStorage throws, and a throw while the page first draws leaves it blank; here it reads as empty, and
// nothing is remembered.
export const storage = {
  get: (key: string): string | null => { try { return localStorage.getItem(key) } catch { return null } },
  set: (key: string, value: string): void => { try { localStorage.setItem(key, value) } catch { /* blocked or full */ } },
  remove: (key: string): void => { try { localStorage.removeItem(key) } catch { /* blocked */ } },
}
