// Renders a pull request body in the one shape every pull request of this
// Recipe takes, from the fields the lead passes to publish_area, so the lead
// writes content and never structure. The workflows already failing on the
// default branch come from the tool, not the lead.

const items = (list) => (Array.isArray(list) && list.length ? list.map((x) => `- ${x}`).join("\n") : "None.");

export function renderBody(fields, { preexisting = [] } = {}) {
  return [
    items(fields.summary),
    "",
    "## What changes",
    "",
    items(fields.changes),
    "",
    "## The switch",
    "",
    fields.switch ?? "None.",
    "",
    "## Deploying it",
    "",
    items(fields.deploy),
    "",
    "## Checks",
    "",
    items(fields.checks),
    "",
    "## Rolling back",
    "",
    fields.rollback ?? "None.",
    "",
    "## What a person still does",
    "",
    items(fields.you_do),
    "",
    "## Removing the classical path",
    "",
    fields.removing_classical_path ?? "None.",
    "",
    "## Pre-existing failures",
    "",
    preexisting === null ? "Not read: the Git host did not list the default branch's runs." : preexisting.length ? items(preexisting.map((name) => `\`${name}\` already fails on the default branch.`)) : "None on the default branch's latest commit.",
    "",
  ].join("\n");
}
