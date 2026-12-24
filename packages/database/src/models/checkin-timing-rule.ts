import mongoose, { Schema, type Model, type Types } from 'mongoose';

export interface TimingRuleFields {
  opensMinutesBefore: number | null;
  closesMinutesBefore: number;
  confirmed: boolean;
  note?: string;
}

/**
 * The team's own version of one airline's check-in timing. It replaces the built-in rule for that
 * airline completely. Deleting it goes back to the built-in rule, or removes an added airline.
 */
export interface CheckinTimingRuleRecord {
  _id: Types.ObjectId;
  /** Airline code, unique. */
  code: string;
  /** Needed for an added airline; a built-in airline takes its name from the catalogue. */
  name?: string;
  kind?: 'indian' | 'foreign';
  /** True when the airline is not in the built-in list. */
  added: boolean;
  domestic?: TimingRuleFields | null;
  international?: TimingRuleFields | null;
  domesticOnly: boolean;
  autoCheckin: boolean;
  note?: string;
  checkinUrl?: string | null;
  updatedBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const rule = new Schema(
  {
    opensMinutesBefore: { type: Number, default: null },
    closesMinutesBefore: { type: Number, required: true },
    confirmed: { type: Boolean, required: true },
    note: String,
  },
  { _id: false },
);

const schema = new Schema(
  {
    code: { type: String, required: true },
    name: String,
    kind: { type: String, enum: ['indian', 'foreign'] },
    added: { type: Boolean, required: true, default: false },
    domestic: { type: rule, default: null },
    international: { type: rule, default: null },
    domesticOnly: { type: Boolean, default: false },
    autoCheckin: { type: Boolean, default: false },
    note: String,
    checkinUrl: { type: String, default: null },
    updatedBy: { type: Schema.Types.ObjectId, required: true },
  },
  { collection: 'checkin_timing_rules', timestamps: true, versionKey: false },
);
schema.index({ code: 1 }, { unique: true });

export const CheckinTimingRuleModel = (mongoose.models.CheckinTimingRule ??
  mongoose.model('CheckinTimingRule', schema)) as Model<CheckinTimingRuleRecord>;
