import { z } from "zod";

/** ISO 8601 UTC timestamp. Kept as a plain string so the schema is portable. */
export const isoString = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/, "expected an ISO 8601 timestamp");

export const containerStatusSchema = z.enum([
  "filling",
  "packed",
  "staged",
  "loaded",
  "unloaded",
  "opened",
  "emptied",
]);

export const unpackPrioritySchema = z.enum([
  "immediate",
  "first_night",
  "first_week",
  "normal",
  "storage",
]);

export const moveSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  status: z.enum(["planning", "packing", "moving", "settling", "complete"]),
  originLocationId: z.string().optional(),
  destinationLocationId: z.string().optional(),
  memberUids: z.array(z.string().min(1)).min(1),
  /** Absent means nobody has been asked yet, which is distinct from false. The privacy notice keys on that. */
  aiEnabled: z.boolean().optional(),
  /** Usable space in the container. Absent means the 16 ft PODS default, applied in `spaceAndWeight` and never written. ADR-0007. */
  capacityCuFt: z.number().positive().max(100000).optional(),
  /** Contents weight limit. Absent means the default, as above. */
  capacityLb: z.number().positive().max(1000000).optional(),
  createdAt: isoString,
  updatedAt: isoString,
});

export const moveMemberSchema = z.object({
  id: z.string().min(1),
  moveId: z.string().min(1),
  uid: z.string().min(1),
  displayName: z.string().min(1),
  role: z.enum(["owner", "member"]),
  numberRangeStart: z.number().int().positive(),
  numberRangeEnd: z.number().int().positive(),
  /**
   * The number watermark: the highest box number this member has ever been
   * handed, written in the same batch as the container that took it. Absent
   * means 0, which is nothing reserved yet. It may only rise; the rules refuse
   * a lower value. See docs/02-domain-model.md, Number reservation.
   */
  highestIssued: z.number().int().nonnegative().optional(),
  /**
   * When this member was taken off the move. Their uid is gone from
   * `memberUids`, so they can no longer read or write anything in it, but the
   * record stays: it holds their range and their watermark, and deleting it
   * would make their numbers reissuable. See docs/02-domain-model.md, MoveMember.
   */
  removedAt: isoString.optional(),
}).refine((m) => m.numberRangeEnd >= m.numberRangeStart, {
  message: "numberRangeEnd must not be below numberRangeStart",
  path: ["numberRangeEnd"],
});

export const locationSchema = z.object({
  id: z.string().min(1),
  moveId: z.string().min(1),
  name: z.string().min(1),
  type: z.enum(["home", "storage", "truck", "vehicle", "staging", "other"]),
});

export const zoneSchema = z.object({
  id: z.string().min(1),
  moveId: z.string().min(1),
  locationId: z.string().min(1),
  name: z.string().min(1),
  shortCode: z.string().min(1).max(4),
  colorName: z.string().regex(/^[A-Z]+$/, "colorName is written by hand, so it must be one uppercase word"),
  colorValue: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  sortOrder: z.number().int().nonnegative(),
});

export const containerFlagsSchema = z.object({
  fragile: z.boolean(),
  heavy: z.boolean(),
  keepUpright: z.boolean(),
  doNotStack: z.boolean(),
  containsLiquids: z.boolean(),
  temperatureSensitive: z.boolean(),
  highValue: z.boolean(),
  importantDocuments: z.boolean(),
});

export const conditionReportSchema = z.object({
  reportedAt: isoString,
  reportedBy: z.string().min(1),
  note: z.string().optional(),
  photoIds: z.array(z.string()),
});

/**
 * The largest cu ft one container record takes. Raised from 200 in APPLY-21:
 * a sectional measured at 120 x 60 x 60 in is 250 cu ft, and refusing a
 * measurement a tape measure produced is wrong. Measurements are checked
 * against the same figure before they are written. Raised in review on pull
 * request 34.
 */
export const MAX_VOLUME_CU_FT = 400;

/** What kind of box it is, for counting space. Independent of `type`. See src/domain/space.ts and ADR-0007. */
export const containerSizeSchema = z.enum(["bin_large", "bin_medium", "box_large", "box_medium", "box_small", "other"]);

/** At most one decimal place, which is what a bathroom scale shows. Checked on tenths so 12.3 is not refused for floating point. */
const oneDecimal = (n: number) => Math.abs(Math.round(n * 10) - n * 10) < 1e-9;

export const containerSchema = z.object({
  id: z.string().min(1),
  moveId: z.string().min(1),
  sequenceNumber: z.number().int().positive(),
  displayCode: z.string().regex(/^\d{3,}$/),
  type: z.enum(["box", "plastic_bin", "furniture", "appliance", "bundle", "other"]),
  title: z.string().optional(),
  notes: z.string().optional(),
  /** The confirmed items joined with ", ". Kept for the export and for a phone on an older build. */
  contentsSummary: z.string().optional(),
  /** The confirmed contents list, one item each. Shown and searched through `contentsItemsOf`, which handles a box from before items. */
  contentsItems: z.array(z.string()).optional(),
  /** Categories that came with an accepted suggestion. Confirmed, like `contentsSummary`, and removed with it. */
  contentsCategories: z.array(z.string()).optional(),
  /** The suggested items joined with ", ". Written by the function beside `aiItems`. */
  aiSummary: z.string().optional(),
  /** The suggested contents list, one item each. A suggestion until accepted. Shown and searched through `aiItemsOf`. */
  aiItems: z.array(z.string()).optional(),
  /** Categories the function returned beside `aiSummary`. A suggestion until accepted. */
  aiCategories: z.array(z.string()).optional(),
  ownerMemberId: z.string().min(1),
  originZoneId: z.string().optional(),
  currentLocationId: z.string().optional(),
  currentZoneId: z.string().optional(),
  destinationZoneId: z.string().optional(),
  status: containerStatusSchema,
  unpackPriority: unpackPrioritySchema,
  flags: containerFlagsSchema,
  conditions: z.object({
    missing: conditionReportSchema.optional(),
    damaged: conditionReportSchema.optional(),
  }),
  size: containerSizeSchema.optional(),
  /** Typed by a person. Read only when `size` is "other". */
  volumeCuFt: z.number().positive().max(MAX_VOLUME_CU_FT).optional(),
  /** Typed by a person from a scale, never estimated. */
  weightLb: z.number().positive().max(500).refine(oneDecimal, "weight takes at most one decimal place").optional(),
  /** The weight is a guess, from the furniture list or typed as one, rather than read off a scale. Kept out of the box averages. ADR-0008. */
  weightEstimated: z.boolean().optional(),
  /** Marked "Not sure it's going". Counted in the main total, and left out of the second one. ADR-0008. */
  undecided: z.boolean().optional(),
  /** Measured or estimated outside dimensions in inches, for a piece. Sets `volumeCuFt` when written. ADR-0009. */
  dimensionsIn: z
    .object({
      width: z.number().positive().max(240),
      depth: z.number().positive().max(240),
      height: z.number().positive().max(240),
    })
    .optional(),
  labelConfirmedAt: isoString.optional(),
  /** Set when a box that was already written on is withdrawn. The document stays so its number stays retired. */
  voidedAt: isoString.optional(),
  voidedBy: z.string().min(1).optional(),
  createdAt: isoString,
  createdBy: z.string().min(1),
  updatedAt: isoString,
  updatedBy: z.string().min(1),
  searchText: z.string(),
});

export const containerPhotoSchema = z.object({
  id: z.string().min(1),
  moveId: z.string().min(1),
  containerId: z.string().min(1),
  type: z.enum(["contents", "closed_box", "label", "damage", "other"]),
  storagePath: z.string().optional(),
  downloadUrl: z.string().optional(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  bytes: z.number().int().positive(),
  uploadState: z.enum(["pending", "uploading", "uploaded", "failed"]),
  /** `none` and absent mean the same thing; absent is what existing documents have. `skipped` is what dismissal writes and is what stops regeneration for that photo. */
  summaryState: z.enum(["none", "queued", "done", "skipped", "failed"]).optional(),
  /** Why the last contents list call failed. Written by the client with `failed`, removed by the function on success. */
  summaryError: z.string().optional(),
  /** When a phone last asked for this photo's list. The client's mark, kept out of `summaryState` so it can never overwrite a settled state. */
  summaryRequestedAt: isoString.optional(),
  lastError: z.string().optional(),
  attempts: z.number().int().nonnegative(),
  createdAt: isoString,
  createdBy: z.string().min(1),
});

export const activityEventSchema = z.object({
  id: z.string().min(1),
  moveId: z.string().min(1),
  containerId: z.string().optional(),
  actorId: z.string().min(1),
  type: z.enum([
    "container_created",
    "photo_added",
    "label_confirmed",
    "status_changed",
    "destination_changed",
    "notes_changed",
    "condition_reported",
    "condition_cleared",
    "summary_generated",
    "container_voided",
    "container_unvoided",
    "container_deleted",
    "photo_deleted",
    "title_changed",
    "member_removed",
    /** A change on the care team. `payload.change` names it. See decisions/0006-care-page.md. */
    "care_changed",
    /** A change on the plan. `payload.change` names it. See decisions/0010-plan-page.md. */
    "plan_changed",
  ]),
  occurredAt: isoString,
  payload: z.record(z.string(), z.unknown()),
});

/**
 * Where an option stands. `not_called` is the resting state. `passed` means
 * the household ruled it out and keeps it on the card so the reason is not
 * lost; it is not a deletion.
 */
export const careStatusSchema = z.enum(["not_called", "called", "booked", "passed"]);

/**
 * One option under a need: a practice or a person the household might go to.
 * `why` is the line the reviewer reads, in plain words, and `lean` marks the
 * one the household is leaning toward. At most one option on a need carries
 * `lean`; the domain enforces it, the schema does not.
 */
export const careProviderSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(120),
  practice: z.string().max(160).optional(),
  phone: z.string().max(40).optional(),
  address: z.string().max(200).optional(),
  why: z.string().max(400).optional(),
  status: careStatusSchema,
  lean: z.boolean().optional(),
  /** Free text, such as a booked date, written by a person. */
  note: z.string().max(200).optional(),
});

/**
 * One card on the care screen: a need the household has to find someone for,
 * and the options found so far. Held under the move because it expires with
 * the move. See decisions/0006-care-page.md.
 */
export const careNeedSchema = z.object({
  id: z.string().min(1),
  moveId: z.string().min(1),
  title: z.string().min(1).max(80),
  /** One line under the title saying what this card is for, in the reviewer's words. */
  note: z.string().max(300).optional(),
  /** Display order, lowest first. */
  order: z.number().int().nonnegative(),
  providers: z.array(careProviderSchema).max(12),
  updatedAt: isoString,
  updatedBy: z.string().min(1),
});

/**
 * How much a task matters on its day. `must` is what the day is for. `more`
 * is offered when there is energy left. `low` is shown only on a low-energy
 * day, in place of the other two. See decisions/0010-plan-page.md.
 */
export const planTierSchema = z.enum(["must", "more", "low"]);

/**
 * One line a person can check off. The id is the key of its mark in `done`,
 * so it is held to characters that are safe in a Firestore field path.
 */
export const planTaskSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/),
  /** Whose task it is, as the household writes it. A label, never an identifier. */
  who: z.string().min(1).max(40),
  tier: planTierSchema,
  text: z.string().min(1).max(240),
  /** A fixed clock time, written by a person. A task with one is shown on a low-energy day too. */
  time: z.string().max(40).optional(),
});

export const planMarkSchema = z.object({
  by: z.string().min(1),
  at: isoString,
});

/**
 * One entry on the plan: a day, or a standing list such as what stays out of
 * the boxes. Held under the move because it expires with the move. A day's
 * id is its date, so pasting the plan again lands on the same documents.
 * See decisions/0010-plan-page.md.
 */
export const planEntrySchema = z
  .object({
    id: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/),
    moveId: z.string().min(1),
    kind: z.enum(["day", "list"]),
    /** Local calendar date, YYYY-MM-DD. Present on a day, absent on a list. */
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    title: z.string().min(1).max(80),
    note: z.string().max(400).optional(),
    /** Display order among lists, lowest first. Days sort by date. */
    order: z.number().int().nonnegative(),
    lunch: z.string().max(160).optional(),
    dinner: z.string().max(160).optional(),
    /** When the day's work stops, written by a person. */
    stopAt: z.string().max(40).optional(),
    /** A question to answer on this day, and what to cut when the answer is no. */
    checkpoint: z.object({ question: z.string().min(1).max(200), ifBehind: z.string().min(1).max(400) }).optional(),
    tasks: z.array(planTaskSchema).max(40),
    /** Someone switched this day to its low-energy version. */
    lowDay: z.boolean().optional(),
    /** Marks keyed by task id. Written one key at a time so two phones do not overwrite each other. */
    done: z.record(z.string(), planMarkSchema),
    updatedAt: isoString,
    updatedBy: z.string().min(1),
  })
  .refine((e) => (e.kind === "day") === (e.date !== undefined), { message: "A day has a date and a list does not", path: ["date"] })
  .refine((e) => new Set(e.tasks.map((t) => t.id)).size === e.tasks.length, { message: "Two tasks share an id", path: ["tasks"] });

/**
 * The paid-call counter for Estimate from photo, written only by the function
 * at `moves/{moveId}/usage/furnitureEstimates`. ADR-0009. The functions
 * package cannot import this file, so it carries a copy; keep the two alike.
 */
export const furnitureEstimateUsageSchema = z.object({
  count: z.number().int().nonnegative(),
});

export type ContainerSize = z.infer<typeof containerSizeSchema>;
export type ContainerStatus = z.infer<typeof containerStatusSchema>;
export type UnpackPriority = z.infer<typeof unpackPrioritySchema>;
export type Move = z.infer<typeof moveSchema>;
export type MoveMember = z.infer<typeof moveMemberSchema>;
export type Location = z.infer<typeof locationSchema>;
export type Zone = z.infer<typeof zoneSchema>;
export type ContainerFlags = z.infer<typeof containerFlagsSchema>;
export type ConditionReport = z.infer<typeof conditionReportSchema>;
export type Container = z.infer<typeof containerSchema>;
export type ContainerPhoto = z.infer<typeof containerPhotoSchema>;
export type ActivityEvent = z.infer<typeof activityEventSchema>;
export type CareStatus = z.infer<typeof careStatusSchema>;
export type CareProvider = z.infer<typeof careProviderSchema>;
export type CareNeed = z.infer<typeof careNeedSchema>;
export type PlanTier = z.infer<typeof planTierSchema>;
export type PlanTask = z.infer<typeof planTaskSchema>;
export type PlanMark = z.infer<typeof planMarkSchema>;
export type PlanEntry = z.infer<typeof planEntrySchema>;
