import { describe, expect, it } from 'vitest';
import { addGoal, deleteGoal, findOrCreateGoal, renameGoal } from './goals';

function makeIds() {
  let i = 0;
  return () => `goal-${++i}`;
}

describe('goals management', () => {
  it('saves, renames, and deletes goals while rejecting empty or duplicate names', () => {
    const ids = makeIds();
    const t0 = 1_000_000;

    expect(addGoal('   ', [], ids, t0).ok).toBe(false);

    const added1 = addGoal('  Algorithms  ', [], ids, t0);
    expect(added1.ok).toBe(true);
    if (!added1.ok) return;
    expect(added1.goal).toEqual({ id: 'goal-1', name: 'Algorithms', createdAt: t0 });

    // Case-insensitive duplicate rejected
    const dup = addGoal('algorithms', added1.goals, ids, t0);
    expect(dup.ok).toBe(false);

    const added2 = addGoal('System Design', added1.goals, ids, t0 + 1);
    expect(added2.ok).toBe(true);
    if (!added2.ok) return;

    // Rename goal-1
    const renamed = renameGoal('goal-1', 'Data Structures', added2.goals);
    expect(renamed.ok).toBe(true);
    if (!renamed.ok) return;
    expect(renamed.goal.name).toBe('Data Structures');

    // Rename collision rejected
    const renameDup = renameGoal('goal-1', 'system design', renamed.goals);
    expect(renameDup.ok).toBe(false);

    // Delete goal-1
    const afterDelete = deleteGoal('goal-1', renamed.goals);
    expect(afterDelete).toHaveLength(1);
    expect(afterDelete[0]?.id).toBe('goal-2');
  });

  it('finds an existing goal or creates a new one when starting a session', () => {
    const ids = makeIds();
    const initial = [{ id: 'g-1', name: 'Thesis Writing', createdAt: 100 }];

    const matched = findOrCreateGoal('thesis writing', initial, ids, 200);
    expect(matched).toEqual({
      ok: true,
      goal: initial[0],
      goals: initial,
      created: false,
    });

    const created = findOrCreateGoal('Code Review', initial, ids, 300);
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.created).toBe(true);
    expect(created.goal).toEqual({ id: 'goal-1', name: 'Code Review', createdAt: 300 });
    expect(created.goals).toHaveLength(2);
  });
});
