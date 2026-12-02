import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { useChartFocusDialog, type ChartFocusPayload } from '../../ui/controls/ChartFocusContext';
import { ChartFocusProvider } from '../../ui/controls/ChartFocusProvider';
import FocusDialog from '../../ui/controls/FocusDialog';
import type { ReadyKernelLadderProjection } from './optimalityKernelLadder';
import { projectKernelHeadroom } from './optimalityKernelLadder';
import OptimalityKernelsCard from './OptimalityKernelsCard';

vi.mock('../../ui/controls/EChart', () => ({
  default: ({ ariaLabel }: { ariaLabel: string }) => <div role="img" aria-label={ariaLabel} />,
}));

function ladder(kernelCount: number): ReadyKernelLadderProjection {
  const kernels = Array.from({ length: kernelCount }, (_, index) => ({
    name: `model.kernel${index}`,
    kind: 'single_gemm',
    isComm: false,
    rungs: {
      balanced: 100 - index,
      perConfigBest: 60,
      sustainedLimit: 45,
      achievableLimit: 42,
      hardwareLimit: 40,
    },
  }));
  return {
    status: 'ready',
    label: 'main/0',
    kernelFilter: null,
    kernelNames: kernels.map((kernel) => kernel.name),
    kernels,
    rows: [],
  };
}

describe('per-kernel hardware gap by bound', () => {
  it("puts a collective location's hardware gap in the network band", () => {
    const base = ladder(2);
    const projection = projectKernelHeadroom({
      ...base,
      kernels: base.kernels.map((kernel, index) => ({ ...kernel, isComm: index === 1 })),
    });
    if (projection.status !== 'ready') throw new Error('not ready');
    expect(projection.rows[0].values.hardwareGap).toBe(2);
    expect(projection.rows[0].values.hardwareGapNetwork).toBeUndefined();
    expect(projection.rows[1].values.hardwareGapNetwork).toBe(2);
    expect(projection.rows[1].values.hardwareGap).toBeUndefined();
  });

  it('keeps one local hardware-gap band when no location is a collective', () => {
    const projection = projectKernelHeadroom(ladder(1));
    if (projection.status !== 'ready') throw new Error('not ready');
    expect(projection.rows[0].values).toMatchObject({ kernelGap: 15, hardwareGap: 2 });
  });
});

describe('per-kernel optimality expanded view', () => {
  it('keeps every location when the row limit is lifted', () => {
    const collapsed = projectKernelHeadroom(ladder(20));
    const all = projectKernelHeadroom(ladder(20), Number.POSITIVE_INFINITY);

    expect(collapsed).toMatchObject({ status: 'ready', collapsedKernelCount: 4 });
    expect(all).toMatchObject({ status: 'ready', collapsedKernelCount: 0 });
    if (collapsed.status !== 'ready' || all.status !== 'ready') throw new Error('not ready');
    expect(collapsed.rows.map((row) => row.label)).toHaveLength(17);
    expect(collapsed.rows.at(-1)?.label).toBe('other');
    expect(all.rows.map((row) => row.label)).toEqual(
      Array.from({ length: 20 }, (_, index) => `model.kernel${index}`),
    );
  });

  it('expands a collapsed card to a scrolling full-screen chart of all locations', async () => {
    const user = userEvent.setup();
    let observed: ChartFocusPayload | null = null;
    function FocusObserver() {
      const { focus } = useChartFocusDialog();
      observed = focus;
      return null;
    }

    render(
      <ChartFocusProvider>
        <OptimalityKernelsCard title="Per-kernel optimality" projection={ladder(40)} />
        <FocusDialog />
        <FocusObserver />
      </ChartFocusProvider>,
    );
    await user.click(screen.getByRole('button', { name: 'Expand Per-kernel optimality' }));

    expect(observed).toMatchObject({
      fullScreen: true,
      contentHeight: 40 * 26 + 96,
      interactionHint: expect.stringContaining('All 40 kernel locations'),
    });
    expect(screen.getByTestId('focus-chart-viewport')).toHaveStyle({ overflowY: 'auto' });
  });

  it('expands a card that already shows every location in the standard dialog', async () => {
    const user = userEvent.setup();
    let observed: ChartFocusPayload | null = null;
    function FocusObserver() {
      const { focus } = useChartFocusDialog();
      observed = focus;
      return null;
    }

    render(
      <ChartFocusProvider>
        <OptimalityKernelsCard title="Per-kernel optimality" projection={ladder(5)} />
        <FocusObserver />
      </ChartFocusProvider>,
    );
    await user.click(screen.getByRole('button', { name: 'Expand Per-kernel optimality' }));

    expect(observed).not.toBeNull();
    expect((observed as ChartFocusPayload | null)?.fullScreen).toBeUndefined();
    expect((observed as ChartFocusPayload | null)?.contentHeight).toBeUndefined();
  });
});
