/**
 * The Board card's matchup line: a one-sentence claim about the Weight classes
 * of the first two Models on the card. Those are the two Models the card
 * previews, so the tag describes exactly what the reader sees.
 *
 * Frontier Models count as one group and print as `API`.
 */

import {
  weightClassLabel,
  weightClassShortLabel,
  type WeightClassKey,
} from './weight-class';

export type MatchupModel = {
  weightClass: WeightClassKey | null;
};

export type ComparisonMatchup = {
  kind: 'same' | 'across';
  /** The visible tag copy. Short labels only, e.g. `Light` and `API`. */
  label: string;
  /** The tooltip, naming each class in full. */
  title: string;
};

/** Inside a matchup tag a Frontier Model reads `API`, not `Frontier API`. */
function matchupShortLabel(weightClass: WeightClassKey | null): string {
  return weightClass ? weightClassShortLabel(weightClass) : 'API';
}

/**
 * Composes the matchup for a card with two or more Models. A card with fewer
 * than two has nothing to compare, so it renders no line at all.
 */
export function comparisonMatchup(
  models: readonly MatchupModel[],
): ComparisonMatchup | null {
  const [first, second] = models;
  if (!first || !second) return null;

  if (first.weightClass === second.weightClass) {
    return {
      kind: 'same',
      label: `Same weight · ${matchupShortLabel(first.weightClass)}`,
      title: `Same weight class: both models are ${weightClassLabel(first.weightClass)}`,
    };
  }

  return {
    kind: 'across',
    label: `Across weight class · ${matchupShortLabel(
      first.weightClass,
    )} vs ${matchupShortLabel(second.weightClass)}`,
    title: `Across weight classes: ${weightClassLabel(
      first.weightClass,
    )} vs ${weightClassLabel(second.weightClass)}`,
  };
}
