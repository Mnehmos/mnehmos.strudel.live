declare module "@strudel/web" {
  export interface InitStrudelOptions {
    miniAllStrings?: boolean;
    prebake?: () => Promise<void> | void;
    [k: string]: unknown;
  }
  export function initStrudel(options?: InitStrudelOptions): Promise<unknown>;
  export function evaluate(code: string, autoplay?: boolean): Promise<unknown>;
  export function hush(): void;
  export function samples(source: string | Record<string, unknown>, baseUrl?: string): Promise<unknown>;
  export function getAudioContext(): AudioContext;
}
