import { resolvePlanAuthoringProfile, validateRecommendedPlanProfile } from './plan-authoring-profiles.mjs'

// The model explicitly chooses direct authoring through a typed field, never through prose.
export function resolveDirectPlanDraft(input, direction) {
  if (input.draft_recommended_plan !== true) return { patch: {} }
  if (direction.questions.length || (Array.isArray(input.questions) && input.questions.length)) {
    throw new Error('Direct drafting cannot skip clarification questions.')
  }
  const recommendation = validateRecommendedPlanProfile(input.recommendation, { required: true })
  const draftingContext = resolvePlanAuthoringProfile({
    selectedProfile: recommendation.profile, recommendation, direction,
  })
  return {
    patch: { lifecycle: 'drafting', profile: {
      ...draftingContext.selectedProfile, selectedProfile: draftingContext.selectedProfile.id,
      directionRevision: direction.revision,
    } },
    draftingContext,
  }
}
