// Marks the few procedures residents may read. Everything else stays staff-only.
// Without RENTAL_KNOWLEDGE_CONFIRM=caseflow-rental it only reports what it would change.
import mongoose from "mongoose";
import { connectDatabase } from "./db.js";
import { KnowledgeArticle, Organization } from "./models.js";
import { RESIDENT_ARTICLE_TITLES } from "./sampleData/residentArticles.js";

const slug = "caseflow-rental";

await connectDatabase();
try {
  const organization = await Organization.findOne({ slug });
  if (!organization) throw new Error(`Organization ${slug} does not exist.`);
  const filter = { organizationId: organization._id, title: { $in: RESIDENT_ARTICLE_TITLES }, audience: { $ne: "all" } };
  const titles = (await KnowledgeArticle.find(filter).select("title").lean<Array<{ title: string }>>()).map(item => item.title);
  const apply = process.env.RENTAL_KNOWLEDGE_CONFIRM === slug;
  if (apply && titles.length) await KnowledgeArticle.updateMany(filter, { $set: { audience: "all" } }, { timestamps: false });
  console.log(JSON.stringify({ mode: apply ? "applied" : "dry-run", target: slug, articles: titles }));
} finally {
  await mongoose.disconnect();
}
