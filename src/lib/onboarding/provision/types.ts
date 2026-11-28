// The provisioner contract (ONBOARD-11 task 2). Each executor key maps to { check, run }.
// check() comes first, always: "done" means the resource exists AND stored ids prove it is
// ours (adopt, never recreate); "conflict" means something exists that this app didn't
// create (block for a person — never overwrite or delete); "absent" means run() may create.

import type {
  ExecutorKey,
  Onboarding,
  ProvisioningRun,
  RunParams,
  StepResult,
  ToolConnection,
} from '../types';
import type { Outbound } from './http';

export type CheckOutcome =
  | { state: 'done'; result: StepResult }
  | { state: 'absent' }
  | { state: 'conflict'; reason: string };

export interface ProvisionContext {
  onboarding: Onboarding;
  /** The CRM organization's name (the client), for naming things. */
  clientName: string;
  connection: ToolConnection;
  run: ProvisioningRun;
  stepId: string;
  executor: ExecutorKey;
  /** Frozen at Start setup. */
  params: RunParams;
  /** Results of earlier steps in this run, by step id (e.g. the repository created). */
  earlier: Record<string, StepResult>;
  /** This step's results from earlier runs (newest first): stored ids that prove a resource
   * is ours after a re-approval. Never adopt anything by name. */
  previous: StepResult[];
  /** THE only way out (allow-listed hosts, methods and paths; no DELETE). */
  http: Outbound;
  /** Redacting logger: never pass a token, header or request body. */
  log: (message: string) => void;
  /** Epoch ms by which the step must finish (below the lock TTL). */
  deadline: number;
}

export interface Provisioner {
  check(ctx: ProvisionContext): Promise<CheckOutcome>;
  run(ctx: ProvisionContext): Promise<StepResult>;
}

/** Network error, 429 or 5xx: safe to retry, not before `notBefore` (ISO) if given. */
export class RetryableError extends Error {
  readonly notBefore?: string;
  constructor(message: string, notBefore?: string) {
    super(message);
    this.name = 'RetryableError';
    this.notBefore = notBefore;
  }
}

/** Any other 4xx, or a refusal: never retried automatically. */
export class PermanentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PermanentError';
  }
}

/** The client removed the app (uninstalled / revoked): the connection becomes "revoked". */
export class RevokedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RevokedError';
  }
}

/** run() found something it didn't create in its way (e.g. a repository name taken):
 * the step becomes "blocked" for a person — never adopted, never overwritten. */
export class ConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConflictError';
  }
}
