import mongoose from "mongoose";
import { config } from "../config.js";
import { CaseRecord } from "../models/case.js";

const LEGACY_SINGLE_FIELDS = new Set([
  "organizationId",
  "status",
  "assigneeId",
  "team",
  "dueAt",
  "priority",
  "requesterId"
]);

async function main() {
  if (!config.MONGODB_URI) {
    console.error("MONGODB_URI is required.");
    process.exit(1);
  }
  await mongoose.connect(config.MONGODB_URI, { dbName: config.MONGODB_DB });
  try {
    const collection = mongoose.connection.db!.collection(CaseRecord.collection.name);
    const stats = await collection
      .aggregate<{ name: string; key: Record<string, unknown>; accesses?: { ops?: number; since?: Date } }>([
        { $indexStats: {} }
      ])
      .toArray();

    const rows = stats.map((item) => {
      const keys = Object.keys(item.key || {});
      const legacyRedundant = keys.length === 1 && LEGACY_SINGLE_FIELDS.has(keys[0]);
      return {
        name: item.name,
        keys: keys.join(", "),
        ops: Number(item.accesses?.ops ?? 0),
        since: item.accesses?.since ? new Date(item.accesses.since).toISOString() : "",
        legacyRedundant
      };
    });

    console.table(rows);
    const candidates = rows.filter((row) => row.legacyRedundant);
    if (candidates.length === 0) {
      console.log("No legacy single-field indexes found on caserecords.");
    } else {
      console.log("\nRead-only audit complete. Verify query plans with explain('executionStats'), then drop unused legacy indexes manually:");
      for (const item of candidates) {
        console.log(`  db.${CaseRecord.collection.name}.dropIndex("${item.name}") // ops=${item.ops}`);
      }
    }
  } finally {
    await mongoose.disconnect();
  }
}

void main();
