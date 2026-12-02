import type { KernelKinds } from '../artifacts';

/** The kernel-kinds read as the Analyzer serves it from the kind DOCs, cut to
 * the kinds the unit fixtures name. */
export const TEST_KERNEL_KINDS: KernelKinds = {
  categories: [
    'GEMM',
    'Attention',
    'MoE',
    'Communication',
    'Normalization',
    'Quantization',
    'Other',
  ],
  kinds: {
    single_gemm: { title: 'Dense GEMM', category: 'GEMM', fusesCommunication: false },
    flashinfer_attn_decode: {
      title: 'Paged decode attention',
      category: 'Attention',
      fusesCommunication: false,
    },
    flashinfer_attn_prefill: {
      title: 'Causal prefill attention',
      category: 'Attention',
      fusesCommunication: false,
    },
    kv_cache_append: {
      title: 'Paged KV cache append',
      category: 'Attention',
      fusesCommunication: false,
    },
    all_reduce: { title: 'All-reduce', category: 'Communication', fusesCommunication: false },
    fused_ag_gemm: {
      title: 'All-gather fused GEMM',
      category: 'GEMM',
      fusesCommunication: true,
    },
    rms_norm: { title: 'RMSNorm', category: 'Normalization', fusesCommunication: false },
    elementwise: { title: 'Elementwise byte pass', category: 'Other', fusesCommunication: false },
  },
};

/** The same vocabulary on the wire, as `GET /api/analyzer/v1/kernel-kinds` serves it. */
export const TEST_KERNEL_KINDS_WIRE = {
  schema_version: 1,
  categories: TEST_KERNEL_KINDS.categories,
  kinds: Object.fromEntries(
    Object.entries(TEST_KERNEL_KINDS.kinds).map(([kind, entry]) => [
      kind,
      {
        title: entry.title,
        category: entry.category,
        fuses_communication: entry.fusesCommunication,
      },
    ]),
  ),
};
