import mongoose from "mongoose";

const { Schema, model, models } = mongoose;

const jobLeaseSchema = new Schema(
  {
    key: { type: String, required: true, unique: true, trim: true },
    ownerId: { type: String, required: true },
    lockedUntil: { type: Date, required: true, index: true }
  },
  { timestamps: true }
);

export const JobLease = models.JobLease || model("JobLease", jobLeaseSchema);
