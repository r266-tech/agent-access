# Contribution Flow Reference

Use this when the task includes a patch or contribution draft. Ordinary access
work does not require a contribution artifact.

## Local drafts

Prepare the requested patch, PR body, or registry diff directly. Use the draft
helper only when a separate local draft is useful:

```bash
agent-access contributions list
agent-access contributions show <draft-id>
agent-access contributions scrub <draft-id>
```

Keep only relevant, redacted reproduction details and evidence. Exclude
credentials, cookies, verification codes, account identifiers, private URL
parameters, and unnecessary local paths. Logged-in page bodies, HAR files,
screenshots, and database rows are not default contribution content. Automated
scrubbing does not replace inspection of the actual artifact.

## Publishing handoff

`contributions submit` has no upload transport and returns
`contribution_submit_not_implemented` for an existing draft. Prepare the
requested patch and use the target repository's supported publishing tool for
an authorized submission. Agent Access does not upload drafts or collect
passive telemetry.
