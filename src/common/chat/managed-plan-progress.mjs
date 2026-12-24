// An approved plan has finished once every step of the list Execute kept for it is done.
// From then on it reads as an ordinary document: later task lists in the thread are the thread's
// own and never touch it, the header stops offering it, and Turn State stops naming it.
export function isApprovedPlanFinished(plan = null) {
  const tasks = Array.isArray(plan?.tasks) ? plan.tasks : []
  return plan?.lifecycle === 'approved' && tasks.length > 0 && tasks.every((task) => task?.status === 'completed')
}
