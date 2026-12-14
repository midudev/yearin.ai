import type { Collector, Data } from "../collector.ts";
import type { FileTask } from "../fsutil.ts";

export interface Provider {
  id: string;
  name: string;
  /** Files to parse in worker threads (logs that can be big). */
  discover?(from: number): FileTask[];
  state?(): any;
  parse?(file: string, c: Collector, state: any): void | Promise<void>;
  /** For agents without log files: is their store on this machine? */
  detect?(): boolean;
  /** Work done on the main thread (SQLite databases, small JSON stores). */
  direct?(c: Collector): Promise<void> | void;
  /** Runs after workers finish, with their merged data (dedupe against caches). */
  post?(c: Collector, merged: Data): Promise<void> | void;
}
