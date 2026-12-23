// Everything read from GitHub, and the shapes it comes back in.
import { CONFIG_FILE, parseConfig } from "./config.mjs";
import { NotOnTeam, UserError } from "./errors.mjs";

/**
 * @typedef {import("./gh.mjs").Gh} Gh
 * @typedef {{ __typename: string, login: string } | null} Actor
 * @typedef {{ nodes: { editedAt: string, editor: Actor }[], pageInfo: { hasNextPage: boolean } }} Edits
 * @typedef {{ author: Actor, body: string, createdAt: string, url: string, lastEditedAt: string | null, editor: Actor, userContentEdits: Edits }} RawComment
 * @typedef {{ nodes: RawComment[], pageInfo: { hasNextPage: boolean, endCursor: string | null } }} RawComments
 * @typedef {RawComment & { number: number, title: string, state: "OPEN" | "CLOSED", updatedAt: string, closedAt: string | null,
 *   labels: { nodes: { name: string }[] }, assignees: { nodes: { login: string }[] },
 *   timelineItems: { nodes: { createdAt: string, actor: Actor }[], pageInfo: { hasNextPage: boolean } }, comments: RawComments }} RawIssue
 * @typedef {{ nodes: RawIssue[], pageInfo: { hasNextPage: boolean, endCursor: string | null } }} IssuePage
 * @typedef {{ owner: string, name: string, fullName: string, isPublic: boolean, hasIssues: boolean, defaultBranch: string, viewer: string,
 *   configText: string | null, canWrite: boolean }} Repo
 */

/** A date before every issue. */
export const ALWAYS = "1970-01-01T00:00:00Z";
const ACTOR = "{ __typename login }";
const CONTENT = `author ${ACTOR} body createdAt url lastEditedAt editor ${ACTOR}
  userContentEdits(first: 50) { nodes { editedAt editor ${ACTOR} } pageInfo { hasNextPage } }`;
const COMMENTS = `nodes { ${CONTENT} } pageInfo { hasNextPage endCursor }`;
const PAGE_INFO = "pageInfo { hasNextPage endCursor }";
const ISSUE = `number title state updatedAt closedAt ${CONTENT}
  labels(first: 100) { nodes { name } }
  assignees(first: 10) { nodes { login } }
  timelineItems(first: 50, itemTypes: [RENAMED_TITLE_EVENT]) {
    nodes { ... on RenamedTitleEvent { createdAt actor ${ACTOR} } } pageInfo { hasNextPage }
  }
  comments(first: 50) { ${COMMENTS} }`;

const REPO = `name owner { login } nameWithOwner isPrivate hasIssuesEnabled viewerPermission defaultBranchRef { name }
  object(expression: "HEAD:${CONFIG_FILE}") { ... on Blob { text } }`;
const NEWEST_FIRST = "orderBy: { field: UPDATED_AT, direction: DESC }";

const QUERIES = {
  repo: `query Repo($owner: String!, $name: String!) {
    viewer { login }
    repository(owner: $owner, name: $name) { ${REPO} }
  }`,
  inbox: `query Inbox($owner: String!, $name: String!, $label: String!, $closed: Boolean!, $since: DateTime!) {
    viewer { login }
    repository(owner: $owner, name: $name) {
      ${REPO}
      OPEN: issues(first: 20, states: [OPEN], filterBy: { labels: [$label] }, ${NEWEST_FIRST}) { nodes { ${ISSUE} } ${PAGE_INFO} }
      CLOSED: issues(first: 20, states: [CLOSED], filterBy: { labels: [$label], since: $since }, ${NEWEST_FIRST}) @include(if: $closed) { nodes { ${ISSUE} } ${PAGE_INFO} }
    }
  }`,
  label: `query Label($owner: String!, $name: String!, $label: String!) {
    repository(owner: $owner, name: $name) { label(name: $label) { name } }
  }`,
  issues: `query Issues($owner: String!, $name: String!, $label: String!, $state: IssueState!, $since: DateTime!, $after: String) {
    repository(owner: $owner, name: $name) {
      issues(first: 20, after: $after, states: [$state], filterBy: { labels: [$label], since: $since }, ${NEWEST_FIRST}) { nodes { ${ISSUE} } ${PAGE_INFO} }
    }
  }`,
  issue: `query Issue($owner: String!, $name: String!, $number: Int!) {
    repository(owner: $owner, name: $name) { issue(number: $number) { ${ISSUE} } }
  }`,
  comments: `query Comments($owner: String!, $name: String!, $number: Int!, $after: String) {
    repository(owner: $owner, name: $name) { issue(number: $number) { comments(first: 50, after: $after) { ${COMMENTS} } } }
  }`,
};

// gh fills these in with the repo this folder belongs to.
const HERE = ["-F", "owner={owner}", "-F", "name={repo}"];

/**
 * @param {Gh} gh
 * @param {string} query
 * @param {Record<string, string | number | boolean | null>} variables
 * @param {string[]} [extra]
 */
function graphql(gh, query, variables, extra = []) {
  const args = ["api", "graphql", "-f", `query=${query}`, ...extra];
  for (const [key, value] of Object.entries(variables)) {
    // -f sends text exactly as it is. -F would turn a repo named "2048" into a number.
    if (value !== null) args.push(typeof value === "string" ? "-f" : "-F", `${key}=${value}`);
  }
  return JSON.parse(gh.run(args)).data;
}

/**
 * @param {any} data
 * @returns {Repo}
 */
function toRepo({ viewer, repository: r }) {
  return {
    owner: r.owner.login, name: r.name, fullName: r.nameWithOwner, isPublic: !r.isPrivate, hasIssues: r.hasIssuesEnabled,
    defaultBranch: r.defaultBranchRef?.name ?? "main", canWrite: ["ADMIN", "MAINTAIN", "WRITE", "TRIAGE"].includes(r.viewerPermission),
    viewer: viewer.login, configText: r.object?.text ?? null,
  };
}

/**
 * The repo, who is signed in, and the config on the default branch.
 * @param {Gh} gh
 */
export const getRepo = (gh) => toRepo(graphql(gh, QUERIES.repo, {}, HERE));

/**
 * The team is always read from GitHub's default branch, never from the files on disk. Otherwise checking out a
 * stranger's branch could add them to the team.
 * @param {Repo} repo
 */
export function trustedConfig(repo) {
  if (repo.configText === null) {
    throw new UserError(
      `${CONFIG_FILE} isn't on the ${repo.defaultBranch} branch of ${repo.fullName} yet.`,
      `Run "teammate-inbox init" if you haven't, then merge the files into ${repo.defaultBranch}. The team is only read from there.`,
    );
  }
  return parseConfig(repo.configText, `${CONFIG_FILE} on ${repo.defaultBranch}`);
}

/**
 * Reads the trusted config, and checks that the person signed in is on the team.
 * @param {Repo} repo
 */
function enter(repo) {
  const config = trustedConfig(repo);
  const me = config.team.get(repo.viewer.toLowerCase());
  if (!me) throw new NotOnTeam(`You're signed in as ${repo.viewer}, who isn't in the team list.`, `Ask a teammate to add you to ${CONFIG_FILE} on ${repo.defaultBranch}, or switch account with: gh auth switch`);
  return { repo, config, me };
}

/** @param {Gh} gh */
export const open = (gh) => enter(getRepo(gh));

/**
 * Opens the inbox and loads its tasks, usually in one call, because this runs every time a session starts.
 * The label comes from the files on disk, which aren't trusted. So it's only a guess, checked against the trusted config.
 * @param {Gh} gh
 * @param {{ guess: string, closedSince?: string | null, firstCommentsOnly?: boolean }} options Closed tasks are left out without closedSince.
 */
export function openInbox(gh, { guess, closedSince = null, firstCommentsOnly = false }) {
  const data = graphql(gh, QUERIES.inbox, { label: guess, closed: closedSince !== null, since: closedSince ?? ALWAYS }, HERE);
  const { repo, config, me } = enter(toRepo(data));
  const get = (/** @type {"OPEN" | "CLOSED"} */ state, since = ALWAYS) =>
    getIssues(gh, repo, { label: config.label, state, since, firstCommentsOnly, first: config.label === guess ? data.repository[state] : undefined });
  return { repo, config, me, open: get("OPEN"), closed: closedSince === null ? [] : get("CLOSED", closedSince) };
}

/**
 * @param {Gh} gh
 * @param {Repo} repo
 * @param {string} label
 */
export const hasLabel = (gh, repo, label) => Boolean(graphql(gh, QUERIES.label, { owner: repo.owner, name: repo.name, label }).repository.label);

/**
 * Adds any comments past the first page.
 * @param {Gh} gh
 * @param {Repo} repo
 * @param {RawIssue} issue
 */
function withAllComments(gh, repo, issue) {
  let page = issue.comments.pageInfo;
  while (page.hasNextPage) {
    const next = graphql(gh, QUERIES.comments, { owner: repo.owner, name: repo.name, number: issue.number, after: page.endCursor }).repository.issue.comments;
    issue.comments.nodes.push(...next.nodes);
    page = next.pageInfo;
  }
  return issue;
}

/**
 * Every labelled issue in one state that was updated since a date.
 * @param {Gh} gh
 * @param {Repo} repo
 * @param {{ label: string, state: "OPEN" | "CLOSED", since: string, firstCommentsOnly: boolean, first?: IssuePage }} filter first is the first page, if it's already loaded.
 */
function getIssues(gh, repo, { label, state, since, firstCommentsOnly, first }) {
  const load = (/** @type {string | null} */ after) => graphql(gh, QUERIES.issues, { owner: repo.owner, name: repo.name, label, state, since, after }).repository.issues;
  /** @type {RawIssue[]} */
  const found = [];
  for (let page = first ?? load(null); ; page = load(page.pageInfo.endCursor)) {
    found.push(...page.nodes);
    if (!page.pageInfo.hasNextPage) break;
  }
  return firstCommentsOnly ? found : found.map((i) => withAllComments(gh, repo, i));
}

/**
 * @param {Gh} gh
 * @param {Repo} repo
 * @param {number} number
 * @returns {RawIssue}
 */
export function getIssue(gh, repo, number) {
  let issue;
  try {
    issue = graphql(gh, QUERIES.issue, { owner: repo.owner, name: repo.name, number }).repository.issue;
  } catch (error) {
    if (!/Could not resolve to an? Issue/i.test(/** @type {Error} */ (error).message)) throw error;
  }
  if (!issue) throw new UserError(`There's no issue #${number} in ${repo.fullName}.`);
  return withAllComments(gh, repo, issue);
}
