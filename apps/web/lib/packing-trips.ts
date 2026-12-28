import { getActiveBundle, getActiveBundleRef } from '@izhinga/database';
import {
  emptyBundleContent,
  generateChecklist,
  selectQuestions,
  type Checklist,
  type MasterBundle,
  type RankedQuestion,
  type TripContext,
} from '@izhinga/packing-engine';
import { withGeography, type GeoReport } from './packing-geo';

export interface TripView {
  rulesPublished: boolean;
  bundleVersion: number;
  checklist: Omit<Checklist, 'ruleStates'>;
  questions: RankedQuestion[];
  geo: GeoReport;
}

/**
 * The packing list for a booking: facts come from the booking, nothing is saved, no answers are
 * kept. With no published rules it returns an honest, empty list.
 */
export async function buildBookingView(
  context: TripContext,
  destinationAirport: string,
  /** True for customer-facing calls: the rules and reference data come through a short cache. */
  cached = false,
): Promise<TripView> {
  const active = await (cached ? getActiveBundleRef() : getActiveBundle());
  const bundle: MasterBundle = active ?? { ...emptyBundleContent(), version: 0 };
  const now = new Date();
  const { context: enriched, report } = await withGeography(
    context,
    { airport: destinationAirport },
    now,
    cached,
  );
  const full = generateChecklist({
    bundle,
    context: enriched,
    now,
    userState: {},
    customItems: [],
  });
  const { ruleStates: _internal, ...checklist } = full;
  void _internal;
  return {
    rulesPublished: active !== null,
    bundleVersion: bundle.version,
    checklist,
    questions: selectQuestions(bundle, full, { skipped: [] }),
    geo: report,
  };
}
