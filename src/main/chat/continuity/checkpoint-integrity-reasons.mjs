// A head checkpoint that cannot be read. Checkpoint repair re-summarizes the saved
// conversation for these; every other failure is the turn's error.
export const INVALID_CHECKPOINT_REASONS = new Set(['context_checkpoint_read_failed',
  'context_checkpoint_format_unknown', 'continuity_storage_corrupt'])
