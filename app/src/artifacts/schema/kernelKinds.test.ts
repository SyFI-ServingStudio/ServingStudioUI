import { describe, expect, it } from 'vitest';

import { parseKernelKinds } from './kernelKinds';

const BODY = {
  schema_version: 1,
  categories: ['GEMM', 'Other'],
  kinds: {
    single_gemm: { title: 'Dense GEMM', category: 'GEMM', fuses_communication: false },
    fused_ag_gemm: { title: 'All-gather GEMM', category: 'GEMM', fuses_communication: true },
  },
};

describe('parseKernelKinds', () => {
  it('keeps each kind DOC title, category and fused-communication flag, and the category order', () => {
    expect(parseKernelKinds(BODY)).toEqual({
      categories: ['GEMM', 'Other'],
      kinds: {
        single_gemm: { title: 'Dense GEMM', category: 'GEMM', fusesCommunication: false },
        fused_ag_gemm: { title: 'All-gather GEMM', category: 'GEMM', fusesCommunication: true },
      },
    });
  });

  it('refuses a kind without the fused-communication flag', () => {
    expect(() =>
      parseKernelKinds({ ...BODY, kinds: { x: { title: 'X', category: 'GEMM' } } }),
    ).toThrow();
  });

  it('refuses a kind filed under a category the read does not list', () => {
    expect(() =>
      parseKernelKinds({
        ...BODY,
        kinds: { x: { title: 'X', category: 'Routing', fuses_communication: false } },
      }),
    ).toThrow(/category Routing/);
    expect(() => parseKernelKinds({ ...BODY, schema_version: 2 })).toThrow();
  });
});
