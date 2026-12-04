import { z } from "zod";

/**
 * Data model for the hub. Every file in data/ is validated against these schemas, and every
 * generator (CV, website) and the dashboard's forms are driven by them.
 *
 * Text fields accept a small markdown subset: **bold**, *italic*, [text](url), "quotes".
 *
 * Any list item may also carry these flags:
 *   cv: false     leave it off the CV
 *   site: false   leave it off the website
 *   web: {...}    field overrides used only on the website (web: { hide: true } = site: false)
 *   blind: {...}  field overrides used while settings.blindMode is on (blind: { hide: true } drops it)
 */

/** YYYY, YYYY-MM, YYYY-MM-DD, or "present". YAML may hand us a number for a bare year. */
export const DateStr = z
  .union([z.string(), z.number()])
  .transform(String)
  .refine((s) => /^(\d{4}(-\d{2}(-\d{2})?)?|present)$/.test(s), {
    message: 'expected YYYY, YYYY-MM, YYYY-MM-DD or "present"',
  });

/** Free text that YAML might parse as a number (e.g. year: 2026). */
const Text = z.union([z.string(), z.number()]).transform(String);

const Overrides = z.record(z.string(), z.unknown()).optional();
const flags = {
  cv: z.boolean().optional().describe("Set to false to leave this off the CV"),
  site: z.boolean().optional().describe("Set to false to leave this off the website"),
  web: Overrides.describe("Field overrides used only on the website"),
  blind: Overrides.describe("Field overrides used while blind mode is on; hide: true removes it"),
};

export const Settings = z.object({
  blindMode: z.boolean().default(false).describe("Double-anonymous review mode: applies every `blind` override"),
  cv: z.object({ outputName: z.string().default("CV") }).default({ outputName: "CV" }),
  publicationGroups: z.array(
    z.object({ key: z.string(), heading: z.string(), numbered: z.boolean().default(true) }),
  ),
  inbox: z
    .object({
      folders: z.array(z.string()).describe('Photo inbox folders ("~" and a "*" in one folder name are allowed)'),
      maxSize: z.number().int().default(1600).describe("Longest edge of website photos, in pixels"),
      quality: z.number().int().min(40).max(100).default(82).describe("JPEG quality for website photos"),
    })
    .default({ folders: ["inbox"], maxSize: 1600, quality: 82 }),
  publicationSync: z
    .object({
      openalexAuthorId: z.string().optional().describe("Your OpenAlex author id (A…); set from the Find publications page"),
      ignored: z.array(z.string()).default([]).describe("OpenAlex works you chose not to add"),
    })
    .default({ ignored: [] }),
});

export const ContactRow = z
  .object({
    label: z.string(),
    value: Text.optional(),
    url: z.string().optional(),
    private: z.boolean().optional().describe("Value comes from data/private.yaml and only appears on your private CV"),
  })
  .refine((r) => r.private || r.value !== undefined, { message: "a contact row needs a value (or private: true)" });

export const Profile = z.object({
  name: z.string(),
  citationName: z.string().describe('How you appear in author lists, e.g. "Phifer, E." (auto-bolded)'),
  location: z.string().optional(),
  contact: z.array(ContactRow).describe("CV header rows; first half left column, rest right"),
  links: z.record(z.string(), z.string()).default({}),
  researchInterests: z.string().optional(),
});

export const Education = z.object({
  id: z.string(),
  degree: z.string(),
  distinction: z.string().optional(),
  institution: z.string(),
  start: DateStr.optional(),
  end: DateStr.optional(),
  dateLabel: z.string().optional().describe("Overrides the printed dates"),
  details: z.array(z.string()).default([]),
  ...flags,
});

export const Publication = z
  .object({
    id: z.string(),
    group: z.string().describe("journal | conference | workshop | under-review | poster (see settings)"),
    title: z.string(),
    authors: z.array(z.string()).optional().describe('Citation-style names, e.g. "Phifer, E." (full names: people.yaml)'),
    authorsText: z.string().optional().describe("Free-form author line; wins over authors"),
    corresponding: z.string().optional().describe("Corresponding author (website marks them with #)"),
    venuePrefix: z.string().optional().describe('e.g. "In" or "Submitted to"'),
    venue: z.string().optional(),
    venueSuffix: z.string().optional().describe('e.g. "(under review)"'),
    venueDetails: z.string().optional(),
    year: z.number().int(),
    date: DateStr.optional().describe("Full date for website sorting; defaults to the year"),
    hideYear: z.boolean().default(false),
    award: z.string().optional(),
    featured: z.boolean().default(false).describe("Show in Selected Publications on the website"),
    abstract: z.string().optional().describe("Website only: a one or two sentence summary"),
    cover: z.string().optional().describe("Website only: image path in the site repo"),
    links: z.record(z.string(), z.string()).default({}).describe("pdf, code, preprint, doi, slides, ..."),
    openalex: z.string().optional().describe("OpenAlex work id, set when added from Find publications"),
    ...flags,
  })
  .refine((p) => p.authors?.length || p.authorsText, {
    message: "a publication needs `authors` or `authorsText`",
  });

export const Bullet = z.object({ text: z.string(), ...flags });

export const Experience = z.object({
  id: z.string(),
  kind: z.enum(["research", "teaching", "industry"]),
  title: z.string(),
  unit: z.string().optional(),
  org: z.string(),
  orgInline: z.boolean().default(false).describe("Print the org on the title line"),
  note: z.string().optional(),
  start: DateStr,
  end: DateStr.optional(),
  dateLabel: z.string().optional().describe("Overrides the printed dates"),
  summary: z.string().optional(),
  bullets: z.array(Bullet).default([]),
  ...flags,
});

export const Award = z.object({ year: Text, text: z.string(), ...flags });

export const Activity = z.object({ role: z.string(), text: z.string(), when: Text.optional(), ...flags });

export const Activities = z.object({
  talks: z.array(Activity).default([]),
  service: z.array(Activity).default([]),
  leadership: z.array(Activity).default([]),
});

export const Project = z.object({
  id: z.string(),
  name: z.string(),
  context: z.string().optional(),
  year: Text.optional(),
  description: z.string().optional(),
  url: z.string().optional(),
  urlLabel: z.string().optional(),
  ...flags,
});

export const SkillGroup = z.object({ label: z.string(), items: z.string(), ...flags });

export const Reference = z.object({
  name: z.string(),
  position: z.string(),
  org: z.string(),
  note: z.string().optional(),
  email: z.string().optional(),
});

export const Person = z.object({
  cite: z.string().describe('Exactly as written in publication authors, e.g. "Wright, A. M."'),
  name: z.string().describe("Full name shown on the website"),
  url: z.string().optional(),
});

const LinkedIn = z.string().optional().describe("URL of a LinkedIn post about this (paste it; the date can be read from it)");

export const NewsItem = z.object({
  date: DateStr,
  title: z.string(),
  featured: z.boolean().default(false),
  linkedin: LinkedIn,
  ...flags,
});

export const Post = z.object({
  url: z.string().describe("Link to the LinkedIn post (Copy link to post, or the src of its Embed code)"),
  date: DateStr.optional().describe("Leave empty: it is read from the link"),
  text: z.string().describe("What the card shows: the post's text, or a short excerpt (markdown allowed)"),
  by: z.string().optional().describe("Who posted it, if it wasn't you (e.g. a reshare about your work)"),
  image: z.string().optional().describe("Optional photo for the card: a path under media/events/, e.g. an event photo"),
  ...flags,
});

export const Photo = z.object({
  file: z.string().describe("Path under media/events/ (set automatically when you add photos from the inbox)"),
  caption: z.string().optional(),
  cover: z.boolean().optional().describe("Use as the event's cover photo"),
});

export const Event = z.object({
  id: z.string().describe("Short unique name; also the photo folder name"),
  date: DateStr,
  endDate: DateStr.optional(),
  title: z.string(),
  location: z.string().optional(),
  description: z.string().optional(),
  photos: z.array(Photo).default([]),
  linkedin: LinkedIn,
  links: z.record(z.string(), z.string()).default({}),
  news: z.boolean().default(true).describe("Also announce this event in the website news feed"),
  ...flags,
});

export const Site = z.object({
  repoPath: z.string().describe("Path to your local clone of the website repo (relative to the hub)"),
  cvPath: z.string().describe("Where the public CV PDF goes in the website repo"),
  primaryName: z.string(),
  secondaryName: z.string().default(""),
  navbarName: z.string(),
  email: z.string().optional(),
  github: z.string().optional(),
  linkedin: z.string().optional().describe("LinkedIn id (the part after /in/)"),
  gscholar: z.string().optional().describe("Google Scholar user id (from your profile URL, user=...)"),
  orcid: z.string().optional(),
  portrait: z.string().optional(),
  portraitCaption: z.string().optional(),
  shortBio: z.string().describe("Paragraphs separated by blank lines"),
  positions: z.array(z.object({ name: z.string(), logo: z.string().optional() })).default([]),
  logos: z.record(z.string(), z.string()).default({}).describe("Organization name (or part of it) → logo path"),
  publicationGroups: z.array(z.string()).describe("Publication groups shown on the website"),
  experienceKinds: z.array(z.enum(["research", "teaching", "industry"])).default(["research"]),
  navigation: z
    .array(z.object({ name: z.string(), url: z.string() }))
    .default([{ name: "Home", url: "/" }, { name: "Publications", url: "/publications" }, { name: "Events", url: "/events" }])
    .describe("Website menu (an Events page is generated at /events)"),
});

export const Private = z.object({
  contact: z.array(z.object({ label: z.string(), value: Text, url: z.string().optional() })).default([]),
  references: z.array(Reference).default([]),
});

/** One entry per file in data/: file name (without .yaml) -> schema. */
export const files = {
  settings: Settings,
  profile: Profile,
  education: z.array(Education),
  publications: z.array(Publication),
  experience: z.array(Experience),
  awards: z.array(Award),
  activities: Activities,
  projects: z.array(Project),
  skills: z.array(SkillGroup),
  people: z.array(Person),
  news: z.array(NewsItem),
  events: z.array(Event),
  posts: z.array(Post),
  site: Site,
  private: Private,
} as const;

export type FileName = keyof typeof files;
/** Files that may be absent (a fresh clone of the public repo has no private.yaml). */
export const optionalFiles: ReadonlySet<FileName> = new Set(["private", "people", "news", "events", "posts"]);

export type HubData = { [K in FileName]: z.output<(typeof files)[K]> };
export type PublicationT = z.output<typeof Publication>;
export type ExperienceT = z.output<typeof Experience>;
export type EducationT = z.output<typeof Education>;
export type ReferenceT = z.output<typeof Reference>;
export type EventT = z.output<typeof Event>;
export type PostT = z.output<typeof Post>;
