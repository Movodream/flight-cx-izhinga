import type { Condition, MasterBundle, Rule } from './types';

/**
 * SAMPLE RULE SET. Invented to let the engine be tried and tested before the real masters exist.
 * It is not packing advice, not verified, and must never be loaded as a published master.
 */
export const ALWAYS: Condition = { all: [] };

export function rule(partial: Partial<Rule> & Pick<Rule, 'key' | 'itemKey'>): Rule {
  return {
    group: 'general',
    scope: 'trip',
    kind: 'recommend',
    category: 'recommended',
    when: ALWAYS,
    onUnknown: 'omit',
    reason: 'Useful for most trips.',
    ...partial,
  };
}

export const SAMPLE_BUNDLE: MasterBundle = {
  version: 1,
  fields: [
    { key: 'trip.durationDays', type: 'number' },
    { key: 'trip.startDate', type: 'string' },
    { key: 'trip.endDate', type: 'string' },
    { key: 'trip.international', type: 'boolean' },
    { key: 'trip.flying', type: 'boolean' },
    {
      key: 'trip.climate',
      type: 'string',
      acceptedStatuses: ['confirmed', 'user_provided', 'derived'],
    },
    { key: 'trip.laundry', type: 'boolean' },
    { key: 'trip.activities', type: 'string[]' },
    { key: 'trip.checkedAllowanceKg', type: 'number' },
    { key: 'trip.forecast', type: 'string', maxAgeDays: 2 },
    // Filled from the weather lookup for the destination and travel month.
    {
      key: 'trip.avgTempMaxC',
      type: 'number',
      acceptedStatuses: ['confirmed', 'user_provided', 'derived'],
    },
    {
      key: 'trip.avgRainfallMm',
      type: 'number',
      acceptedStatuses: ['confirmed', 'user_provided', 'derived'],
    },
    { key: 'traveller.ageBand', type: 'string' },
  ],
  items: [
    { key: 'tickets', label: 'Tickets', bag: 'digital' },
    { key: 'toothbrush', label: 'Toothbrush', bag: 'cabin', weightGrams: { min: 20, max: 30 } },
    { key: 'tshirt', label: 'T-shirts', bag: 'checked', weightGrams: { min: 150, max: 220 } },
    {
      key: 'first-aid',
      label: 'First-aid kit',
      bag: 'cabin',
      shareable: true,
      weightGrams: { min: 300, max: 500 },
    },
    { key: 'passport', label: 'Passport', bag: 'cabin', protectedFromWeightLimit: true },
    { key: 'visa-check', label: 'Check entry requirements', bag: 'digital' },
    { key: 'umbrella', label: 'Umbrella', bag: 'cabin', weightGrams: { min: 300, max: 500 } },
    { key: 'swimwear', label: 'Swimwear', bag: 'checked', weightGrams: { min: 100, max: 200 } },
    { key: 'jacket', label: 'Warm jacket', bag: 'checked' },
    { key: 'knife', label: 'Pocket knife', bag: 'checked', weightGrams: { min: 80, max: 120 } },
    { key: 'kids-snacks', label: 'Snacks for the child', bag: 'cabin' },
    { key: 'sunscreen', label: 'Sunscreen', bag: 'cabin', weightGrams: { min: 100, max: 200 } },
    {
      key: 'rain-jacket',
      label: 'Light rain jacket',
      bag: 'cabin',
      weightGrams: { min: 250, max: 400 },
    },
    { key: 'warm-layer', label: 'Warm layer', bag: 'checked', weightGrams: { min: 300, max: 600 } },
  ],
  rules: [
    rule({
      key: 'tickets',
      itemKey: 'tickets',
      category: 'essential',
      reason: 'You need your tickets.',
    }),
    rule({
      key: 'toothbrush',
      itemKey: 'toothbrush',
      scope: 'traveller',
      category: 'essential',
      reason: 'Personal essential.',
    }),
    rule({
      key: 'tshirt',
      itemKey: 'tshirt',
      scope: 'traveller',
      quantity: {
        base: 0,
        perDay: 1,
        min: 2,
        dayCap: 3,
        dayCapWhen: { field: 'trip.laundry', op: 'eq', value: true },
      },
      reason: 'About one a day.',
    }),
    rule({
      key: 'first-aid',
      itemKey: 'first-aid',
      scope: 'traveller',
      category: 'essential',
      reason: 'One kit for the group.',
    }),
    rule({
      key: 'passport',
      itemKey: 'passport',
      scope: 'traveller',
      category: 'essential',
      when: { field: 'trip.international', op: 'eq', value: true },
      onUnknown: 'as_verification',
      reason: 'International trip ({trip.international}).',
    }),
    rule({
      key: 'visa-check',
      itemKey: 'visa-check',
      category: 'verification',
      when: { field: 'trip.international', op: 'eq', value: true },
      reason: 'Entry rules depend on your nationality.',
    }),
    rule({
      key: 'umbrella',
      itemKey: 'umbrella',
      when: { field: 'trip.climate', op: 'eq', value: 'monsoon' },
      onUnknown: 'as_conditional',
      reason: 'Climate at the destination is {trip.climate}.',
      weight: 0.8,
    }),
    rule({
      key: 'swimwear',
      itemKey: 'swimwear',
      category: 'optional',
      when: { field: 'trip.activities', op: 'contains', value: 'beach' },
      onUnknown: 'as_conditional',
      reason: 'You plan a beach stay.',
    }),
    rule({
      key: 'jacket',
      itemKey: 'jacket',
      when: { field: 'trip.climate', op: 'in', value: ['cold', 'alpine'] },
      onUnknown: 'as_conditional',
      reason: 'Cold climate: {trip.climate}.',
    }),
    rule({ key: 'knife', itemKey: 'knife', category: 'optional', reason: 'Handy on a trip.' }),
    rule({
      key: 'knife-limit',
      itemKey: 'knife',
      kind: 'restriction',
      effect: 'block',
      when: { field: 'trip.flying', op: 'eq', value: true },
      onUnknown: 'as_verification',
      reason: 'Knives are not allowed in baggage on this journey.',
    }),
    // The three below use the looked-up weather. They stay out of the list while it is unknown.
    rule({
      key: 'sunscreen',
      itemKey: 'sunscreen',
      when: { field: 'trip.avgTempMaxC', op: 'gte', value: 30 },
      reason: 'Hot days: the usual high is {trip.avgTempMaxC}°C.',
    }),
    rule({
      key: 'rain-jacket',
      itemKey: 'rain-jacket',
      when: { field: 'trip.avgRainfallMm', op: 'gte', value: 150 },
      reason: 'A wet month: about {trip.avgRainfallMm} mm of rain is usual.',
    }),
    rule({
      key: 'warm-layer',
      itemKey: 'warm-layer',
      when: { field: 'trip.avgTempMaxC', op: 'lt', value: 18 },
      reason: 'Cool days: the usual high is {trip.avgTempMaxC}°C.',
    }),
    rule({
      key: 'kids-snacks',
      itemKey: 'kids-snacks',
      scope: 'traveller',
      when: { field: 'traveller.ageBand', op: 'eq', value: 'child' },
      reason: 'A child is travelling.',
    }),
  ],
  capabilities: [
    { key: 'allowance-check', requires: ['trip.checkedAllowanceKg'] },
    { key: 'climate-suggestions', requires: ['trip.climate'] },
  ],
  questions: [
    { key: 'q-climate', fieldKey: 'trip.climate', text: 'What is the weather like there?' },
    { key: 'q-flying', fieldKey: 'trip.flying', text: 'Are you flying?' },
    { key: 'q-nothing', fieldKey: 'trip.laundry', text: 'Will you do laundry?' },
  ],
  sourceRanks: { customer: 3, booking: 2, import: 1 },
  sourceQuality: { customer: 0.9, booking: 1, import: 0.4 },
};
