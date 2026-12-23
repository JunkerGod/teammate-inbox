// Everything read from GitHub, and the shapes it comes back in.
import { CONFIG_FILE, parseConfig } from "./config.mjs";
import { UserError } from "./errors.mjs";

/**
 * @typedef {import("./gh.mjs").Gh} Gh
 * @typedef {{ __typename: string, login: string } | null} Actor
 * @typedef {{ nodes: { editedAt: string, editor: Actor }[], pageInfo: { hasNextPage: boolean } }} Edits
 * @typedef {{ author: Actor, body: string, createdAt: string, url: string, lastEditedAt: string | null, editor: Actor, userContentEdits: Edits }} RawComment
 * @typedef {{ nodes: RawComment[], pageInfo: { hasNextPage: boolean, endCursor: string | null } }} RawComments
 * @typedef {RawComment & { number: number, title: string, state: "OPEN" | "CLOSED", updatedAt: string, closedAt: string | null,
 *   labels: { nodes: { name: string }[] }, assignees: { nodes: { login: string }[] },
 *   timelineItems: { nodes: { createdAt: string, actor: Actor }[], pageInfo: { hasNextPage: boolean } }, comments: RawComments }} RawIssue
 * @typedef {{ owner: string, name: string, fullName: string, isPublic: boolean, hasIssues: boolean, defaultBranch: string, viewer: string,
 *   configText: string | null, canWrite: boolean }} Repo
 */

const ACTOR = "{ __typename login }";
const CONTENT = `author ${ACTOR} body createdAt url lastEditedAt editor ${ACTOR}
  userContentEdits(first: 50) { nodes { editedAt editor ${ACTOR} } pageInfo { hasNextPage } }`;
const COMMENTS = `nodes { ${CONTENT} } pageInfo { hasNextPage endCursor }`;
const ISSUE = `number title state updatedAt closedAt ${CONTENT}
  labels(first: 100) { nodes { name } }
  assignees(first: 10) { nodes { login } }
  timelineItems(first: 50, itemTypes: [RENAMED_TITLE_EVENT]) {
    nodes { ... on RenamedTitleEvent { createdAt actor ${ACTOR} } } pageInfo { hasNextPage }
  }
  comments(first: 50) { ${COMMENTS} }`;

const QUERIES = {
  context: `query Context($owner: String!, $name: String!) {
    viewer { login }
    repository(owner: $owner, name: $name) { object(expression: "HEAD:${CONFIG_FILE}") { ... on Blob { text } } }
  }`,
  label: `query Label($owner: String!, $name: String!, $label: String!) {
    repository(owner: $owner, name: $name) { label(name: $label) { name } }
  }`,
  issues: `query Issues($owner: String!, $name: String!, $label: String!, $state: IssueState!, $after: String) {
    repository(owner: $owner, name: $name) {
      issues(first: 20, after: $after, labels: [$label], states: [$state], orderBy: { field: UPDATED_AT, direction: DESC }) {
        nodes { ${ISSUE} } pageInfo { hasNextPage endCursor }
      }
    }
  }`,
  issue: `query Issue($owner: String!, $name: String!, $number: Int!) {
    repository(owner: $owner, name: $name) { issue(number: $number) { ${ISSUE} } }
  }`,
  comments: `query Comments($owner: String!, $name: String!, $number: Int!, $after: String) {
    repository(owner: $owner, name: $name) { issue(number: $number) { comments(first: 50, after: $after) { ${COMMENTS} } } }
  }`,
};

/**
 * @param {Gh} gh
 * @param {string} query
 * @param {Record<string, string | number | null>} variables
 */
function graphql(gh, query, variables) {
  const args = ["api", "graphql", "-f", `query=${query}`];
  for (const [key, value] of Object.entries(variables)) {
    // -f sends text exactly as it is. -F would turn a repo named "2048" into a number.
    if (value !== null) args.push(typeof value === "number" ? "-F" : "-f", `${key}=${value}`);
  }
  return JSON.parse(gh.run(args)).data;
}

/**
 * The repo, who is signed in, and the config on the default branch.
 * @param {Gh} gh
 * @returns {Repo}
 */
export function getRepo(gh) {
  const repo = JSON.parse(gh.run(["api", "repos/{owner}/{repo}"]));
  const data = graphql(gh, QUERIES.context, { owner: repo.owner.login, name: repo.name });
  return {
    owner: repo.owner.login, name: repo.name, fullName: repo.full_name, isPublic: !repo.private, hasIssues: repo.has_issues,
    defaultBranch: repo.default_branch, canWrite: Boolean(repo.permissions?.push || repo.permissions?.triage),
    viewer: data.viewer.login, configText: data.repository.object?.text ?? null,
  };
}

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
 * Loads the repo and trusted config, and checks that the person signed in is on the team.
 * @param {Gh} gh
 */
export function open(gh) {
  const repo = getRepo(gh);
  const config = trustedConfig(repo);
  const me = config.team.get(repo.viewer.toLowerCase());
  if (!me) throw new UserError(`You're signed in as ${repo.viewer}, who isn't in the team list.`, `Ask a teammate to add you to ${CONFIG_FILE} on ${repo.defaultBranch}, or switch account with: gh auth switch`);
  return { repo, config, me };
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
 * Every labelled issue in one state, optionally only those updated since a date.
 * @param {Gh} gh
 * @param {Repo} repo
 * @param {{ label: string, state: "OPEN" | "CLOSED", since?: string, firstCommentsOnly?: boolean }} filter
 * @returns {RawIssue[]}
 */
export function getIssues(gh, repo, { label, state, since, firstCommentsOnly = false }) {
  /** @type {RawIssue[]} */
  const found = [];
  let after = null;
  for (;;) {
    /** @type {{ nodes: RawIssue[], pageInfo: { hasNextPage: boolean, endCursor: string | null } }} */
    const page = graphql(gh, QUERIES.issues, { owner: repo.owner, name: repo.name, label, state, after }).repository.issues;
    const wanted = since ? page.nodes.filter((i) => i.updatedAt >= since) : page.nodes;
    found.push(...(firstCommentsOnly ? wanted : wanted.map((i) => withAllComments(gh, repo, i))));
    if (!page.pageInfo.hasNextPage || wanted.length < page.nodes.length) return found;
    after = page.pageInfo.endCursor;
  }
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
