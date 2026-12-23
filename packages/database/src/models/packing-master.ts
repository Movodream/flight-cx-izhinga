import mongoose, { Schema, type Model, type Types } from 'mongoose';
import type { MasterBundle } from '@izhinga/packing-engine';

export type BundleContent = Omit<MasterBundle, 'version'>;

/** The single editable working copy of the packing masters. Never read by customers. */
export interface PackingDraftRecord {
  _id: string;
  content: BundleContent;
  /** Increases on every save. Used to stop two admins overwriting each other. */
  revision: number;
  /** Ids of existing packing items already imported, so an import never duplicates. */
  importedLegacyIds: string[];
  updatedBy?: Types.ObjectId;
}

const draftSchema = new Schema(
  {
    _id: { type: String, required: true },
    content: { type: Schema.Types.Mixed, required: true },
    revision: { type: Number, required: true },
    importedLegacyIds: { type: [String], default: [] },
    updatedBy: Schema.Types.ObjectId,
  },
  { collection: 'packing_master_drafts', timestamps: true, versionKey: false },
);

export const PackingDraftModel = (mongoose.models.PackingDraft ??
  mongoose.model('PackingDraft', draftSchema)) as Model<PackingDraftRecord>;

/** A published, immutable version of the masters. A checklist records which one built it. */
export interface PackingBundleRecord {
  _id: Types.ObjectId;
  version: number;
  content: BundleContent;
  note: string;
  /** "draft" or "rollback:<version>". */
  origin: string;
  retired: boolean;
  publishedBy: Types.ObjectId;
  createdAt: Date;
}

const bundleSchema = new Schema(
  {
    version: { type: Number, required: true },
    content: { type: Schema.Types.Mixed, required: true },
    note: { type: String, default: '' },
    origin: { type: String, required: true },
    retired: { type: Boolean, default: false },
    publishedBy: { type: Schema.Types.ObjectId, required: true },
  },
  {
    collection: 'packing_bundles',
    timestamps: { createdAt: true, updatedAt: false },
    versionKey: false,
  },
);
bundleSchema.index({ version: 1 }, { unique: true });
bundleSchema.index({ retired: 1, version: -1 });

export const PackingBundleModel = (mongoose.models.PackingBundle ??
  mongoose.model('PackingBundle', bundleSchema)) as Model<PackingBundleRecord>;
