// The production container executes source TypeScript via tsx. Register tsx only inside this worker.
import {tsImport} from 'tsx/esm/api';
await tsImport('./publisher-worker.ts',import.meta.url);
