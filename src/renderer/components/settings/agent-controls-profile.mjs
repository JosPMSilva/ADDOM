import { AGENT_POLICY_HARD_CEILINGS, AGENT_POLICY_PROFILE_IDS, resolveAgentPolicyProfile } from '../../../common/agents/agent-policy-profile.mjs'

// The hidden limits (fan-out, queue, spawn rate) come from the smallest profile
// that covers both sliders, never below Balanced. Fan-out counts every child a
// helper has started, so fewer agents at once must not shrink the subagent grant.
export function profileForAgentControls(liveAgents, subagentStep) {
  const fanOut = SUBAGENT_FAN_OUT[subagentStep] || 0
  return AGENT_POLICY_PROFILE_IDS.find((id, index) => {
    const limits = resolveAgentPolicyProfile(id).limits
    return index >= MIN_PROFILE_INDEX && limits.maxLiveAgents >= liveAgents && limits.maxFanOut >= fanOut
  }) || AGENT_POLICY_PROFILE_IDS[AGENT_POLICY_PROFILE_IDS.length - 1]
}

// Subagents per helper at each slider stop.
export const SUBAGENT_STOP_COUNTS = Object.freeze({ plus_1: 1, plus_2: 2, plus_4: 4, plus_8: 8, plus_16: 16 })

// Children one helper may start over its lifetime at each step.
const SUBAGENT_FAN_OUT = Object.freeze({ ...SUBAGENT_STOP_COUNTS, very_high: AGENT_POLICY_HARD_CEILINGS.maxFanOut })

const MIN_PROFILE_INDEX = AGENT_POLICY_PROFILE_IDS.indexOf('balanced')
