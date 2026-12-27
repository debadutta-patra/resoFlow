import { useMemo } from 'react';
import type { ReviewCount } from '../lib/analysisSteps';
import { pickedStatus, type ReviewState, reviewProgress, statusOf, storedStatusOf } from '../lib/residueReview';

/** How many residues of a review page were looked at. With `picks`, a confirmed CS_A counts as a review. */
export function useReviewCount(
  profiles: Array<{ residue: string }>,
  review: ReviewState,
  isExcluded: (residue: string) => boolean,
  picks?: Record<string, { cs_a?: number | null; cs_a_auto?: boolean }>,
): ReviewCount {
  return useMemo(
    () => reviewProgress(profiles.map(p => p.residue), id => {
      const status = statusOf(review, id, isExcluded(id));
      return picks ? pickedStatus(status, storedStatusOf(review, id), picks[id]) : status;
    }),
    [profiles, review, isExcluded, picks],
  );
}
