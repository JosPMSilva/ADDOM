import test from 'node:test'
import assert from 'node:assert/strict'
import {projectAgentEvent} from '../../src/main/agents/agent-run-renderer-projection.mjs'
import {createAgentRunState,hydrateAgentRunSnapshot,applyAgentEventBatch} from '../../src/renderer/store/agents/agent-run-reducer.mjs'
import {selectAgentCompanionStatus} from '../../src/renderer/store/agents/agent-run-selectors.mjs'

const run={id:'run',projectId:'project',threadId:'thread',rootNodeId:'root',status:'running'}
const root={id:'root',runId:'run',rootNodeId:'root',status:'running'}
const child={id:'child',runId:'run',rootNodeId:'root',parentNodeId:'root',status:'queued',branchPath:['root','child']}
function snapshot(sequence){return {run,nodes:[root,child],attempts:[],lastRunSequence:sequence}}
function status(entity,row,sequence){return projectAgentEvent({eventId:`event-${sequence}`,runId:'run',nodeId:row.nodeId||row.id,
  runSequence:sequence,nodeSequence:sequence,kind:'agent_status_changed',payload:{entity,snapshot:row}})}

test('status-only run, node and attempt events update renderer entities without leaking provider payloads',()=>{
  let state=hydrateAgentRunSnapshot(createAgentRunState(),snapshot(0))
  for(const [sequence,nextStatus] of [[1,'starting'],[2,'waiting'],[3,'completed']]){
    const event=status('node',{...child,status:nextStatus,rawProviderPayload:{secret:true}},sequence)
    assert.equal(event.payload.snapshot?.rawProviderPayload,undefined)
    state=applyAgentEventBatch(state,[event])
    assert.equal(state.nodesById.child.status,nextStatus)
  }
  assert.equal(selectAgentCompanionStatus(state,{projectId:'project',threadId:'thread'}).activeCount,0)
  state=applyAgentEventBatch(state,[status('attempt',{id:'attempt',runId:'run',nodeId:'child',status:'completed',usage:{totalTokens:2,rawProviderUsage:{secret:true}}},4)])
  assert.equal(state.attemptsById.attempt.status,'completed')
  assert.equal(state.attemptsById.attempt.usage.rawProviderUsage,undefined)
  state=applyAgentEventBatch(state,[status('run',{...run,status:'completed'},5)])
  assert.equal(state.runsById.run.status,'completed')
  assert.deepEqual(state.activeRunIdsByScope['project:thread'],[])
})
test('hydration replays newer queued terminal events and preserves another run’s pending gap',()=>{
  let state=hydrateAgentRunSnapshot(createAgentRunState(),snapshot(10))
  state=applyAgentEventBatch(state,[status('node',{...child,status:'completed'},12),status('run',{...run,status:'completed'},13)])
  state.pendingEventsByRun.other=[{eventId:'other-event',runId:'other',runSequence:5}]
  assert.ok(state.gapByRun.run)
  state=hydrateAgentRunSnapshot(state,snapshot(11))
  assert.equal(state.nodesById.child.status,'completed')
  assert.equal(state.runsById.run.status,'completed')
  assert.equal(state.lastSequenceByRun.run,13)
  assert.equal(state.gapByRun.run,undefined)
  assert.equal(state.pendingEventsByRun.run,undefined)
  assert.equal(state.pendingEventsByRun.other.length,1)
})
test('queued events included in a snapshot are dropped while a remaining gap stays queued',()=>{
  let state=hydrateAgentRunSnapshot(createAgentRunState(),snapshot(10))
  const event=status('node',{...child,status:'completed'},14)
  state=applyAgentEventBatch(state,[event])
  state=hydrateAgentRunSnapshot(state,snapshot(11))
  assert.equal(state.nodesById.child.status,'queued')
  assert.equal(state.pendingEventsByRun.run.length,1)
  state=hydrateAgentRunSnapshot(state,{...snapshot(14),nodes:[root,{...child,status:'completed'}]})
  assert.equal(state.pendingEventsByRun.run,undefined)
  assert.equal(state.nodesById.child.status,'completed')
})
