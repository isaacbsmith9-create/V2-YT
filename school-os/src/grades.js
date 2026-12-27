'use strict';
// Grade engine. Rules:
//  - "current" is computed only from recorded grades (actual values).
//  - A weighted grade is produced only when every category has a weight. Otherwise the
//    result is labelled "unweighted" and no weighted grade is invented.
//  - Projections and required scores are estimates and are flagged as such.
//  - Hypothetical grades can be passed as `extra`; they are marked hypothetical.

const pct = (e, p) => (p > 0 ? (e / p) * 100 : null);
const r2 = (n) => (n == null || !Number.isFinite(n) ? null : Math.round(n * 100) / 100);
const sum = (arr, k) => arr.reduce((s, x) => s + (Number(x[k]) || 0), 0);

function classGrade(state, classId, { extra = [], target } = {}) {
  const cls = state.classes.find((c) => c.id === classId);
  const tgt = target !== undefined && target !== null ? target : cls ? cls.targetGrade ?? null : null;
  const cats = state.categories.filter((c) => c.classId === classId);
  const grades = state.grades
    .filter((g) => g.classId === classId)
    .concat(extra.map((e) => ({ ...e, hypothetical: true })));

  const categories = cats.map((c) => {
    const gs = grades.filter((g) => g.categoryId === c.id);
    const earned = sum(gs, 'earned');
    const possible = sum(gs, 'possible');
    return {
      id: c.id,
      name: c.name,
      weight: c.weight,
      count: gs.length,
      earned: r2(earned),
      possible: r2(possible),
      average: r2(pct(earned, possible)),
    };
  });

  const totalE = sum(grades, 'earned');
  const totalP = sum(grades, 'possible');
  const out = {
    classId,
    targetGrade: tgt ?? null,
    hypothetical: extra.length > 0,
    gradedCount: grades.length,
    categories,
    unweightedPercent: r2(pct(totalE, totalP)),
    current: null,
    basis: 'no-data', // no-data | weighted | unweighted
    estimate: true,
    weightCoverage: null,
    coveredWeight: null,
    totalWeight: null,
    projected: null,
    required: null,
    warnings: [],
  };

  if (!grades.length) {
    out.warnings.push('No grades recorded yet.');
    return out;
  }

  // A weighted grade needs every category weighted and the weights to add up to 100%.
  const allWeighted = cats.length > 0 && cats.every((c) => typeof c.weight === 'number' && c.weight > 0);
  const totalWeight = sum(cats, 'weight');
  const weighted = allWeighted && Math.abs(totalWeight - 100) < 0.001;
  if (!weighted) {
    out.basis = 'unweighted';
    out.current = r2(pct(totalE, totalP));
    out.warnings.push(
      !cats.length
        ? 'No grading categories with weights, so this is an unweighted points percentage.'
        : !allWeighted
          ? 'Some categories have no weight, so this is an unweighted points percentage.'
          : `Category weights add up to ${r2(totalWeight)}%, not 100%, so this is an unweighted points percentage.`
    );
    return out;
  }

  const uncategorized = grades.filter((g) => !cats.some((c) => c.id === g.categoryId)).length;
  if (uncategorized) {
    out.warnings.push(`${uncategorized} grade(s) are not in a category and are left out of the weighted grade.`);
  }

  const covered = categories.filter((r) => r.count > 0 && r.possible > 0);
  out.basis = 'weighted';
  out.totalWeight = totalWeight;
  if (!covered.length) {
    out.weightCoverage = 0;
    out.warnings.push('No graded items in any weighted category yet.');
    return out;
  }

  const coveredWeight = sum(covered, 'weight');
  const weightedSum = covered.reduce((s, r) => s + r.weight * r.average, 0);
  const current = weightedSum / coveredWeight;
  const remaining = totalWeight - coveredWeight;

  out.current = r2(current);
  out.coveredWeight = r2(coveredWeight);
  out.weightCoverage = r2((coveredWeight / totalWeight) * 100);
  out.estimate = remaining > 0;

  if (remaining > 0) {
    out.projected = {
      value: r2((weightedSum + remaining * current) / totalWeight),
      assumption: 'Ungraded weight is assumed to earn your current weighted average.',
    };
    if (tgt !== null && tgt !== undefined) {
      const needed = (tgt * totalWeight - weightedSum) / remaining;
      const status = needed <= 0 ? 'secured' : needed > 100 ? 'out-of-reach' : 'needed';
      out.required = {
        target: tgt,
        neededAverage: r2(Math.max(0, needed)),
        remainingWeight: r2(remaining),
        status,
        note: 'Average needed across the ungraded weight to reach the target.',
      };
    }
  } else if (tgt !== null && tgt !== undefined) {
    out.required = { target: tgt, status: current >= tgt ? 'met' : 'not-met', neededAverage: null, remainingWeight: 0 };
  }
  return out;
}

function gradeTrend(state, classId) {
  const gs = state.grades
    .filter((g) => g.classId === classId && g.possible > 0)
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
  let e = 0;
  let p = 0;
  return gs.map((g) => {
    e += g.earned;
    p += g.possible;
    return { date: g.date, name: g.name, itemPercent: r2(pct(g.earned, g.possible)), cumulativePercent: r2(pct(e, p)) };
  });
}

module.exports = { classGrade, gradeTrend, pct, r2 };
