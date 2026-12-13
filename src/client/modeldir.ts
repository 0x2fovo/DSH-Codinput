/** 每会话模型目录读取（对齐官方 ui-model-selection 的 directoryFor）。 */
import type { HostObservable, ModelCatalog, ModelSelection } from './host-types';
import { stash } from './services';
import { diagDebug } from './diag';

export interface DirectorySnapshot {
  current: ModelSelection | null;
  routable: boolean | null;
  groups: ModelCatalog['groups'];
  failures: readonly { id: string; name: string; message: string }[];
  status: 'idle' | 'loading' | 'ready' | 'selecting' | 'error';
  error: string | null;
  retainedEffort?: string;
}

export interface SessionDirectory {
  store: HostObservable<DirectorySnapshot>;
  load(): Promise<unknown>;
  select(selection: ModelSelection): Promise<void>;
}

export function getSessionDirectory(sessionId: string | undefined): SessionDirectory | null {
  const dir = stash.modelDirectories;
  if (!dir || typeof dir.directoryFor !== 'function' || !sessionId) return null;
  try { return dir.directoryFor<DirectorySnapshot>(sessionId) ?? null; }
  catch (error) { diagDebug('directoryFor failed', error); return null; }
}
