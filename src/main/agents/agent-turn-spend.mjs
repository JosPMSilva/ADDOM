/**
 * Measured helper spend of the chat turn a run belongs to: every attempt of every helper run that
 * turn started, running ones included. The cost limit applies to this sum, so a turn that
 * delegates several times shares one limit.
 */
export function readTurnHelperSpendUsd(db, runId) {
  const row = db.prepare(`
    SELECT COALESCE(SUM(json_extract(usage.exclusive_usage_json, '$.costUsd')), 0) AS cost
    FROM agent_runs AS self
    JOIN agent_runs AS turn_run ON turn_run.thread_id = self.thread_id AND turn_run.turn_id = self.turn_id
    JOIN agent_usage_projections AS usage ON usage.run_id = turn_run.id AND usage.owner_type = 'attempt'
    WHERE self.id = ?
  `).get(String(runId || ''))
  return Number(row?.cost || 0)
}
