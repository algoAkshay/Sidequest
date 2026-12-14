export interface GoalItem {
  id: string;
  name: string;
  createdAt: number;
}

export type GoalListResult =
  { ok: true; goal: GoalItem; goals: GoalItem[] } | { ok: false; error: string };

/**
 * Validates and trims a saved goal name.
 */
export function normalizeGoalName(
  rawName: string,
): { ok: true; name: string } | { ok: false; error: string } {
  const name = rawName.trim();
  if (!name) {
    return { ok: false, error: 'Enter a goal name.' };
  }
  return { ok: true, name };
}

/**
 * Adds a new saved goal, rejecting empty or duplicate (case-insensitive) names.
 */
export function addGoal(
  rawName: string,
  existing: readonly GoalItem[],
  idFactory: () => string,
  now: number,
): GoalListResult {
  const normalized = normalizeGoalName(rawName);
  if (!normalized.ok) {
    return normalized;
  }

  const duplicate = existing.some(
    (item) => item.name.toLowerCase() === normalized.name.toLowerCase(),
  );
  if (duplicate) {
    return { ok: false, error: `"${normalized.name}" already exists.` };
  }

  const goal: GoalItem = {
    id: idFactory(),
    name: normalized.name,
    createdAt: now,
  };

  return {
    ok: true,
    goal,
    goals: [...existing, goal],
  };
}

/**
 * Renames an existing saved goal without altering historical session snapshots.
 */
export function renameGoal(
  goalId: string,
  rawName: string,
  existing: readonly GoalItem[],
): GoalListResult {
  const normalized = normalizeGoalName(rawName);
  if (!normalized.ok) {
    return normalized;
  }

  const target = existing.find((item) => item.id === goalId);
  if (!target) {
    return { ok: false, error: 'Goal not found.' };
  }

  const duplicate = existing.some(
    (item) => item.id !== goalId && item.name.toLowerCase() === normalized.name.toLowerCase(),
  );
  if (duplicate) {
    return { ok: false, error: `"${normalized.name}" already exists.` };
  }

  const updatedGoal: GoalItem = {
    ...target,
    name: normalized.name,
  };

  return {
    ok: true,
    goal: updatedGoal,
    goals: existing.map((item) => (item.id === goalId ? updatedGoal : item)),
  };
}

/**
 * Deletes a saved goal from the list while leaving historical sessions intact.
 */
export function deleteGoal(goalId: string, existing: readonly GoalItem[]): GoalItem[] {
  return existing.filter((item) => item.id !== goalId);
}

/**
 * Finds an existing saved goal matching rawName (case-insensitive) or creates a new one.
 */
export function findOrCreateGoal(
  rawName: string,
  existing: readonly GoalItem[],
  idFactory: () => string,
  now: number,
):
  { ok: true; goal: GoalItem; goals: GoalItem[]; created: boolean } | { ok: false; error: string } {
  const normalized = normalizeGoalName(rawName);
  if (!normalized.ok) {
    return normalized;
  }

  const match = existing.find((item) => item.name.toLowerCase() === normalized.name.toLowerCase());
  if (match) {
    return {
      ok: true,
      goal: match,
      goals: [...existing],
      created: false,
    };
  }

  const goal: GoalItem = {
    id: idFactory(),
    name: normalized.name,
    createdAt: now,
  };

  return {
    ok: true,
    goal,
    goals: [...existing, goal],
    created: true,
  };
}
