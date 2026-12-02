import type {
  OptimalityKernelLadderData,
  OptimalityKernelLadderKernel,
  OptimalityKernelRungs,
} from '../../artifacts';
import { OPTIMALITY_EPSILON_GPU_S } from '../../artifacts';
import type { SubjectResult } from '../subjectResult';
import type { OptimalityStackRow } from './optimalityOption';

type WorkerKey = string;
const makeWorkerKey = (worker: {
  readonly poolTag: string;
  readonly workerId: string;
}): WorkerKey => `${encodeURIComponent(worker.poolTag)}/${encodeURIComponent(worker.workerId)}`;

export interface KernelLadderRow {
  label: string;
  total: number;
  values: Record<string, number>;
}

export interface ReadyKernelLadderProjection {
  status: 'ready';
  rows: KernelLadderRow[];
  kernels: OptimalityKernelLadderKernel[];
  kernelNames: string[];
  label: string;
  kernelFilter: string | null;
}

export type KernelLadderProjection =
  | ReadyKernelLadderProjection
  | {
      status: 'pending' | 'unavailable' | 'not_generated' | 'failed' | 'incompatible';
      reason?: string;
      code?: string;
      receivedSchemaVersion?: number;
    }
  | { status: 'scope_missing'; reason: string };

export type KernelLadderScope =
  | { kind: 'cluster' }
  | { kind: 'pool'; poolTag: string }
  | { kind: 'worker'; workerKey: WorkerKey };

export interface ReadyKernelHeadroomProjection {
  status: 'ready';
  rows: OptimalityStackRow[];
  label: string;
  /** Number of lower-ranked locations represented by the final `other` row. */
  collapsedKernelCount: number;
  underAccountedKernelCount: number;
}

export type KernelHeadroomProjection =
  ReadyKernelHeadroomProjection | Exclude<KernelLadderProjection, { status: 'ready' }>;

function ladderRows(
  data: OptimalityKernelLadderData,
  kernelFilter: string | null,
): ReadyKernelLadderProjection {
  const kernels =
    kernelFilter === null
      ? data.kernels
      : data.kernels.filter((kernel) => kernel.name === kernelFilter);
  const kernelNames = kernels.map((kernel) => kernel.name);
  const values = (
    rung: keyof OptimalityKernelRungs,
    includeImbalance: boolean,
    includeIdle: boolean,
  ) => {
    const row: Record<string, number> = {};
    for (const kernel of kernels) row[kernel.name] = kernel.rungs[rung] ?? 0;
    if (kernelFilter === null && includeImbalance) row.__imbalance = data.specialChunks.imbalance;
    if (kernelFilter === null && includeIdle) row.__idle = data.specialChunks.idle;
    return row;
  };
  const makeRow = (label: string, rowValues: Record<string, number>): KernelLadderRow => ({
    label,
    total: Object.values(rowValues).reduce((sum, value) => sum + value, 0),
    values: rowValues,
  });
  const rows = [
    makeRow('R0 Real', values('balanced', true, true)),
    makeRow('R1 Busy', values('balanced', true, false)),
    makeRow('R2 Balanced', values('balanced', false, false)),
    makeRow('R3 Per-config best', values('perConfigBest', false, false)),
    makeRow('R4a Sustained limit', values('sustainedLimit', false, false)),
    makeRow('R4b Achievable peak', values('achievableLimit', false, false)),
    makeRow('R5 Hardware limit', values('hardwareLimit', false, false)),
  ];
  if (data.rungs.segmentedNecessary !== null && data.rungs.segmentedNecessary !== undefined) {
    rows.push(makeRow('R6 Segmented necessary', values('necessaryLimit', false, false)));
  }
  // R7 is reconciled only at the whole scope. Once a CostTree leaf filters this
  // projection, showing the scope total beside leaf-attributed R0-R6 would claim
  // a nonexistent per-kernel attribution.
  if (
    kernelFilter === null &&
    data.rungs.scopeFusedNecessary !== null &&
    data.rungs.scopeFusedNecessary !== undefined
  ) {
    rows.push(makeRow('R7 Scope fused', { __globalNecessary: data.rungs.scopeFusedNecessary }));
  }
  return {
    status: 'ready',
    label: data.label,
    kernelFilter,
    kernels,
    kernelNames,
    rows,
  };
}

export function projectScopedKernelLadder(
  subject: SubjectResult<'optimality'>,
  scope: KernelLadderScope,
  kernelFilter: string | null = null,
): KernelLadderProjection {
  if (subject.status !== 'ready') return subject;
  const ladder =
    scope.kind === 'cluster'
      ? subject.payload.aggregateKernelLadders.find(
          (candidate) => candidate.level === 'cluster' && candidate.key === 'cluster',
        )
      : scope.kind === 'pool'
        ? subject.payload.aggregateKernelLadders.find(
            (candidate) => candidate.level === 'pool' && candidate.key === scope.poolTag,
          )
        : subject.payload.workerKernelLadders.find(
            (candidate) => makeWorkerKey(candidate.worker) === scope.workerKey,
          );
  if (ladder === undefined) {
    return { status: 'scope_missing', reason: 'No kernel ladder is available for this scope.' };
  }
  return ladderRows(ladder, kernelFilter);
}

export function projectExactKernelLadder(
  ladder: OptimalityKernelLadderData,
  kernelFilter: string | null = null,
): KernelLadderProjection {
  return ladderRows(ladder, kernelFilter);
}

const MAX_HEADROOM_KERNELS = 16;

/** The hardware gap (R4b-R5) in the band of the resource that bounds it: a
 * collective's gap is the network's (best bus bandwidth versus the one-way
 * interconnect), any other location's is local compute or HBM. The location
 * ladder does not say which of compute and memory bounds a local kernel (one
 * location can hold leaves of both), so local work keeps one band. */
function hardwareGapValues(kernel: OptimalityKernelLadderKernel): Record<string, number> {
  const gap = Math.max(0, kernel.rungs.achievableLimit - kernel.rungs.hardwareLimit);
  return kernel.isComm ? { hardwareGapNetwork: gap } : { hardwareGap: gap };
}

function kernelHeadroomRow(kernel: OptimalityKernelLadderKernel): OptimalityStackRow {
  const { balanced, perConfigBest, sustainedLimit, achievableLimit, hardwareLimit } = kernel.rungs;
  const necessary = kernel.rungs.necessaryLimit;
  if (necessary !== null && necessary !== undefined) {
    return {
      label: kernel.name,
      total: balanced,
      marker: kernel.necessaryWork?.underAccountedGpuSeconds ? necessary : undefined,
      values: {
        batching: Math.max(0, balanced - perConfigBest),
        kernelGap: Math.max(0, perConfigBest - sustainedLimit),
        powerGap: Math.max(0, sustainedLimit - achievableLimit),
        ...hardwareGapValues(kernel),
        redundant: Math.max(0, hardwareLimit - necessary),
        necessaryCovered: Math.min(hardwareLimit, necessary),
      },
    };
  }
  return {
    label: kernel.name,
    total: balanced,
    values: {
      batching: Math.max(0, balanced - perConfigBest),
      kernelGap: Math.max(0, perConfigBest - sustainedLimit),
      powerGap: Math.max(0, sustainedLimit - achievableLimit),
      ...hardwareGapValues(kernel),
      hardwareOptimal: Math.max(0, hardwareLimit),
    },
  };
}

function collapseHeadroomRows(rows: readonly OptimalityStackRow[]): OptimalityStackRow {
  const values: Record<string, number> = {};
  for (const row of rows) {
    // Optional bucket presence is semantic: absent necessary-work buckets mean
    // the scope must use the R5 hardware-optimal fallback. Do not synthesize
    // zero-valued keys while folding lower-ranked locations into `other`.
    for (const [key, value] of Object.entries(row.values)) {
      values[key] = (values[key] ?? 0) + value;
    }
  }
  return {
    label: 'other',
    total: rows.reduce((sum, row) => sum + row.total, 0),
    values,
  };
}

/** Derive the screenshot-style per-kernel headroom bars from the same scoped
 * R2-R5 ladder used by the rung chart. This keeps cluster, pool, worker,
 * iteration, and selected-kernel views on one additive source of truth.
 * Locations past `maxKernels` fold into one `other` row; pass `Infinity` to
 * keep every location. */
export function projectKernelHeadroom(
  ladder: KernelLadderProjection,
  maxKernels: number = MAX_HEADROOM_KERNELS,
): KernelHeadroomProjection {
  if (ladder.status !== 'ready') return ladder;
  const rows = ladder.kernels
    .map(kernelHeadroomRow)
    .filter((row) => row.total > OPTIMALITY_EPSILON_GPU_S);
  const underAccountedKernelCount = rows.filter((row) => row.marker !== undefined).length;
  if (rows.length <= maxKernels || ladder.kernelFilter !== null) {
    return {
      status: 'ready',
      rows,
      label: ladder.label,
      collapsedKernelCount: 0,
      underAccountedKernelCount,
    };
  }
  const visibleRows = rows.slice(0, maxKernels);
  const collapsedRows = rows.slice(maxKernels);
  return {
    status: 'ready',
    rows: [...visibleRows, collapseHeadroomRows(collapsedRows)],
    label: ladder.label,
    collapsedKernelCount: collapsedRows.length,
    underAccountedKernelCount,
  };
}
