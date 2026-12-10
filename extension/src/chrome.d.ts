/**
 * The few chrome.* APIs the extension uses, typed by hand.
 *
 * @types/chrome is not installed in this repository and the build must not
 * add packages, so only what extension/src calls is declared here (promise
 * forms, Manifest V3). Add to it when a new API is used — tsc then checks the
 * call instead of letting `any` through.
 */
declare namespace chrome {
  export interface Event<T extends (...args: any[]) => unknown> {
    addListener(cb: T): void;
    removeListener(cb: T): void;
  }

  export namespace runtime {
    interface MessageSender { id?: string; url?: string; origin?: string; tab?: tabs.Tab }
    const id: string;
    const lastError: { message?: string } | undefined;
    function getURL(path: string): string;
    function getManifest(): { version: string; update_url?: string; name: string };
    const onInstalled: Event<() => void>;
    const onMessageExternal: Event<(msg: unknown, sender: MessageSender, reply: (res: unknown) => void) => boolean | void>;
    const onMessage: Event<(msg: unknown, sender: MessageSender, reply: (res: unknown) => void) => boolean | void>;
    function sendMessage(msg: unknown): Promise<unknown>;
  }

  export namespace sidePanel {
    function setPanelBehavior(b: { openPanelOnActionClick: boolean }): Promise<void>;
  }

  export namespace storage {
    interface Change { oldValue?: unknown; newValue?: unknown }
    interface Area {
      get(keys: string | string[] | null): Promise<Record<string, unknown>>;
      set(items: Record<string, unknown>): Promise<void>;
      remove(keys: string | string[]): Promise<void>;
    }
    const local: Area;
    const onChanged: Event<(changes: Record<string, Change>, area: string) => void>;
  }

  export namespace tabs {
    interface Tab { id?: number; windowId: number; url?: string; pendingUrl?: string; title?: string; active: boolean; status?: string }
    function query(q: { active?: boolean; currentWindow?: boolean; windowId?: number }): Promise<Tab[]>;
    function get(id: number): Promise<Tab>;
    function create(p: { url: string; active?: boolean; windowId?: number }): Promise<Tab>;
    function update(id: number, p: { url?: string; active?: boolean }): Promise<Tab>;
    function captureVisibleTab(windowId: number, o: { format: 'jpeg' | 'png'; quality?: number }): Promise<string>;
    const onUpdated: Event<(id: number, info: { status?: string; url?: string }, tab: Tab) => void>;
    const onActivated: Event<(info: { tabId: number; windowId: number }) => void>;
  }

  export namespace windows {
    const WINDOW_ID_CURRENT: number;
    function update(id: number, p: { focused?: boolean }): Promise<unknown>;
  }

  export namespace scripting {
    interface InjectionResult<T> { result?: T; frameId: number }
    function executeScript<A extends unknown[], R>(i: {
      target: { tabId: number; frameIds?: number[] };
      files?: string[];
      func?: (...args: A) => R;
      args?: A;
    }): Promise<InjectionResult<Awaited<R>>[]>;
  }

  /* `debugger` is a keyword, so it is declared under another name and re-exported (as @types/chrome does). */
  export namespace _debugger {
    interface Debuggee { tabId?: number }
    function attach(t: Debuggee, version: string): Promise<void>;
    function detach(t: Debuggee): Promise<void>;
    function sendCommand<T = unknown>(t: Debuggee, method: string, params?: Record<string, unknown>): Promise<T>;
    const onDetach: Event<(t: Debuggee, reason: string) => void>;
  }
  export { _debugger as debugger };
}
