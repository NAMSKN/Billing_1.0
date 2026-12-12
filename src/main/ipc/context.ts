import type { Application } from '../app/composition';
import type { Logger } from '../logger';
import type { AppPaths } from '../paths';
import type { Handle } from './handle';

/** What every handler group needs. Built once in registerIpcHandlers. */
export interface IpcContext {
  application: Application;
  handle: Handle;
  log: Logger;
  paths: AppPaths;
}
