# Auth And Session Reference

Use this for authentication diagnosis or a registered delegated login operation.
The target CLI, browser, or specialized skill owns the session. Ordinary reads
do not require a separate authentication check first.

## Registered commands

Inspect `agent-access info TARGET` for `owner_refs` and `auth`. Only
registered methods with delegated commands can run here. A `discovery_only`
route hands operations to its owner.

```bash
agent-access auth status TARGET
agent-access auth status TARGET --run
agent-access auth doctor TARGET
```

`status` previews the delegated command with `authenticated: null`.
`--run` queries the target. Only an explicit target login result establishes
`true` or `false`; credential availability, historical records, and a zero
exit code alone do not. A failed query returns an error.

For an implemented method, `auth login TARGET --method METHOD` previews its
delegated command; `--run` executes it. `auth send-code` also requires a
registered delegation. Use the target's actual account selection, scan, or
verification challenge when user participation is needed.

## Ownership and recovery

The core does not read or write shared auth-state or keychain items. Unsupported
password/API-key methods return owner guidance without consuming secret input.
Cookie import refers to the target's stdin interface. Compatibility commands
`auth refresh` and `auth forget` hand off to the owner; they do not modify
credentials or historical records.

Reuse the target's supported secure input and store. Diagnostics retain method
names, error codes, and recovery instructions without credentials, account
identifiers, full sessions, HAR files, or verification codes. Check an unknown
login outcome before starting the same flow again.
