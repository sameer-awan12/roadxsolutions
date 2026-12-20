// Actions for RoadxSolutions — the public dispatching-company website.
//
// 2026-12-19 (owner's decision): the Owner Inbox is GONE — the hidden
// #/owner-inbox route, the passcode gate and every owner action were
// removed, and every form on the site (Get a Quote, Contact, $120 Flat
// Fee claim, Driver Recruitment apply, setup-document upload, Add a
// Review) now submits through Formspree straight to the owner's email
// (see FORMSPREE_ENDPOINT / submitToFormspree in client/src/App.tsx).
// Nothing a visitor submits is saved to this database any more.
//
// What remains server-side is read-only plus the carrier check:
//  - lookupCarrier: free instant carrier check against the official
//                   FMCSA SAFER database (MC or USDOT number)
//  - listBlogPosts: blog posts published before the inbox was removed,
//                   still shown in the Blog & Guides section
//  - listReviews:   APPROVED visitor reviews from before the change,
//                   still shown in the Reviews section
//
// The old tables (quote_requests, contact_messages, document_uploads,
// flat_fee_leads, driver_applications, owner_credentials,
// owner_auth_attempts) stay in the schema/database untouched so no
// historical data is destroyed; no action reads or writes them now
// (rate_limit_events is still used by lookupCarrier).

import { defineAction, z, type ActionsModule, type SpaceDb } from "@hatch/space-sdk";
import { and, desc, eq, gte, lt } from "drizzle-orm";
import * as schema from "./schema";

type SpaceDatabase = SpaceDb<typeof schema>;

// Abuse cap for the carrier lookup: the action context carries no
// client IP, so limits key on the MC/USDOT number being looked up plus
// a global cap, recorded in rate_limit_events.
const LOOKUP_PER_NUMBER_PER_MINUTE = 10;
const LOOKUP_GLOBAL_PER_MINUTE = 120;
const UPLOAD_PER_EMAIL_PER_DAY = 10;
const UPLOAD_GLOBAL_PER_DAY = 100;
const UPLOAD_MAX_BYTES_PER_DAY = 500 * 1024 * 1024;

async function checkRateLimit(
  db: SpaceDatabase,
  action: string,
  key: string,
  max: number,
  windowMs: number,
): Promise<void> {
  const since = new Date(Date.now() - windowMs);
  const rows = await db
    .select()
    .from(schema.rateLimitEvents)
    .where(
      and(
        eq(schema.rateLimitEvents.action, action),
        eq(schema.rateLimitEvents.key, key),
        gte(schema.rateLimitEvents.createdAt, since),
      ),
    );
  if (rows.length >= max) {
    throw new Error("Too many requests — please wait a while and try again.");
  }
  await db.insert(schema.rateLimitEvents).values({ action, key });
  // Opportunistic tidy: drop events older than a day so the table stays tiny.
  await db
    .delete(schema.rateLimitEvents)
    .where(lt(schema.rateLimitEvents.createdAt, new Date(Date.now() - 25 * 60 * 60 * 1000)));
}

function identityKey(kind: string, value: string): string {
  const clean = value.trim().toLowerCase().replace(/\s+/g, "");
  return `${kind}:${clean || "unknown"}`;
}


const blogPostRow = z.object({
  id: z.number(),
  title: z.string(),
  category: z.string(),
  content: z.string(),
  createdAt: z.string(),
});

const reviewRow = z.object({
  id: z.number(),
  name: z.string(),
  truckType: z.string(),
  rating: z.number(),
  text: z.string(),
  createdAt: z.string(),
});

const carrierResult = z.object({
  legalName: z.string(),
  dbaName: z.string(),
  physicalAddress: z.string(),
  usdotStatus: z.string(),
  authorityStatus: z.string(),
  entityType: z.string(),
  powerUnits: z.string(),
  drivers: z.string(),
  mcNumber: z.string(),
  mcs150Date: z.string(),
});

const LABEL_RE = /^[A-Z][A-Za-z0-9 ()/&'.-]{1,45}:$/;

function saferParts(text: string, label: string): string[] {
  const i = text.indexOf(label);
  if (i < 0) return [];
  return text
    .slice(i + label.length)
    .split("|")
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter((p) => p.length > 0);
}

function saferField(text: string, label: string): string {
  const first = saferParts(text, label)[0] ?? "";
  // An empty value means the next thing after the label is another label.
  return LABEL_RE.test(first) ? "" : first;
}

function saferAuthority(text: string): string {
  const parts = saferParts(text, "Operating Authority Status:");
  const first = parts[0] ?? "";
  if (!first) return "";
  // SAFER renders e.g. "AUTHORIZED FOR:" + "Motor Carrier of Property ..."
  if (first.endsWith(":") && parts[1] && !LABEL_RE.test(parts[1])) {
    return `${first} ${parts[1]}`;
  }
  return LABEL_RE.test(first) ? "" : first;
}

function saferAddress(text: string): string {
  const parts = saferParts(text, "Physical Address:");
  const kept: string[] = [];
  for (const p of parts) {
    if (LABEL_RE.test(p) || kept.length >= 3) break;
    kept.push(p);
  }
  return kept.join(", ");
}

export const Actions = {
  lookupCarrier: defineAction({
    description:
      "Free instant carrier check: looks up a carrier by MC or USDOT number in the official FMCSA SAFER database and returns its legal name, authority and USDOT status.",
    request: z.object({
      queryType: z.enum(["MC", "USDOT"]),
      number: z.string().trim().regex(/^\d{5,8}$/, "Enter a valid MC or USDOT number (digits only)."),
    }),
    response: z.object({
      status: z.enum(["found", "not_found", "unavailable"]),
      carrier: carrierResult.nullable(),
      saferUrl: z.string(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      // 10 lookups/minute per MC/USDOT number, 120/minute overall — the
      // FMCSA endpoint is free to hammer without this.
      await checkRateLimit(db, "lookupCarrier", identityKey(`${args.queryType}-number`, args.number), LOOKUP_PER_NUMBER_PER_MINUTE, 60 * 1000);
      await checkRateLimit(db, "lookupCarrier", "global", LOOKUP_GLOBAL_PER_MINUTE, 60 * 1000);
      const param = args.queryType === "MC" ? "MC_MX" : "US_DOT";
      const url = `https://safer.fmcsa.dot.gov/query.asp?searchtype=ANY&query_type=queryCarrierSnapshot&query_param=${param}&query_string=${args.number}`;
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 15000);
        const res = await fetch(url, {
          signal: controller.signal,
          headers: {
            "User-Agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36",
            Accept: "text/html",
          },
        });
        clearTimeout(timer);
        if (!res.ok) return { status: "unavailable" as const, carrier: null, saferUrl: url };
        const raw = await res.text();
        if (/no records found|record not found|not found in the safer/i.test(raw)) {
          return { status: "not_found" as const, carrier: null, saferUrl: url };
        }
        const text = raw
          .replace(/<script[\s\S]*?<\/script>/gi, " ")
          .replace(/<style[\s\S]*?<\/style>/gi, " ")
          .replace(/<[^>]+>/g, "|")
          .replace(/&nbsp;/gi, " ")
          .replace(/&amp;/gi, "&");
        const legalName = saferField(text, "Legal Name:");
        if (!legalName) {
          return { status: "not_found" as const, carrier: null, saferUrl: url };
        }
        const carrier: z.infer<typeof carrierResult> = {
          legalName,
          dbaName: saferField(text, "DBA Name:"),
          physicalAddress: saferAddress(text),
          usdotStatus: saferField(text, "USDOT Status:"),
          authorityStatus: saferAuthority(text),
          entityType: saferField(text, "Entity Type:"),
          powerUnits: saferField(text, "Power Units:"),
          drivers: saferField(text, "Drivers:"),
          mcNumber: saferField(text, "MC/MX/FF Number(s):"),
          mcs150Date: saferField(text, "MCS-150 Form Date:"),
        };
        return { status: "found" as const, carrier, saferUrl: url };
      } catch {
        return { status: "unavailable" as const, carrier: null, saferUrl: url };
      }
    },
  }),

  listBlogPosts: defineAction({
    description:
      "Lists published blog posts for the website's Blog & Guides section, newest first.",
    request: z.object({
      limit: z.number().int().positive().max(100).default(50),
    }),
    response: z.object({ posts: z.array(blogPostRow) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.blogPosts)
        .orderBy(desc(schema.blogPosts.id))
        .limit(args.limit);
      return {
        posts: rows.map((r) => ({
          id: r.id,
          title: r.title,
          category: r.category,
          content: r.content,
          createdAt: r.createdAt.toISOString(),
        })),
      };
    },
  }),

  listReviews: defineAction({
    description:
      "Lists APPROVED visitor-submitted reviews for the website's Reviews section, newest first. New reviews arrive by email through Formspree; only reviews approved before that change are listed here.",
    request: z.object({
      limit: z.number().int().positive().max(100).default(100),
    }),
    response: z.object({ reviews: z.array(reviewRow) }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = await db
        .select()
        .from(schema.reviews)
        .where(eq(schema.reviews.status, "approved"))
        .orderBy(desc(schema.reviews.id))
        .limit(args.limit);
      return {
        reviews: rows.map((r) => ({
          id: r.id,
          name: r.name,
          truckType: r.truckType,
          rating: r.rating,
          text: r.text,
          createdAt: r.createdAt.toISOString(),
        })),
      };
    },
  }),

} satisfies ActionsModule;
