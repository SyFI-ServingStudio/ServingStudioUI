import { ToggleButton, ToggleButtonGroup } from '@mui/material';
import { useState } from 'react';

import { OPTIMALITY_EPSILON_GPU_S } from '../../artifacts';
import {
  OPTIMALITY_KERNEL_FAMILIES,
  OPTIMALITY_KERNEL_NECESSARY_WORK_FAMILIES,
  optimalityStackOption,
  withNetworkHardwareGap,
} from './optimalityOption';
import { CHART_THEME } from '../../ui/charts/platform';
import ChartCard, { type ChartEvidenceSelection } from '../../ui/controls/ChartCard';
import {
  projectKernelHeadroom,
  type KernelHeadroomProjection,
  type KernelLadderProjection,
} from './optimalityKernelLadder';
import { tokens } from '../../ui/theme';

type ScaleMode = 'real' | 'normalized';

/** Chart height that gives every kernel row the same thickness. */
const rowsHeight = (rowCount: number): number => Math.max(200, rowCount * 26 + 96);

function unavailableMessage(projection: KernelHeadroomProjection): string {
  if (projection.status === 'scope_missing') return projection.reason;
  if (projection.status === 'ready') return '';
  const reason = 'reason' in projection ? projection.reason : undefined;
  const code = 'code' in projection ? projection.code : undefined;
  return [
    `Optimality subject is ${projection.status.replace('_', ' ')}.`,
    code ? `[${code}]` : '',
    reason ?? '',
  ]
    .filter(Boolean)
    .join(' ');
}

/** Per-kernel headroom: each location's balanced Real GPU·seconds split into
 * batching / kernel-gap / hardware-gap / hardware-optimal
 * (top-N + `other`). */
export interface OptimalityKernelsCardProps {
  idx?: string;
  title: string;
  projection: KernelLadderProjection;
  evidence?: ChartEvidenceSelection;
}

export default function OptimalityKernelsCard({
  idx,
  title,
  projection: ladderProjection,
  evidence,
}: OptimalityKernelsCardProps) {
  const [scaleMode, setScaleMode] = useState<ScaleMode>('real');
  const projection = projectKernelHeadroom(ladderProjection);
  if (projection.status !== 'ready') {
    return (
      <ChartCard
        evidence={evidence}
        idx={idx}
        title={title}
        sub={projection.status.replace('_', ' ')}
        option={null}
        empty={unavailableMessage(projection)}
        caption="Analyzer optimality subject per-kernel breakdown status."
      />
    );
  }

  const reportable = projection.rows.some((row) => row.total > OPTIMALITY_EPSILON_GPU_S);
  const rowSummary =
    projection.collapsedKernelCount > 0
      ? `${projection.rows.length - 1} kernels + ${projection.collapsedKernelCount} in other`
      : `${projection.rows.length} ${projection.rows.length === 1 ? 'kernel' : 'kernels'}`;
  const scaleDescription =
    scaleMode === 'normalized'
      ? 'Each kernel bar is independently normalized to 100%.'
      : 'Bar length uses real GPU·seconds.';
  const hasNecessaryWork = projection.rows.some((row) => row.values.necessaryCovered !== undefined);
  const attributionDescription = hasNecessaryWork
    ? `R5 is split into necessary and redundant work; a red diamond marks ${projection.underAccountedKernelCount} location(s) where the independent necessary floor exceeds R5 by more than the analyzer's 0.5% sampling tolerance.`
    : 'R5 remains the hardware-optimal floor because mapped necessary work is unavailable for this scope.';
  const baseFamilies = hasNecessaryWork
    ? OPTIMALITY_KERNEL_NECESSARY_WORK_FAMILIES
    : OPTIMALITY_KERNEL_FAMILIES;
  const families = projection.rows.some((row) => row.values.hardwareGapNetwork !== undefined)
    ? withNetworkHardwareGap(baseFamilies)
    : baseFamilies;
  const stackOptions = { normalized: scaleMode === 'normalized' };
  // The card keeps the top locations plus `other`; the expanded view lists
  // every location and scrolls.
  const allKernels =
    projection.collapsedKernelCount > 0
      ? projectKernelHeadroom(ladderProjection, Number.POSITIVE_INFINITY)
      : null;
  const focus =
    reportable && allKernels?.status === 'ready'
      ? {
          option: optimalityStackOption(allKernels.rows, families, CHART_THEME, stackOptions),
          contentHeight: rowsHeight(allKernels.rows.length),
          interactionHint: `All ${allKernels.rows.length} kernel locations; scroll to see the rest.`,
        }
      : undefined;
  const controls = (
    <ToggleButtonGroup
      exclusive
      size="small"
      value={scaleMode}
      onChange={(_, value: ScaleMode | null) => {
        if (value !== null) setScaleMode(value);
      }}
      aria-label="Per-kernel optimality scale"
      sx={{
        '& .MuiToggleButton-root': {
          px: 0.8,
          py: 0.15,
          fontFamily: tokens.body,
          fontSize: 12,
          lineHeight: 1.45,
          color: tokens.sub,
          borderColor: tokens.hair,
          whiteSpace: 'nowrap',
          '&.Mui-selected': { color: tokens.teal, backgroundColor: tokens.tile2 },
        },
      }}
    >
      <ToggleButton value="real">Real scale</ToggleButton>
      <ToggleButton value="normalized">Normalized</ToggleButton>
    </ToggleButtonGroup>
  );
  return (
    <ChartCard
      evidence={evidence}
      idx={idx}
      title={title}
      sub={`${projection.label} / ${rowSummary}`}
      controls={controls}
      option={
        reportable
          ? optimalityStackOption(projection.rows, families, CHART_THEME, stackOptions)
          : null
      }
      focus={focus}
      height={rowsHeight(projection.rows.length)}
      empty={reportable ? undefined : 'No per-kernel GPU·seconds recorded.'}
      caption={`Each kernel location's balanced GPU·seconds, split by R2-R3 batching loss, R3-R4a kernel gap (versus the sustained back-to-back GEMM or large copy rate on this GPU; a collective versus its best measured bus bandwidth), R4a-R4b power gap (sustained versus the best measured short kernel, which runs at boost clock), and R4b-R5 hardware gap (that best kernel versus the spec sheet; a collective's, in its own network band, its best bus bandwidth versus the one-way interconnect). ${attributionDescription} Idle and critical-path imbalance are aggregate-only. ${scaleDescription}`}
    />
  );
}
