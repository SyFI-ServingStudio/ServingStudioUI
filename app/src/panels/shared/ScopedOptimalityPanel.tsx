import { Box, Button, CircularProgress, Stack, Tooltip, Typography } from '@mui/material';
import { useEffect, useState } from 'react';

import {
  readArtifact,
  type ScopedOptimalityRef,
  type ScopedOptimalityReport,
} from '../../artifacts';
import { EvidenceSurfaceCard } from '../../ui/controls/EvidenceSurfaceCard';
import { tokens } from '../../ui/theme';

/** The rows a reader compares, in plain words; the Analyzer's rung name and
 * definition stay in the tooltip. `Necessary work` shows only when the report
 * carries R6. */
const ROWS: readonly { key: string; label: string; rung: string }[] = [
  { key: 'r0_measured', label: 'Now', rung: 'R0 Measured' },
  { key: 'r4b_achievable_limit', label: 'Best measured rate', rung: 'R4b Achievable peak' },
  { key: 'r5_hardware_limit', label: 'Hardware limit', rung: 'R5 Hardware limit' },
  { key: 'r6_segmented_necessary', label: 'Necessary work', rung: 'R6 Segmented necessary' },
];

/** GPU-seconds span engineering units: scoped floors of a single operator run
 * from nanoseconds to whole seconds within one run. */
function fmtGpuSeconds(value: number): string {
  if (value >= 1) return `${value.toFixed(4)} GPU·s`;
  if (value >= 1e-3) return `${(value * 1e3).toFixed(4)} GPU·ms`;
  if (value >= 1e-6) return `${(value * 1e6).toFixed(4)} GPU·µs`;
  return `${(value * 1e9).toFixed(4)} GPU·ns`;
}

type FetchState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; report: ScopedOptimalityReport }
  | { status: 'error'; message: string };

/** On-demand scoped optimality for one CostTree node: its GPU time now against
 * the best measured rate (R4b), the hardware limit (R5) and, when the model's
 * necessary work is labeled, R6. Compute is
 * explicit: the analyzer folds the whole artifact's cost log for the scope,
 * which is too heavy to fire on every node click. The `resetKey` names the
 * current selection; a different node must never leave stale numbers up. */
export default function ScopedOptimalityPanel({
  caption,
  hint,
  resetKey,
  artifact,
  evidence,
}: {
  /** Selected node caption, or null when nothing scopeable is selected. */
  caption: string | null;
  hint: string;
  resetKey: string | null;
  artifact: ScopedOptimalityRef | null;
  evidence: {
    readonly evidenceId: string;
    readonly selectedForAgent: boolean;
    readonly onEvidenceSelect: () => void;
  };
}) {
  const [fetchState, setFetchState] = useState<FetchState>({ status: 'idle' });

  useEffect(() => {
    setFetchState({ status: 'idle' });
  }, [resetKey]);

  const run = () => {
    if (artifact === null) return;
    setFetchState({ status: 'loading' });
    readArtifact(artifact)
      .then((result) => {
        if (result.status === 'ready') {
          setFetchState({ status: 'ready', report: result.value });
          return;
        }
        setFetchState({
          status: 'error',
          message: ('reason' in result ? result.reason : undefined) ?? 'Scoped optimality failed.',
        });
      })
      .catch((error: unknown) =>
        setFetchState({
          status: 'error',
          message: error instanceof Error ? error.message : 'Scoped optimality failed.',
        }),
      );
  };

  const report = fetchState.status === 'ready' ? fetchState.report : null;
  const now = report?.rungs.find((rung) => rung.key === 'r0_measured') ?? null;
  const rows =
    report === null
      ? []
      : ROWS.flatMap((row) => {
          const rung = report.rungs.find((candidate) => candidate.key === row.key);
          return rung === undefined
            ? []
            : [{ ...row, rung, title: `${row.rung}: ${rung.definition}` }];
        });
  const fused = Object.keys(report?.fusedCommunicationLeaves ?? {});

  return (
    <EvidenceSurfaceCard {...evidence} data-testid="scoped-optimality-card" sx={{ p: '14px 15px' }}>
      <Stack direction="row" alignItems="baseline" justifyContent="space-between" useFlexGap>
        <Box>
          <Typography sx={{ fontFamily: tokens.serif, fontWeight: 600, fontSize: 16 }}>
            Scoped optimality
          </Typography>
          <Typography sx={{ mt: 0.5, fontSize: 11.5, color: tokens.sub }}>
            Select a part of the cost tree to see its GPU time against the limits the same work
            could reach.
          </Typography>
          <Typography sx={{ mt: 0.5, fontFamily: tokens.mono, fontSize: 10, color: tokens.sub }}>
            {caption ?? hint}
          </Typography>
        </Box>
        <Button
          size="small"
          disabled={artifact === null || fetchState.status === 'loading'}
          onClick={run}
        >
          {fetchState.status === 'loading' ? 'Computing…' : 'Compute'}
        </Button>
      </Stack>

      {fetchState.status === 'loading' && (
        <Stack direction="row" alignItems="center" useFlexGap sx={{ mt: 1.5, gap: 1 }}>
          <CircularProgress size={14} />
          <Typography sx={{ fontFamily: tokens.mono, fontSize: 10, color: tokens.sub }}>
            Folding this part over the cost log…
          </Typography>
        </Stack>
      )}

      {fetchState.status === 'error' && (
        <Typography
          role="alert"
          sx={{ mt: 1.5, fontFamily: tokens.mono, fontSize: 10.5, color: tokens.terra }}
        >
          {fetchState.message}
        </Typography>
      )}

      {report !== null && (
        <Box sx={{ mt: 1.5 }}>
          <Stack direction="row" alignItems="center" flexWrap="wrap" useFlexGap sx={{ gap: 0.75 }}>
            <Typography sx={{ fontFamily: tokens.mono, fontSize: 9.5, color: tokens.sub2 }}>
              {report.nodeLabel ?? report.canonicalPath} · {report.descendantLeaves.length}{' '}
              {report.descendantLeaves.length === 1 ? 'kernel' : 'kernels'} ·{' '}
              {report.matchedWorkers} {report.matchedWorkers === 1 ? 'worker' : 'workers'}
            </Typography>
            {fused.length > 0 && (
              <Tooltip
                title={`These kernels move data between GPUs inside a compute launch, so their time and gap include that network time: ${fused.join(', ')}`}
              >
                <Box
                  component="span"
                  data-testid="fused-communication-tag"
                  sx={{
                    px: 0.75,
                    border: `1px solid ${tokens.hair}`,
                    borderRadius: '999px',
                    fontFamily: tokens.mono,
                    fontSize: 9.5,
                    color: tokens.sub,
                  }}
                >
                  {fused.length} fused network+compute
                </Box>
              </Tooltip>
            )}
          </Stack>
          <Box
            component="table"
            sx={{
              mt: 1,
              width: '100%',
              borderCollapse: 'collapse',
              '& td, & th': {
                py: 0.5,
                borderBottom: `1px solid ${tokens.hair}`,
                fontFamily: tokens.mono,
                fontSize: 10.5,
                textAlign: 'left',
              },
              '& td:not(:first-of-type), & th:not(:first-of-type)': { textAlign: 'right' },
            }}
          >
            <thead>
              <tr>
                <Box component="th" sx={{ color: tokens.sub }} />
                <Box component="th" sx={{ color: tokens.sub }}>
                  GPU time
                </Box>
                <Box component="th" sx={{ color: tokens.sub }}>
                  Now is
                </Box>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.key}>
                  <td>
                    <Tooltip title={row.title} placement="left">
                      <Box component="span" sx={{ cursor: 'help' }}>
                        {row.label}
                      </Box>
                    </Tooltip>
                  </td>
                  <td>{fmtGpuSeconds(row.rung.gpuSeconds)}</td>
                  <td>
                    {row.key === 'r0_measured'
                      ? ''
                      : timesText(now?.gpuSeconds, row.rung.gpuSeconds)}
                  </td>
                </tr>
              ))}
            </tbody>
          </Box>
        </Box>
      )}
    </EvidenceSurfaceCard>
  );
}

/** How many times the limit the current time is: `now / limit`. */
function timesText(now: number | undefined, limit: number): string {
  if (now === undefined || !(limit > 0)) return '—';
  const ratio = now / limit;
  return `${ratio >= 10 ? ratio.toFixed(0) : ratio.toFixed(1)}×`;
}
